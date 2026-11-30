// The front desk: find a student fast, and see what needs doing today.
import { h, $, render } from '../core/dom.js';
import { api } from '../core/api.js';
import { empty, badge } from '../core/ui.js';
import { money, date, dateTime, greeting, fullName } from '../core/format.js';
import { courseName, courseNames } from '../core/catalog.js';
import { icon, setCount } from '../core/shell.js';
import { state, loadStudents } from './state.js';
import { matches } from './students.js';

function card(title, count, body, link) {
  return h('section', { class: 'card' },
    h('div', { class: 'card__head' }, h('h2', title, count !== undefined ? h('span', { class: 'count' }, ` · ${count}`) : null),
      link ? h('a', { href: link[0], class: 'small' }, link[1]) : null),
    body);
}

export async function deskPage() {
  const [students, summary, today, logs] = await Promise.all([
    loadStudents({ force: true }),
    api('money/summary'),
    api('attendance/today'),
    api('admin/logs?limit=8')
  ]);
  const pending = students.filter(s => s.status === 'pending');
  const active = students.filter(s => s.status === 'active');
  const dues = summary.owing.filter(o => o.overdue || o.dueSoon);
  const unmarked = today.classes.filter(c => !c.marked);
  setCount('students', pending.length);

  const searchResults = h('div', { class: 'search__results', hidden: true, id: 'desk-results' });
  const search = h('div', { class: 'search hero-search' },
    icon('search'),
    h('input', { type: 'search', placeholder: 'Find a student — name, ID, phone or email', 'aria-label': 'Find a student', 'data-input': 'desk-search', autocomplete: 'off', autofocus: true }),
    searchResults);

  return h('div', { class: 'stack stack--lg' },
    h('div', { class: 'page-head' },
      h('div', h('h1', `${greeting()}, ${state.user.firstName}`), h('p', new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Dhaka' }).format(new Date()))),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn btn--primary', 'data-action': 'add-student' }, '+ Add student'))),
    search,
    h('div', { class: 'grid grid--stats' },
      h('a', { class: 'card stat link-row', href: '#money' }, h('span', { class: 'stat__label' }, 'Collected this month'), h('span', { class: 'stat__value stat__value--success' }, money(summary.collected))),
      h('a', { class: 'card stat link-row', href: '#money' }, h('span', { class: 'stat__label' }, 'Outstanding'), h('span', { class: 'stat__value stat__value--danger' }, money(summary.outstanding))),
      h('a', { class: 'card stat link-row', href: '#students' }, h('span', { class: 'stat__label' }, 'Active students'), h('span', { class: 'stat__value' }, String(active.length))),
      h('a', { class: 'card stat link-row', href: '#attendance' }, h('span', { class: 'stat__label' }, 'Classes today'), h('span', { class: 'stat__value' }, `${today.classes.length - unmarked.length}/${today.classes.length}`), h('span', { class: 'stat__hint' }, 'marked'))),
    h('div', { class: 'grid grid--3' },
      card('Waiting for approval', pending.length, pending.length
        ? h('ul', { class: 'list' }, pending.slice(0, 6).map(s => h('li', { class: 'list__item' },
          h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, fullName(s)), h('div', { class: 'list__meta' }, `${courseNames(s.courses)} · ${date(s.createdAt)}`)),
          h('button', { type: 'button', class: 'btn btn--sm btn--primary', 'data-action': 'review', 'data-id': s.id }, 'Review'))))
        : empty('No signups waiting.')),
      card('Fees due', dues.length, dues.length
        ? h('ul', { class: 'list' }, dues.slice(0, 6).map(o => h('li', { class: 'list__item' },
          h('a', { class: 'list__main link-row', href: `#student/${o.studentId}` },
            h('div', { class: 'list__title' }, o.name),
            h('div', { class: 'list__meta' }, `${money(o.nextDueAmount)} ${o.overdue ? 'overdue since' : 'due'} ${date(o.nextDueDate)}`)),
          h('button', { type: 'button', class: 'btn btn--sm', 'data-action': 'pay', 'data-id': o.studentId }, 'Pay'))))
        : empty('Nothing overdue or due this week.'), ['#money', 'All balances']),
      card('Attendance today', undefined, today.classes.length
        ? h('ul', { class: 'list' }, today.classes.map(c => h('li', { class: 'list__item' },
          h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, `${c.classTime || 'No time'} · ${courseName(c.courseId)}`), h('div', { class: 'list__meta' }, `${c.studentIds.length} students`)),
          c.marked ? badge('marked', 'success') : badge('not marked', 'warning'))))
        : empty(`No classes scheduled for ${today.weekday}.`), ['#attendance', 'Open'])),
    card('Recent activity', undefined, logs.logs.length
      ? h('ul', { class: 'list' }, logs.logs.map(l => h('li', { class: 'list__item' },
        h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, l.details || l.action), h('div', { class: 'list__meta' }, `${l.admin_email} · ${dateTime(l.created_at)}`)))))
      : empty('Nothing yet.'), state.user.isSuperAdmin ? ['#settings', 'Audit log'] : null));
}

export const deskActions = {
  'desk-search': input => {
    const box = $('#desk-results');
    const q = input.value.trim();
    if (!q) { box.hidden = true; return; }
    const found = (state.students || []).filter(s => matches(s, q)).slice(0, 8);
    render(box, found.length
      ? found.map(s => h('a', { href: `#student/${s.id}` },
        h('span', h('strong', fullName(s)), h('span', { class: 'faint small' }, ` ${s.studentId}`)),
        h('span', { class: 'small muted' }, s.balance > 0 ? `${money(s.balance)} due` : s.status)))
      : h('p', { class: 'empty' }, `No student matches “${q}”.`));
    box.hidden = false;
  }
};
