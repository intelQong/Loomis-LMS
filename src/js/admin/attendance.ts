// Phone-first attendance: today's classes, then a tap-to-mark roster.
import { h, $, $$, asButton, asInput, type DelegatedHandler } from '../core/dom.js';
import {
  apiData,
  isAttendanceAlertsResponse,
  isAttendanceResponse,
  isAttendanceSaveResponse,
  isTodayAttendanceResponse,
  type Student
} from '../core/api.js';
import { empty, toast } from '../core/ui.js';
import { fullName, todayIn } from '../core/format.js';
import { courseName } from '../core/catalog.js';
import { pageHead } from '../core/shell.js';
import { isAdmin, loadStudents } from './state.js';
import type { AttendanceResponseRecord, AttendanceStatus } from '../../../functions/_lib/model.js';

const STATUSES: ReadonlyArray<readonly [AttendanceStatus, string, string]> = [
  ['present', 'P', 'Present'], ['absent', 'A', 'Absent'], ['late', 'L', 'Late'], ['excused', 'E', 'Excused']
];
let dirty = false;
window.addEventListener('beforeunload', (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); });

function isAttendanceStatus(value: string | undefined): value is AttendanceStatus {
  return value === 'present' || value === 'absent' || value === 'late' || value === 'excused';
}

export async function attendancePage(): Promise<HTMLDivElement> {
  dirty = false;
  const [today, { alerts }] = await Promise.all([
    apiData('attendance/today', isTodayAttendanceResponse),
    apiData('attendance/alerts', isAttendanceAlertsResponse)
  ]);
  const dayLabel = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Asia/Dhaka' }).format(new Date());
  return h('div', { class: 'stack stack--lg' },
    pageHead('Today', `${dayLabel} · ${today.classes.length} ${today.classes.length === 1 ? 'class' : 'classes'}`),
    alerts.length ? h('div', { class: 'banner banner--danger' },
      `${alerts.length} ${alerts.length === 1 ? 'student has' : 'students have'} been absent 3+ times in two weeks: `,
      alerts.slice(0, 4).map((a, i) => [i ? ', ' : '', h('a', { href: `#student/${a.studentId}` }, `${a.name} (${a.absences})`)]),
      alerts.length > 4 ? ` and ${alerts.length - 4} more` : '') : null,
    today.classes.length
      ? h('div', { class: 'stack stack--sm' }, today.classes.map(c => h('a', { class: 'class-card', href: `#roster/${encodeURIComponent(`${c.courseId}|${c.classTime}`)}` },
        h('div', { class: 'class-card__time' }, c.classTime || '—'),
        h('div', { class: 'grow' }, h('div', { class: 'strong' }, courseName(c.courseId)), h('div', { class: 'muted small' }, `${c.studentIds.length} students`)),
        c.marked ? h('span', { class: 'badge badge--success' }, '✓ Marked') : h('span', { class: 'btn btn--primary btn--sm' }, 'Mark'))))
      : h('div', { class: 'card' }, empty(`No classes are scheduled for ${today.weekday}. Class days come from each student's schedule.`)),
    h('a', { class: 'class-card', href: '#roster/all' },
      h('div', { class: 'class-card__time' }, 'Any'),
      h('div', { class: 'grow' }, h('div', { class: 'strong' }, isAdmin() ? 'All active students' : 'All my students'), h('div', { class: 'muted small' }, 'For make-up classes or students without a schedule')),
      h('span', { class: 'btn btn--sm' }, 'Open')));
}

function row(student: Student, record?: AttendanceResponseRecord): HTMLDivElement {
  const status = record?.status || 'present';
  return h('div', { class: 'att-row', dataset: { student: student.id, status } },
    h('div', h('div', { class: 'strong' }, fullName(student)), h('div', { class: 'faint small' }, student.studentId)),
    h('div', { class: 'seg', role: 'group', 'aria-label': `Attendance for ${fullName(student)}` },
      STATUSES.map(([value, short, label]) => h('button', {
        type: 'button', 'data-action': 'mark', 'data-status': value, 'aria-pressed': String(status === value), title: label, 'aria-label': label
      }, short))),
    h('div', { class: 'att-row__note' }, h('input', { 'aria-label': `Note for ${fullName(student)}`, placeholder: 'Note (optional)', value: record?.notes || '', maxlength: 500, 'data-input': 'att-note' })));
}

function summary(): void {
  const counts: Record<AttendanceStatus, number> = { present: 0, absent: 0, late: 0, excused: 0 };
  $$('.att-row').forEach(r => {
    const status = r.dataset.status;
    if (isAttendanceStatus(status)) counts[status] += 1;
  });
  const el = $('#att-summary');
  if (el) el.textContent = `${counts.present} present · ${counts.absent} absent · ${counts.late} late${counts.excused ? ` · ${counts.excused} excused` : ''}`;
}

export async function rosterPage(key: string): Promise<HTMLDivElement> {
  dirty = false;
  const date = todayIn();
  const students = (await loadStudents({ force: true })).filter(s => s.status === 'active');
  let courseId = '';
  let title = isAdmin() ? 'All active students' : 'All my students';
  let list = students;
  if (key !== 'all') {
    const [cid, time] = key.split('|');
    const { classes } = await apiData('attendance/today', isTodayAttendanceResponse);
    const cls = classes.find(c => c.courseId === cid && c.classTime === time);
    courseId = cid;
    title = `${courseName(cid)}${time ? ` · ${time}` : ''}`;
    list = cls ? students.filter(s => cls.studentIds.includes(s.id)) : [];
  }
  const { attendance } = await apiData(
    `attendance?date=${date}&courseId=${encodeURIComponent(courseId)}`,
    isAttendanceResponse
  );
  const saved = new Map<string, AttendanceResponseRecord>();
  for (const record of attendance) {
    if (record.student_id) saved.set(record.student_id, record);
  }

  const page = h('div', { class: 'stack' },
    h('a', { href: '#attendance', class: 'small' }, '← Today'),
    pageHead(title, saved.size ? 'Already marked today — changes overwrite.' : 'Everyone starts as present. Tap who is absent or late.',
      h('button', { type: 'button', class: 'btn btn--sm', 'data-action': 'mark-all' }, 'All present')),
    h('div', { class: 'card' }, list.length
      ? h('div', { class: 'roster', id: 'roster', dataset: { course: courseId } }, list.map(s => row(s, saved.get(s.id))))
      : empty('No students in this class.')),
    list.length ? h('div', { class: 'sticky-actions' },
      h('span', { class: 'small muted', id: 'att-summary' }),
      h('button', { type: 'button', class: 'btn btn--primary', 'data-action': 'save-attendance' }, 'Save attendance')) : null);
  queueMicrotask(summary);
  return page;
}

function setStatus(rowEl: HTMLElement, status: AttendanceStatus): void {
  rowEl.dataset.status = status;
  $$('[data-status]', rowEl).forEach(button => {
    if (button instanceof HTMLButtonElement) button.setAttribute('aria-pressed', String(button.dataset.status === status));
  });
}

export const attendanceActions: Record<string, DelegatedHandler> = {
  mark: el => {
    const rowElement = el.closest('.att-row');
    if (!(rowElement instanceof HTMLElement) || !isAttendanceStatus(el.dataset.status)) return;
    setStatus(rowElement, el.dataset.status);
    dirty = true;
    summary();
  },
  'mark-all': () => {
    $$('.att-row').forEach(r => setStatus(r, 'present'));
    dirty = true;
    summary();
  },
  'att-note': () => { dirty = true; },
  'save-attendance': async el => {
    const roster = $('#roster');
    if (!roster) return;
    const date = todayIn();
    const button = asButton(el);
    const records = $$('.att-row', roster).map(r => {
      const note = $('input', r);
      if (!note) throw new Error('The attendance note field is missing.');
      return {
        studentId: r.dataset.student || '',
        date,
        courseId: roster.dataset.course || '',
        status: isAttendanceStatus(r.dataset.status) ? r.dataset.status : 'present',
        notes: asInput(note).value
      };
    });
    button.disabled = true;
    try {
      const { saved } = await apiData('attendance', isAttendanceSaveResponse, { method: 'POST', body: { records } });
      dirty = false;
      toast(`Attendance saved for ${saved} students.`, 'success');
      window.location.hash = 'attendance';
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save attendance.', 'error');
    } finally {
      button.disabled = false;
    }
  }
};
