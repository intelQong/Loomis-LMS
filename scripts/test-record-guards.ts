import assert from 'node:assert/strict';
import { assertRateLimit } from '../functions/_lib/auth.js';
import { isUserRecord } from '../functions/_lib/model.js';
import type { AppEnv } from '../functions/_lib/model.js';
import { createDb, type TestDatabase } from './lib/d1.js';
import { setup } from './lib/fixtures.js';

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

const { DB: rateDb, raw: rawRateDb } = createDb();
const rateStatements: string[] = [];
const rateEnv = {
  DB: {
    prepare(sql: string) {
      rateStatements.push(sql);
      return rateDb.prepare(sql);
    }
  }
} as unknown as AppEnv;
const limit = { max: 2, windowSeconds: 60 };
const readRateLimit = (key: string) => rawRateDb.prepare('SELECT count, reset_at FROM rate_limits WHERE key = ?').get(key) as {
  count: number | string;
  reset_at: number | string;
} | undefined;

await assertRateLimit(rateEnv, 'atomic', limit);
assert.equal(readRateLimit('atomic')?.count, 1, 'the first attempt creates a count of one');
await assertRateLimit(rateEnv, 'atomic', limit);
assert.equal(readRateLimit('atomic')?.count, 2, 'active-window attempts increment the count');

rawRateDb.prepare('UPDATE rate_limits SET count = 9, reset_at = ? WHERE key = ?').run(Date.now() - 1, 'atomic');
await assertRateLimit(rateEnv, 'atomic', limit);
assert.equal(readRateLimit('atomic')?.count, 1, 'expired windows reset the count');
assert.ok(Number(readRateLimit('atomic')?.reset_at) > Date.now(), 'expired windows get a fresh reset time');
await assertRateLimit(rateEnv, 'atomic', limit);
assert.equal(readRateLimit('atomic')?.count, 2);
await assert.rejects(
  assertRateLimit(rateEnv, 'atomic', limit),
  error => typeof error === 'object' && error !== null && 'status' in error && error.status === 429
);
assert.equal(readRateLimit('atomic')?.count, 3, 'the first over-limit attempt is counted before rejection');
assert.equal(rateStatements.length, 5, 'each attempt uses exactly one database statement');
assert.ok(rateStatements.every(sql => /INSERT INTO rate_limits[\s\S]*ON CONFLICT[\s\S]*RETURNING count, reset_at/i.test(sql)),
  'each attempt uses one upsert that returns the updated counter');

rawRateDb.prepare('INSERT INTO rate_limits (key, count, reset_at) VALUES (?, ?, ?)').run('malformed-count', 'bad', Date.now() + 60_000);
await assert.rejects(
  assertRateLimit(rateEnv, 'malformed-count', limit),
  error => typeof error === 'object' && error !== null && 'status' in error && error.status === 429
);
assert.equal(readRateLimit('malformed-count')?.count, 'bad', 'malformed counts remain untouched and fail closed');
rawRateDb.prepare('INSERT INTO rate_limits (key, count, reset_at) VALUES (?, ?, ?)').run('malformed-reset', 1, 'bad');
await assert.rejects(
  assertRateLimit(rateEnv, 'malformed-reset', limit),
  error => typeof error === 'object' && error !== null && 'status' in error && error.status === 429
);
assert.equal(readRateLimit('malformed-reset')?.reset_at, 'bad', 'malformed reset times remain untouched and fail closed');

const { env, raw, as } = await setup();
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

const originalAuditConsoleError = console.error;
console.error = () => {};
try {
  raw.exec(`CREATE TRIGGER reject_audit_insert BEFORE INSERT ON audit_logs
    BEGIN SELECT RAISE(ABORT, 'audit insert rejected'); END`);
  const failedAuditResponse = await admin.call('PUT', '/api/settings/maintenance', { enabled: true });
  const maintenanceValue = raw.prepare("SELECT value FROM site_settings WHERE key = 'maintenance_mode'").get()?.value ?? null;
  assert.deepEqual(
    { status: failedAuditResponse.status, body: failedAuditResponse.body, maintenanceValue },
    { status: 500, body: { error: 'Server error. Please try again.' }, maintenanceValue: null },
    'an audit failure returns the generic server error and rolls back the setting change'
  );

  raw.exec('DROP TRIGGER reject_audit_insert');
  const successfulMaintenanceResponse = await admin.call('PUT', '/api/settings/maintenance', { enabled: true });
  assert.deepEqual(
    { status: successfulMaintenanceResponse.status, body: successfulMaintenanceResponse.body },
    { status: 200, body: { ok: true, enabled: true } },
    'maintenance updates keep their successful response shape'
  );
  const maintenanceAudit = raw.prepare("SELECT action, target_id FROM audit_logs WHERE action = 'MAINTENANCE'").get();
  assert.equal(maintenanceAudit?.action, 'MAINTENANCE', 'a successful update records its audit action');
  assert.equal(maintenanceAudit?.target_id, null, 'maintenance audit records preserve the absent target id');

  const auditCountBeforeUnauditedRequests = Number(raw.prepare('SELECT COUNT(*) AS count FROM audit_logs').get()?.count);
  raw.exec(`CREATE TRIGGER reject_audit_insert BEFORE INSERT ON audit_logs
    BEGIN SELECT RAISE(ABORT, 'audit insert rejected'); END`);
  const noAuditResponse = await admin.call('GET', '/api/settings/maintenance');
  assert.deepEqual(
    { status: noAuditResponse.status, body: noAuditResponse.body },
    { status: 200, body: { enabled: true } },
    'an endpoint without an audit write keeps its successful response'
  );
  const failedPasswordRequest = await admin.call('POST', '/api/auth/forgot-password', { email: 'boss@t.test' });
  assert.deepEqual(
    { status: failedPasswordRequest.status, body: failedPasswordRequest.body },
    { status: 500, body: { error: 'Server error. Please try again.' } },
    'an audit-only password reset request surfaces audit failures'
  );
  assert.equal(
    Number(raw.prepare('SELECT COUNT(*) AS count FROM audit_logs').get()?.count),
    auditCountBeforeUnauditedRequests,
    'unaudited reads and failed audit-only requests do not create audit rows'
  );
  raw.exec('DROP TRIGGER reject_audit_insert');
} finally {
  console.error = originalAuditConsoleError;
}

console.log('record guards ok');
