// 0014 must convert pre-ledger totals into ledger rows without changing anyone's balance.
// Run: node scripts/test-migration.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createDb } from './lib/d1.mjs';

const { raw: db } = createDb({ upTo: 13 });
const student = (id, totalDue, totalPaid, discount) => db.prepare(`
  INSERT INTO users (id, first_name, last_name, email, role, status, password_hash, password_salt, total_due, total_paid, discount)
  VALUES (?, 'S', ?, ?, 'student', 'active', 'x', 'x', ?, ?, ?)`).run(id, id, `${id}@t.test`, totalDue, totalPaid, discount);

student('a', 3500, 3500, 0);     // paid half, payment row recorded
student('b', 2000, 4000, 1000);  // paid via "set total" only, plus a discount, no payment rows
student('c', 7000, 0, 0);        // nothing paid
db.prepare("INSERT INTO payments (id, user_id, amount) VALUES ('p1', 'a', 3500)").run();
db.prepare(`INSERT INTO users (id, first_name, last_name, email, role, status, password_hash, password_salt, total_paid)
  VALUES ('f', 'F', 'F', 'f@t.test', 'faculty', 'active', 'x', 'x', 0)`).run();
db.prepare("INSERT INTO notifications (id, title, body, target_type, sent_by, sender_role, image_url) VALUES ('n1', 'Hi', 'Body', 'all', 'f', 'admin', 'https://x.test/i.png')").run();

db.exec(fs.readFileSync('migrations/0014_ledger.sql', 'utf8'));

const balance = id => db.prepare(`
  SELECT fees_charged - COALESCE((SELECT SUM(CASE kind WHEN 'refund' THEN -amount ELSE amount END) FROM payments WHERE user_id = users.id), 0) AS b
  FROM users WHERE id = ?`).get(id).b;
assert.equal(balance('a'), 3500);
assert.equal(balance('b'), 2000);
assert.equal(balance('c'), 7000);

const corrections = id => db.prepare("SELECT amount FROM payments WHERE user_id = ? AND kind = 'correction'").all(id).map(r => r.amount);
assert.deepEqual(corrections('a'), [], 'no correction when payment rows already match');
assert.deepEqual(corrections('b'), [5000]);
assert.deepEqual(corrections('c'), []);
assert.equal(db.prepare("SELECT kind FROM payments WHERE id = 'p1'").get().kind, 'payment', 'existing rows become payments');
assert.equal(db.prepare("SELECT fees_charged FROM users WHERE id = 'f'").get().fees_charged, 0, 'staff untouched');

const n1 = db.prepare("SELECT title, image_url, target_course_id FROM notifications WHERE id = 'n1'").get();
assert.deepEqual({ ...n1 }, { title: 'Hi', image_url: 'https://x.test/i.png', target_course_id: '' }, 'notifications survive the rebuild');
db.prepare("INSERT INTO notifications (id, title, body, target_type, target_course_id, sent_by, sender_role) VALUES ('n2', 't', 'b', 'course', 'ielts-regular', 'f', 'admin')").run();
assert.throws(() => db.prepare("INSERT INTO payments (id, user_id, amount, kind) VALUES ('x', 'c', 1, 'gift')").run(), /CHECK/);
console.log('migration ok');
