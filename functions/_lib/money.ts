// Fees: the payment ledger and installment plans.
import { json, httpError, readJson, required, oneOf, isIsoDate, positiveInt, text, auditStatement } from './http.js';
import { loadStudentFor } from './students.js';
import { USER_SELECT, PAID_CASE, findUser } from './users.js';
import { centerToday } from './time.js';
import {
  isJsonObject,
  isUserRecord,
  type ApiContext,
  type AppEnv,
  type JsonBody,
  type LedgerEntry,
  type LedgerEntryCreatedResponse,
  type LedgerEntryPayload,
  type InstallmentStatus,
  type PaymentKind,
  type RouteParams,
  type UserRecord
} from './model.js';

type Installment = { id: string; amount: number; dueDate: string; description: string; createdAt?: string };
type InstallmentRow = JsonBody & { id: string; amount: number; due_date: string };
type LedgerRow = JsonBody & { id: string; kind: PaymentKind; amount: number; date: string };
type PlanRow = { id: string; user_id: string; amount: number; due_date: string };

function isInstallmentRow(value: unknown): value is InstallmentRow {
  return isJsonObject(value) && typeof value.id === 'string' && typeof value.amount === 'number'
    && typeof value.due_date === 'string';
}

function isLedgerRow(value: unknown): value is LedgerRow {
  return isJsonObject(value) && typeof value.id === 'string' && typeof value.amount === 'number'
    && isPaymentKind(value.kind) && typeof value.date === 'string';
}

function isPlanRow(value: unknown): value is PlanRow {
  return isJsonObject(value) && typeof value.id === 'string' && typeof value.user_id === 'string'
    && typeof value.amount === 'number' && typeof value.due_date === 'string';
}

function serializeInstallment(value: unknown): Installment {
  if (!isInstallmentRow(value)) {
    throw new TypeError('Invalid installment record from database.');
  }
  const row = value;
  return {
    id: row.id,
    amount: Number(row.amount) || 0,
    dueDate: row.due_date,
    description: typeof row.description === 'string' ? row.description : '',
    createdAt: typeof row.created_at === 'string' ? row.created_at : undefined
  };
}

export async function listInstallments({ env }: ApiContext, user: UserRecord, params: Record<string, string>, url: URL): Promise<Response> {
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
  return json({ installments: allocateInstallments(results.map(serializeInstallment), student.ledger_credited ?? 0, today) });
}

// Replaces a student's whole plan atomically: the delete and inserts share one batch,
// so a bad row can no longer wipe the existing plan.
export async function saveInstallments({ request, env }: ApiContext, user: UserRecord): Promise<Response> {
  const body = await readJson(request);
  const student = await loadStudentFor(env, user, required(body.userId, 'Student', 'userId'));
  const rows = Array.isArray(body.installments) ? body.installments : [];
  if (rows.length > 24) throw httpError('A plan can have at most 24 installments.', 400);
  const inserts = rows.map((value: unknown, i: number) => {
    const inst = isJsonObject(value) ? value : {};
    const dueDate = inst.dueDate || inst.due_date;
    if (!isIsoDate(dueDate)) throw httpError(`Installment ${i + 1}: invalid due date.`, 400);
    return env.DB.prepare('INSERT INTO installments (id, user_id, amount, due_date, description) VALUES (?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), student.id, positiveInt(inst.amount, `Installment ${i + 1} amount`), dueDate, text(inst.description, 120));
  });
  await env.DB.batch([
    env.DB.prepare('DELETE FROM installments WHERE user_id = ?').bind(student.id),
    ...inserts,
    auditStatement(env, user, 'SAVE_PLAN', `Saved ${rows.length}-installment plan for ${student.email}`, student.id)
  ]);
  return json({ ok: true });
}

// ---------------------------------------------------------------- ledger

export const LEDGER_KINDS = ['payment', 'discount', 'refund', 'correction'] as const;

function isPaymentKind(value: unknown): value is PaymentKind {
  return LEDGER_KINDS.some(kind => kind === value);
}

// How much of the fee a set of ledger rows has covered. Refunds give money back.
export function ledgerCredit(rows: Array<Pick<LedgerEntry, 'kind' | 'amount'>>): number {
  return rows.reduce((sum, row) => sum + (row.kind === 'refund' ? -row.amount : row.amount), 0);
}

// Applies the credited total to installments in due-date order. An installment is
// 'paid' when fully covered, otherwise 'overdue' past its due date, else 'due'.
export function allocateInstallments(installments: Installment[], credited: number, today: string): Array<Installment & { remaining: number; status: InstallmentStatus }> {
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

function serializeEntry(value: unknown): LedgerEntry {
  if (!isLedgerRow(value)) {
    throw new TypeError('Invalid ledger record from database.');
  }
  const row = value;
  return {
    id: row.id,
    kind: row.kind,
    amount: row.amount,
    method: typeof row.method === 'string' ? row.method : '',
    note: typeof row.note === 'string' ? row.note : (typeof row.description === 'string' ? row.description : ''),
    date: row.date,
    recordedBy: typeof row.recorded_by === 'string' ? row.recorded_by : '',
    recordedByName: typeof row.recorder_first === 'string' ? `${row.recorder_first} ${row.recorder_last || ''}`.trim() : (row.recorded_by === 'system' ? 'System' : ''),
    correctsId: typeof row.corrects_id === 'string' ? row.corrects_id : ''
  };
}

async function ledgerRows(env: AppEnv, studentId: string): Promise<unknown[]> {
  const { results } = await env.DB.prepare(`
    SELECT payments.*, u.first_name AS recorder_first, u.last_name AS recorder_last
    FROM payments LEFT JOIN users u ON u.id = payments.recorded_by
    WHERE payments.user_id = ? ORDER BY payments.date ASC, payments.rowid ASC`).bind(studentId).all();
  return results;
}

export async function getLedger({ env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  const student = await loadStudentFor(env, user, id);
  let credited = 0;
  const entries = (await ledgerRows(env, student.id)).map(row => {
    const entry = serializeEntry(row);
    credited += entry.kind === 'refund' ? -entry.amount : entry.amount;
    return { ...entry, balanceAfter: (student.fees_charged || 0) - credited };
  });
  return json({ entries, feesCharged: student.fees_charged || 0, balance: (student.fees_charged || 0) - credited });
}

export async function addLedgerEntry({ request, env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  const student = await loadStudentFor(env, user, id);
  const body = await readJson(request);
  const kind = oneOf(body.kind, LEDGER_KINDS, 'entry type', 'kind');
  const note = text(body.note);
  const balance = (student.fees_charged || 0) - (student.ledger_credited ?? 0);
  let amount: number;
  if (kind === 'correction') {
    amount = Number(body.amount);
    if (!Number.isInteger(amount) || amount === 0) throw httpError('Correction must be a whole number other than 0.', 400, 'amount');
    if (!note) throw httpError('Explain the correction in the note.', 400, 'note');
  } else {
    amount = positiveInt(body.amount, 'Amount', 'amount');
    if ((kind === 'payment' || kind === 'discount') && amount > balance) {
      throw httpError(`Amount exceeds balance due (৳${balance.toLocaleString('en-US')}).`, 400, 'amount');
    }
    const paid = student.ledger_paid ?? 0;
    if (kind === 'refund' && amount > paid) {
      throw httpError(`Refund exceeds amount paid (৳${paid.toLocaleString('en-US')}).`, 400, 'amount');
    }
  }
  const correctsId = kind === 'correction' ? text(body.correctsId, 64) : '';
  if (correctsId && !await env.DB.prepare('SELECT id FROM payments WHERE id = ? AND user_id = ?').bind(correctsId, student.id).first()) {
    throw httpError('The entry being corrected was not found.', 400, 'correctsId');
  }

  const payload: LedgerEntryPayload = {
    kind,
    amount,
    note,
    method: text(body.method, 30),
    correctsId
  };
  const entryId = crypto.randomUUID();
  const newBalance = balance - (payload.kind === 'refund' ? -payload.amount : payload.amount);
  const insertValues = [
    entryId, student.id, payload.amount, note || payload.kind, payload.kind, payload.method,
    payload.note, user.id, payload.correctsId, new Date().toISOString()
  ];
  const insertSql = `INSERT INTO payments (id, user_id, amount, description, status, kind, method, note, recorded_by, corrects_id, date)`;
  const insertStatement = payload.kind === 'payment' || payload.kind === 'discount'
    ? env.DB.prepare(`${insertSql}
      SELECT ?, ?, ?, ?, 'Received', ?, ?, ?, ?, ?, ?
      WHERE EXISTS (
        SELECT 1 FROM users
        WHERE users.id = ?
          AND ? <= COALESCE(users.fees_charged, 0) - COALESCE((
            SELECT SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END)
            FROM payments p LEFT JOIN payments o ON o.id = p.corrects_id
            WHERE p.user_id = users.id
          ), 0)
      )`).bind(...insertValues, student.id, payload.amount)
    : payload.kind === 'refund'
      ? env.DB.prepare(`${insertSql}
        SELECT ?, ?, ?, ?, 'Received', ?, ?, ?, ?, ?, ?
        WHERE EXISTS (
          SELECT 1 FROM users
          WHERE users.id = ?
            AND ? <= COALESCE((
              SELECT SUM(${PAID_CASE})
              FROM payments p LEFT JOIN payments o ON o.id = p.corrects_id
              WHERE p.user_id = users.id
            ), 0)
        )`).bind(...insertValues, student.id, payload.amount)
      : env.DB.prepare(`${insertSql}
        VALUES (?, ?, ?, ?, 'Received', ?, ?, ?, ?, ?, ?)`).bind(...insertValues);
  const results = await env.DB.batch([
    insertStatement,
    auditStatement(env, user, `LEDGER_${payload.kind.toUpperCase()}`,
      `${payload.kind} ৳${payload.amount} for ${student.email}; balance ৳${balance} → ৳${newBalance}`, student.id, {
        sql: 'EXISTS (SELECT 1 FROM payments WHERE id = ? AND user_id = ?)',
        values: [entryId, student.id]
      })
  ]);
  const insertedRows = Number(results[0]?.meta.changes);
  if (insertedRows !== 1) {
    if (insertedRows !== 0 || payload.kind === 'correction') {
      throw new Error('Ledger entry was not inserted.');
    }
    const currentStudent = await findUser(env, student.id);
    if (!currentStudent) throw new TypeError('Student was not found after ledger insert.');
    const currentBalance = (currentStudent.fees_charged || 0) - (currentStudent.ledger_credited ?? 0);
    if (payload.kind === 'refund') {
      const currentPaid = currentStudent.ledger_paid ?? 0;
      throw httpError(`Refund exceeds amount paid (৳${currentPaid.toLocaleString('en-US')}).`, 400, 'amount');
    }
    throw httpError(`Amount exceeds balance due (৳${currentBalance.toLocaleString('en-US')}).`, 400, 'amount');
  }
  const updatedStudent = await findUser(env, student.id);
  if (!updatedStudent) throw new TypeError('Student was not found after ledger insert.');
  const response: LedgerEntryCreatedResponse = {
    entry: { id: entryId, kind: payload.kind, amount: payload.amount },
    balance: (updatedStudent.fees_charged || 0) - (updatedStudent.ledger_credited ?? 0)
  };
  return json(response, 201);
}

// Collected in a date range, plus who owes what right now (for the desk and Money page).
export async function summary({ env }: ApiContext, user: UserRecord, params: Record<string, string>, url: URL): Promise<Response> {
  const today = centerToday(env.CENTER_TZ);
  const from = isIsoDate(url.searchParams.get('from')) ? url.searchParams.get('from') : `${today.slice(0, 7)}-01`;
  const to = isIsoDate(url.searchParams.get('to')) ? url.searchParams.get('to') : today;
  const collected: unknown = await env.DB.prepare(`
    SELECT COALESCE(SUM(${PAID_CASE}), 0) AS total
    FROM payments p LEFT JOIN payments o ON o.id = p.corrects_id WHERE substr(p.date, 1, 10) BETWEEN ? AND ?`).bind(from, to).first();

  const { results: studentResults } = await env.DB.prepare(`${USER_SELECT} WHERE role = 'student' AND status != 'suspended'`).all();
  const students = studentResults.map(value => {
    if (!isUserRecord(value)) throw new TypeError('Invalid user record from database.');
    return value;
  });
  const { results: planResults } = await env.DB.prepare('SELECT id, user_id, amount, due_date FROM installments ORDER BY due_date').all();
  const plans = planResults.filter(isPlanRow);
  const byStudent = new Map<string, Installment[]>();
  for (const p of plans) {
    if (!byStudent.has(p.user_id)) byStudent.set(p.user_id, []);
    byStudent.get(p.user_id)?.push({ id: p.id, amount: p.amount, dueDate: p.due_date, description: '' });
  }
  const soon = new Date(Date.parse(today) + 7 * 864e5).toISOString().slice(0, 10);
  let outstanding = 0;
  const owing = [];
  for (const s of students) {
    const credited = s.ledger_credited ?? 0;
    const balance = (s.fees_charged || 0) - credited;
    if (balance <= 0) continue;
    outstanding += balance;
    const next = allocateInstallments(byStudent.get(s.id) || [], credited, today).find(i => i.status !== 'paid');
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
  const collectedTotal = isJsonObject(collected) && typeof collected.total === 'number' ? collected.total : 0;
  return json({ from, to, collected: collectedTotal, outstanding, owing });
}
