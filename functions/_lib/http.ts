// Request/response helpers shared by every API module.
import type { ApiErrorResponse, AppEnv, JsonBody, UserRecord } from './model.js';

export function json(data: unknown, status = 200, cookie: string | null = null): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
  });
  if (cookie) headers.set('Set-Cookie', cookie);
  return new Response(data === null ? null : JSON.stringify(data), { status, headers });
}

export function error(message: string, status = 500, field?: string): Response {
  const body: ApiErrorResponse = field ? { error: message, field } : { error: message };
  return json(body, status);
}

// `field` names the form input the error belongs to, so the UI can show it inline.
export class HttpError extends Error {
  constructor(message: string, readonly status: number, readonly field?: string) {
    super(message);
    this.name = 'HttpError';
  }
}

export function httpError(message: string, status: number, field?: string): HttpError {
  return new HttpError(message, status, field);
}

export async function readJson(request: Request): Promise<JsonBody> {
  try {
    const body: unknown = await request.json();
    return body && typeof body === 'object' ? Object.fromEntries(Object.entries(body)) : {};
  } catch {
    return {};
  }
}

export function required(value: unknown, label: string, field?: string): string {
  if (value === undefined || value === null || String(value).trim() === '') {
    throw httpError(`${label} is required.`, 400, field);
  }
  return String(value).trim();
}

export function oneOf<const T extends readonly string[]>(value: unknown, allowed: T, label: string, field?: string): T[number] {
  const v = String(value ?? '').trim();
  const match = allowed.find(option => option === v);
  if (match === undefined) throw httpError(`Invalid ${label}.`, 400, field);
  return match;
}

// Whole taka, strictly positive.
export function positiveInt(value: unknown, label: string, field?: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw httpError(`${label} must be a whole number above 0.`, 400, field);
  return n;
}

export function text(value: unknown, max = 500): string {
  return String(value ?? '').trim().slice(0, max);
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime())
    && date.getUTCFullYear() === year
    && date.getUTCMonth() + 1 === month
    && date.getUTCDate() === day;
}

export function getCookie(request: Request, name: string): string {
  const cookie = request.headers.get('Cookie') || '';
  return cookie.split(';').map(part => part.trim()).find(part => part.startsWith(`${name}=`))?.split('=')[1] || '';
}

export function enforceSameOrigin(request: Request, method: string): void {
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

export function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP')
    || (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim()
    || 'unknown';
}

export function randomId(): string {
  return (crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '')).slice(0, 32);
}

export function auditStatement(
  env: AppEnv,
  actor: UserRecord | null,
  action: string,
  details: string,
  targetId: string | null = null,
  condition?: { sql: string; values: unknown[] }
): D1PreparedStatement {
  const sql = condition
    ? 'INSERT INTO audit_logs (id, user_id, admin_email, action, details, target_id) SELECT ?, ?, ?, ?, ?, ? WHERE ' + condition.sql
    : 'INSERT INTO audit_logs (id, user_id, admin_email, action, details, target_id) VALUES (?, ?, ?, ?, ?, ?)';
  return env.DB.prepare(sql)
    .bind(crypto.randomUUID(), actor ? actor.id : 'system', actor ? actor.email : 'System', action, details, targetId,
      ...(condition?.values ?? []));
}
