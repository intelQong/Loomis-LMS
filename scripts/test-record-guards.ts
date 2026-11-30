import assert from 'node:assert/strict';
import { assertRateLimit } from '../functions/_lib/auth.js';
import { isUserRecord } from '../functions/_lib/model.js';
import type { AppEnv } from '../functions/_lib/model.js';
import { setup } from './lib/fixtures.js';
import type { TestDatabase } from './lib/d1.js';

const userRecord: Record<string, unknown> = {
  id: 'user-1',
  first_name: 'Test',
  last_name: 'User',
  email: 'test@example.com',
  phone: null,
  course: null,
  courses: null,
  student_id: null,
  assigned_faculty_id: null,
  role: 'student',
  status: 'active',
  password_hash: null,
  password_salt: null,
  fees_charged: null,
  enrolled_date: null,
  class_days: null,
  class_time: null,
  created_at: '2026-11-30T00:00:00.000Z'
};

assert.equal(isUserRecord(userRecord), true, 'explicit nulls are valid for nullable fields');
for (const field of [
  'id', 'first_name', 'last_name', 'email', 'phone', 'course', 'courses', 'student_id',
  'assigned_faculty_id', 'role', 'status', 'password_hash', 'password_salt', 'fees_charged',
  'enrolled_date', 'class_days', 'class_time', 'created_at'
]) {
  const missingField = { ...userRecord };
  delete missingField[field];
  assert.equal(isUserRecord(missingField), false, `${field} is required even when nullable`);
}

function rateLimitEnv(row: unknown): { writes: string[]; env: AppEnv } {
  const writes: string[] = [];
  return {
    writes,
    env: {
      DB: {
        prepare(sql: string) {
          if (sql.startsWith('SELECT count, reset_at')) {
            return { bind: () => ({ first: async () => row }) };
          }
          return { bind: () => ({ run: async () => writes.push(sql) }) };
        }
      } as unknown as AppEnv['DB']
    } as AppEnv
  };
}

const malformedLimit = rateLimitEnv({ count: 'not-a-count', reset_at: Date.now() + 60_000 });
await assert.rejects(
  assertRateLimit(malformedLimit.env, 'malformed', { max: 5, windowSeconds: 60 }),
  error => typeof error === 'object' && error !== null && 'status' in error && error.status === 429
);
assert.deepEqual(malformedLimit.writes, [], 'malformed counters must not be reset or incremented');

const validLimit = rateLimitEnv({ count: '2', reset_at: String(Date.now() + 60_000) });
await assert.doesNotReject(assertRateLimit(validLimit.env, 'valid', { max: 5, windowSeconds: 60 }));
assert.equal(validLimit.writes.length, 1, 'valid numeric-string counters retain normal increment behavior');

const { env, as } = await setup();
const admin = await as('boss@t.test', 'admin');
const originalDb = env.DB;
const cases: Array<{ endpoint: string; matches: (sql: string) => boolean; row: Record<string, unknown> }> = [
  {
    endpoint: '/api/attendance/alerts',
    matches: sql => sql.includes('COUNT(*) AS absences'),
    row: { student_id: 's1', first_name: 'A', last_name: 'B', absences: 'bad', last_absent: '2026-11-29' }
  },
  {
    endpoint: '/api/services',
    matches: sql => sql.startsWith('SELECT id, name, desc, url, icon FROM other_services'),
    row: { id: 'service-1', name: 'Service', desc: null, url: 42, icon: null }
  },
  {
    endpoint: '/api/calendar',
    matches: sql => sql.startsWith('SELECT id, title, date, type, desc FROM academic_calendar'),
    row: { id: 'calendar-1', title: 'Calendar entry', date: undefined, type: 'event', desc: null }
  }
];

const originalConsoleError = console.error;
console.error = () => {};
try {
  for (const testCase of cases) {
    env.DB = {
      prepare(sql: string) {
        if (testCase.matches(sql)) {
          return { bind: () => ({ all: async () => ({ results: [testCase.row] }) }) };
        }
        return originalDb.prepare(sql);
      },
      batch: (statements: Parameters<TestDatabase['batch']>[0]) => originalDb.batch(statements)
    } as unknown as TestDatabase;
    const response = await admin.call('GET', testCase.endpoint);
    assert.equal(response.status, 500, `${testCase.endpoint} rejects malformed database rows`);
    assert.deepEqual(response.body, { error: 'Server error. Please try again.' });
  }
} finally {
  console.error = originalConsoleError;
  env.DB = originalDb;
}

console.log('record guards ok');
