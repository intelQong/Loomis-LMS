// Auth/session behaviour against an in-memory D1. Run: node scripts/test-auth.mjs
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/[[path]].js';
import { createDb, client } from './lib/d1.mjs';

const { DB } = createDb();
const env = { DB, SUPER_ADMIN_EMAIL: 'boss@lms.test' };
const api = client(onRequest, env);

// Super admin signs up and logs in (auto-promoted).
let r = await api.call('POST', '/api/auth/signup', { firstName: 'Bo', lastName: 'Ss', email: 'boss@lms.test', password: 'password123', course: 'ielts-regular' });
assert.equal(r.status, 200, JSON.stringify(r.body));
r = await api.call('POST', '/api/auth/login', { email: 'boss@lms.test', password: 'password123' });
assert.equal(r.status, 200);
assert.equal(r.body.user.role, 'admin');

// Once an admin exists, nobody can register the super-admin address again (e.g. after the row is deleted).
await DB.prepare("UPDATE users SET email = 'renamed@lms.test' WHERE email = 'boss@lms.test'").run();
r = await client(onRequest, env).call('POST', '/api/auth/signup', { firstName: 'Ev', lastName: 'Il', email: 'boss@lms.test', password: 'password123', course: 'ielts-regular' });
assert.equal(r.status, 403, 'super-admin address is closed once an admin exists');

// A session that expired a minute ago must be rejected, even on the same calendar day.
await DB.prepare('UPDATE sessions SET expires_at = ?').bind(new Date(Date.now() - 60_000).toISOString()).run();
r = await api.call('GET', '/api/auth/me');
assert.equal(r.status, 401, 'expired session rejected');

console.log('auth ok');
