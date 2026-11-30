// Display formatting. Pure functions (no DOM), so they run in tests too.
export const CENTER_TZ = 'Asia/Dhaka';
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function money(n: number | string | null | undefined): string {
  const v = Math.round(Number(n) || 0);
  return `${v < 0 ? '−' : ''}৳${Math.abs(v).toLocaleString('en-US')}`;
}

// Date-only values ('2026-10-07') are calendar dates and must not shift with timezone;
// timestamps (ISO, or SQLite's UTC 'YYYY-MM-DD HH:MM:SS') are shown in center time.
function parse(value: string): { d: Date; tz: string } {
  const v = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return { d: new Date(`${v}T00:00:00Z`), tz: 'UTC' };
  const d = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(v) ? `${v.replace(' ', 'T')}Z` : v);
  return { d, tz: CENTER_TZ };
}

export function date(value: string | null | undefined): string {
  if (!value) return '—';
  const { d, tz } = parse(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: 'short', year: 'numeric' }).format(d);
}

export function dateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const { d, tz } = parse(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(d);
}

export function todayIn(tz: string = CENTER_TZ, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function weekdayIn(tz: string = CENTER_TZ, now: Date = new Date()): string {
  return WEEKDAYS[new Date(`${todayIn(tz, now)}T00:00:00Z`).getUTCDay()];
}

export function greeting(now: Date = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: CENTER_TZ, hour: 'numeric', hour12: false }).format(now));
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 21) return 'Good evening';
  return 'Hello';
}

export function fullName(person: { firstName?: string | null; lastName?: string | null } | null | undefined): string {
  return `${person?.firstName || ''} ${person?.lastName || ''}`.trim() || '—';
}

// 'YYYY-MM-DD' plus n months, clamped to the month's last day (Jan 31 + 1 → Feb 28).
// Shared with the API (functions/_lib/students.js).
export function addMonths(isoDate: string, n: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

// Monthly plan covering `total` (the whole course fee — installment status is worked out
// against everything credited, so plans must cover the full fee). Remainder goes last.
export function splitPlan(total: number, count: number, firstDue: string): Array<{ dueDate: string; amount: number }> {
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, i) => ({
    dueDate: addMonths(firstDue, i),
    amount: i === count - 1 ? total - base * (count - 1) : base
  }));
}
