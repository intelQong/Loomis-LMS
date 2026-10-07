// Fees: the payment ledger and installment plans.
import { json, httpError, readJson, required, isIsoDate, positiveInt, text, logAction } from './http.js';
import { loadStudentFor } from './students.js';

function serializeInstallment(row) {
  return { id: row.id, amount: row.amount || 0, dueDate: row.due_date, description: row.description || '', createdAt: row.created_at };
}

export async function listInstallments({ env }, user, params, url) {
  const requested = url.searchParams.get('userId');
  if (!requested && user.role !== 'student') {
    const { results } = user.role === 'faculty'
      ? await env.DB.prepare(`SELECT installments.* FROM installments JOIN users ON users.id = installments.user_id
          WHERE users.assigned_faculty_id = ? ORDER BY due_date ASC`).bind(user.id).all()
      : await env.DB.prepare('SELECT * FROM installments ORDER BY due_date ASC').all();
    return json({ installments: results.map(serializeInstallment) });
  }
  const student = await loadStudentFor(env, user, requested || user.id);
  const { results } = await env.DB.prepare('SELECT * FROM installments WHERE user_id = ? ORDER BY due_date ASC').bind(student.id).all();
  return json({ installments: results.map(serializeInstallment) });
}

// Replaces a student's whole plan atomically: the delete and inserts share one batch,
// so a bad row can no longer wipe the existing plan.
export async function saveInstallments({ request, env }, user) {
  const body = await readJson(request);
  const student = await loadStudentFor(env, user, required(body.userId, 'Student', 'userId'));
  const rows = Array.isArray(body.installments) ? body.installments : [];
  if (rows.length > 24) throw httpError('A plan can have at most 24 installments.', 400);
  const inserts = rows.map((inst, i) => {
    const dueDate = inst.dueDate || inst.due_date;
    if (!isIsoDate(dueDate)) throw httpError(`Installment ${i + 1}: invalid due date.`, 400);
    return env.DB.prepare('INSERT INTO installments (id, user_id, amount, due_date, description) VALUES (?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), student.id, positiveInt(inst.amount, `Installment ${i + 1} amount`), dueDate, text(inst.description, 120));
  });
  await env.DB.batch([env.DB.prepare('DELETE FROM installments WHERE user_id = ?').bind(student.id), ...inserts]);
  await logAction(env, user, 'SAVE_PLAN', `Saved ${rows.length}-installment plan for ${student.email}`, student.id);
  return json({ ok: true });
}
