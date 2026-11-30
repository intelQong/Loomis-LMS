// Every API route declares who may call it, and the dispatcher enforces it. Run: tsx scripts/test-routes.ts
import assert from 'node:assert/strict';
import { ROUTES, match } from '../functions/_lib/routes.js';
import { onRequest } from '../functions/api/[[path]].js';
import { createDb, client } from './lib/d1.js';

for (const [method, pattern, handler, roles] of ROUTES) {
  assert.equal(typeof handler, 'function', `${method} ${pattern} has a handler`);
  assert.ok(typeof roles === 'string' ? ['public', 'any', 'super'].includes(roles) : roles.length > 0, `${method} ${pattern} declares roles`);
}
const seen = new Set(ROUTES.map(([m, p]) => `${m} ${p}`));
assert.equal(seen.size, ROUTES.length, 'no duplicate routes');

const studentRoute = match('PATCH', ['students', 'abc']);
assert.ok(studentRoute);
assert.deepEqual(studentRoute.params, { id: 'abc' });
assert.equal(match('DELETE', ['students']), null);
const adminRoute = match('GET', ['admin', 'users']);
assert.ok(adminRoute);
assert.equal(adminRoute.roles, 'super');
assert.equal(match('GET', ['students', 'abc', 'nope']), null);

// Dispatcher: unknown route 404, no session 401, wrong role 403.
const { DB } = createDb();
const env = { DB, SUPER_ADMIN_EMAIL: 'boss@t.test' };
const anon = client(onRequest, env);
assert.equal((await anon.call('GET', '/api/nope')).status, 404);
assert.equal((await anon.call('GET', '/api/students')).status, 401);
assert.equal((await anon.call('GET', '/api/settings/maintenance')).status, 200, 'maintenance flag is public (login page banner)');

const student = client(onRequest, env);
await student.call('POST', '/api/auth/signup', { firstName: 'S', lastName: 'T', email: 's@t.test', password: 'password123', course: 'ielts-regular' });
await DB.prepare("UPDATE users SET status = 'active' WHERE email = 's@t.test'").run();
assert.equal((await student.call('POST', '/api/auth/login', { email: 's@t.test', password: 'password123' })).status, 200);
assert.equal((await student.call('GET', '/api/students')).status, 403);
assert.equal((await student.call('GET', '/api/admin/users')).status, 403);
assert.equal((await student.call('GET', '/api/auth/me')).status, 200);
console.log('routes ok');
