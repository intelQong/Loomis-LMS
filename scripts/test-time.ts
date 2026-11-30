// "Today" is the center's date, not UTC's. Run: tsx scripts/test-time.ts
import assert from 'node:assert/strict';
import { centerToday, centerWeekday, daysAgo, classDayTokens } from '../functions/_lib/time.js';
import { isIsoDate } from '../functions/_lib/http.js';

assert.equal(centerToday('Asia/Dhaka', new Date('2026-10-07T19:30:00Z')), '2026-10-08', 'after 18:00 UTC Dhaka is on the next day');
assert.equal(centerToday('Asia/Dhaka', new Date('2026-10-07T17:59:00Z')), '2026-10-07');
assert.equal(centerToday(undefined, new Date('2026-10-07T19:30:00Z')), '2026-10-08', 'defaults to Asia/Dhaka');
assert.equal(centerWeekday('Asia/Dhaka', new Date('2026-10-07T19:30:00Z')), 'Thu');
assert.equal(daysAgo('2026-10-08', 14), '2026-09-24');
assert.equal(daysAgo('2026-03-01', 1), '2026-02-28');
assert.deepEqual(classDayTokens('Sat, Mon, Wed'), ['Sat', 'Mon', 'Wed']);
assert.deepEqual(classDayTokens('sat/MON/wednesday'), ['Sat', 'Mon', 'Wed']);
assert.deepEqual(classDayTokens('3 days a week'), []);
assert.deepEqual(classDayTokens(''), []);
for (const date of ['2026-00-10', '2026-13-10', '2026-01-00', '2026-04-31', '2025-02-29']) {
  assert.equal(isIsoDate(date), false, `${date} is not a real calendar date`);
}
for (const date of ['2024-02-29', '2026-01-01', '2026-12-31', '0001-01-01', '9999-12-31']) {
  assert.equal(isIsoDate(date), true, `${date} is a real calendar date`);
}
console.log('time ok');
