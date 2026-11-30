// One-step approval, course-targeted messages, and URL validation on user-supplied links.
import assert from 'node:assert/strict';
import { setup } from './lib/fixtures.js';
import { onRequest } from '../functions/api/[[path]].js';
import { client } from './lib/d1.js';

const { env, DB, as } = await setup();
const admin = await as('boss@t.test', 'admin');
const faculty = await as('fac@t.test', 'faculty');

// A pending signup is approved and fully set up in one request.
const applicant = client(onRequest, env);
await applicant.call('POST', '/api/auth/signup', { firstName: 'New', lastName: 'Kid', email: 'new@t.test', password: 'password123', courses: ['pte-academic'] });
const pending = (await admin.call('GET', '/api/students')).body.students.find((student: { email: string }) => student.email === 'new@t.test');
assert.equal(pending.status, 'pending');
assert.equal(pending.balance, 8000);

let r = await admin.call('POST', `/api/students/${pending.id}/approve`, {
  courses: ['pte-academic', 'spoken-english'], assignedFacultyId: faculty.user.id, classDays: 'Sat, Mon', classTime: '5:00 PM',
  installments: { count: 3, firstDue: '2026-11-01' }
});
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(r.body.student.status, 'active');
assert.equal(r.body.student.feesCharged, 12500);
assert.equal(r.body.student.assignedFacultyId, faculty.user.id);
const plan = (await admin.call('GET', `/api/installments?userId=${pending.id}`)).body.installments;
assert.deepEqual(plan.map((installment: { dueDate: string; amount: number }) => [installment.dueDate, installment.amount]), [['2026-11-01', 4166], ['2026-12-01', 4166], ['2027-01-01', 4168]], 'remainder lands on the last');
assert.equal((await admin.call('POST', `/api/students/${pending.id}/approve`, { courses: ['pte-academic'] })).status, 409, 'only pending students');
assert.equal((await faculty.call('POST', `/api/students/${pending.id}/approve`, {})).status, 403);
r = await admin.call('POST', `/api/students/${(await as('x@t.test')).user.id}/approve`, { courses: [] });
assert.equal(r.status, 409);

// Course audience reaches enrolled students only.
const ielts = await as('ielts@t.test');           // enrolled in ielts-regular by the fixture
const pte = await as('pte@t.test');
await DB.prepare("UPDATE users SET courses = '[\"pte-academic\"]', course = 'pte-academic' WHERE email = 'pte@t.test'").run();
r = await admin.call('POST', '/api/notifications', { targetType: 'course', targetCourseId: 'ielts-regular', title: 'Mock test', body: 'Saturday 10am' });
assert.equal(r.status, 201, JSON.stringify(r.body));
assert.equal((await ielts.call('GET', '/api/notifications')).body.notifications.length, 1);
assert.equal((await pte.call('GET', '/api/notifications')).body.notifications.length, 0);
assert.equal((await faculty.call('POST', '/api/notifications', { targetType: 'course', targetCourseId: 'ielts-regular', title: 'x', body: 'y' })).status, 400, 'faculty cannot message a whole course');

// Hostile links are refused at the API.
const bad = (path: string, body: Record<string, unknown>, field: string) =>
  admin.call('POST', path, body).then(res => { assert.equal(res.status, 400, `${path} ${field}`); assert.equal(res.body.field, field); });
await bad('/api/notifications', { targetType: 'all', title: 't', body: 'b', imageUrl: 'javascript:alert(1)' }, 'imageUrl');
await bad('/api/notifications', { targetType: 'all', title: 't', body: 'b', imageUrl: 'https://x.test/a.png" onerror="alert(1)' }, 'imageUrl');
await bad('/api/services', { name: 'n', url: 'javascript:alert(1)' }, 'url');
await bad('/api/announcements', { title: 't', linkUrl: 'javascript:alert(1)' }, 'linkUrl');
await bad('/api/announcements', { title: 't', videoUrl: 'https://evil.test/embed' }, 'videoUrl');
await bad('/api/announcements', { title: 't', bgGradient: 'red;background:url(//evil)' }, 'bgGradient');
r = await admin.call('POST', '/api/announcements', { title: 't', videoUrl: 'https://youtu.be/dQw4w9WgXcQ', bgGradient: 'linear-gradient(135deg, #0d9488 0%, #0891b2 100%)' });
assert.equal(r.status, 201);
assert.equal((await admin.call('GET', '/api/announcements')).body.announcements[0].videoUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
// Promoting a pending signup to staff also activates it (staff are never "pending approval").
const teacher = client(onRequest, env);
await teacher.call('POST', '/api/auth/signup', { firstName: 'Tea', lastName: 'Cher', email: 'teach@t.test', password: 'password123', courses: ['ielts-regular'] });
const teacherRow = await DB.prepare("SELECT id FROM users WHERE email = 'teach@t.test'").first();
assert.ok(teacherRow && typeof teacherRow.id === 'string');
const teacherId = teacherRow.id;
assert.equal((await admin.call('PATCH', `/api/admin/users/${teacherId}`, { role: 'faculty' })).status, 200);
assert.equal((await teacher.call('POST', '/api/auth/login', { email: 'teach@t.test', password: 'password123' })).status, 200, 'new faculty can sign in');
console.log('onboarding ok');
