// Student list, add/edit forms, and the one-step Review (approve) dialog.
import { h, $, render, type DelegatedHandler } from '../core/dom.js';
import { api, apiData, isStudentResponse, type Student } from '../core/api.js';
import { openDialog, closeDialog, field, submitForm, toast, empty, badge, STATUS_TONE } from '../core/ui.js';
import { money, fullName, todayIn } from '../core/format.js';
import { COURSES, courseNames, courseOptions, courseFee } from '../core/catalog.js';
import { pageHead } from '../core/shell.js';
import { state, isAdmin, loadStudents, loadStaff, staffName, invalidateStudents } from './state.js';

let filters: { q: string; course: string; status: string } = { q: '', course: '', status: '' };

export function matches(student: Student, q: string): boolean {
  const hay = `${student.firstName} ${student.lastName} ${student.email} ${student.phone} ${student.studentId}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every(word => hay.includes(word));
}

function studentRows(students: Student[]): HTMLTableRowElement[] {
  return students.map(s => h('tr',
    h('td', h('a', { class: 'cell-link', href: `#student/${s.id}` }, fullName(s)),
      h('div', { class: 'faint small' }, s.studentId || s.email)),
    h('td', { 'data-label': 'Courses' }, courseNames(s.courses)),
    h('td', { 'data-label': 'Faculty' }, staffName(s.assignedFacultyId)),
    h('td', { 'data-label': 'Status' }, badge(s.status, STATUS_TONE[s.status])),
    h('td', { 'data-label': 'Balance', class: 'right money' }, s.balance > 0 ? money(s.balance) : h('span', { class: 'faint' }, 'Paid')),
    h('td', { class: 'right' }, s.status === 'pending' && isAdmin()
      ? h('button', { type: 'button', class: 'btn btn--sm btn--primary', 'data-action': 'review', 'data-id': s.id }, 'Review')
      : null)));
}

function renderTable(container: HTMLElement, students: Student[]): void {
  const list = students.filter(s => (!filters.q || matches(s, filters.q))
    && (!filters.course || s.courses.includes(filters.course))
    && (!filters.status || s.status === filters.status));
  render(container, list.length
    ? h('div', { class: 'table-wrap' }, h('table', { class: 'table table--stack' },
      h('thead', h('tr', h('th', 'Student'), h('th', 'Courses'), h('th', 'Faculty'), h('th', 'Status'), h('th', { class: 'right' }, 'Balance'), h('th'))),
      h('tbody', studentRows(list))))
    : empty(students.length ? 'No students match these filters.' : 'No students yet.'));
}

export async function studentsPage(): Promise<HTMLDivElement> {
  const [students] = await Promise.all([loadStudents({ force: true }), loadStaff()]);
  const container = h('div');
  const pending = students.filter(s => s.status === 'pending').length;
  const page = h('div', { class: 'stack' },
    pageHead(isAdmin() ? 'Students' : 'My students',
      `${students.length} total${pending ? ` · ${pending} waiting for approval` : ''}`,
      h('button', { type: 'button', class: 'btn btn--primary', 'data-action': 'add-student' }, '+ Add student')),
    h('div', { class: 'filters' },
      h('input', { type: 'search', placeholder: 'Search name, ID, phone or email', 'aria-label': 'Search students', value: filters.q, 'data-input': 'filter-students', name: 'q' }),
      h('select', { 'aria-label': 'Course', 'data-change': 'filter-students', name: 'course', value: filters.course },
        h('option', { value: '' }, 'All courses'), courseOptions()),
      h('select', { 'aria-label': 'Status', 'data-change': 'filter-students', name: 'status', value: filters.status },
        h('option', { value: '' }, 'All statuses'), ['pending', 'active', 'suspended'].map(st => h('option', { value: st }, st[0].toUpperCase() + st.slice(1))))),
    h('div', { class: 'card card--flush' }, container));
  renderTable(container, students);
  page.dataset.studentsPage = '';
  return page;
}

function facultySelect(selected: string | null | undefined): HTMLSelectElement {
  return h('select', { name: 'assignedFacultyId', value: selected || '' },
    h('option', { value: '' }, 'Unassigned'),
    (state.staff || []).map(s => h('option', { value: s.id }, `${s.firstName} ${s.lastName}${s.role === 'admin' ? ' (admin)' : ''}`)));
}

// Add (no student) or Edit (student given). Resolves with the saved student.
export async function studentDialog(student?: Student): Promise<Student | undefined> {
  await loadStaff();
  return new Promise<Student | undefined>(resolve => {
    const editing = Boolean(student);
    const s = student;
    const form = h('form', { class: 'form', novalidate: true },
      h('div', { class: 'form-grid' },
        field('First name', h('input', { name: 'firstName', required: true, value: s?.firstName || '', autocomplete: 'off' })),
        field('Last name', h('input', { name: 'lastName', required: true, value: s?.lastName || '', autocomplete: 'off' })),
        editing ? null : field('Email', h('input', { name: 'email', type: 'email', required: true, autocomplete: 'off' })),
        field('Phone', h('input', { name: 'phone', type: 'tel', value: s?.phone || '' })),
        editing ? null : field('Temporary password', h('input', { name: 'password', type: 'text', minlength: 8, required: true, autocomplete: 'new-password' }), 'Give this to the student; they can change it later.'),
        field('Student ID', h('input', { name: 'studentId', value: s?.studentId || '', placeholder: editing ? '' : 'Auto' })),
        isAdmin() || !editing ? h('div', { class: 'span-2' }, field('Courses', h('select', { name: 'courses', multiple: true, required: true }, courseOptions(s?.courses || [])),
          editing ? 'Changing courses resets the fee to the catalog price.' : 'Hold Ctrl (or ⌘) to choose more than one.')) : null,
        isAdmin() ? field('Faculty', facultySelect(s?.assignedFacultyId)) : null,
        field('Enrolled on', h('input', { name: 'enrolledDate', type: 'date', value: (s?.enrolledDate || todayIn()).slice(0, 10) })),
        field('Class days', h('input', { name: 'classDays', value: s?.classDays || 'Sat, Mon, Wed', placeholder: 'Sat, Mon, Wed' })),
        field('Class time', h('input', { name: 'classTime', value: s?.classTime || '', placeholder: '5:00 PM' }))),
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Cancel'),
        h('button', { class: 'btn btn--primary' }, editing ? 'Save changes' : 'Add student')));

    form.addEventListener('submit', event => {
      event.preventDefault();
      submitForm(form, async values => {
        if (editing) {
          if (!s) return;
          // Send only what changed, so an edit never blanks a field it didn't show.
          const body: Record<string, unknown> = {};
          const existingValues: Record<string, unknown> = {
            firstName: s.firstName,
            lastName: s.lastName,
            email: s.email,
            phone: s.phone,
            studentId: s.studentId,
            assignedFacultyId: s.assignedFacultyId,
            classDays: s.classDays,
            classTime: s.classTime
          };
          for (const [key, value] of Object.entries(values)) {
            const before = key === 'courses' ? s.courses
              : key === 'enrolledDate' ? s.enrolledDate.slice(0, 10)
                : existingValues[key] ?? '';
            if (JSON.stringify(value) !== JSON.stringify(before)) body[key] = value;
          }
          if (!Object.keys(body).length) { closeDialog(form); return; }
          const { student: saved } = await apiData(`students/${s.id}`, isStudentResponse, { method: 'PATCH', body });
          finish(saved, 'Student updated.');
        } else {
          const { student: saved } = await apiData('students', isStudentResponse, { method: 'POST', body: values });
          finish(saved, `${fullName(saved)} added.`);
        }
      });
    });
    function finish(saved: Student, message: string): void {
      invalidateStudents();
      closeDialog(form);
      toast(message, 'success');
      resolve(saved);
    }
    openDialog({ title: editing ? `Edit ${fullName(s)}` : 'Add student', body: form, wide: true });
  });
}

// Approve a signup and set everything up in one step.
export async function reviewDialog(student: Student): Promise<Student | undefined> {
  await loadStaff();
  return new Promise<Student | undefined>(resolve => {
    const schedule = COURSES[student.courses[0]]?.defaultSchedule;
    const courses = h('select', { name: 'courses', multiple: true, required: true }, courseOptions(student.courses));
    const fee = h('strong', money(courseFee(student.courses)));
    courses.addEventListener('change', () => { fee.textContent = money(courseFee([...courses.selectedOptions].map(o => o.value))); });
    const planCount = h('select', { name: 'installmentCount' },
      h('option', { value: '0' }, 'No plan (pay in full)'), [2, 3, 4, 6].map(n => h('option', { value: n }, `${n} monthly installments`)));

    const form = h('form', { class: 'form', novalidate: true },
      h('div', { class: 'kv' },
        h('dt', 'Name'), h('dd', fullName(student)),
        h('dt', 'Email'), h('dd', student.email),
        h('dt', 'Phone'), h('dd', student.phone || '—'),
        h('dt', 'Asked for'), h('dd', courseNames(student.courses))),
      h('div', { class: 'form-grid' },
        h('div', { class: 'span-2' }, field('Courses', courses)),
        field('Faculty', facultySelect('')),
        h('div', { class: 'field' }, h('span', { class: 'field__label' }, 'Course fee'), fee),
        field('Class days', h('input', { name: 'classDays', value: schedule?.days && schedule.days !== 'TBA' ? schedule.days : '', placeholder: 'Sat, Mon, Wed' })),
        field('Class time', h('input', { name: 'classTime', value: schedule?.time && schedule.time !== 'TBA' ? schedule.time : '', placeholder: '5:00 PM' })),
        field('Payment plan', planCount),
        field('First installment due', h('input', { name: 'firstDue', type: 'date', value: todayIn() }))),
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn btn--danger', 'data-reject': '' }, 'Reject'),
        h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Cancel'),
        h('button', { class: 'btn btn--primary' }, 'Approve')));

    form.querySelector<HTMLButtonElement>('[data-reject]')?.addEventListener('click', () => submitForm(form, async () => {
      await api(`students/${student.id}`, { method: 'PATCH', body: { status: 'suspended' } });
      invalidateStudents();
      closeDialog(form);
      toast(`${fullName(student)} rejected.`);
      resolve(undefined);
    }));
    form.addEventListener('submit', event => {
      event.preventDefault();
      submitForm(form, async values => {
        const count = Number(values.installmentCount);
        const { student: saved } = await apiData(`students/${student.id}/approve`, isStudentResponse, { method: 'POST', body: {
          courses: values.courses, assignedFacultyId: values.assignedFacultyId, classDays: values.classDays, classTime: values.classTime,
          installments: count > 0 ? { count, firstDue: values.firstDue } : undefined
        } });
        invalidateStudents();
        closeDialog(form);
        toast(`${fullName(saved)} approved.`, 'success');
        resolve(saved);
      });
    });
    openDialog({ title: 'Review signup', body: form, wide: true });
  });
}

export const studentActions: Record<string, DelegatedHandler> = {
  'filter-students': el => {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return;
    filters = { ...filters, [el.name]: el.value };
    const page = $('[data-students-page]');
    const card = page ? $('.card', page) : null;
    if (card && state.students) renderTable(card, state.students);
  }
};
