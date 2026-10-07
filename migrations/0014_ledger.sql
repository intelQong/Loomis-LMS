-- Payments become an append-only ledger; balances are derived from it.
--   balance = users.fees_charged - SUM(payment + discount + correction - refund)
-- users.total_paid / users.discount / users.total_due are no longer written after this.

ALTER TABLE payments ADD COLUMN kind TEXT NOT NULL DEFAULT 'payment'
  CHECK (kind IN ('payment', 'discount', 'refund', 'correction'));
ALTER TABLE payments ADD COLUMN method TEXT DEFAULT '';
ALTER TABLE payments ADD COLUMN note TEXT DEFAULT '';
ALTER TABLE payments ADD COLUMN recorded_by TEXT DEFAULT '';
ALTER TABLE payments ADD COLUMN corrects_id TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_payments_user_kind ON payments(user_id, kind);

-- Pre-ledger, total_due held the *remaining* balance (fee - paid - discount).
ALTER TABLE users ADD COLUMN fees_charged INTEGER NOT NULL DEFAULT 0;
UPDATE users
SET fees_charged = COALESCE(total_due, 0) + COALESCE(total_paid, 0) + COALESCE(discount, 0)
WHERE role = 'student';

-- One opening-balance correction per student whose totals were set without payment rows,
-- so every balance is unchanged by this migration.
INSERT INTO payments (id, user_id, amount, description, status, kind, note, recorded_by, date)
SELECT lower(hex(randomblob(16))), u.id, gap, 'Opening balance', 'Received', 'correction',
       'Migrated from pre-ledger totals', 'system', CURRENT_TIMESTAMP
FROM (
  SELECT id,
         COALESCE(total_paid, 0) + COALESCE(discount, 0)
           - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.user_id = users.id), 0) AS gap
  FROM users
  WHERE role = 'student'
) u
WHERE u.gap <> 0;

-- Notifications gain a 'course' audience. SQLite cannot alter a CHECK constraint,
-- so the table is rebuilt (nothing references it by foreign key).
CREATE TABLE notifications_v2 (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('all', 'individual', 'assigned', 'course')),
  target_user_id TEXT DEFAULT '',
  target_faculty_id TEXT DEFAULT '',
  target_course_id TEXT DEFAULT '',
  sent_by TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  image_url TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(sent_by) REFERENCES users(id) ON DELETE CASCADE
);
INSERT INTO notifications_v2 (id, title, body, target_type, target_user_id, target_faculty_id, sent_by, sender_role, image_url, created_at)
SELECT id, title, body, target_type, target_user_id, target_faculty_id, sent_by, sender_role, image_url, created_at FROM notifications;
DROP TABLE notifications;
ALTER TABLE notifications_v2 RENAME TO notifications;
CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_target_user ON notifications(target_type, target_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_target_faculty ON notifications(target_type, target_faculty_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_target_course ON notifications(target_type, target_course_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_sent_by ON notifications(sent_by, created_at DESC);

-- Previously created at runtime by the API.
CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
