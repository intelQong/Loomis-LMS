// Super-admin user management and the audit log.
import { json, httpError, readJson, required, oneOf, getCookie, clientIp, logAction } from './http.js';
import { assertRateLimit, RATE_LIMITS, validatePasswordStrength, setPassword } from './auth.js';
import { USER_SELECT, serializeUser } from './users.js';

export async function listUsers({ env }) {
  const { results } = await env.DB.prepare(`${USER_SELECT} ORDER BY created_at DESC`).all();
  return json({ users: results.map(serializeUser) });
}

export async function listStaff({ env }) {
  const { results } = await env.DB.prepare(`SELECT id, first_name, last_name, email, role FROM users
    WHERE role IN ('faculty', 'admin') AND status = 'active' ORDER BY first_name`).all();
  return json({ staff: results.map(r => ({ id: r.id, firstName: r.first_name, lastName: r.last_name, email: r.email, role: r.role })) });
}

export async function updateUser({ request, env }, user, { id }) {
  const body = await readJson(request);
  const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  if (!target) throw httpError('User not found.', 404);
  const set = {};
  const notes = [];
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
    await env.DB.prepare(`UPDATE users SET ${columns.map(c => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .bind(...columns.map(c => set[c]), new Date().toISOString(), id).run();
  }
  if (body.newPassword) {
    await assertRateLimit(env, `superadmin-reset:${clientIp(request)}:${user.id}`, RATE_LIMITS.adminPasswordReset);
    validatePasswordStrength(body.newPassword, 'newPassword');
    await setPassword(env, id, body.newPassword);
    // Sign the target out everywhere — except the caller's own current session.
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(id, getCookie(request, 'loomis_session')).run();
    notes.push('password reset');
  }
  if (!notes.length) throw httpError('No changes provided.', 400);
  await logAction(env, user, 'UPDATE_USER', `Updated ${target.email}: ${notes.join(', ')}`, id);
  return json({ ok: true });
}

export async function listAuditLogs({ env }, user, params, url) {
  const limit = Math.min(Number(url.searchParams.get('limit')) || 200, 500);
  const { results } = await env.DB.prepare('SELECT id, admin_email, action, details, target_id, created_at FROM audit_logs ORDER BY created_at DESC LIMIT ?')
    .bind(limit).all();
  return json({ logs: results });
}
