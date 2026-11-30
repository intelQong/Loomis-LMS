// One SELECT shape for users, with ledger totals, and one JSON shape for the browser.
import { normalizeCourseIds } from './catalog.js';
import { isSuperAdminEmail } from './auth.js';
import { isUserRecord, type AppEnv, type SerializedUser, type UserRecord } from './model.js';

// credited = everything that reduces the balance. paid / discount also include corrections
// that point at a payment/refund or a discount, so fixing a mistake fixes the totals.
const ROWS = `FROM payments p LEFT JOIN payments o ON o.id = p.corrects_id WHERE p.user_id = users.id`;
export const PAID_CASE = `CASE WHEN p.kind = 'payment' THEN p.amount WHEN p.kind = 'refund' THEN -p.amount
  WHEN p.kind = 'correction' AND o.kind IN ('payment', 'refund') THEN p.amount ELSE 0 END`;
export const USER_SELECT = `
  SELECT users.*,
    COALESCE((SELECT SUM(${PAID_CASE}) ${ROWS}), 0) AS ledger_paid,
    COALESCE((SELECT SUM(CASE WHEN p.kind = 'discount' OR (p.kind = 'correction' AND o.kind = 'discount') THEN p.amount ELSE 0 END) ${ROWS}), 0) AS ledger_discount,
    COALESCE((SELECT SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END) ${ROWS}), 0) AS ledger_credited
  FROM users`;

export function serializeUser(value: unknown): SerializedUser {
  if (!isUserRecord(value)) throw new TypeError('Invalid user record from database.');
  const row = value;
  const user: SerializedUser = {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone || '',
    courses: normalizeCourseIds(row.courses || row.course),
    studentId: row.student_id || '',
    assignedFacultyId: row.assigned_faculty_id || '',
    role: row.role,
    status: row.status,
    isSuperAdmin: isSuperAdminEmail(row.email),
    enrolledDate: row.enrolled_date || '',
    createdAt: row.created_at,
    classDays: row.class_days || '',
    classTime: row.class_time || ''
  };
  if (row.role === 'student' && row.ledger_credited !== undefined) {
    user.feesCharged = row.fees_charged || 0;
    user.paid = row.ledger_paid;
    user.discount = row.ledger_discount;
    user.balance = (row.fees_charged || 0) - row.ledger_credited;
  }
  return user;
}

export async function findUser(env: AppEnv, id: string): Promise<UserRecord | null> {
  const row: unknown = await env.DB.prepare(`${USER_SELECT} WHERE users.id = ?`).bind(id).first();
  return isUserRecord(row) ? row : null;
}
