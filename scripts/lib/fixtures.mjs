// Signed-in API clients for tests: a super admin, a faculty member and students.
import { onRequest } from '../../functions/api/[[path]].js';
import { createDb, client } from './d1.mjs';

export async function setup() {
  const { DB, raw } = createDb();
  const env = { DB, SUPER_ADMIN_EMAIL: 'boss@t.test', CENTER_TZ: 'Asia/Dhaka' };
  const as = async (email, role = 'student') => {
    const c = client(onRequest, env);
    let r = await c.call('POST', '/api/auth/signup', { firstName: email.split('@')[0], lastName: 'T', email, password: 'password123', courses: ['ielts-regular'] });
    if (r.status !== 200) throw new Error(`signup ${email}: ${JSON.stringify(r.body)}`);
    if (role !== 'admin') await DB.prepare("UPDATE users SET status = 'active', role = ? WHERE email = ?").bind(role, email).run();
    r = await c.call('POST', '/api/auth/login', { email, password: 'password123' });
    if (r.status !== 200) throw new Error(`login ${email}: ${JSON.stringify(r.body)}`);
    c.user = r.body.user;
    return c;
  };
  return { DB, raw, env, as };
}
