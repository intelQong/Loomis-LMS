// Student records: listing, creating, editing, password resets.
import { json, httpError, readJson, required, oneOf, text, isIsoDate, clientIp, auditStatement } from './http.js';
import { normalizeEmail, createPasswordHash, validatePasswordStrength, assertRateLimit, RATE_LIMITS, generateStudentId, passwordStatement } from './auth.js';
import { normalizeCourseIds, totalCourseFee } from './catalog.js';
import { USER_SELECT, serializeUser, findUser } from './users.js';
import { centerToday } from './time.js';
import { splitPlan } from '../../src/js/core/format.js';
import { isJsonObject, type ApiContext, type AppEnv, type RouteParams, type UserRecord } from './model.js';

export const STUDENT_STATUSES = ['pending', 'active', 'suspended'] as const;

export async function list({ env }: ApiContext, user: UserRecord): Promise<Response> {
  const stmt = user.role === 'faculty'
    ? env.DB.prepare(`${USER_SELECT} WHERE role = 'student' AND assigned_faculty_id = ? ORDER BY created_at DESC`).bind(user.id)
    : env.DB.prepare(`${USER_SELECT} WHERE role = 'student' ORDER BY created_at DESC`);
  const { results } = await stmt.all();
  return json({ students: results.map(serializeUser) });
}

// Students the caller may see: admins see all, faculty only their own, students only themselves.
export async function loadStudentFor(env: AppEnv, user: UserRecord, studentId: string): Promise<UserRecord> {
  const student = await findUser(env, studentId);
  if (!student || student.role !== 'student') throw httpError('Student not found.', 404);
  if (user.role === 'faculty' && student.assigned_faculty_id !== user.id) throw httpError('This student is not assigned to you.', 403);
  if (user.role === 'student' && student.id !== user.id) throw httpError('Not allowed.', 403);
  return student;
}

export async function get({ env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  return json({ student: serializeUser(await loadStudentFor(env, user, id)) });
}

async function validFacultyId(env: AppEnv, id: unknown): Promise<string> {
  if (!id) return '';
  const staff: unknown = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND role IN ('faculty', 'admin')").bind(id).first();
  if (!staff) throw httpError('Assigned faculty not found.', 400, 'assignedFacultyId');
  return String(id);
}

export async function create({ request, env }: ApiContext, user: UserRecord): Promise<Response> {
  const body = await readJson(request);
  const firstName = required(body.firstName, 'First name', 'firstName');
  const lastName = required(body.lastName, 'Last name', 'lastName');
  const email = normalizeEmail(required(body.email, 'Email', 'email'));
  const password = required(body.password, 'Password', 'password');
  const courseIds = normalizeCourseIds(body.courses || body.course);
  validatePasswordStrength(password);
  if (courseIds.length === 0) throw httpError('Choose at least one course.', 400, 'courses');
  if (body.enrolledDate && !isIsoDate(body.enrolledDate)) throw httpError('Invalid enrolment date.', 400, 'enrolledDate');
  if (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()) {
    throw httpError('An account with this email already exists.', 409, 'email');
  }

  const assignedFacultyId = user.role === 'faculty' ? user.id : await validFacultyId(env, body.assignedFacultyId);
  const { salt, hash } = await createPasswordHash(password);
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(`
    INSERT INTO users (id, first_name, last_name, email, phone, course, courses, student_id, assigned_faculty_id, role, status,
                       password_hash, password_salt, fees_charged, enrolled_date, class_days, class_time)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'student', 'active', ?, ?, ?, ?, ?, ?)
    `).bind(id, firstName, lastName, email, text(body.phone, 40), courseIds[0], JSON.stringify(courseIds),
      text(body.studentId, 40) || generateStudentId(), assignedFacultyId, hash, salt, totalCourseFee(courseIds),
      body.enrolledDate || centerToday(env.CENTER_TZ), text(body.classDays, 80), text(body.classTime, 40)),
    auditStatement(env, user, 'CREATE_STUDENT', `Created student ${email}`, id)
  ]);
  return json({ student: serializeUser(await findUser(env, id)) }, 201);
}

// Only fields present in the body change. Faculty may edit contact and schedule details of
// their own students, but not status, assignment or courses (courses drive fees).
export async function update({ request, env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  const existing = await loadStudentFor(env, user, id);
  const body = await readJson(request);
  const set: Record<string, string | number> = {};
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);

  if (has('firstName')) set.first_name = required(body.firstName, 'First name', 'firstName');
  if (has('lastName')) set.last_name = required(body.lastName, 'Last name', 'lastName');
  if (has('phone')) set.phone = text(body.phone, 40);
  if (has('studentId')) set.student_id = text(body.studentId, 40);
  if (has('classDays')) set.class_days = text(body.classDays, 80);
  if (has('classTime')) set.class_time = text(body.classTime, 40);
  if (has('enrolledDate')) {
    if (!isIsoDate(body.enrolledDate)) throw httpError('Invalid enrolment date.', 400, 'enrolledDate');
    set.enrolled_date = body.enrolledDate;
  }

  const adminOnly = ['status', 'assignedFacultyId', 'courses'].filter(has);
  if (adminOnly.length && user.role !== 'admin') throw httpError('Only admins can change status, faculty or courses.', 403);
  if (has('status')) set.status = oneOf(body.status, STUDENT_STATUSES, 'status', 'status');
  if (has('assignedFacultyId')) set.assigned_faculty_id = await validFacultyId(env, body.assignedFacultyId);
  if (has('courses')) {
    const courseIds = normalizeCourseIds(body.courses);
    if (courseIds.length === 0) throw httpError('Choose at least one course.', 400, 'courses');
    const changed = JSON.stringify(courseIds) !== JSON.stringify(normalizeCourseIds(existing.courses || existing.course));
    set.course = courseIds[0];
    set.courses = JSON.stringify(courseIds);
    // Fees follow the catalog only when the course list actually changes, so migrated
    // custom fees survive an unrelated edit.
    if (changed) set.fees_charged = totalCourseFee(courseIds);
  }

  const columns = Object.keys(set);
  if (columns.length === 0) throw httpError('No changes provided.', 400);
  const existingFields: Record<string, unknown> = {
    first_name: existing.first_name,
    last_name: existing.last_name,
    phone: existing.phone,
    student_id: existing.student_id,
    class_days: existing.class_days,
    class_time: existing.class_time,
    enrolled_date: existing.enrolled_date,
    status: existing.status,
    assigned_faculty_id: existing.assigned_faculty_id,
    course: existing.course,
    courses: existing.courses,
    fees_charged: existing.fees_charged
  };
  const changes = columns
    .filter(c => String(existingFields[c] ?? '') !== String(set[c]))
    .map(c => `${c}: ${existingFields[c] ?? '—'} → ${set[c]}`);
  await env.DB.batch([
    env.DB.prepare(`UPDATE users SET ${columns.map(c => `${c} = ?`).join(', ')}, updated_at = ? WHERE id = ?`)
      .bind(...columns.map(c => set[c]), new Date().toISOString(), id),
    auditStatement(env, user, 'UPDATE_STUDENT', `Updated ${existing.email}${changes.length ? `: ${changes.join('; ')}` : ' (no changes)'}`, id)
  ]);
  return json({ student: serializeUser(await findUser(env, id)) });
}

export async function resetPassword({ request, env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  await assertRateLimit(env, `admin-reset:${clientIp(request)}:${user.id}`, RATE_LIMITS.adminPasswordReset);
  const body = await readJson(request);
  const newPassword = required(body.newPassword, 'New password', 'newPassword');
  validatePasswordStrength(newPassword, 'newPassword');
  const student = await loadStudentFor(env, user, id);
  await env.DB.batch([
    await passwordStatement(env, student.id, newPassword),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(student.id),
    auditStatement(env, user, 'RESET_PASSWORD', `Reset password for ${student.email}`, student.id)
  ]);
  return json({ ok: true });
}

// Approves a pending signup and sets it up — courses, faculty, schedule, optional plan —
// in one atomic batch.
export async function approve({ request, env }: ApiContext, user: UserRecord, params: RouteParams): Promise<Response> {
  const { id } = params;
  const student = await loadStudentFor(env, user, id);
  if (student.status !== 'pending') throw httpError('Only pending students can be approved.', 409);
  const body = await readJson(request);
  const courseIds = normalizeCourseIds(body.courses ?? (student.courses || student.course));
  if (courseIds.length === 0) throw httpError('Choose at least one course.', 400, 'courses');
  const fees = totalCourseFee(courseIds);
  const assignedFacultyId = await validFacultyId(env, body.assignedFacultyId);

  const statements = [env.DB.prepare(`UPDATE users SET status = 'active', course = ?, courses = ?, fees_charged = ?, assigned_faculty_id = ?,
      class_days = ?, class_time = ?, enrolled_date = ?, updated_at = ? WHERE id = ?`)
    .bind(courseIds[0], JSON.stringify(courseIds), fees, assignedFacultyId, text(body.classDays, 80), text(body.classTime, 40),
      centerToday(env.CENTER_TZ), new Date().toISOString(), student.id)];

  const plan = body.installments;
  if (plan) {
    const planBody = isJsonObject(plan) ? plan : {};
    const count = Number(planBody.count);
    if (!Number.isInteger(count) || count < 1 || count > 24) throw httpError('Installments must be between 1 and 24.', 400, 'installmentCount');
    if (!isIsoDate(planBody.firstDue)) throw httpError('Choose the first due date.', 400, 'firstDue');
    statements.push(env.DB.prepare('DELETE FROM installments WHERE user_id = ?').bind(student.id));
    for (const inst of splitPlan(fees, count, planBody.firstDue)) {
      statements.push(env.DB.prepare('INSERT INTO installments (id, user_id, amount, due_date, description) VALUES (?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), student.id, inst.amount, inst.dueDate, ''));
    }
  }
  const planCount = isJsonObject(plan) ? plan.count : undefined;
  statements.push(auditStatement(env, user, 'APPROVE_STUDENT',
    `Approved ${student.email} for ${courseIds.join(', ')}${plan ? ` with a ${planCount}-part plan` : ''}`, student.id));
  await env.DB.batch(statements);
  return json({ student: serializeUser(await findUser(env, student.id)) });
}
