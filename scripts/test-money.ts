// Ledger arithmetic, installment status, and the ledger API rules. Run: tsx scripts/test-money.ts
import assert from 'node:assert/strict';
import { ledgerCredit, allocateInstallments } from '../functions/_lib/money.js';
import { setup } from './lib/fixtures.js';

assert.equal(ledgerCredit([
  { kind: 'payment', amount: 3000 }, { kind: 'discount', amount: 500 },
  { kind: 'refund', amount: 1000 }, { kind: 'correction', amount: -200 }
]), 2300);

const plan = [
  { id: 'a', amount: 3000, dueDate: '2026-09-01', description: '' },
  { id: 'b', amount: 3000, dueDate: '2026-10-01', description: '' },
  { id: 'c', amount: 1000, dueDate: '2026-11-01', description: '' }
];
assert.deepEqual(allocateInstallments(plan, 3500, '2026-10-07').map(i => i.status), ['paid', 'overdue', 'due']);
assert.deepEqual(allocateInstallments(plan, 7000, '2026-10-07').map(i => i.status), ['paid', 'paid', 'paid']);
assert.deepEqual(allocateInstallments(plan, 0, '2026-08-01').map(i => i.status), ['due', 'due', 'due']);
assert.deepEqual(allocateInstallments([], 0, '2026-10-07'), []);
assert.equal(allocateInstallments(plan, 3500, '2026-10-07')[1].remaining, 2500, 'partially paid installment reports what is left');

// API
const { as, raw } = await setup();
const admin = await as('boss@t.test', 'admin');
const faculty = await as('fac@t.test', 'faculty');
const student = await as('stu@t.test');
const sid = student.user.id;
const ledger = (body: Record<string, unknown>) => admin.call('POST', `/api/students/${sid}/ledger`, body);
const balance = async () => (await admin.call('GET', `/api/students/${sid}`)).body.student.balance;

assert.equal(await balance(), 7000, 'starts at the course fee');
let r = await ledger({ kind: 'payment', amount: 3000, method: 'cash', note: 'first' });
assert.equal(r.status, 201, JSON.stringify(r.body));
assert.equal(r.body.balance, 4000);
assert.equal((await ledger({ kind: 'discount', amount: 500 })).body.balance, 3500);
r = await ledger({ kind: 'payment', amount: 9999 });
assert.equal(r.status, 400, 'overpayment refused');
assert.match(r.body.error, /exceeds/);
assert.equal((await ledger({ kind: 'refund', amount: 5000 })).status, 400, 'refund above paid refused');
assert.equal((await ledger({ kind: 'refund', amount: 1000 })).body.balance, 4500);
assert.equal((await ledger({ kind: 'correction', amount: 200 })).status, 400, 'correction needs a note');
assert.equal((await ledger({ kind: 'correction', amount: -200, note: 'typo in fee' })).body.balance, 4700);
assert.equal((await ledger({ kind: 'payment', amount: 0 })).status, 400);
assert.equal((await ledger({ kind: 'payment', amount: 10.5 })).status, 400);
assert.equal((await ledger({ kind: 'gift', amount: 10 })).status, 400);

const rows = (await admin.call('GET', `/api/students/${sid}/ledger`)).body.entries;
assert.equal(rows.length, 4);
assert.deepEqual(rows.map((entry: { balanceAfter: number }) => entry.balanceAfter), [4000, 3500, 4500, 4700], 'running balance, oldest first');
assert.equal(rows[0].recordedByName, 'boss T');

const me = (await student.call('GET', `/api/students/${sid}/ledger`));
assert.equal(me.status, 200, 'students can read their own ledger');
assert.equal((await faculty.call('GET', `/api/students/${sid}/ledger`)).status, 403, 'faculty cannot read an unassigned student');
assert.equal((await faculty.call('POST', `/api/students/${sid}/ledger`, { kind: 'payment', amount: 1 })).status, 403);
assert.equal((await student.call('GET', `/api/students/${admin.user.id}/ledger`)).status, 404);

// Installments carry a derived status.
r = await admin.call('POST', '/api/installments', { userId: sid, installments: [{ amount: 2000, dueDate: '2020-01-01' }, { amount: 5000, dueDate: '2099-01-01' }] });
assert.equal(r.status, 200);
const inst = (await student.call('GET', '/api/installments')).body.installments;
assert.deepEqual(inst.map((installment: { status: string }) => installment.status), ['paid', 'due']);

// Money summary
const s = (await admin.call('GET', '/api/money/summary?from=2000-01-01&to=2099-12-31')).body;
assert.equal(s.collected, 2000, 'payments minus refunds in range');
assert.equal(s.outstanding, 4700, 'sum of positive balances across students only');
assert.equal((await faculty.call('GET', '/api/money/summary')).status, 403);
// A correction that points at a payment adjusts "paid" and "collected"; one that points at a
// discount adjusts the discount; an unlinked correction is a fee adjustment only.
const fix = await as('fix@t.test');
const fixLedger = (body: Record<string, unknown>) => admin.call('POST', `/api/students/${fix.user.id}/ledger`, body);
const wrong = (await fixLedger({ kind: 'payment', amount: 5000 })).body.entry.id;
await fixLedger({ kind: 'correction', amount: -2000, note: 'typed 5000, received 3000', correctsId: wrong });
const disc = (await fixLedger({ kind: 'discount', amount: 1000 })).body.entry.id;
await fixLedger({ kind: 'correction', amount: -400, note: 'discount was 600', correctsId: disc });
await fixLedger({ kind: 'correction', amount: 100, note: 'fee waived' });
const fixed = (await admin.call('GET', `/api/students/${fix.user.id}`)).body.student;
assert.equal(fixed.paid, 3000, 'payment correction adjusts paid');
assert.equal(fixed.discount, 600, 'discount correction adjusts discount');
assert.equal(fixed.balance, 7000 - 3000 - 600 - 100);
assert.equal((await fixLedger({ kind: 'refund', amount: 3500 })).status, 400, 'refund cap uses corrected paid');
const after = (await admin.call('GET', '/api/money/summary?from=2000-01-01&to=2099-12-31')).body;
assert.equal(after.collected, 2000 + 3000, 'collected counts the corrected payment');

const paymentRace = await as('payment-race@t.test');
const paymentAttempts = await Promise.all(Array.from({ length: 4 }, () =>
  admin.call('POST', `/api/students/${paymentRace.user.id}/ledger`, { kind: 'payment', amount: 2000 })
));
const paymentStatuses = paymentAttempts.map(response => response.status).sort();
assert.deepEqual(paymentStatuses, [201, 201, 201, 400], 'concurrent payments cannot exceed the balance cap');
assert.equal(paymentAttempts.find(response => response.status === 400)?.body.field, 'amount',
  'a payment rejected by the concurrent cap identifies the amount field');
assert.equal((await admin.call('GET', `/api/students/${paymentRace.user.id}`)).body.student.balance, 1000,
  'concurrent payments leave the correct balance');
assert.equal(Number(raw.prepare("SELECT COUNT(*) AS count FROM payments WHERE user_id = ? AND kind = 'payment'")
  .get(paymentRace.user.id)?.count), 3, 'rejected concurrent payments do not create ledger rows');
assert.equal(Number(raw.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE target_id = ? AND action = 'LEDGER_PAYMENT'")
  .get(paymentRace.user.id)?.count), 3, 'rejected concurrent payments do not create audit rows');

const refundRace = await as('refund-race@t.test');
const payment = await admin.call('POST', `/api/students/${refundRace.user.id}/ledger`, { kind: 'payment', amount: 5000 });
assert.equal(payment.status, 201);
await admin.call('POST', `/api/students/${refundRace.user.id}/ledger`, {
  kind: 'correction', amount: -1000, note: 'corrected payment', correctsId: payment.body.entry.id
});
const refundAttempts = await Promise.all(Array.from({ length: 4 }, () =>
  admin.call('POST', `/api/students/${refundRace.user.id}/ledger`, { kind: 'refund', amount: 2500 })
));
const refundStatuses = refundAttempts.map(response => response.status).sort();
assert.deepEqual(refundStatuses, [201, 400, 400, 400], 'concurrent refunds cannot exceed corrected paid total');
assert.equal(refundAttempts.find(response => response.status === 400)?.body.field, 'amount',
  'a refund rejected by the concurrent cap identifies the amount field');
assert.equal((await admin.call('GET', `/api/students/${refundRace.user.id}`)).body.student.balance, 5500,
  'refunds use the correction-aware paid cap and leave the correct balance');
assert.equal(Number(raw.prepare("SELECT COUNT(*) AS count FROM payments WHERE user_id = ? AND kind = 'refund'")
  .get(refundRace.user.id)?.count), 1, 'rejected concurrent refunds do not create ledger rows');
assert.equal(Number(raw.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE target_id = ? AND action = 'LEDGER_REFUND'")
  .get(refundRace.user.id)?.count), 1, 'rejected concurrent refunds do not create audit rows');

console.log('money ok');
