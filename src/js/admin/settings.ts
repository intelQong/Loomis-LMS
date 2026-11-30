// Account, site switches, and (super admin) user roles and the audit log.
import { h, type DelegatedHandler } from '../core/dom.js';
import {
  api,
  apiData,
  isAdminUsersResponse,
  isLogsResponse,
  isMaintenanceResponse
} from '../core/api.js';
import { openDialog, closeDialog, field, submitForm, toast, badge, confirmAction, empty } from '../core/ui.js';
import { dateTime, fullName } from '../core/format.js';
import { pageHead } from '../core/shell.js';
import { currentUser, state, isAdmin } from './state.js';
import type { SerializedUser, UserRole } from '../../../functions/_lib/model.js';

const reload = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
let users: SerializedUser[] = [];

function isUserRole(value: string): value is UserRole {
  return value === 'student' || value === 'faculty' || value === 'admin';
}

export async function settingsPage(): Promise<HTMLDivElement> {
  const user = currentUser();
  const sections = [
    h('section', { class: 'card stack' },
      h('h2', { class: 'card__title' }, 'Your account'),
      h('dl', { class: 'kv' }, h('dt', 'Name'), h('dd', fullName(user)), h('dt', 'Email'), h('dd', user.email), h('dt', 'Role'), h('dd', user.isSuperAdmin ? 'Super admin' : user.role)),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', 'data-action': 'change-password' }, 'Change password')))
  ];

  if (isAdmin()) {
    const { enabled } = await apiData('settings/maintenance', isMaintenanceResponse);
    sections.push(h('section', { class: 'card stack' },
      h('div', { class: 'toggle' },
        h('div', h('h2', { class: 'card__title' }, 'Maintenance mode'),
          h('p', { class: 'muted small' }, enabled ? 'On — students see a maintenance page. Staff can still work.' : 'Off — the student portal is open.')),
        h('button', { type: 'button', class: ['btn', enabled ? 'btn--danger' : ''], 'data-action': 'toggle-maintenance', 'data-enabled': String(enabled) }, enabled ? 'Turn off' : 'Turn on'))),
      h('section', { class: 'card stack' },
        h('h2', { class: 'card__title' }, 'This device'),
        h('p', { class: 'muted small' }, 'If this browser shows an old version of the app, clear its offline copy and reload.'),
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', 'data-action': 'clear-cache' }, 'Clear offline copy and reload'))));
  }

  if (user.isSuperAdmin) {
    const [{ users: list }, { logs }] = await Promise.all([
      apiData('admin/users', isAdminUsersResponse),
      apiData('admin/logs?limit=200', isLogsResponse)
    ]);
    users = list;
    sections.push(
      h('section', { class: 'card card--flush' },
        h('div', { class: 'card__head' }, h('h2', 'People and roles'), h('span', { class: 'small muted' }, 'Only you (super admin) can change roles.')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table table--stack' },
          h('thead', h('tr', h('th', 'Name'), h('th', 'Email'), h('th', 'Status'), h('th', 'Role'), h('th'))),
          h('tbody', users.map(u => h('tr',
            h('td', fullName(u)),
            h('td', { 'data-label': 'Email' }, u.email),
            h('td', { 'data-label': 'Status' }, badge(u.status, u.status === 'active' ? 'success' : u.status === 'pending' ? 'warning' : 'danger')),
            h('td', { 'data-label': 'Role' }, u.isSuperAdmin ? badge('super admin', 'primary')
              : h('select', { 'aria-label': `Role for ${fullName(u)}`, 'data-change': 'set-role', 'data-id': u.id, value: u.role },
                ['student', 'faculty', 'admin'].map(r => h('option', { value: r }, r[0].toUpperCase() + r.slice(1))))),
            h('td', { class: 'right' }, h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'data-action': 'reset-user-password', 'data-id': u.id }, 'Reset password')))))))),
      h('section', { class: 'card card--flush' },
        h('div', { class: 'card__head' }, h('h2', 'Audit log'), h('span', { class: 'small muted' }, 'Last 200 actions')),
        logs.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table table--stack' },
          h('thead', h('tr', h('th', 'When'), h('th', 'Who'), h('th', 'Action'), h('th', 'Details'))),
          h('tbody', logs.map(l => h('tr',
            h('td', dateTime(l.created_at)),
            h('td', { 'data-label': 'Who' }, l.admin_email),
            h('td', { 'data-label': 'Action' }, h('code', l.action)),
            h('td', { 'data-label': 'Details' }, l.details || '—')))))) : empty('No activity yet.')));
  }

  return h('div', { class: 'stack stack--lg' }, pageHead('Settings'), sections);
}

export const settingsActions: Record<string, DelegatedHandler> = {
  'toggle-maintenance': async el => {
    const enable = el.dataset.enabled !== 'true';
    if (enable && !await confirmAction('Turn on maintenance mode? Students will not be able to use the portal until you turn it off.', { confirmLabel: 'Turn on', danger: true })) return;
    await api('settings/maintenance', { method: 'PUT', body: { enabled: enable } });
    toast(`Maintenance mode ${enable ? 'on' : 'off'}.`, enable ? 'error' : 'success');
    reload();
  },
  'clear-cache': async () => {
    const regs = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistrations() : [];
    await Promise.all(regs.map(r => r.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
    window.location.reload();
  },
  'set-role': async el => {
    if (!(el instanceof HTMLSelectElement)) return;
    const user = users.find(u => u.id === el.dataset.id);
    if (!user || !isUserRole(el.value)) return;
    if (!await confirmAction(`Make ${fullName(user)} ${el.value === 'admin' ? 'an admin' : `a ${el.value}`}?`, { confirmLabel: 'Change role' })) {
      el.value = user.role;
      return;
    }
    try {
      await api(`admin/users/${user.id}`, { method: 'PATCH', body: { role: el.value } });
      toast('Role updated.', 'success');
      state.staff = null;
      reload();
    } catch (err) {
      el.value = user.role;
      toast(err instanceof Error ? err.message : 'Could not update the role.', 'error');
    }
  },
  'reset-user-password': el => {
    const user = users.find(u => u.id === el.dataset.id);
    if (!user) return;
    const form = h('form', { class: 'form', novalidate: true },
      h('p', { class: 'muted' }, `New password for ${fullName(user)} (${user.email}). They will be signed out everywhere.`),
      field('New password', h('input', { name: 'newPassword', type: 'text', minlength: 8, required: true, autocomplete: 'new-password' }), 'At least 8 characters.'),
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Cancel'),
        h('button', { class: 'btn btn--primary' }, 'Reset password')));
    form.addEventListener('submit', event => {
      event.preventDefault();
      submitForm(form, async values => {
        await api(`admin/users/${user.id}`, { method: 'PATCH', body: values });
        closeDialog(form);
        toast('Password reset.', 'success');
      });
    });
    openDialog({ title: 'Reset password', body: form });
  }
};
