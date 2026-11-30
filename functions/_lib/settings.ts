// Site-wide switches.
import { json, readJson, auditStatement } from './http.js';
import type { ApiContext, UserRecord } from './model.js';

export async function getMaintenance({ env }: ApiContext): Promise<Response> {
  const row = await env.DB.prepare("SELECT value FROM site_settings WHERE key = 'maintenance_mode'").first();
  return json({ enabled: row?.value === '1' });
}

export async function setMaintenance({ request, env }: ApiContext, user: UserRecord): Promise<Response> {
  const enabled = (await readJson(request)).enabled ? '1' : '0';
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO site_settings (key, value, updated_at) VALUES ('maintenance_mode', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(enabled, new Date().toISOString()),
    auditStatement(env, user, 'MAINTENANCE', `Maintenance mode ${enabled === '1' ? 'on' : 'off'}`)
  ]);
  return json({ ok: true, enabled: enabled === '1' });
}
