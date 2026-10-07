// Daily attendance.
import { json, httpError, readJson, required, oneOf, text, isIsoDate, logAction } from './http.js';

export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'excused'];

export async function list({ env }, user, params, url) {
  if (user.role === 'student') {
    const { results } = await env.DB.prepare('SELECT * FROM attendance_records WHERE student_id = ? ORDER BY date DESC, updated_at DESC LIMIT 200')
      .bind(user.id).all();
    return json({ attendance: results });
  }
  const date = required(url.searchParams.get('date'), 'Date');
  if (!isIsoDate(date)) throw httpError('Invalid date.', 400);
  const courseId = String(url.searchParams.get('courseId') || '').trim();
  const facultyClause = user.role === 'faculty' ? 'AND users.assigned_faculty_id = ?' : '';
  const binds = user.role === 'faculty' ? [date, courseId, user.id] : [date, courseId];
  const { results } = await env.DB.prepare(`
    SELECT attendance_records.* FROM attendance_records
    JOIN users ON users.id = attendance_records.student_id
    WHERE attendance_records.date = ? AND attendance_records.course_id = ? AND users.role = 'student' ${facultyClause}
    ORDER BY users.first_name, users.last_name`).bind(...binds).all();
  return json({ attendance: results });
}

export async function save({ request, env }, user) {
  const body = await readJson(request);
  const records = Array.isArray(body.records) ? body.records : [];
  if (records.length === 0) throw httpError('No attendance records submitted.', 400);
  if (records.length > 500) throw httpError('Too many attendance records in one request.', 400);

  const ids = [...new Set(records.map(r => String(r.studentId || '').trim()).filter(Boolean))];
  if (ids.length === 0) throw httpError('No students selected.', 400);
  const { results: students } = await env.DB.prepare(`SELECT id, assigned_faculty_id FROM users WHERE role = 'student' AND id IN (${ids.map(() => '?').join(',')})`)
    .bind(...ids).all();
  const known = new Map(students.map(s => [s.id, s]));

  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const statements = records.map(record => {
    const studentId = String(record.studentId || '').trim();
    const student = known.get(studentId);
    if (!student) throw httpError('One or more students were not found.', 404);
    if (user.role === 'faculty' && student.assigned_faculty_id !== user.id) {
      throw httpError('You can only mark attendance for students assigned to you.', 403);
    }
    if (required(record.date, 'Date') !== today) throw httpError('Attendance can only be saved for today.', 400);
    const status = oneOf(String(record.status || '').toLowerCase(), ATTENDANCE_STATUSES, 'attendance status');
    return env.DB.prepare(`
      INSERT INTO attendance_records (id, student_id, marked_by, date, course_id, status, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(student_id, date, course_id) DO UPDATE SET
        marked_by = excluded.marked_by, status = excluded.status, notes = excluded.notes, updated_at = excluded.updated_at
    `).bind(crypto.randomUUID(), studentId, user.id, today, text(record.courseId, 60), status, text(record.notes), now, now);
  });
  await env.DB.batch(statements);
  await logAction(env, user, 'SAVE_ATTENDANCE', `Saved ${records.length} attendance record(s) for ${today}`);
  return json({ ok: true, saved: records.length });
}
