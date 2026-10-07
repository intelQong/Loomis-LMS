// "Today" is the center's date, not UTC's. Run: node scripts/test-time.mjs
import assert from 'node:assert/strict';
import { centerToday, centerWeekday, daysAgo, classDayTokens } from '../functions/_lib/time.js';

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
console.log('time ok');
