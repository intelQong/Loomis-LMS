// Display formatting used across the UI (pure functions, no DOM). Run: node scripts/test-format.mjs
import assert from 'node:assert/strict';
import { money, date, todayIn, greeting, weekdayIn, addMonths, splitPlan } from '../public/js/core/format.js';

assert.equal(money(7000), '৳7,000');
assert.equal(money(0), '৳0');
assert.equal(money(-500), '−৳500');
assert.equal(money(undefined), '৳0');
assert.equal(date('2026-10-07'), '07 Oct 2026', 'date-only strings are not shifted by timezone');
assert.equal(date('2026-10-07T19:30:00.000Z'), '08 Oct 2026', 'timestamps shown in center time');
assert.equal(date('2026-10-07 19:30:00'), '08 Oct 2026', 'SQLite CURRENT_TIMESTAMP is UTC');
assert.equal(date(''), '—');
assert.equal(date('garbage'), '—');
assert.equal(todayIn('Asia/Dhaka', new Date('2026-10-07T19:30:00Z')), '2026-10-08');
assert.equal(weekdayIn('Asia/Dhaka', new Date('2026-10-07T19:30:00Z')), 'Thu');
assert.equal(greeting(new Date('2026-10-07T03:00:00Z')), 'Good morning');
assert.equal(greeting(new Date('2026-10-07T09:00:00Z')), 'Good afternoon');
assert.equal(addMonths('2026-01-31', 1), '2026-02-28', 'clamps to month end');
assert.equal(addMonths('2026-11-15', 2), '2027-01-15');
assert.deepEqual(splitPlan(10000, 3, '2026-01-31').map(i => [i.dueDate, i.amount]),
  [['2026-01-31', 3333], ['2026-02-28', 3333], ['2026-03-31', 3334]], 'whole fee, remainder last, month-end kept');
console.log('format ok');
