import assert from 'node:assert/strict';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:8788';
const CENTER_TZ = process.env.CENTER_TZ || 'Asia/Dhaka';

type ApiBody = Record<string, any>;

async function waitServerReady(retries = 30) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`${BASE_URL}/index.html`);
      if (res.ok) return true;
    } catch {
      await new Promise(r => setTimeout(r, 500));
    }
  }
  throw new Error('Server not ready after retries');
}

async function runTests() {
  console.log(`⏳ Waiting for Wrangler server to be ready at ${BASE_URL}...`);
  await waitServerReady();
  console.log('✅ Server is ready! Starting comprehensive verification tests.\n');

  let passed = 0;

  // 1. Static asset and HTML checks
  console.log('🔹 1. Testing static assets and HTML delivery...');
  for (const path of [
    '/index.html', '/student-dashboard.html', '/admin-dashboard.html', '/manifest.json', '/sw.js',
    '/styles/app.css', '/data/courses.js', '/data/center.js', '/js/core/dom.js', '/js/pages/login.js',
    '/js/admin/main.js', '/js/student/main.js'
  ]) {
    const res = await fetch(`${BASE_URL}${path}`);
    assert.equal(res.status, 200, `Failed to load ${path}`);
    passed++;
  }
  console.log(`   Passed ${passed} static asset checks.`);

  // 2. Auth Flow: Super Admin Signup & Login
  console.log('\n🔹 2. Testing Super Admin Signup and Auto-Promotion...');
  const adminEmail = `admin-${Date.now()}@test.com`;
  const adminPassword = 'Password123!';

  // Super admin configured in .dev.vars
  const configuredAdminEmail = process.env.SUPER_ADMIN_EMAIL || 'admin@test.com';

  const signupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
    body: JSON.stringify({
      firstName: 'Super',
      lastName: 'Admin',
      email: configuredAdminEmail,
      password: adminPassword,
      course: 'ielts-regular'
    })
  });
  assert.equal(signupRes.status, 200, 'Super admin signup failed');
  passed++;

  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
    body: JSON.stringify({
      email: configuredAdminEmail,
      password: adminPassword
    })
  });
  assert.equal(loginRes.status, 200, 'Super admin login failed');
  const loginData = await loginRes.json() as ApiBody;
  assert.equal(loginData.user.isSuperAdmin, true, 'User should be promoted to Super Admin');
  assert.equal(loginData.user.role, 'admin', 'Role must be admin');
  assert.equal(loginData.user.status, 'active', 'Status must be active');
  
  const rawCookie = loginRes.headers.get('set-cookie');
  assert.ok(rawCookie && rawCookie.includes('loomis_session='), 'Session cookie must be set');
  const sessionCookie = rawCookie.split(';')[0];
  passed++;
  console.log('   Super admin signed up, auto-promoted, and logged in.');

  // 3. Admin / Super Admin API endpoints
  console.log('\n🔹 3. Testing Administrative Endpoints...');
  const usersRes = await fetch(`${BASE_URL}/api/admin/users`, {
    headers: { Cookie: sessionCookie, 'Origin': BASE_URL }
  });
  assert.equal(usersRes.status, 200, 'Failed to fetch admin users');
  const usersData = await usersRes.json() as ApiBody;
  assert.ok(Array.isArray(usersData.users), 'Users should be an array');
  passed++;

  // 4. Student registration, pending gate, and approval
  console.log('\n🔹 4. Testing Student Lifecycle (Signup -> Pending Gate -> Approval -> Login)...');
  const studentEmail = `student-${Date.now()}@example.com`;
  const studentPassword = 'StudentPassword123!';

  const studentSignupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
    body: JSON.stringify({
      firstName: 'Rahim',
      lastName: 'Uddin',
      email: studentEmail,
      password: studentPassword,
      course: 'ielts-regular',
      phone: '+8801700000000'
    })
  });
  assert.equal(studentSignupRes.status, 200, 'Student signup failed');
  passed++;

  // Attempt login before approval (must be rejected)
  const pendingLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
    body: JSON.stringify({ email: studentEmail, password: studentPassword })
  });
  assert.equal(pendingLoginRes.status, 403, 'Pending student must not be allowed to log in');
  passed++;

  // Admin approves student
  const studentsListRes = await fetch(`${BASE_URL}/api/students`, {
    headers: { Cookie: sessionCookie, 'Origin': BASE_URL }
  });
  assert.equal(studentsListRes.status, 200, 'Admin student list failed');
  const studentsListData = await studentsListRes.json() as ApiBody;
  const createdStudent = studentsListData.students.find((student: ApiBody) => student.email === studentEmail);
  assert.ok(createdStudent, 'Created student must appear in admin list');

  const approveRes = await fetch(`${BASE_URL}/api/students/${createdStudent.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: sessionCookie, 'Origin': BASE_URL },
    body: JSON.stringify({
      status: 'active'
    })
  });
  assert.equal(approveRes.status, 200, 'Student approval failed');
  passed++;

  // Student logs in after approval
  const studentLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
    body: JSON.stringify({ email: studentEmail, password: studentPassword })
  });
  assert.equal(studentLoginRes.status, 200, 'Student login after approval failed');
  const studentRawCookie = studentLoginRes.headers.get('set-cookie');
  assert.ok(studentRawCookie && studentRawCookie.includes('loomis_session='), 'Student session cookie must be set');
  const studentCookie = studentRawCookie.split(';')[0];
  passed++;
  console.log('   Student registration, approval gate, and authentication verified.');

  // 5. Announcements, Attendance & Broadcasts
  console.log('\n🔹 5. Testing Announcements, Attendance, and Broadcasts...');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: CENTER_TZ }).format(new Date());

  // Admin creates announcement
  const adRes = await fetch(`${BASE_URL}/api/announcements`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: sessionCookie, 'Origin': BASE_URL },
    body: JSON.stringify({
      title: 'Special Mock Test Week',
      body: 'All students are invited to the CD mock test hall.',
      linkText: 'Register Now',
      linkUrl: 'https://example.com/register'
    })
  });
  assert.equal(adRes.status, 201, 'Create announcement failed');
  passed++;

  // Student reads announcements
  const studentAdRes = await fetch(`${BASE_URL}/api/announcements`, {
    headers: { Cookie: studentCookie, 'Origin': BASE_URL }
  });
  assert.equal(studentAdRes.status, 200);
  const studentAdData = await studentAdRes.json() as ApiBody;
  assert.ok(studentAdData.announcements.some((announcement: ApiBody) => announcement.title === 'Special Mock Test Week'));
  passed++;

  // Admin logs attendance
  const attendRes = await fetch(`${BASE_URL}/api/attendance`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: sessionCookie, 'Origin': BASE_URL },
    body: JSON.stringify({
      records: [{
        studentId: createdStudent.id,
        date: today,
        courseId: 'ielts-regular',
        status: 'present',
        notes: 'Great participation'
      }]
    })
  });
  assert.equal(attendRes.status, 200, 'Log attendance failed');
  passed++;

  // Student checks attendance
  const studentAttendRes = await fetch(`${BASE_URL}/api/attendance`, {
    headers: { Cookie: studentCookie, 'Origin': BASE_URL }
  });
  assert.equal(studentAttendRes.status, 200);
  const studentAttendData = await studentAttendRes.json() as ApiBody;
  assert.ok(studentAttendData.attendance.length > 0, 'Student should see attendance record');
  assert.equal(studentAttendData.attendance[0].status, 'present');
  passed++;

  // Admin sends notification broadcast
  const notifRes = await fetch(`${BASE_URL}/api/notifications`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: sessionCookie, 'Origin': BASE_URL },
    body: JSON.stringify({
      title: 'Class Schedule Notice',
      body: 'Friday class timings are adjusted.',
      targetType: 'all'
    })
  });
  assert.equal(notifRes.status, 201, 'Send broadcast notification failed');
  passed++;

  // Student receives notification
  const studentNotifRes = await fetch(`${BASE_URL}/api/notifications`, {
    headers: { Cookie: studentCookie, 'Origin': BASE_URL }
  });
  assert.equal(studentNotifRes.status, 200);
  const studentNotifData = await studentNotifRes.json() as ApiBody;
  assert.ok(studentNotifData.notifications.some((notification: ApiBody) => notification.title === 'Class Schedule Notice'));
  passed++;

  // 6. Password Change & Session Invalidation
  console.log('\n🔹 6. Testing Password Change & Logout...');
  const newStudentPassword = 'NewStudentPass123!';
  const pwChangeRes = await fetch(`${BASE_URL}/api/auth/change-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: studentCookie, 'Origin': BASE_URL },
    body: JSON.stringify({
      currentPassword: studentPassword,
      newPassword: newStudentPassword
    })
  });
  assert.equal(pwChangeRes.status, 200, 'Password change failed');
  passed++;

  // Old password fails
  const oldLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
    body: JSON.stringify({ email: studentEmail, password: studentPassword })
  });
  assert.equal(oldLoginRes.status, 401, 'Old password must be rejected');
  passed++;

  // New password succeeds
  const newLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Origin': BASE_URL },
    body: JSON.stringify({ email: studentEmail, password: newStudentPassword })
  });
  assert.equal(newLoginRes.status, 200, 'New password login failed');
  passed++;

  // Logout
  const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: studentCookie, 'Origin': BASE_URL }
  });
  assert.equal(logoutRes.status, 200, 'Logout failed');
  passed++;

  // 7. Redesign: ledger, permissions, onboarding, course messages, XSS
  console.log('\n🔹 7. Testing ledger, permissions, onboarding and hostile input...');
  const call = async (cookie: string, method: string, path: string, body?: unknown) => {
    const res = await fetch(`${BASE_URL}/api/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: BASE_URL, ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const setCookie = res.headers.get('set-cookie');
    return { status: res.status, body: await res.json().catch(() => null) as ApiBody, cookie: setCookie ? setCookie.split(';')[0] : '' };
  };
  const stamp = Date.now();
  const check = (cond: unknown, msg: string) => { assert.ok(cond, msg); passed++; };

  // Hostile name round-trips as a literal string.
  const xssName = '<img src=x onerror=alert(1)>';
  let r = await call('', 'POST', 'auth/signup', { firstName: xssName, lastName: 'X', email: `xss-${stamp}@example.com`, password: 'password123', courses: ['ielts-regular'] });
  check(r.status === 200, 'XSS-named signup accepted as data');
  r = await call(sessionCookie, 'GET', 'students');
  const xssStudent = r.body.students.find((student: ApiBody) => student.email === `xss-${stamp}@example.com`);
  check(xssStudent.firstName === xssName, 'XSS name is returned verbatim, not sanitized into markup');

  // One-step approval with a 3-part plan.
  r = await call(sessionCookie, 'POST', `students/${xssStudent.id}/approve`, { courses: ['ielts-regular'], classDays: 'Sat, Mon', classTime: '5:00 PM', installments: { count: 3, firstDue: '2099-01-01' } });
  check(r.status === 200 && r.body.student.status === 'active', 'approve activates the student');
  r = await call(sessionCookie, 'GET', `installments?userId=${xssStudent.id}`);
  check(r.body.installments.length === 3 && r.body.installments.reduce(
    (total: number, installment: ApiBody) => total + installment.amount, 0
  ) === 7000, 'plan splits the full fee');

  // Duplicate email on admin create → 409.
  r = await call(sessionCookie, 'POST', 'students', { firstName: 'Dup', lastName: 'Licate', email: `xss-${stamp}@example.com`, password: 'password123', courses: ['ielts-regular'] });
  check(r.status === 409, 'duplicate email returns 409');

  // Ledger: payment, overpayment refused, correction needs a note.
  r = await call(sessionCookie, 'POST', `students/${xssStudent.id}/ledger`, { kind: 'payment', amount: 2000, method: 'Cash' });
  check(r.status === 201 && r.body.balance === 5000, 'payment lowers the balance');
  r = await call(sessionCookie, 'POST', `students/${xssStudent.id}/ledger`, { kind: 'payment', amount: 999999 });
  check(r.status === 400, 'overpayment refused');
  r = await call(sessionCookie, 'POST', `students/${xssStudent.id}/ledger`, { kind: 'correction', amount: 100 });
  check(r.status === 400, 'correction without a reason refused');
  r = await call(sessionCookie, 'GET', `students/${xssStudent.id}/ledger`);
  check(r.body.entries.length === 1 && r.body.balance === 5000, 'ledger shows one entry and the balance');

  // Faculty can't reach a student who isn't theirs.
  r = await call(sessionCookie, 'POST', 'students', { firstName: 'Fac', lastName: 'Ulty', email: `fac-${stamp}@example.com`, password: 'password123', courses: ['ielts-regular'] });
  await call(sessionCookie, 'PATCH', `admin/users/${r.body.student.id}`, { role: 'faculty' });
  const fac = await call('', 'POST', 'auth/login', { email: `fac-${stamp}@example.com`, password: 'password123' });
  check(fac.status === 200, 'promoted faculty can sign in');
  check((await call(fac.cookie, 'GET', `students/${xssStudent.id}/ledger`)).status === 403, 'faculty blocked from another teacher\'s student ledger');
  check((await call(fac.cookie, 'POST', 'attendance', { records: [{ studentId: xssStudent.id, date: new Intl.DateTimeFormat('en-CA', { timeZone: CENTER_TZ }).format(new Date()), status: 'present' }] })).status === 403, 'faculty blocked from marking another teacher\'s student');
  check((await call(fac.cookie, 'POST', `students/${xssStudent.id}/ledger`, { kind: 'payment', amount: 1 })).status === 403, 'faculty cannot record payments');

  // Course-targeted message reaches enrolled students only.
  r = await call(sessionCookie, 'POST', 'notifications', { targetType: 'course', targetCourseId: 'pte-academic', title: `PTE only ${stamp}`, body: 'Hello PTE' });
  check(r.status === 201, 'course message sent');
  const xssLogin = await call('', 'POST', 'auth/login', { email: `xss-${stamp}@example.com`, password: 'password123' });
  r = await call(xssLogin.cookie, 'GET', 'notifications');
  check(!r.body.notifications.some((notification: ApiBody) => notification.title === `PTE only ${stamp}`), 'IELTS student does not see a PTE message');

  // Hostile URLs refused server-side.
  r = await call(sessionCookie, 'POST', 'services', { name: 'Bad', url: 'javascript:alert(1)' });
  check(r.status === 400, 'javascript: link refused');

  console.log(`\n🎉 ALL ${passed} VERIFICATION CHECKS PASSED WITH 100% SUCCESS!`);
}

runTests().catch(err => {
  console.error('\n❌ Verification test failure:', err);
  process.exit(1);
});
