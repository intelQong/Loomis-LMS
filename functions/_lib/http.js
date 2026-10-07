// Request/response helpers shared by every API module.

export function json(data, status = 200, cookie = null) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
  };
  if (cookie) headers['Set-Cookie'] = cookie;
  return new Response(data === null ? null : JSON.stringify(data), { status, headers });
}

export function error(message, status = 500, field = undefined) {
  return json(field ? { error: message, field } : { error: message }, status);
}

// `field` names the form input the error belongs to, so the UI can show it inline.
export function httpError(message, status, field = undefined) {
  const err = new Error(message);
  err.status = status;
  if (field) err.field = field;
  return err;
}

export async function readJson(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

export function required(value, label, field = undefined) {
  if (value === undefined || value === null || String(value).trim() === '') {
    throw httpError(`${label} is required.`, 400, field);
  }
  return String(value).trim();
}

export function oneOf(value, allowed, label, field = undefined) {
  const v = String(value ?? '').trim();
  if (!allowed.includes(v)) throw httpError(`Invalid ${label}.`, 400, field);
  return v;
}

// Whole taka, strictly positive.
export function positiveInt(value, label, field = undefined) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw httpError(`${label} must be a whole number above 0.`, 400, field);
  return n;
}

export function text(value, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

export function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && !Number.isNaN(Date.parse(value));
}

export function getCookie(request, name) {
  const cookie = request.headers.get('Cookie') || '';
  return cookie.split(';').map(part => part.trim()).find(part => part.startsWith(`${name}=`))?.split('=')[1] || '';
}

export function enforceSameOrigin(request, method) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return;
  const secFetchSite = request.headers.get('Sec-Fetch-Site');
  if (secFetchSite && ['cross-site', 'none'].includes(secFetchSite)) {
    throw httpError('Cross-site request blocked.', 403);
  }
  const origin = request.headers.get('Origin');
  if (!origin) return;
  let sameOrigin = false;
  try {
    sameOrigin = new URL(origin).origin === new URL(request.url).origin;
  } catch { /* malformed Origin */ }
  if (!sameOrigin) throw httpError('Cross-site request blocked.', 403);
}

export function clientIp(request) {
  return request.headers.get('CF-Connecting-IP')
    || (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim()
    || 'unknown';
}

export function randomId() {
  return (crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '')).slice(0, 32);
}

export async function logAction(env, actor, action, details, targetId = null) {
  try {
    await env.DB.prepare('INSERT INTO audit_logs (id, user_id, admin_email, action, details, target_id) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), actor ? actor.id : 'system', actor ? actor.email : 'System', action, details, targetId)
      .run();
  } catch (e) {
    console.error('Audit logging failed:', e);
  }
}
