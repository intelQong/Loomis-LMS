// 0014 must convert pre-ledger totals into ledger rows without changing anyone's balance.
// Run: tsx scripts/test-migration.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDb } from './lib/d1.js';

const { raw: db } = createDb({ upTo: 13 });
const student = (id: string, totalDue: number, totalPaid: number, discount: number) => db.prepare(`
  INSERT INTO users (id, first_name, last_name, email, role, status, password_hash, password_salt, total_due, total_paid, discount)
  VALUES (?, 'S', ?, ?, 'student', 'active', 'x', 'x', ?, ?, ?)`).run(id, id, `${id}@t.test`, totalDue, totalPaid, discount);

student('a', 3500, 3500, 0);     // paid half, payment row recorded
student('b', 2000, 4000, 1000);  // paid via "set total" only, plus a discount, no payment rows
student('c', 7000, 0, 0);        // nothing paid
student('e', 5000, 2000, 0);     // payment rows (3000) exceed the edited total (2000)
db.prepare("INSERT INTO payments (id, user_id, amount) VALUES ('p1', 'a', 3500)").run();
db.prepare(`INSERT INTO users (id, first_name, last_name, email, role, status, password_hash, password_salt, total_paid)
  VALUES ('f', 'F', 'F', 'f@t.test', 'faculty', 'active', 'x', 'x', 0)`).run();
db.prepare("INSERT INTO notifications (id, title, body, target_type, sent_by, sender_role, image_url) VALUES ('n1', 'Hi', 'Body', 'all', 'f', 'admin', 'https://x.test/i.png')").run();

db.prepare("INSERT INTO payments (id, user_id, amount) VALUES ('p2', 'e', 3000)").run();
db.exec(fs.readFileSync('migrations/0014_ledger.sql', 'utf8'));

const balance = (id: string) => db.prepare(`
  SELECT fees_charged - COALESCE((SELECT SUM(CASE kind WHEN 'refund' THEN -amount ELSE amount END) FROM payments WHERE user_id = users.id), 0) AS b
  FROM users WHERE id = ?`).get(id)?.b;
assert.equal(balance('a'), 3500);
assert.equal(balance('b'), 2000);
assert.equal(balance('c'), 7000);
assert.equal(balance('e'), 5000);

// Legacy totals become rows of the right kind, so "paid" and "discount" stay meaningful.
const rows = (id: string) => db.prepare("SELECT kind, amount FROM payments WHERE user_id = ? ORDER BY kind").all(id).map(r => `${r.kind}:${r.amount}`);
assert.deepEqual(rows('a'), ['payment:3500'], 'nothing added when payment rows already match');
assert.deepEqual(rows('b'), ['discount:1000', 'payment:4000']);
assert.deepEqual(rows('c'), []);
assert.deepEqual(rows('e'), ['payment:3000', 'refund:1000'], 'a reduced total becomes a refund');

assert.equal(db.prepare("SELECT kind FROM payments WHERE id = 'p1'").get()?.kind, 'payment', 'existing rows become payments');
assert.equal(db.prepare("SELECT fees_charged FROM users WHERE id = 'f'").get()?.fees_charged, 0, 'staff untouched');

const n1 = db.prepare("SELECT title, image_url, target_course_id FROM notifications WHERE id = 'n1'").get();
assert.deepEqual({ ...n1 }, { title: 'Hi', image_url: 'https://x.test/i.png', target_course_id: '' }, 'notifications survive the rebuild');
db.prepare("INSERT INTO notifications (id, title, body, target_type, target_course_id, sent_by, sender_role) VALUES ('n2', 't', 'b', 'course', 'ielts-regular', 'f', 'admin')").run();
assert.throws(() => db.prepare("INSERT INTO payments (id, user_id, amount, kind) VALUES ('x', 'c', 1, 'gift')").run(), /CHECK/);
console.log('migration ok');
