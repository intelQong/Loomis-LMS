// App shell shared by the staff and student apps: sidebar (bottom tab bar on phones),
// hash router, icons, and the account dialogs.
import { h, $, $$, render, type Child } from './dom.js';
import { api, logout } from './api.js';
import { openDialog, field, submitForm, closeDialog, toast } from './ui.js';
import { fullName } from './format.js';
import type { SerializedUser } from '../../../functions/_lib/model.js';

interface NavItem {
  id: string;
  label: string;
  icon: string;
}

type Route = (argument: string, isCurrent: () => boolean) => HTMLElement | Promise<HTMLElement>;
type Routes = Readonly<Record<string, Route>>;

const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  money: 'M2 6h20v12H2zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M6 12h.01M18 12h.01',
  check: 'M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0',
  calendar: 'M3 6h18v15H3zM16 2v4M8 2v4M3 10h18',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM20 17v4H6.5',
  more: 'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2M19 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2M5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16M21 21l-4.35-4.35',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9'
};

function isIconName(name: string): name is keyof typeof ICONS {
  return Object.prototype.hasOwnProperty.call(ICONS, name);
}

export function icon(name: string): SVGSVGElement {
  return h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    h('path', { d: isIconName(name) ? ICONS[name] : ICONS.more }));
}

// Builds the page frame and returns the element views render into.
export function mountShell({ user, subtitle, nav }: { user: SerializedUser; subtitle: string; nav: NavItem[] }): HTMLElement {
  const navEl = h('nav', { class: 'nav', 'aria-label': 'Main' },
    nav.map(item => h('a', { class: 'nav__item', href: `#${item.id}`, dataset: { nav: item.id } },
      icon(item.icon), h('span', item.label), h('b', { class: 'nav__count', hidden: true, dataset: { count: item.id } }))));
  const view = h('div', { class: 'main__inner', id: 'view' });
  const brand = h('a', { class: 'brand', href: '#' }, h('img', { src: '/assets/logo.svg', alt: '' }),
    h('span', 'Loomis LMS', h('span', { class: 'brand__sub' }, subtitle)));
  const me = h('div', { class: 'me' },
    h('div', { class: 'avatar' }, (user.firstName || '?')[0].toUpperCase()),
    h('div', { class: 'me__text' }, h('div', { class: 'me__name' }, fullName(user)), h('div', { class: 'me__role' }, user.isSuperAdmin ? 'Super admin' : user.role)));

  render(document.body,
    h('div', { id: 'site-banner' }),
    h('div', { class: 'app' },
      h('aside', { class: 'sidebar' }, brand, navEl,
        h('div', { class: 'sidebar__foot' }, me,
          h('button', { type: 'button', class: 'btn btn--ghost btn--sm', 'data-action': 'logout' }, icon('logout'), 'Sign out'))),
      h('div', { class: 'app__body' },
        h('header', { class: 'topbar' }, brand.cloneNode(true),
          h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Sign out', 'data-action': 'logout' }, icon('logout'))),
        h('main', { class: 'main' }, view),
        h('footer', { class: 'brand-credit' }, 'Developed by ',
          h('a', { href: 'https://www.acuqo.com/' }, 'Acuqo Technology')))));
  return view;
}

export function setCount(navId: string, n: number): void {
  const el = $(`[data-count="${navId}"]`);
  if (!el) return;
  el.hidden = !n;
  el.textContent = n > 99 ? '99+' : String(n || '');
}

export function siteBanner(text: string): void {
  const el = $('#site-banner');
  if (el) render(el, text ? h('div', { class: 'site-banner' }, text) : null);
}

// Hash router: '#student/abc' → routes.student(view, 'abc'). `navOf` maps a route to the
// nav item it belongs under. Renders are numbered so a slow page can't overwrite a newer one.
export function startRouter(
  view: HTMLElement,
  routes: Routes,
  { fallback, navOf = name => name }: { fallback: string; navOf?: (route: string) => string }
): { reload: () => Promise<void> } {
  let current = 0;
  async function go(): Promise<void> {
    const [name, ...rest] = decodeURIComponent(window.location.hash.slice(1)).split('/');
    const route = Object.prototype.hasOwnProperty.call(routes, name) ? name : fallback;
    const ticket = ++current;
    $$('.nav__item').forEach(a => {
      if (a.dataset.nav === navOf(route)) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    render(view, h('div', { class: 'loading' }, 'Loading…'));
    window.scrollTo(0, 0);
    try {
      const content = await routes[route](rest.join('/'), () => ticket === current);
      if (ticket === current) render(view, content);
    } catch (err) {
      console.error(err);
      const message = err instanceof Error && err.message ? err.message : 'Could not load this page.';
      if (ticket === current) render(view, h('div', { class: 'banner banner--danger' }, message));
    }
  }
  window.addEventListener('hashchange', go);
  go();
  return { reload: go };
}

export function pageHead(title: string, subtitle?: string, ...actions: Child[]): HTMLDivElement {
  return h('div', { class: 'page-head' },
    h('div', h('h1', title), subtitle ? h('p', subtitle) : null),
    actions.length ? h('div', { class: 'row' }, actions) : null);
}

export function changePasswordDialog(): void {
  const form = h('form', { class: 'form', novalidate: true },
    field('Current password', h('input', { name: 'currentPassword', type: 'password', autocomplete: 'current-password', required: true })),
    field('New password', h('input', { name: 'newPassword', type: 'password', autocomplete: 'new-password', minlength: 8, required: true }), 'At least 8 characters.'),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Cancel'),
      h('button', { class: 'btn btn--primary' }, 'Change password')));
  form.addEventListener('submit', event => {
    event.preventDefault();
    submitForm(form, async values => {
      await api('auth/change-password', { method: 'POST', body: values });
      closeDialog(form);
      toast('Password changed. Other devices were signed out.', 'success');
    });
  });
  openDialog({ title: 'Change password', body: form });
}

export const shellActions = {
  logout: () => logout(),
  'change-password': () => changePasswordDialog()
};
