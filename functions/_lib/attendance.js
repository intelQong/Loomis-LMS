// Daily attendance.
import { json, httpError, readJson, required, oneOf, text, isIsoDate, logAction } from './http.js';
import { centerToday, centerWeekday, classDayTokens, daysAgo } from './time.js';
import { normalizeCourseIds } from './catalog.js';
import { loadStudentFor } from './students.js';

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

  const today = centerToday(env.CENTER_TZ);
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

// Classes meeting today: active students grouped by (primary course, class time) whose
// class days include today's weekday in the center's timezone.
export async function today({ env }, user) {
  const date = centerToday(env.CENTER_TZ);
  const weekday = centerWeekday(env.CENTER_TZ);
  const scope = user.role === 'faculty' ? 'AND assigned_faculty_id = ?' : '';
  const { results: students } = await env.DB.prepare(`SELECT id, course, courses, class_days, class_time FROM users
    WHERE role = 'student' AND status = 'active' ${scope} ORDER BY class_time, first_name`).bind(...(user.role === 'faculty' ? [user.id] : [])).all();
  const { results: marked } = await env.DB.prepare('SELECT student_id, course_id FROM attendance_records WHERE date = ?').bind(date).all();
  const markedKeys = new Set(marked.map(m => `${m.student_id}|${m.course_id}`));

  const groups = new Map();
  for (const s of students) {
    if (!classDayTokens(s.class_days).includes(weekday)) continue;
    const courseId = normalizeCourseIds(s.courses || s.course)[0] || '';
    const key = `${courseId}|${s.class_time || ''}`;
    if (!groups.has(key)) groups.set(key, { courseId, classTime: s.class_time || '', studentIds: [] });
    groups.get(key).studentIds.push(s.id);
  }
  const classes = [...groups.values()].map(g => ({ ...g, marked: g.studentIds.every(id => markedKeys.has(`${id}|${g.courseId}`)) }));
  return json({ date, weekday, classes });
}

// Students absent 3+ times in the last 14 days (faculty: their own students only).
export async function alerts({ env }, user) {
  const date = centerToday(env.CENTER_TZ);
  const scope = user.role === 'faculty' ? 'AND users.assigned_faculty_id = ?' : '';
  const { results } = await env.DB.prepare(`
    SELECT users.id AS student_id, users.first_name, users.last_name, COUNT(*) AS absences, MAX(attendance_records.date) AS last_absent
    FROM attendance_records JOIN users ON users.id = attendance_records.student_id
    WHERE attendance_records.status = 'absent' AND attendance_records.date > ? AND users.status = 'active' ${scope}
    GROUP BY users.id HAVING COUNT(*) >= 3 ORDER BY absences DESC`)
    .bind(daysAgo(date, 14), ...(user.role === 'faculty' ? [user.id] : [])).all();
  return json({ alerts: results.map(r => ({ studentId: r.student_id, name: `${r.first_name} ${r.last_name}`, absences: r.absences, lastAbsent: r.last_absent })) });
}

export async function forStudent({ env }, user, { id }) {
  const student = await loadStudentFor(env, user, id);
  const { results } = await env.DB.prepare('SELECT date, course_id, status, notes FROM attendance_records WHERE student_id = ? ORDER BY date DESC LIMIT 200')
    .bind(student.id).all();
  return json({ attendance: results });
}
