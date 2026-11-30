// Attendance: center-date saving, today's classes, absence alerts, faculty scope.
import assert from 'node:assert/strict';
import { setup } from './lib/fixtures.js';
import type { TestClient } from './lib/d1.js';
import { centerToday, centerWeekday, daysAgo } from '../functions/_lib/time.js';

const { DB, as } = await setup();
const admin = await as('boss@t.test', 'admin');
const faculty = await as('fac@t.test', 'faculty');
const other = await as('other@t.test', 'faculty');
const mine = await as('mine@t.test');
const notMine = await as('notmine@t.test');
const today = centerToday('Asia/Dhaka');
const weekday = centerWeekday('Asia/Dhaka');

await admin.call('PATCH', `/api/students/${mine.user.id}`, { assignedFacultyId: faculty.user.id, classDays: `${weekday}, Xyz`, classTime: '5:00 PM' });
await admin.call('PATCH', `/api/students/${notMine.user.id}`, { assignedFacultyId: other.user.id, classDays: weekday, classTime: '7:00 PM' });

let r = await faculty.call('GET', '/api/attendance/today');
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(r.body.date, today);
assert.equal(r.body.classes.length, 1, 'faculty sees only their own classes');
assert.deepEqual(r.body.classes[0], { courseId: 'ielts-regular', classTime: '5:00 PM', studentIds: [mine.user.id], marked: false });
assert.equal((await admin.call('GET', '/api/attendance/today')).body.classes.length, 2);

const mark = (c: TestClient, id: string, date = today) =>
  c.call('POST', '/api/attendance', { records: [{ studentId: id, date, courseId: 'ielts-regular', status: 'present' }] });
assert.equal((await mark(faculty, mine.user.id)).status, 200);
assert.equal((await mark(faculty, notMine.user.id)).status, 403);
assert.equal((await mark(faculty, mine.user.id, daysAgo(today, 1))).status, 400, 'only today');
assert.equal((await faculty.call('GET', '/api/attendance/today')).body.classes[0].marked, true);

for (const n of [1, 3, 5]) {
  await DB.prepare("INSERT INTO attendance_records (id, student_id, marked_by, date, course_id, status) VALUES (?, ?, 'x', ?, 'ielts-regular', 'absent')")
    .bind(`a${n}`, mine.user.id, daysAgo(today, n)).run();
}
await DB.prepare("INSERT INTO attendance_records (id, student_id, marked_by, date, course_id, status) VALUES ('old', ?, 'x', ?, 'ielts-regular', 'absent')")
  .bind(notMine.user.id, daysAgo(today, 20)).run();
r = await faculty.call('GET', '/api/attendance/alerts');
assert.deepEqual(r.body.alerts.map((alert: { studentId: string; absences: number }) => [alert.studentId, alert.absences]), [[mine.user.id, 3]]);
assert.equal((await other.call('GET', '/api/attendance/alerts')).body.alerts.length, 0, 'other faculty sees none; old absences ignored');
assert.equal((await mine.call('GET', '/api/attendance/alerts')).status, 403);
// Per-student history for staff (scoped like everything else).
r = await faculty.call('GET', `/api/students/${mine.user.id}/attendance`);
assert.equal(r.status, 200);
assert.equal(r.body.attendance.length, 4, 'today + 3 absences');
assert.equal(r.body.attendance[0].date, today, 'newest first');
assert.equal((await faculty.call('GET', `/api/students/${notMine.user.id}/attendance`)).status, 403);
console.log('attendance ok');
