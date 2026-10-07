// One SELECT shape for users, with ledger totals, and one JSON shape for the browser.
import { normalizeCourseIds } from './catalog.js';
import { isSuperAdminEmail } from './auth.js';

// paid = payments - refunds; credited additionally includes discounts and corrections.
export const USER_SELECT = `
  SELECT users.*,
    COALESCE((SELECT SUM(CASE kind WHEN 'payment' THEN amount WHEN 'refund' THEN -amount ELSE 0 END) FROM payments WHERE payments.user_id = users.id), 0) AS ledger_paid,
    COALESCE((SELECT SUM(CASE kind WHEN 'discount' THEN amount ELSE 0 END) FROM payments WHERE payments.user_id = users.id), 0) AS ledger_discount,
    COALESCE((SELECT SUM(CASE kind WHEN 'refund' THEN -amount ELSE amount END) FROM payments WHERE payments.user_id = users.id), 0) AS ledger_credited
  FROM users`;

export function serializeUser(row) {
  const user = {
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

export async function findUser(env, id) {
  return env.DB.prepare(`${USER_SELECT} WHERE users.id = ?`).bind(id).first();
}
