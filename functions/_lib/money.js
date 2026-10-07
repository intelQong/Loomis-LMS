// Fees: the payment ledger and installment plans.
import { json, httpError, readJson, required, oneOf, isIsoDate, positiveInt, text, logAction } from './http.js';
import { loadStudentFor } from './students.js';
import { USER_SELECT } from './users.js';
import { centerToday } from './time.js';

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
  const today = centerToday(env.CENTER_TZ);
  return json({ installments: allocateInstallments(results.map(serializeInstallment), student.ledger_credited, today) });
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

// ---------------------------------------------------------------- ledger

export const LEDGER_KINDS = ['payment', 'discount', 'refund', 'correction'];

// How much of the fee a set of ledger rows has covered. Refunds give money back.
export function ledgerCredit(rows) {
  return rows.reduce((sum, row) => sum + (row.kind === 'refund' ? -row.amount : row.amount), 0);
}

// Applies the credited total to installments in due-date order. An installment is
// 'paid' when fully covered, otherwise 'overdue' past its due date, else 'due'.
export function allocateInstallments(installments, credited, today) {
  let left = Math.max(0, credited);
  return [...installments]
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map(inst => {
      const covered = Math.min(left, inst.amount);
      left -= covered;
      const remaining = inst.amount - covered;
      const status = remaining === 0 ? 'paid' : inst.dueDate < today ? 'overdue' : 'due';
      return { ...inst, remaining, status };
    });
}

function serializeEntry(row) {
  return {
    id: row.id,
    kind: row.kind,
    amount: row.amount,
    method: row.method || '',
    note: row.note || row.description || '',
    date: row.date,
    recordedBy: row.recorded_by || '',
    recordedByName: row.recorder_first ? `${row.recorder_first} ${row.recorder_last}` : (row.recorded_by === 'system' ? 'System' : ''),
    correctsId: row.corrects_id || ''
  };
}

async function ledgerRows(env, studentId) {
  const { results } = await env.DB.prepare(`
    SELECT payments.*, u.first_name AS recorder_first, u.last_name AS recorder_last
    FROM payments LEFT JOIN users u ON u.id = payments.recorded_by
    WHERE payments.user_id = ? ORDER BY payments.date ASC, payments.rowid ASC`).bind(studentId).all();
  return results;
}

export async function getLedger({ env }, user, { id }) {
  const student = await loadStudentFor(env, user, id);
  let credited = 0;
  const entries = (await ledgerRows(env, student.id)).map(row => {
    credited += row.kind === 'refund' ? -row.amount : row.amount;
    return { ...serializeEntry(row), balanceAfter: (student.fees_charged || 0) - credited };
  });
  return json({ entries, feesCharged: student.fees_charged || 0, balance: (student.fees_charged || 0) - credited });
}

export async function addLedgerEntry({ request, env }, user, { id }) {
  const student = await loadStudentFor(env, user, id);
  const body = await readJson(request);
  const kind = oneOf(body.kind, LEDGER_KINDS, 'entry type', 'kind');
  const note = text(body.note);
  const balance = (student.fees_charged || 0) - student.ledger_credited;
  let amount;
  if (kind === 'correction') {
    amount = Number(body.amount);
    if (!Number.isInteger(amount) || amount === 0) throw httpError('Correction must be a whole number other than 0.', 400, 'amount');
    if (!note) throw httpError('Explain the correction in the note.', 400, 'note');
  } else {
    amount = positiveInt(body.amount, 'Amount', 'amount');
    if ((kind === 'payment' || kind === 'discount') && amount > balance) {
      throw httpError(`Amount exceeds balance due (৳${balance.toLocaleString('en-US')}).`, 400, 'amount');
    }
    if (kind === 'refund' && amount > student.ledger_paid) {
      throw httpError(`Refund exceeds amount paid (৳${student.ledger_paid.toLocaleString('en-US')}).`, 400, 'amount');
    }
  }
  const correctsId = kind === 'correction' ? text(body.correctsId, 64) : '';
  if (correctsId && !await env.DB.prepare('SELECT id FROM payments WHERE id = ? AND user_id = ?').bind(correctsId, student.id).first()) {
    throw httpError('The entry being corrected was not found.', 400, 'correctsId');
  }

  const entryId = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO payments (id, user_id, amount, description, status, kind, method, note, recorded_by, corrects_id, date)
    VALUES (?, ?, ?, ?, 'Received', ?, ?, ?, ?, ?, ?)`)
    .bind(entryId, student.id, amount, note || kind, kind, text(body.method, 30), note, user.id, correctsId, new Date().toISOString()).run();
  const newBalance = balance - (kind === 'refund' ? -amount : amount);
  await logAction(env, user, `LEDGER_${kind.toUpperCase()}`, `${kind} ৳${amount} for ${student.email}; balance ৳${balance} → ৳${newBalance}`, student.id);
  return json({ entry: { id: entryId, kind, amount }, balance: newBalance }, 201);
}

// Collected in a date range, plus who owes what right now (for the desk and Money page).
export async function summary({ env }, user, params, url) {
  const today = centerToday(env.CENTER_TZ);
  const from = isIsoDate(url.searchParams.get('from')) ? url.searchParams.get('from') : `${today.slice(0, 7)}-01`;
  const to = isIsoDate(url.searchParams.get('to')) ? url.searchParams.get('to') : today;
  const collected = await env.DB.prepare(`
    SELECT COALESCE(SUM(CASE kind WHEN 'payment' THEN amount WHEN 'refund' THEN -amount ELSE 0 END), 0) AS total
    FROM payments WHERE substr(date, 1, 10) BETWEEN ? AND ?`).bind(from, to).first();

  const { results: students } = await env.DB.prepare(`${USER_SELECT} WHERE role = 'student' AND status != 'suspended'`).all();
  const { results: plans } = await env.DB.prepare('SELECT id, user_id, amount, due_date FROM installments ORDER BY due_date').all();
  const byStudent = new Map();
  for (const p of plans) {
    if (!byStudent.has(p.user_id)) byStudent.set(p.user_id, []);
    byStudent.get(p.user_id).push({ id: p.id, amount: p.amount, dueDate: p.due_date });
  }
  const soon = new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10);
  let outstanding = 0;
  const owing = [];
  for (const s of students) {
    const balance = (s.fees_charged || 0) - s.ledger_credited;
    if (balance <= 0) continue;
    outstanding += balance;
    const next = allocateInstallments(byStudent.get(s.id) || [], s.ledger_credited, today).find(i => i.status !== 'paid');
    owing.push({
      studentId: s.id,
      name: `${s.first_name} ${s.last_name}`,
      studentCode: s.student_id || '',
      balance,
      nextDueDate: next?.dueDate || '',
      nextDueAmount: next?.remaining || 0,
      overdue: next?.status === 'overdue',
      dueSoon: Boolean(next && next.status === 'due' && next.dueDate <= soon)
    });
  }
  owing.sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.nextDueDate || '9').localeCompare(b.nextDueDate || '9') || b.balance - a.balance);
  return json({ from, to, collected: collected.total, outstanding, owing });
}
