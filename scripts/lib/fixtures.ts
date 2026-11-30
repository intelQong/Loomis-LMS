// Signed-in API clients for tests: a super admin, a faculty member and students.
import { onRequest } from '../../functions/api/[[path]].js';
import { createDb, client, type AuthenticatedTestClient, type TestEnvironment } from './d1.js';

export async function setup() {
  const { DB, raw } = createDb();
  const env: TestEnvironment = { DB, SUPER_ADMIN_EMAIL: 'boss@t.test', CENTER_TZ: 'Asia/Dhaka' };
  const as = async (email: string, role: 'student' | 'faculty' | 'admin' = 'student'): Promise<AuthenticatedTestClient> => {
    const c = client(onRequest, env);
    let r = await c.call('POST', '/api/auth/signup', { firstName: email.split('@')[0], lastName: 'T', email, password: 'password123', courses: ['ielts-regular'] });
    if (r.status !== 200) throw new Error(`signup ${email}: ${JSON.stringify(r.body)}`);
    if (role !== 'admin') await DB.prepare("UPDATE users SET status = 'active', role = ? WHERE email = ?").bind(role, email).run();
    r = await c.call('POST', '/api/auth/login', { email, password: 'password123' });
    if (r.status !== 200) throw new Error(`login ${email}: ${JSON.stringify(r.body)}`);
    if (typeof r.body.user?.id !== 'string') throw new Error(`login ${email}: response did not include a user id`);
    c.user = { id: r.body.user.id };
    return c as AuthenticatedTestClient;
  };
  return { DB, raw, env, as };
}
