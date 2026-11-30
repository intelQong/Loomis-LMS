// Sign in / create account.
import { h, $, $$, delegate, render, asForm } from '../core/dom.js';
import { api, apiData, getMe, isMaintenanceResponse, isUserResponse } from '../core/api.js';
import { submitForm, openDialog, field, showError } from '../core/ui.js';
import { courseOptions } from '../core/catalog.js';
import { registerServiceWorker } from '../core/pwa.js';
import type { SerializedUser } from '../../../functions/_lib/model.js';

type LoginTab = 'login' | 'signup';
const home = (user: SerializedUser): string => (user.role === 'student' ? '/student-dashboard.html' : '/admin-dashboard.html');

function showTab(name: LoginTab): void {
  $$('[data-action="tab"]').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.tab === name)));
  const login = $('#login');
  const signup = $('#signup');
  if (login) login.hidden = name !== 'login';
  if (signup) signup.hidden = name !== 'signup';
  $(`#${name} input`)?.focus();
}

function requireFields(form: HTMLFormElement, names: readonly string[]): boolean {
  for (const name of names) {
    const control = form.elements.namedItem(name);
    if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement)) {
      showError(form, { field: name, message: 'This field is required.' });
      return false;
    }
    const empty = control instanceof HTMLSelectElement && control.multiple
      ? control.selectedOptions.length === 0
      : !control.value.trim();
    if (empty) {
      showError(form, { field: name, message: 'This field is required.' });
      return false;
    }
  }
  return true;
}

delegate(document.body, {
  tab: el => {
    const selected = el.dataset.tab;
    if (selected === 'login' || selected === 'signup') showTab(selected);
  },

  'toggle-password': el => {
    const input = el.previousElementSibling;
    if (!(input instanceof HTMLInputElement)) return;
    input.type = input.type === 'password' ? 'text' : 'password';
    el.textContent = input.type === 'password' ? 'Show' : 'Hide';
  },

  login: element => {
    const form = asForm(element);
    if (!requireFields(form, ['email', 'password'])) return;
    return submitForm(form, async values => {
      const { user } = await apiData('auth/login', isUserResponse, { method: 'POST', body: values });
      window.location.replace(home(user));
    });
  },

  signup: element => {
    const form = asForm(element);
    if (!requireFields(form, ['firstName', 'lastName', 'email', 'courses', 'password'])) return;
    return submitForm(form, async values => {
      await api('auth/signup', { method: 'POST', body: values });
      render(form,
        h('div', { class: 'success-box' }, 'Account created. The office will approve it soon — then sign in with your email and password.'),
        h('button', { type: 'button', class: 'btn btn--primary btn--block', 'data-action': 'tab', 'data-tab': 'login' }, 'Back to sign in'));
    });
  },

  forgot: () => {
    const login = $('#login');
    const emailControl = login instanceof HTMLFormElement ? login.elements.namedItem('email') : null;
    const email = emailControl instanceof HTMLInputElement ? emailControl.value : '';
    const form = h('form', { class: 'form', novalidate: true },
      h('p', { class: 'muted' }, 'Enter your account email. The office will confirm it is you, then reset your password.'),
      field('Email', h('input', { name: 'email', type: 'email', required: true, value: email })),
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Cancel'),
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Send request')));
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!requireFields(form, ['email'])) return;
      submitForm(form, async values => {
        await api('auth/forgot-password', { method: 'POST', body: values });
        render(form, h('div', { class: 'success-box' }, 'Request sent. If this email has an account, the office will help you reset the password.'));
      });
    });
    openDialog({ title: 'Forgot password', body: form });
  }
});

const signupCourses = $('#signup-courses');
if (signupCourses instanceof HTMLSelectElement) render(signupCourses, courseOptions());
registerServiceWorker();

const [user, maintenance] = await Promise.all([
  getMe().catch(() => null),
  apiData('settings/maintenance', isMaintenanceResponse).catch(() => ({ enabled: false }))
]);
if (user) window.location.replace(home(user));
if (maintenance.enabled) {
  const banner = $('#site-banner');
  if (banner) render(banner, h('div', { class: 'site-banner' }, 'The student portal is under maintenance. Staff can still sign in.'));
}
