// Calendar dates in the center's timezone. UTC dates are wrong here: Dhaka is UTC+6, so
// between midnight and 06:00 local time the UTC date is still yesterday.
export const DEFAULT_TZ = 'Asia/Dhaka';
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function centerToday(tz: string = DEFAULT_TZ, now = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz || DEFAULT_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function centerWeekday(tz: string = DEFAULT_TZ, now = new Date()): string {
  return WEEKDAYS[new Date(`${centerToday(tz, now)}T00:00:00Z`).getUTCDay()];
}

export function daysAgo(isoDate: string, n: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
}

// 'Sat, Mon, Wed' / 'sat/mon/wednesday' → ['Sat', 'Mon', 'Wed']. Free text such as
// '3 days a week' yields [] — those students appear in the full roster, not a "today" class.
export function classDayTokens(text: unknown): string[] {
  const found = String(text || '').toLowerCase().match(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*/g) || [];
  return [...new Set(found.map(t => t[0].toUpperCase() + t.slice(1, 3)))];
}
