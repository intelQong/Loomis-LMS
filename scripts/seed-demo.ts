// Fills a LOCAL deployment with a realistic demo center through the public API.
//   npm run dev  (with SUPER_ADMIN_EMAIL=boss@loomis.test)  then  npx tsx scripts/seed-demo.ts http://127.0.0.1:8788
// Never point this at production.
type ApiObject = Record<string, any>;
type ApiCaller = (method: string, path: string, body?: unknown) => Promise<ApiObject>;
type DemoPerson = [string, string, string[], string, string, string];

const BASE = process.argv[2] || 'http://127.0.0.1:8788';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(BASE)) throw new Error('seed-demo only runs against a local server');
const PASSWORD = 'password123';
const SUPER = { firstName: 'Farhana', lastName: 'Akter', email: 'boss@loomis.test' };

function session(): ApiCaller {
  let cookie = '';
  return async function call(method: string, path: string, body?: unknown): Promise<ApiObject> {
    const res = await fetch(`${BASE}/api/${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: BASE, ...(cookie ? { Cookie: cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const data = await res.json().catch(() => null) as ApiObject | null;
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${String(data?.error ?? '')}`);
    return data ?? {};
  };
}

const dhaka = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date(Date.now() + offsetDays * 864e5));
const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Dhaka', weekday: 'short' }).format(new Date());

const admin = session();
await admin('POST', 'auth/signup', { ...SUPER, password: PASSWORD, courses: ['ielts-regular'] }).catch(() => {});
await admin('POST', 'auth/login', { email: SUPER.email, password: PASSWORD });

async function staff(firstName: string, lastName: string, email: string): Promise<string> {
  const { student } = await admin('POST', 'students', { firstName, lastName, email, password: PASSWORD, courses: ['ielts-regular'] });
  await admin('PATCH', `admin/users/${student.id}`, { role: 'faculty' });
  return student.id;
}
const nadia = await staff('Nadia', 'Rahman', 'nadia@loomis.test');
const tanvir = await staff('Tanvir', 'Hossain', 'tanvir@loomis.test');

const people: DemoPerson[] = [
  ['Sara', 'Mahmud', ['ielts-regular'], nadia, [weekday, "Mon", "Wed"].filter((d, i, a) => a.indexOf(d) === i).join(", "), '5:00 PM'],
  ['Arif', 'Chowdhury', ['ielts-regular'], nadia, [weekday, "Mon", "Wed"].filter((d, i, a) => a.indexOf(d) === i).join(", "), '5:00 PM'],
  ['Mitu', 'Begum', ['ielts-regular', 'spoken-english'], nadia, [weekday, "Mon", "Wed"].filter((d, i, a) => a.indexOf(d) === i).join(", "), '5:00 PM'],
  ['Rakib', 'Hasan', ['pte-academic'], tanvir, [weekday, "Tue"].filter((d, i, a) => a.indexOf(d) === i).join(", "), '7:00 PM'],
  ['Joya', 'Sultana', ['pte-academic'], tanvir, [weekday, "Tue"].filter((d, i, a) => a.indexOf(d) === i).join(", "), '7:00 PM'],
  ['Imran', 'Kabir', ['spoken-english'], tanvir, 'Fri', '10:00 AM'],
  ['Nabila', 'Islam', ['ielts-platinum'], nadia, 'Sat, Mon', '6:30 PM'],
  ['Shuvo', 'Das', ['business-english'], tanvir, 'Fri', '3:00 PM']
];
const ids: Record<string, { id: string }> = {};
for (const [firstName, lastName, courses, faculty, classDays, classTime] of people) {
  const email = `${firstName.toLowerCase()}@loomis.test`;
  const { student } = await admin('POST', 'students', {
    firstName, lastName, email, password: PASSWORD, phone: `+880 17${Math.floor(10000000 + Math.random() * 89999999)}`,
    courses, assignedFacultyId: faculty, classDays, classTime, enrolledDate: dhaka(-40)
  });
  ids[firstName] = student;
}

const pay = (s: string, amount: number, method = 'Cash', note = '') =>
  admin('POST', `students/${ids[s].id}/ledger`, { kind: 'payment', amount, method, note });
await pay('Sara', 3500, 'bKash', 'First installment');
await admin('POST', 'installments', { userId: ids.Sara.id, installments: [{ dueDate: dhaka(-30), amount: 3500 }, { dueDate: dhaka(5), amount: 3500 }] });
await pay('Arif', 7000, 'Cash', 'Paid in full');
await admin('POST', `students/${ids.Mitu.id}/ledger`, { kind: 'discount', amount: 1500, note: 'Sibling discount' });
await pay('Mitu', 4000, 'Bank transfer');
await admin('POST', 'installments', { userId: ids.Mitu.id, installments: [{ dueDate: dhaka(-20), amount: 5000 }, { dueDate: dhaka(10), amount: 5000 }] });
await pay('Rakib', 2000, 'Nagad');
await admin('POST', 'installments', { userId: ids.Rakib.id, installments: [{ dueDate: dhaka(-10), amount: 4000 }, { dueDate: dhaka(20), amount: 4000 }] });
await pay('Nabila', 15000, 'Card', 'Paid in full');
await pay('Imran', 1500);

// Faculty marks one of today's classes; the other stays unmarked.
const faculty = session();
await faculty('POST', 'auth/login', { email: 'nadia@loomis.test', password: PASSWORD });
await faculty('POST', 'attendance', { records: ['Sara', 'Arif', 'Mitu'].map((n, i) => ({
  studentId: ids[n].id, date: dhaka(), courseId: 'ielts-regular', status: i === 1 ? 'late' : 'present'
})) });
await faculty('POST', 'notifications', { targetType: 'assigned', title: 'Speaking practice moved', body: 'This week\'s speaking practice is in Room 2.' });

// Two signups waiting for approval — one with a hostile name, to prove it renders as text.
const visitor = session();
await visitor('POST', 'auth/signup', { firstName: 'Ayesha', lastName: 'Karim', email: 'ayesha@loomis.test', phone: '+880 1811000000', password: PASSWORD, courses: ['ielts-fast-track'] }).catch(() => {});
await visitor('POST', 'auth/signup', { firstName: '<img src=x onerror=alert(1)>', lastName: 'Test', email: 'xss@loomis.test', password: PASSWORD, courses: ['foundation-english'] }).catch(() => {});

await admin('POST', 'notifications', { targetType: 'all', title: 'Eid holiday', body: 'The center is closed for Eid. Classes resume on Sunday.' });
await admin('POST', 'notifications', { targetType: 'course', targetCourseId: 'ielts-regular', title: 'Mock test on Saturday', body: 'Full CD mock test, 10:00 AM. Bring your ID card.' });
await admin('POST', 'announcements', { title: 'IELTS mock test week', body: 'Book your free computer-delivered mock test at the front desk.', linkUrl: 'https://example.com/mock-tests', linkText: 'See the schedule', bgGradient: 'linear-gradient(135deg, #0f5e7a 0%, #0a3a4a 100%)' });
await admin('POST', 'calendar', { title: 'Monthly mock test', date: dhaka(3), type: 'exam', desc: 'All IELTS batches.' });
await admin('POST', 'calendar', { title: 'Eid holiday', date: dhaka(12), type: 'holiday' });

console.log(`Seeded ${people.length} students, 2 faculty, 2 pending signups. Sign in as ${SUPER.email} / ${PASSWORD} (faculty: nadia@loomis.test, student: sara@loomis.test).`);

export {};
