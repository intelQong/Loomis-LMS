// Super-admin user management and the audit log.
import { json, httpError, readJson, required, oneOf, getCookie, clientIp, auditStatement } from './http.js';
import { assertRateLimit, RATE_LIMITS, validatePasswordStrength, passwordStatement } from './auth.js';
import { USER_SELECT, serializeUser } from './users.js';
import { isJsonObject, isUserRecord, type ApiContext, type RouteParams, type UserRecord, type UserRole } from './model.js';

type StaffRecord = { id: string; first_name: string; last_name: string; email: string; role: UserRole };

function isStaffRecord(value: unknown): value is StaffRecord {
  return isJsonObject(value) && typeof value.id === 'string'
    && typeof value.first_name === 'string' && typeof value.last_name === 'string'
    && typeof value.email === 'string'
    && (value.role === 'admin' || value.role === 'faculty');
}

export async function listUsers({ env }: ApiContext): Promise<Response> {
  const { results } = await env.DB.prepare(`${USER_SELECT} ORDER BY created_at DESC`).all();
  return json({ users: results.map(serializeUser) });
}

export async function listStaff({ env }: ApiContext): Promise<Response> {
  const { results } = await env.DB.prepare(`SELECT id, first_name, last_name, email, role FROM users
    WHERE role IN ('faculty', 'admin') AND status = 'active' ORDER BY first_name`).all();
  return json({ staff: results.filter(isStaffRecord).map(r => ({ id: r.id, firstName: r.first_name, lastName: r.last_name, email: r.email, role: r.role })) });
}

export async function updateUser({ request, env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  const body = await readJson(request);
  const target: unknown = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  if (!isUserRecord(target)) throw httpError('User not found.', 404);
  const set: Record<string, string> = {};
  const notes: string[] = [];
  const statements: D1PreparedStatement[] = [];
  if (body.role !== undefined) {
    set.role = oneOf(body.role, ['student', 'faculty', 'admin'], 'role', 'role');
    notes.push(`role ${target.role} → ${set.role}`);
    // Staff are never "waiting for approval": promoting a pending signup activates it.
    if (set.role !== 'student' && target.status === 'pending') set.status = 'active';
  }
  if (body.firstName !== undefined) { set.first_name = required(body.firstName, 'First name', 'firstName'); notes.push('first name'); }
  if (body.lastName !== undefined) { set.last_name = required(body.lastName, 'Last name', 'lastName'); notes.push('last name'); }
  const columns = Object.keys(set);
  if (columns.length) {
    statements.push(env.DB.prepare(`UPDATE users SET ${columns.map(c => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .bind(...columns.map(c => set[c]), new Date().toISOString(), id));
  }
  if (body.newPassword) {
    await assertRateLimit(env, `superadmin-reset:${clientIp(request)}:${user.id}`, RATE_LIMITS.adminPasswordReset);
    const newPassword = String(body.newPassword);
    validatePasswordStrength(newPassword, 'newPassword');
    statements.push(await passwordStatement(env, id, newPassword));
    // Sign the target out everywhere — except the caller's own current session.
    statements.push(env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(id, getCookie(request, 'loomis_session')));
    notes.push('password reset');
  }
  if (!notes.length) throw httpError('No changes provided.', 400);
  statements.push(auditStatement(env, user, 'UPDATE_USER', `Updated ${target.email}: ${notes.join(', ')}`, id));
  await env.DB.batch(statements);
  return json({ ok: true });
}

export async function listAuditLogs({ env }: ApiContext, user: UserRecord, params: Record<string, string>, url: URL): Promise<Response> {
  const limit = Math.min(Number(url.searchParams.get('limit')) || 200, 500);
  const { results } = await env.DB.prepare('SELECT id, admin_email, action, details, target_id, created_at FROM audit_logs ORDER BY created_at DESC LIMIT ?')
    .bind(limit).all();
  return json({ logs: results });
}
