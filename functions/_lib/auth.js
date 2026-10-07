// Accounts, passwords, sessions and rate limits.
import { json, httpError, readJson, required, getCookie, clientIp, randomId, logAction } from './http.js';
import { normalizeCourseIds, totalCourseFee } from './catalog.js';
import { USER_SELECT, serializeUser } from './users.js';

const SESSION_DAYS = 1;
const PASSWORD_MIN_LENGTH = 8;
const PBKDF2_ITERATIONS = 100000;
export const RATE_LIMITS = {
  login: { max: 10, windowSeconds: 15 * 60 },
  signup: { max: 5, windowSeconds: 60 * 60 },
  passwordChange: { max: 5, windowSeconds: 15 * 60 },
  forgotPassword: { max: 5, windowSeconds: 60 * 60 },
  adminPasswordReset: { max: 10, windowSeconds: 15 * 60 }
};

// Fails closed: with SUPER_ADMIN_EMAIL unset there is no super admin at all. Never give
// this a default — any placeholder here is an address an attacker can simply sign up as.
// ponytail: module-level cache of an env value, same string for every request in a
// deployment. Thread `env` through if it ever becomes per-tenant.
let SUPER_ADMIN_EMAIL = '';

export function configure(env) {
  SUPER_ADMIN_EMAIL = normalizeEmail(env.SUPER_ADMIN_EMAIL || '');
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

// Never true when SUPER_ADMIN_EMAIL is unset, or when the candidate email is blank.
export function isSuperAdminEmail(email) {
  return Boolean(SUPER_ADMIN_EMAIL) && normalizeEmail(email) === SUPER_ADMIN_EMAIL;
}

export function validatePasswordStrength(password, field = 'password') {
  if (String(password).length < PASSWORD_MIN_LENGTH) {
    throw httpError(`Password must be at least ${PASSWORD_MIN_LENGTH} characters.`, 400, field);
  }
}

export async function requireUser({ request, env }) {
  const sessionId = getCookie(request, 'loomis_session');
  if (!sessionId) throw httpError('Not authenticated.', 401);
  const row = await env.DB.prepare(`${USER_SELECT}
    JOIN sessions ON sessions.user_id = users.id
    WHERE sessions.id = ? AND sessions.expires_at > ?`).bind(sessionId, new Date().toISOString()).first();
  if (!row) throw httpError('Not authenticated.', 401);
  if (row.status !== 'active') throw httpError('Account is not active.', 403);
  return row;
}

export async function assertRateLimit(env, key, limit) {
  const now = Date.now();
  const row = await env.DB.prepare('SELECT count, reset_at FROM rate_limits WHERE key = ?').bind(key).first();
  if (!row || Number(row.reset_at) <= now) {
    await env.DB.prepare('INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at')
      .bind(key, now + limit.windowSeconds * 1000)
      .run();
    return;
  }
  if (Number(row.count) >= limit.max) throw httpError('Too many attempts. Please wait and try again.', 429);
  await env.DB.prepare('UPDATE rate_limits SET count = count + 1 WHERE key = ?').bind(key).run();
}

export async function createPasswordHash(password) {
  const salt = randomId();
  const hash = await pbkdf2Hash(password, salt, PBKDF2_ITERATIONS);
  return { salt, hash: `pbkdf2$${PBKDF2_ITERATIONS}$${hash}` };
}

async function verifyPassword(password, user) {
  const storedHash = String(user.password_hash || '');
  const salt = String(user.password_salt || '');
  if (storedHash.startsWith('pbkdf2$')) {
    const [, iterationText, expectedHash] = storedHash.split('$');
    const iterations = Number(iterationText);
    if (!Number.isFinite(iterations) || !expectedHash) return false;
    return timingSafeEqual(await pbkdf2Hash(password, salt, iterations), expectedHash);
  }
  // Pre-PBKDF2 accounts: salted SHA-256, upgraded on next successful login.
  const legacy = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`));
  return timingSafeEqual(bytesToHex(new Uint8Array(legacy)), storedHash);
}

async function pbkdf2Hash(password, salt, iterations) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations }, key, 256);
  return bytesToHex(new Uint8Array(bits));
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function bytesToHex(bytes) {
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

function sessionCookie(sessionId, expiresAt, request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `loomis_session=${sessionId}; Path=/; HttpOnly; SameSite=Lax${secure}; Expires=${new Date(expiresAt).toUTCString()}`;
}

function expiredSessionCookie() {
  return 'loomis_session=; Path=/; HttpOnly; SameSite=Lax; Secure; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
}

export function generateStudentId() {
  return `LMS-${Math.floor(100000 + Math.random() * 900000)}`;
}

// ---------------------------------------------------------------- handlers

export async function signup({ request, env }) {
  await assertRateLimit(env, `signup:${clientIp(request)}`, RATE_LIMITS.signup);
  const body = await readJson(request);
  const firstName = required(body.firstName, 'First name', 'firstName');
  const lastName = required(body.lastName, 'Last name', 'lastName');
  const email = normalizeEmail(required(body.email, 'Email', 'email'));
  const password = required(body.password, 'Password', 'password');
  const courseIds = normalizeCourseIds(body.courses || body.course);
  validatePasswordStrength(password);
  if (courseIds.length === 0) throw httpError('Choose at least one course.', 400, 'courses');

  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (existing) throw httpError('An account with this email already exists.', 409, 'email');
  // The super-admin address is auto-promoted on login, so it may only be claimed while no admin exists.
  if (isSuperAdminEmail(email) && await env.DB.prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").first()) {
    throw httpError('Registration is closed for this address.', 403, 'email');
  }

  const { salt, hash } = await createPasswordHash(password);
  await env.DB.prepare(`
    INSERT INTO users (id, first_name, last_name, email, phone, course, courses, student_id, role, status, password_hash, password_salt, fees_charged)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'student', 'pending', ?, ?, ?)
  `).bind(crypto.randomUUID(), firstName, lastName, email, String(body.phone || '').trim(), courseIds[0], JSON.stringify(courseIds),
    generateStudentId(), hash, salt, totalCourseFee(courseIds)).run();

  return json({ ok: true });
}

export async function login({ request, env }) {
  const body = await readJson(request);
  const email = normalizeEmail(required(body.email, 'Email', 'email'));
  const password = required(body.password, 'Password', 'password');
  await assertRateLimit(env, `login:${clientIp(request)}:${email}`, RATE_LIMITS.login);
  const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();

  if (!user || !(await verifyPassword(password, user))) throw httpError('Wrong email or password. Try again.', 401);
  if (user.status === 'pending' && !isSuperAdminEmail(email)) throw httpError('Your account is waiting for admin approval.', 403);
  if (user.status === 'suspended') throw httpError('Your account has been suspended. Contact the admin team.', 403);

  const now = new Date();
  if (!String(user.password_hash || '').startsWith('pbkdf2$')) {
    const { salt, hash } = await createPasswordHash(password);
    await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?')
      .bind(hash, salt, now.toISOString(), user.id).run();
  }
  if (isSuperAdminEmail(email) && (user.role !== 'admin' || user.status !== 'active')) {
    await env.DB.prepare("UPDATE users SET role = 'admin', status = 'active' WHERE id = ?").bind(user.id).run();
  }

  // Housekeeping rides along with logins instead of needing a cron job.
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now.toISOString()),
    env.DB.prepare('DELETE FROM rate_limits WHERE reset_at < ?').bind(now.getTime())
  ]);

  const sessionId = randomId();
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').bind(sessionId, user.id, expiresAt).run();
  const fresh = await env.DB.prepare(`${USER_SELECT} WHERE users.id = ?`).bind(user.id).first();
  return json({ user: serializeUser(fresh) }, 200, sessionCookie(sessionId, expiresAt, request));
}

export async function logout({ request, env }) {
  const sessionId = getCookie(request, 'loomis_session');
  if (sessionId) await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run();
  return json({ ok: true }, 200, expiredSessionCookie());
}

export async function me(ctx, user) {
  return json({ user: serializeUser(user) });
}

export async function forgotPassword({ request, env }) {
  await assertRateLimit(env, `forgot-password:${clientIp(request)}`, RATE_LIMITS.forgotPassword);
  const body = await readJson(request);
  const email = normalizeEmail(required(body.email, 'Email', 'email'));
  const user = await env.DB.prepare('SELECT id, email, role, status FROM users WHERE email = ?').bind(email).first();
  if (user) {
    await logAction(env, null, 'FORGOT_PASSWORD_REQUEST',
      `Password reset requested for ${user.email} (${user.role}, ${user.status}). Verify identity before resetting.`, user.id);
  }
  return json({ ok: true, message: 'If an account exists for this email, an admin has been notified to help reset the password.' });
}

export async function changePassword({ request, env }, user) {
  await assertRateLimit(env, `change-password:${clientIp(request)}:${user.id}`, RATE_LIMITS.passwordChange);
  const body = await readJson(request);
  const currentPassword = required(body.currentPassword, 'Current password', 'currentPassword');
  const newPassword = required(body.newPassword, 'New password', 'newPassword');
  validatePasswordStrength(newPassword, 'newPassword');
  if (!(await verifyPassword(currentPassword, user))) throw httpError('Current password is incorrect.', 403, 'currentPassword');
  if (currentPassword === newPassword) throw httpError('New password must be different from the current one.', 400, 'newPassword');

  await setPassword(env, user.id, newPassword);
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').bind(user.id, getCookie(request, 'loomis_session')).run();
  await logAction(env, user, 'CHANGE_PASSWORD', `Changed own password for ${user.email}`, user.id);
  return json({ ok: true });
}

export async function setPassword(env, userId, password) {
  const { salt, hash } = await createPasswordHash(password);
  await env.DB.prepare('UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?')
    .bind(hash, salt, new Date().toISOString(), userId).run();
}
