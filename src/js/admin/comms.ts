// Messages to students, announcement banners, the academic calendar and service links.
import { h, asForm, type DelegatedHandler } from '../core/dom.js';
import {
  api,
  apiData,
  isAnnouncementsResponse,
  isCalendarResponse,
  isNotificationsResponse,
  isServicesResponse,
  isStaffResponse,
  type Announcement,
  type Notification,
  type Student
} from '../core/api.js';
import { openDialog, closeDialog, field, submitForm, toast, empty, badge, confirmAction, readImage } from '../core/ui.js';
import { date, dateTime, fullName } from '../core/format.js';
import { courseName, courseOptions } from '../core/catalog.js';
import { pageHead } from '../core/shell.js';
import { isAdmin, loadStudents } from './state.js';

type TabKey = 'messages' | 'announcements' | 'calendar' | 'services';
type TabEntry = readonly [string, () => Promise<HTMLElement>];
let tab: TabKey = 'messages';
const reload = () => window.dispatchEvent(new HashChangeEvent('hashchange'));

function imageInput(name = 'imageUrl', value = ''): HTMLDivElement {
  const hidden = h('input', { type: 'hidden', name, value });
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', 'aria-label': 'Upload image' });
  const url = h('input', { type: 'url', placeholder: 'or paste an https:// image link', value: value.startsWith('data:') ? '' : value, 'aria-label': 'Image link' });
  const preview = h('img', { class: 'notice__img', alt: '', hidden: !value, src: value });
  file.addEventListener('change', async () => {
    try {
      hidden.value = await readImage(file.files?.[0]);
      preview.src = hidden.value;
      preview.hidden = !hidden.value;
      url.value = '';
    } catch (err) {
      file.value = '';
      toast(err instanceof Error ? err.message : 'Could not read the image.', 'error');
    }
  });
  url.addEventListener('input', () => { hidden.value = url.value.trim(); preview.hidden = true; });
  return h('div', { class: 'stack stack--sm' }, h('div', { class: 'row' }, preview, h('div', { class: 'grow stack stack--sm' }, file, url)), hidden);
}

// ---------------------------------------------------------------- compose

export async function composeDialog(
  { targetType, student }: { targetType?: Notification['targetType']; student?: Student } = {}
): Promise<void> {
  const students = student ? [student] : await loadStudents();
  const audience = h('select', { name: 'targetType', value: targetType || (isAdmin() ? 'all' : 'assigned') },
    isAdmin() ? h('option', { value: 'all' }, 'All students') : null,
    isAdmin() ? h('option', { value: 'course' }, 'Everyone in a course') : null,
    h('option', { value: 'assigned' }, isAdmin() ? "A faculty member's students" : 'All my students'),
    h('option', { value: 'individual' }, 'One student'));
  const course = field('Course', h('select', { name: 'targetCourseId' }, courseOptions()));
  const staffPick = field('Faculty', h('select', { name: 'targetFacultyId' }));
  const one = field('Student', h('select', { name: 'targetUserId', value: student?.id || '' },
    students.filter(s => s.status === 'active').map(s => h('option', { value: s.id }, `${fullName(s)} · ${s.studentId}`))));
  const sync = () => {
    course.hidden = audience.value !== 'course';
    staffPick.hidden = !(audience.value === 'assigned' && isAdmin());
    one.hidden = audience.value !== 'individual';
    [course, staffPick, one].forEach(f => f.querySelectorAll('select').forEach(sel => { sel.disabled = Boolean(f.hidden); }));
  };
  audience.addEventListener('change', sync);

  // Faculty names for the "faculty's students" picker.
  if (isAdmin()) {
    const { staff } = await apiData('staff', isStaffResponse);
    const staffSelect = staffPick.querySelector('select');
    if (staffSelect instanceof HTMLSelectElement) {
      staffSelect.replaceChildren(...staff.filter(s => s.role === 'faculty').map(s => h('option', { value: s.id }, fullName(s))));
    }
    if (!staff.some(s => s.role === 'faculty')) audience.querySelector('[value="assigned"]')?.remove();
  }

  const form = h('form', { class: 'form', novalidate: true },
    h('div', { class: 'form-grid' }, field('Send to', audience), course, staffPick, one),
    field('Title', h('input', { name: 'title', required: true, maxlength: 120 })),
    field('Message', h('textarea', { name: 'body', required: true, maxlength: 4000, rows: 5 })),
    field('Image (optional)', imageInput()),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Cancel'),
      h('button', { class: 'btn btn--primary' }, 'Send')));
  sync();
  form.addEventListener('submit', event => {
    event.preventDefault();
    submitForm(form, async values => {
      await api('notifications', { method: 'POST', body: values });
      closeDialog(form);
      toast('Message sent.', 'success');
      if (window.location.hash.startsWith('#comms')) reload();
    });
  });
  openDialog({ title: student ? `Message ${fullName(student)}` : 'New message', body: form, wide: true });
}

// ---------------------------------------------------------------- page

const AUDIENCE = (n: Notification): string => ({
  all: 'All students',
  course: `Course: ${courseName(n.targetCourseId)}`,
  assigned: 'Faculty’s students',
  individual: 'One student'
}[n.targetType] || n.targetType);

async function messagesTab(): Promise<HTMLElement> {
  const { notifications } = await apiData('notifications', isNotificationsResponse);
  return notifications.length
    ? h('div', notifications.map(n => h('div', { class: 'notice' },
      n.imageUrl ? h('img', { class: 'notice__img', src: n.imageUrl, alt: '' }) : null,
      h('div', { class: 'grow' },
        h('div', { class: 'row row--between' }, h('div', { class: 'notice__title' }, n.title), badge(AUDIENCE(n), 'primary')),
        h('div', { class: 'notice__body' }, n.body),
        h('div', { class: 'row row--between' }, h('span', { class: 'faint small' }, dateTime(n.createdAt)),
          h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'data-action': 'delete-message', 'data-id': n.id }, 'Delete'))))))
    : empty('No messages sent yet.');
}

const GRADIENTS = {
  'Deep teal': 'linear-gradient(135deg, #0f5e7a 0%, #0a3a4a 100%)',
  Indigo: 'linear-gradient(135deg, #4338ca 0%, #312e81 100%)',
  Sunset: 'linear-gradient(135deg, #c2410c 0%, #9a3412 100%)',
  Forest: 'linear-gradient(135deg, #047857 0%, #064e3b 100%)'
};

function announcementDialog(ad?: Announcement): void {
  const a: Partial<Announcement> = ad || {};
  const form = h('form', { class: 'form', novalidate: true },
    field('Title', h('input', { name: 'title', required: true, maxlength: 120, value: a.title || '' })),
    field('Text', h('textarea', { name: 'body', maxlength: 1000, rows: 3 }, a.body || '')),
    h('div', { class: 'form-grid' },
      field('Link', h('input', { name: 'linkUrl', type: 'url', placeholder: 'https://', value: a.linkUrl || '' })),
      field('Link text', h('input', { name: 'linkText', maxlength: 40, value: a.linkText || 'Learn more' })),
      field('Video (YouTube or Vimeo link)', h('input', { name: 'videoUrl', type: 'url', value: a.videoUrl || '' })),
      field('Background', h('select', { name: 'bgGradient', value: a.bgGradient || GRADIENTS['Deep teal'] },
        Object.entries(GRADIENTS).map(([label, value]) => h('option', { value }, label))))),
    field('Image (optional)', imageInput('imageUrl', a.imageUrl || '')),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Cancel'),
      h('button', { class: 'btn btn--primary' }, ad ? 'Save' : 'Publish')));
  form.addEventListener('submit', event => {
    event.preventDefault();
    submitForm(form, async values => {
      await api(ad ? `announcements/${ad.id}` : 'announcements', { method: ad ? 'PATCH' : 'POST', body: values });
      closeDialog(form);
      toast(ad ? 'Announcement updated.' : 'Announcement published.', 'success');
      reload();
    });
  });
  openDialog({ title: ad ? 'Edit announcement' : 'New announcement', body: form, wide: true });
}

let announcements: Announcement[] = [];
async function announcementsTab(): Promise<HTMLElement> {
  ({ announcements } = await apiData('announcements', isAnnouncementsResponse));
  return h('div', { class: 'stack' },
    h('div', { class: 'row row--end' }, h('button', { type: 'button', class: 'btn btn--primary', 'data-action': 'new-announcement' }, '+ New announcement')),
    announcements.length
      ? h('ul', { class: 'list' }, announcements.map(a => h('li', { class: 'list__item' },
        h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, a.title), h('div', { class: 'list__meta' }, `${a.videoUrl ? 'Video · ' : a.imageUrl ? 'Image · ' : ''}${date(a.createdAt)}`)),
        h('button', { type: 'button', class: 'btn btn--sm', 'data-action': 'edit-announcement', 'data-id': a.id }, 'Edit'),
        h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'data-action': 'delete-announcement', 'data-id': a.id }, 'Delete'))))
      : empty('No announcements. Students see these as banners on their home page.'));
}

async function calendarTab(): Promise<HTMLElement> {
  const { calendar } = await apiData('calendar', isCalendarResponse);
  const form = h('form', { class: 'form-grid', 'data-action': 'add-calendar', novalidate: true },
    field('Title', h('input', { name: 'title', required: true, maxlength: 120 })),
    field('Date', h('input', { name: 'date', type: 'date', required: true })),
    field('Type', h('select', { name: 'type' }, ['event', 'exam', 'holiday'].map(t => h('option', { value: t }, t[0].toUpperCase() + t.slice(1))))),
    field('Details', h('input', { name: 'desc', maxlength: 300 })),
    h('div', { class: 'form-actions span-2' }, h('button', { class: 'btn btn--primary' }, 'Add to calendar')));
  return h('div', { class: 'stack' }, form,
    calendar.length
      ? h('ul', { class: 'list' }, calendar.map(c => h('li', { class: 'list__item' },
        h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, `${date(c.date)} · ${c.title}`), h('div', { class: 'list__meta' }, c.desc || '')),
        badge(c.type || '', c.type === 'holiday' ? 'warning' : c.type === 'exam' ? 'danger' : 'primary'),
        h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'data-action': 'delete-calendar', 'data-id': c.id }, 'Delete'))))
      : empty('Nothing on the calendar.'));
}

async function servicesTab(): Promise<HTMLElement> {
  const { services } = await apiData('services', isServicesResponse);
  const form = h('form', { class: 'form-grid', 'data-action': 'add-service', novalidate: true },
    field('Name', h('input', { name: 'name', required: true, maxlength: 80 })),
    field('Link', h('input', { name: 'url', type: 'url', required: true, placeholder: 'https://' })),
    h('div', { class: 'span-2' }, field('Description', h('input', { name: 'desc', maxlength: 300 }))),
    h('div', { class: 'form-actions span-2' }, h('button', { class: 'btn btn--primary' }, 'Add link')));
  return h('div', { class: 'stack' }, form,
    services.length
      ? h('ul', { class: 'list' }, services.map(s => h('li', { class: 'list__item' },
        h('div', { class: 'list__main' }, h('div', { class: 'list__title' }, s.name), h('div', { class: 'list__meta' }, s.url)),
        h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'data-action': 'delete-service', 'data-id': s.id }, 'Delete'))))
      : empty('No links yet. Students see these under Services.'));
}

const TABS: Record<TabKey, TabEntry> = {
  messages: ['Messages', messagesTab],
  announcements: ['Announcements', announcementsTab],
  calendar: ['Calendar', calendarTab],
  services: ['Services', servicesTab]
};

export async function commsPage(): Promise<HTMLDivElement> {
  const tabs: ReadonlyArray<readonly [TabKey, TabEntry]> = isAdmin()
    ? [
      ['messages', TABS.messages], ['announcements', TABS.announcements],
      ['calendar', TABS.calendar], ['services', TABS.services]
    ]
    : [['messages', TABS.messages]];
  if (!tabs.some(([key]) => key === tab)) tab = 'messages';
  const selectedTab = tabs.find(([key]) => key === tab)?.[1] || TABS.messages;
  return h('div', { class: 'stack stack--lg' },
    pageHead(isAdmin() ? 'Communication' : 'Messages', isAdmin() ? 'Messages, banners, the calendar and student links.' : 'Messages you have sent to your students.',
      h('button', { type: 'button', class: 'btn btn--primary', 'data-action': 'compose' }, 'New message')),
    h('div', { class: 'card' },
      tabs.length > 1 ? h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([key, [label]]) =>
        h('button', { type: 'button', class: 'tab', role: 'tab', 'aria-selected': String(tab === key), 'data-action': 'comms-tab', 'data-tab': key }, label))) : null,
      await selectedTab[1]()));
}

async function removeThing(path: string, what: string): Promise<void> {
  if (!await confirmAction(`Delete this ${what}?`, { confirmLabel: 'Delete', danger: true })) return;
  await api(path, { method: 'DELETE' });
  toast(`${what[0].toUpperCase()}${what.slice(1)} deleted.`);
  reload();
}

async function addFromForm(form: HTMLFormElement, path: string, message: string): Promise<unknown> {
  return submitForm(form, async values => {
    await api(path, { method: 'POST', body: values });
    toast(message, 'success');
    reload();
  });
}

export const commsActions: Record<string, DelegatedHandler> = {
  compose: () => composeDialog(),
  'comms-tab': el => {
    const selected = el.dataset.tab;
    if (selected === 'messages' || selected === 'announcements' || selected === 'calendar' || selected === 'services') {
      tab = selected;
      reload();
    }
  },
  'delete-message': el => removeThing(`notifications/${el.dataset.id}`, 'message'),
  'new-announcement': () => announcementDialog(),
  'edit-announcement': el => announcementDialog(announcements.find(a => a.id === el.dataset.id)),
  'delete-announcement': el => removeThing(`announcements/${el.dataset.id}`, 'announcement'),
  'add-calendar': element => addFromForm(asForm(element), 'calendar', 'Added to the calendar.'),
  'delete-calendar': el => removeThing(`calendar/${el.dataset.id}`, 'calendar entry'),
  'add-service': element => addFromForm(asForm(element), 'services', 'Link added.'),
  'delete-service': el => removeThing(`services/${el.dataset.id}`, 'link')
};
