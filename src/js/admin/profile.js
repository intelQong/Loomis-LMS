// One page for everything about a student: details, balance, ledger, plan, attendance.
import { h, $ } from '../core/dom.js';
import { api } from '../core/api.js';
import { badge, empty, STATUS_TONE, confirmAction, toast, openDialog, field, submitForm, closeDialog } from '../core/ui.js';
import { money, date, fullName } from '../core/format.js';
import { courseName, courseNames } from '../core/catalog.js';
import { isAdmin, loadStaff, staffName, invalidateStudents } from './state.js';
import { recordEntry, editPlan } from './money.js';
import { studentDialog, reviewDialog } from './students.js';
import { composeDialog } from './comms.js';

const KIND_LABEL = { payment: 'Payment', discount: 'Discount', refund: 'Refund', correction: 'Correction' };
let current = null; // { student, ledger, plan, attendance, tab }

function ledgerView() {
  const { entries } = current.ledger;
  if (!entries.length) return empty('No payments recorded yet.');
  const rows = [...entries].reverse().map(e => h('tr',
    h('td', h('div', { class: 'strong' }, KIND_LABEL[e.kind]), h('div', { class: 'faint small' }, [e.method, e.note].filter(Boolean).join(' · '))),
    h('td', { 'data-label': 'Date' }, date(e.date)),
    h('td', { 'data-label': 'Amount', class: ['right money', e.kind === 'refund' ? 'amount-out' : 'amount-in'] },
      `${e.kind === 'refund' || (e.kind === 'correction' && e.amount < 0) ? '+' : '−'}${money(Math.abs(e.amount))}`),
    h('td', { 'data-label': 'Balance', class: 'right money' }, money(e.balanceAfter)),
    h('td', { 'data-label': 'By' }, e.recordedByName || '—'),
    h('td', { class: 'right' }, isAdmin() && e.kind !== 'correction'
      ? h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'data-action': 'correct-entry', 'data-entry': e.id }, 'Correct…')
      : null)));
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table table--stack' },
    h('thead', h('tr', h('th', 'Entry'), h('th', 'Date'), h('th', { class: 'right' }, 'Amount'), h('th', { class: 'right' }, 'Balance after'), h('th', 'Recorded by'), h('th'))),
    h('tbody', rows,
      h('tr', h('td', h('div', { class: 'strong' }, 'Course fees'), h('div', { class: 'faint small' }, courseNames(current.student.courses))),
        h('td', { 'data-label': 'Date' }, date(current.student.enrolledDate)),
        h('td', { 'data-label': 'Amount', class: 'right money' }, money(current.ledger.feesCharged)),
        h('td', { 'data-label': 'Balance', class: 'right money' }, money(current.ledger.feesCharged)), h('td'), h('td')))));
}

function planView() {
  const plan = current.plan;
  return h('div', { class: 'stack' },
    plan.length
      ? h('div', { class: 'table-wrap' }, h('table', { class: 'table table--stack' },
        h('thead', h('tr', h('th', 'Due'), h('th', { class: 'right' }, 'Amount'), h('th', { class: 'right' }, 'Still due'), h('th', 'Status'))),
        h('tbody', plan.map(i => h('tr',
          h('td', date(i.dueDate)),
          h('td', { 'data-label': 'Amount', class: 'right money' }, money(i.amount)),
          h('td', { 'data-label': 'Still due', class: 'right money' }, money(i.remaining)),
          h('td', { 'data-label': 'Status' }, badge(i.status, STATUS_TONE[i.status])))))))
      : empty('No payment plan. The full balance is due.'),
    isAdmin() ? h('div', { class: 'row row--end' }, h('button', { type: 'button', class: 'btn', 'data-action': 'edit-plan' }, plan.length ? 'Edit plan' : 'Create plan')) : null);
}

function attendanceView() {
  const records = current.attendance;
  if (!records.length) return empty('No attendance recorded yet.');
  const counted = records.slice(0, 30);
  const present = counted.filter(r => r.status === 'present' || r.status === 'late').length;
  return h('div', { class: 'stack' },
    h('p', { class: 'muted small' }, `Attended ${present} of the last ${counted.length} recorded classes (${Math.round((present / counted.length) * 100)}%).`),
    h('ul', { class: 'list' }, records.map(r => h('li', { class: 'list__item' },
      h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, date(r.date)), h('div', { class: 'list__meta' }, [courseName(r.course_id), r.notes].filter(Boolean).join(' · '))),
      h('div', { class: 'list__end' }, badge(r.status, STATUS_TONE[r.status]))))));
}

const TABS = { ledger: ['Ledger', ledgerView], plan: ['Payment plan', planView], attendance: ['Attendance', attendanceView] };

function tabsView() {
  return h('div', { class: 'card', id: 'profile-tabs' },
    h('div', { class: 'tabs', role: 'tablist' }, Object.entries(TABS).map(([key, [label]]) =>
      h('button', { type: 'button', class: 'tab', role: 'tab', 'aria-selected': String(current.tab === key), 'data-action': 'profile-tab', 'data-tab': key }, label))),
    TABS[current.tab][1]());
}

export async function profilePage(id) {
  const [studentRes, ledger, planRes, attRes] = await Promise.all([
    api(`students/${id}`), api(`students/${id}/ledger`), api(`installments?userId=${id}`), api(`students/${id}/attendance`), loadStaff()
  ]);
  const s = studentRes.student;
  current = { student: s, ledger, plan: planRes.installments, attendance: attRes.attendance, tab: current?.student?.id === id ? current.tab : 'ledger' };
  const due = s.balance > 0;

  const actions = [
    s.status === 'pending' && isAdmin() ? h('button', { type: 'button', class: 'btn btn--primary', 'data-action': 'review', 'data-id': s.id }, 'Review signup') : null,
    isAdmin() && s.status !== 'pending' ? h('button', { type: 'button', class: 'btn btn--primary', 'data-action': 'pay', 'data-id': s.id }, 'Record payment') : null,
    isAdmin() ? h('button', { type: 'button', class: 'btn', 'data-action': 'ledger-entry', 'data-kind': 'discount' }, 'Discount') : null,
    h('button', { type: 'button', class: 'btn', 'data-action': 'message-student' }, 'Message'),
    h('button', { type: 'button', class: 'btn', 'data-action': 'edit-student' }, 'Edit'),
    isAdmin() ? h('details', { class: 'more' },
      h('summary', { class: 'btn' }, 'More'),
      h('div', { class: 'more__menu' },
        h('button', { type: 'button', class: 'btn btn--ghost btn--block', 'data-action': 'ledger-entry', 'data-kind': 'refund' }, 'Refund'),
        h('button', { type: 'button', class: 'btn btn--ghost btn--block', 'data-action': 'reset-password' }, 'Reset password'),
        s.status === 'active' ? h('button', { type: 'button', class: 'btn btn--ghost btn--block', 'data-action': 'set-status', 'data-status': 'suspended' }, 'Suspend') : null,
        s.status === 'suspended' ? h('button', { type: 'button', class: 'btn btn--ghost btn--block', 'data-action': 'set-status', 'data-status': 'active' }, 'Reactivate') : null)) : null
  ];

  return h('div', { class: 'stack stack--lg' },
    h('a', { href: '#students', class: 'small' }, '← All students'),
    h('div', { class: 'card' },
      h('div', { class: 'row row--between' },
        h('div', { class: 'profile-head' },
          h('div', { class: 'avatar avatar--lg' }, (s.firstName || '?')[0].toUpperCase()),
          h('div', { class: 'stack stack--sm' },
            h('div', { class: 'row' }, h('h1', fullName(s)), badge(s.status, STATUS_TONE[s.status])),
            h('div', { class: 'profile-head__meta' },
              h('span', s.studentId || '—'), h('span', courseNames(s.courses)), h('span', `Faculty: ${staffName(s.assignedFacultyId)}`),
              h('span', s.classDays || s.classTime ? `${s.classDays} ${s.classTime}`.trim() : 'No schedule'),
              h('span', s.phone || s.email)))),
        h('div', { class: ['balance', due ? 'balance--due' : 'balance--clear'] },
          h('span', { class: 'muted small' }, due ? 'Balance due' : 'Balance'), h('span', { class: 'balance__value' }, money(s.balance)))),
      h('div', { class: 'row', 'data-profile-actions': '' }, actions)),
    tabsView());
}

const reload = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

export const profileActions = {
  'profile-tab': el => {
    current.tab = el.dataset.tab;
    $('#profile-tabs').replaceWith(tabsView());
  },
  'ledger-entry': el => recordEntry(current.student, el.dataset.kind).then(reload),
  'correct-entry': el => {
    const entry = current.ledger.entries.find(e => e.id === el.dataset.entry);
    return recordEntry(current.student, 'correction', { correcting: entry }).then(reload);
  },
  'edit-plan': () => editPlan(current.student, current.plan).then(reload),
  'edit-student': () => studentDialog(current.student).then(reload),
  'message-student': () => composeDialog({ targetType: 'individual', student: current.student }),
  review: async el => {
    const student = current?.student?.id === el.dataset.id ? current.student : (await api(`students/${el.dataset.id}`)).student;
    return reviewDialog(student).then(reload);
  },
  'set-status': async el => {
    const status = el.dataset.status;
    const verb = status === 'suspended' ? 'Suspend' : 'Reactivate';
    if (!await confirmAction(`${verb} ${fullName(current.student)}?${status === 'suspended' ? ' They will be signed out and unable to sign in.' : ''}`, { confirmLabel: verb, danger: status === 'suspended' })) return;
    await api(`students/${current.student.id}`, { method: 'PATCH', body: { status } });
    invalidateStudents();
    toast(`${fullName(current.student)} ${status === 'suspended' ? 'suspended' : 'reactivated'}.`, 'success');
    reload();
  },
  'reset-password': () => {
    const form = h('form', { class: 'form', novalidate: true },
      h('p', { class: 'muted' }, `Set a new password for ${fullName(current.student)}. They will be signed out everywhere. Only do this after confirming who is asking.`),
      field('New password', h('input', { name: 'newPassword', type: 'text', minlength: 8, required: true, autocomplete: 'new-password' }), 'At least 8 characters.'),
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Cancel'),
        h('button', { class: 'btn btn--primary' }, 'Reset password')));
    form.addEventListener('submit', event => {
      event.preventDefault();
      submitForm(form, async values => {
        await api(`students/${current.student.id}/reset-password`, { method: 'POST', body: values });
        closeDialog(form);
        toast('Password reset.', 'success');
      });
    });
    openDialog({ title: 'Reset password', body: form });
  }
};
