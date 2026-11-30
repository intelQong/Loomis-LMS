// Student app: home, payments, notices, attendance, and the rest under "More".
import { h, render, delegate, type DelegatedHandler } from '../core/dom.js';
import {
  apiData,
  getMe,
  isAllocatedInstallmentsResponse,
  isAnnouncementsResponse,
  isAttendanceResponse,
  isCalendarResponse,
  isLedgerResponse,
  isMaintenanceResponse,
  isNotificationsResponse,
  isServicesResponse,
  isStudent,
  type Announcement,
  type Notification,
  type Student
} from '../core/api.js';
import { badge, empty, STATUS_TONE } from '../core/ui.js';
import { money, date, dateTime, greeting, todayIn, weekdayIn, fullName } from '../core/format.js';
import { COURSES, courseName, courseNames } from '../core/catalog.js';
import { mountShell, startRouter, setCount, shellActions, pageHead, icon } from '../core/shell.js';
import { registerServiceWorker } from '../core/pwa.js';
import { CENTER } from '../../data/center.js';
import type { PaymentKind } from '../../../functions/_lib/model.js';

type Theme = 'teal' | 'indigo' | 'coral' | 'emerald';
const THEMES: readonly Theme[] = ['teal', 'indigo', 'coral', 'emerald'];

function isTheme(value: unknown): value is Theme {
  return value === 'teal' || value === 'indigo' || value === 'coral' || value === 'emerald';
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === 'string');
}

const store = {
  get<T>(key: string, fallback: T, validate: (value: unknown) => value is T): T {
    try {
      const saved = localStorage.getItem(key);
      if (saved === null) return fallback;
      const value: unknown = JSON.parse(saved);
      return validate(value) ? value : fallback;
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown): void {
    try {
      const saved = JSON.stringify(value);
      if (saved !== undefined) localStorage.setItem(key, saved);
    } catch { /* private mode */ }
  }
};

let me: Student | null = null;
let notices: Notification[] | null = null;

function currentStudent(): Student {
  if (!me) throw new Error('The student session is not available.');
  return me;
}

function applyTheme(name: string): void {
  const theme = isTheme(name) ? name : 'teal';
  if (theme === 'teal') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = theme;
  store.set('loomis-theme', theme);
}

async function loadNotices(): Promise<Notification[]> {
  if (!notices) notices = (await apiData('notifications', isNotificationsResponse)).notifications;
  const read = new Set(store.get('readNotifs', [], isStringArray));
  setCount('notices', notices.filter(n => !read.has(n.id)).length);
  return notices;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Next day (from today, in center time) whose 3-letter name appears in the class days text.
function nextClass(student: Student): { when: string; time: string } | null {
  const days = (student.classDays.toLowerCase().match(/\b(sun|mon|tue|wed|thu|fri|sat)/g) || [])
    .map(d => d[0].toUpperCase() + d.slice(1, 3));
  if (!days.length) return null;
  const todayIdx = WEEKDAYS.indexOf(weekdayIn());
  for (let i = 0; i < 7; i += 1) {
    const day = WEEKDAYS[(todayIdx + i) % 7];
    if (days.includes(day)) return { when: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : day, time: student.classTime };
  }
  return null;
}

// ---------------------------------------------------------------- pages

let slideTimer: ReturnType<typeof setInterval> | null = null;
const slideshowControls = new WeakMap<HTMLElement, (index: number) => void>();
function slideshow(ads: Announcement[]): HTMLElement | null {
  if (!ads.length) return null;
  let index = 0;
  const slides = ads.map((ad, i) => {
    const media = ad.videoUrl
      ? h('div', { class: 'slide__media' }, h('iframe', { src: ad.videoUrl, title: ad.title, allow: 'encrypted-media; fullscreen; picture-in-picture', allowfullscreen: true, loading: 'lazy' }))
      : ad.imageUrl ? h('div', { class: 'slide__media' }, h('img', { src: ad.imageUrl, alt: '' })) : null;
    return h('div', { class: 'slide', hidden: i !== 0, dataset: { gradient: ad.bgGradient || '' } },
      h('div', h('div', { class: 'slide__title' }, ad.title),
        ad.body ? h('p', { class: 'slide__body' }, ad.body) : null,
        ad.linkUrl ? h('a', { class: 'slide__link', href: ad.linkUrl, target: '_blank', rel: 'noopener noreferrer' }, `${ad.linkText || 'Learn more'} →`) : null),
      media);
  });
  const dots = ads.length > 1 ? h('div', { class: 'slides__dots' }, ads.map((ad, i) =>
    h('button', { type: 'button', 'aria-label': `Announcement ${i + 1}`, 'aria-current': String(i === 0), 'data-action': 'slide', 'data-index': i }))) : null;
  const root = h('section', { class: 'slides', 'aria-label': 'Announcements' }, slides, dots);
  // Gradients come from a fixed server-validated set; applied through the CSSOM (CSP-safe).
  const paint = () => { root.style.background = slides[index].dataset.gradient || ''; };
  const show = (i: number): void => {
    slides[index].hidden = true;
    dots?.children.item(index)?.setAttribute('aria-current', 'false');
    index = (i + slides.length) % slides.length;
    slides[index].hidden = false;
    dots?.children.item(index)?.setAttribute('aria-current', 'true');
    paint();
  };
  slideshowControls.set(root, show);
  paint();
  if (slideTimer !== null) clearInterval(slideTimer);
  slideTimer = null;
  if (ads.length > 1) {
    slideTimer = setInterval(() => {
      if (!document.body.contains(root)) {
        if (slideTimer !== null) clearInterval(slideTimer);
        slideTimer = null;
        return;
      }
      if (!ads[index].videoUrl) show(index + 1);
    }, 7000);
  }
  return root;
}

async function homePage(): Promise<HTMLDivElement> {
  const student = currentStudent();
  const [{ announcements }, list, { installments }, { attendance }] = await Promise.all([
    apiData('announcements', isAnnouncementsResponse),
    loadNotices(),
    apiData('installments', isAllocatedInstallmentsResponse),
    apiData('attendance', isAttendanceResponse)
  ]);
  const read = new Set(store.get('readNotifs', [], isStringArray));
  const unread = list.filter(n => !read.has(n.id));
  const next = nextClass(student);
  const nextDue = installments.find(i => i.status !== 'paid');
  const month = todayIn().slice(0, 7);
  const thisMonth = attendance.filter(a => a.date.startsWith(month));
  const attended = thisMonth.filter(a => a.status === 'present' || a.status === 'late').length;

  return h('div', { class: 'stack stack--lg' },
    h('div', { class: 'page-head' }, h('div', h('h1', `${greeting()}, ${student.firstName}`), h('p', courseNames(student.courses)))),
    slideshow(announcements),
    h('div', { class: 'grid grid--stats' },
      h('a', { class: 'card stat link-row', href: '#more/course' },
        h('span', { class: 'stat__label' }, 'Next class'),
        h('span', { class: 'stat__value' }, next ? next.when : '—'),
        h('span', { class: 'stat__hint' }, next ? next.time || 'Time to be announced' : 'Ask the office for your schedule')),
      h('a', { class: 'card stat link-row', href: '#payments' },
        h('span', { class: 'stat__label' }, 'Balance due'),
        h('span', { class: ['stat__value', student.balance > 0 ? 'stat__value--danger' : 'stat__value--success'] }, money(student.balance)),
        h('span', { class: 'stat__hint' }, nextDue ? `${money(nextDue.remaining)} ${nextDue.status === 'overdue' ? 'overdue since' : 'due'} ${date(nextDue.dueDate)}` : student.balance > 0 ? 'No installment plan' : 'All paid — thank you!')),
      h('a', { class: 'card stat link-row', href: '#attendance' },
        h('span', { class: 'stat__label' }, 'Attendance this month'),
        h('span', { class: 'stat__value' }, thisMonth.length ? `${Math.round((attended / thisMonth.length) * 100)}%` : '—'),
        h('span', { class: 'stat__hint' }, `${attended} of ${thisMonth.length} classes`))),
    h('section', { class: 'card' },
      h('div', { class: 'card__head' }, h('h2', 'Notices', unread.length ? h('span', { class: 'count' }, ` · ${unread.length} new`) : null), h('a', { href: '#notices', class: 'small' }, 'All notices')),
      list.length ? h('ul', { class: 'list' }, list.slice(0, 3).map(n => h('li', { class: 'list__item' },
        h('a', { class: 'list__main link-row', href: '#notices' }, h('div', { class: 'list__title' }, n.title), h('div', { class: 'list__meta' }, dateTime(n.createdAt))),
        read.has(n.id) ? null : h('span', { class: 'dot', 'aria-label': 'unread' }))))
        : empty('No notices yet.')));
}

async function paymentsPage(): Promise<HTMLDivElement> {
  const student = currentStudent();
  const [ledger, { installments }] = await Promise.all([
    apiData(`students/${student.id}/ledger`, isLedgerResponse),
    apiData('installments', isAllocatedInstallmentsResponse)
  ]);
  const kinds: Record<PaymentKind, string> = { payment: 'Payment', discount: 'Discount', refund: 'Refund', correction: 'Adjustment' };
  return h('div', { class: 'stack stack--lg' },
    pageHead('Payments', 'What you have paid and what is still due.'),
    h('div', { class: 'grid grid--stats' },
      h('div', { class: 'card stat' }, h('span', { class: 'stat__label' }, 'Course fees'), h('span', { class: 'stat__value' }, money(student.feesCharged))),
      h('div', { class: 'card stat' }, h('span', { class: 'stat__label' }, 'Paid'), h('span', { class: 'stat__value stat__value--success' }, money(student.paid)),
        student.discount ? h('span', { class: 'stat__hint' }, `plus ${money(student.discount)} discount`) : null),
      h('div', { class: 'card stat' }, h('span', { class: 'stat__label' }, 'Balance due'), h('span', { class: ['stat__value', student.balance > 0 ? 'stat__value--danger' : 'stat__value--success'] }, money(student.balance)))),
    installments.length ? h('section', { class: 'card' },
      h('div', { class: 'card__head' }, h('h2', 'Installment plan')),
      h('ul', { class: 'list' }, installments.map(i => h('li', { class: 'list__item' },
        h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, date(i.dueDate)), h('div', { class: 'list__meta' }, i.status === 'paid' ? 'Paid' : `${money(i.remaining)} left`)),
        h('div', { class: 'list__end' }, h('div', { class: 'strong money' }, money(i.amount)), badge(i.status, STATUS_TONE[i.status])))))) : null,
    h('section', { class: 'card' },
      h('div', { class: 'card__head' }, h('h2', 'History')),
      ledger.entries.length ? h('ul', { class: 'list' }, [...ledger.entries].reverse().map(e => h('li', { class: 'list__item' },
        h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, kinds[e.kind]), h('div', { class: 'list__meta' }, [date(e.date), e.method, e.note].filter(Boolean).join(' · '))),
        h('div', { class: 'list__end money strong' }, money(Math.abs(e.amount))))))
        : empty('No payments recorded yet.')),
    h('p', { class: 'form-note' }, `Payments are recorded by the office. Questions? Call ${CENTER.phone}.`));
}

async function noticesPage(): Promise<HTMLDivElement> {
  const list = await loadNotices();
  const read = new Set(store.get('readNotifs', [], isStringArray));
  const page = h('div', { class: 'stack stack--lg' },
    pageHead('Notices', 'Messages from the office and your teachers.'),
    h('section', { class: 'card card--flush' }, list.length ? list.map(n => h('article', { class: ['notice', !read.has(n.id) && 'notice--unread'] },
      n.imageUrl ? h('img', { class: 'notice__img', src: n.imageUrl, alt: '' }) : null,
      h('div', { class: 'grow' },
        h('div', { class: 'notice__title' }, n.title),
        h('p', { class: 'notice__body' }, n.body),
        h('div', { class: 'faint small' }, dateTime(n.createdAt)))))
      : empty('No notices yet.')));
  // Opening the page marks everything as read (per device).
  store.set('readNotifs', [...new Set([...read, ...list.map(n => n.id)])].slice(-500));
  setCount('notices', 0);
  return page;
}

async function attendancePage(): Promise<HTMLDivElement> {
  const { attendance } = await apiData('attendance', isAttendanceResponse);
  const counted = attendance.slice(0, 30);
  const attended = counted.filter(a => a.status === 'present' || a.status === 'late').length;
  return h('div', { class: 'stack stack--lg' },
    pageHead('Attendance', counted.length ? `You attended ${attended} of your last ${counted.length} classes.` : 'Your class attendance will appear here.'),
    h('section', { class: 'card' }, attendance.length
      ? h('ul', { class: 'list' }, attendance.map(a => h('li', { class: 'list__item' },
        h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, date(a.date)), h('div', { class: 'list__meta' }, [courseName(a.course_id), a.notes].filter(Boolean).join(' · '))),
        badge(a.status, STATUS_TONE[a.status]))))
      : empty('No attendance recorded yet.')));
}

function coursePage(): HTMLDivElement {
  const student = currentStudent();
  const enrolled = student.enrolledDate ? date(student.enrolledDate) : '—';
  return h('div', { class: 'stack stack--lg' },
    pageHead('My course', `Enrolled ${enrolled}`),
    h('section', { class: 'card stack' },
      h('h2', { class: 'card__title' }, 'Your schedule'),
      h('dl', { class: 'kv' },
        h('dt', 'Days'), h('dd', student.classDays || 'Not set yet'),
        h('dt', 'Time'), h('dd', student.classTime || 'Not set yet'),
        h('dt', 'Student ID'), h('dd', student.studentId || '—')),
      h('p', { class: 'form-note' }, 'To change your schedule, talk to the office.')),
    student.courses.map(id => {
      const c = COURSES[id];
      if (!c) return null;
      return h('section', { class: 'card stack' },
        h('div', { class: 'row row--between' }, h('h2', { class: 'card__title' }, c.name), badge(c.category, 'primary')),
        h('p', { class: 'muted small' }, [c.duration, c.sessions, money(c.totalFee)].filter(Boolean).join(' · ')),
        c.features?.length ? h('ul', { class: 'features' }, c.features.map(f => h('li', f))) : null);
    }));
}

async function calendarPage(): Promise<HTMLDivElement> {
  const { calendar } = await apiData('calendar', isCalendarResponse);
  const today = todayIn();
  const upcoming = calendar.filter(c => c.date >= today);
  return h('div', { class: 'stack stack--lg' },
    pageHead('Calendar', 'Exams, events and holidays.'),
    h('section', { class: 'card' }, upcoming.length
      ? h('ul', { class: 'list' }, upcoming.map(c => h('li', { class: 'list__item' },
        h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, `${date(c.date)} · ${c.title}`), c.desc ? h('div', { class: 'list__meta' }, c.desc) : null),
        badge(c.type || '', c.type === 'holiday' ? 'warning' : c.type === 'exam' ? 'danger' : 'primary'))))
      : empty('Nothing coming up.')));
}

async function servicesPage(): Promise<HTMLDivElement> {
  const { services } = await apiData('services', isServicesResponse);
  return h('div', { class: 'stack stack--lg' },
    pageHead('Services', 'Useful links from the center.'),
    services.length
      ? h('div', { class: 'grid' }, services.map(s => h('a', { class: 'card link-row stack stack--sm', href: s.url, target: s.url.startsWith('#') ? null : '_blank', rel: 'noopener noreferrer' },
        h('div', { class: 'strong' }, s.name), s.desc ? h('p', { class: 'muted small' }, s.desc) : null)))
      : h('div', { class: 'card' }, empty('No links yet.')));
}

function contactPage(): HTMLDivElement {
  const wa = CENTER.whatsapp ? `https://wa.me/${CENTER.whatsapp.replace(/\D/g, '')}` : '';
  return h('div', { class: 'stack stack--lg' },
    pageHead('Contact', 'Questions about classes, fees or your account.'),
    h('section', { class: 'card stack' },
      h('h2', { class: 'card__title' }, CENTER.name),
      h('dl', { class: 'kv' },
        h('dt', 'Address'), h('dd', CENTER.address),
        h('dt', 'Phone'), h('dd', h('a', { href: `tel:${CENTER.phone.replace(/[^\d+]/g, '')}` }, CENTER.phone)),
        h('dt', 'Email'), h('dd', h('a', { href: `mailto:${CENTER.email}` }, CENTER.email))),
      wa ? h('div', { class: 'row' }, h('a', { class: 'btn btn--primary', href: wa, target: '_blank', rel: 'noopener noreferrer' }, 'Message us on WhatsApp')) : null));
}

function accountPage(): HTMLDivElement {
  const student = currentStudent();
  const theme = store.get('loomis-theme', 'teal', isTheme);
  return h('div', { class: 'stack stack--lg' },
    pageHead('Account'),
    h('section', { class: 'card stack' },
      h('div', { class: 'profile-head' }, h('div', { class: 'avatar avatar--lg' }, student.firstName[0].toUpperCase()),
        h('div', h('h2', fullName(student)), h('p', { class: 'muted small' }, student.email))),
      h('dl', { class: 'kv' }, h('dt', 'Student ID'), h('dd', student.studentId || '—'), h('dt', 'Phone'), h('dd', student.phone || '—'), h('dt', 'Courses'), h('dd', courseNames(student.courses))),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', 'data-action': 'change-password' }, 'Change password'),
        h('button', { type: 'button', class: 'btn btn--ghost', 'data-action': 'logout' }, 'Sign out'))),
    h('section', { class: 'card stack' },
      h('h2', { class: 'card__title' }, 'Appearance'),
      h('div', { class: 'swatches', role: 'group', 'aria-label': 'Colour theme' }, THEMES.map(t =>
        h('button', { type: 'button', class: `swatch swatch--${t}`, 'aria-label': t, 'aria-pressed': String(t === theme), 'data-action': 'theme', 'data-theme': t })))));
}

type MoreKey = 'course' | 'calendar' | 'services' | 'contact' | 'account';
type MorePage = () => HTMLElement | Promise<HTMLElement>;
const MORE: Record<MoreKey, readonly [string, string, MorePage]> = {
  course: ['My course', 'book', coursePage],
  calendar: ['Calendar', 'calendar', calendarPage],
  services: ['Services', 'more', servicesPage],
  contact: ['Contact', 'message', contactPage],
  account: ['Account', 'settings', accountPage]
};
const MORE_KEYS: readonly MoreKey[] = ['course', 'calendar', 'services', 'contact', 'account'];

function isMoreKey(value: string): value is MoreKey {
  return MORE_KEYS.some(key => key === value);
}

function morePage(sub: string): HTMLElement | Promise<HTMLElement> {
  if (isMoreKey(sub)) return MORE[sub][2]();
  return h('div', { class: 'stack stack--lg' }, pageHead('More'),
    h('section', { class: 'card' }, h('ul', { class: 'list' }, MORE_KEYS.map(key => {
      const [label, ic] = MORE[key];
      return h('li', { class: 'list__item' },
        h('a', { class: 'list__main link-row row', href: `#more/${key}` }, icon(ic), h('span', { class: 'list__title' }, label)));
    }))));
}

function maintenancePage(): void {
  render(document.body, h('main', { class: 'fullpage' }, h('div', { class: 'fullpage__box' },
    h('h1', 'We’ll be right back'),
    h('p', `The student portal is under maintenance. Please check again soon. Questions? Call ${CENTER.phone}.`),
    h('a', { class: 'btn', href: '/' }, 'Back to sign in'))));
}

// ---------------------------------------------------------------- boot

applyTheme(store.get('loomis-theme', 'teal', isTheme));
const authenticatedUser = await getMe();
if (!authenticatedUser) window.location.replace('/');
else if (authenticatedUser.role !== 'student') window.location.replace('/admin-dashboard.html');
else if (!isStudent(authenticatedUser)) window.location.replace('/');
else if ((await apiData('settings/maintenance', isMaintenanceResponse).catch(() => ({ enabled: false }))).enabled) maintenancePage();
else {
  me = authenticatedUser;
  const view = mountShell({ user: authenticatedUser, subtitle: 'Student', nav: [
    { id: 'home', label: 'Home', icon: 'home' }, { id: 'payments', label: 'Payments', icon: 'money' },
    { id: 'notices', label: 'Notices', icon: 'bell' }, { id: 'attendance', label: 'Attendance', icon: 'check' },
    { id: 'more', label: 'More', icon: 'more' }
  ] });
  startRouter(view, { home: homePage, payments: paymentsPage, notices: noticesPage, attendance: attendancePage, more: morePage }, { fallback: 'home' });
  delegate(document.body, {
    ...shellActions,
    theme: el => {
      const theme = el.dataset.theme;
      if (!theme || !isTheme(theme)) return;
      applyTheme(theme);
      document.querySelectorAll('.swatch').forEach(s => s.setAttribute('aria-pressed', String(s === el)));
    },
    slide: el => {
      const root = el.closest('.slides');
      if (!(root instanceof HTMLElement)) return;
      slideshowControls.get(root)?.(Number(el.dataset.index) || 0);
    }
  });
  loadNotices().catch(() => {});
  registerServiceWorker();
}
