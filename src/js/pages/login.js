// Sign in / create account.
import { h, $, $$, delegate, render } from '../core/dom.js';
import { api, getMe } from '../core/api.js';
import { submitForm, openDialog, field, showError } from '../core/ui.js';
import { courseOptions } from '../core/catalog.js';
import { registerServiceWorker } from '../core/pwa.js';

const home = user => (user.role === 'student' ? '/student-dashboard.html' : '/admin-dashboard.html');

function showTab(name) {
  $$('[data-action="tab"]').forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.tab === name)));
  $('#login').hidden = name !== 'login';
  $('#signup').hidden = name !== 'signup';
  $(`#${name} input`)?.focus();
}

function requireFields(form, names) {
  for (const name of names) {
    const el = form.elements.namedItem(name);
    const empty = el.type === 'select-multiple' ? el.selectedOptions.length === 0 : !el.value.trim();
    if (empty) {
      showError(form, { field: name, message: 'This field is required.' });
      return false;
    }
  }
  return true;
}

delegate(document.body, {
  tab: el => showTab(el.dataset.tab),

  'toggle-password': el => {
    const input = el.previousElementSibling;
    input.type = input.type === 'password' ? 'text' : 'password';
    el.textContent = input.type === 'password' ? 'Show' : 'Hide';
  },

  login: form => {
    if (!requireFields(form, ['email', 'password'])) return;
    return submitForm(form, async values => {
      const { user } = await api('auth/login', { method: 'POST', body: values });
      window.location.replace(home(user));
    });
  },

  signup: form => {
    if (!requireFields(form, ['firstName', 'lastName', 'email', 'courses', 'password'])) return;
    return submitForm(form, async values => {
      await api('auth/signup', { method: 'POST', body: values });
      render(form,
        h('div', { class: 'success-box' }, 'Account created. The office will approve it soon — then sign in with your email and password.'),
        h('button', { type: 'button', class: 'btn btn--primary btn--block', 'data-action': 'tab', 'data-tab': 'login' }, 'Back to sign in'));
    });
  },

  forgot: () => {
    const form = h('form', { class: 'form', novalidate: true },
      h('p', { class: 'muted' }, 'Enter your account email. The office will confirm it is you, then reset your password.'),
      field('Email', h('input', { name: 'email', type: 'email', required: true, value: $('#login').elements.email.value })),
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

render($('#signup-courses'), courseOptions());
registerServiceWorker();

const [user, maintenance] = await Promise.all([getMe().catch(() => null), api('settings/maintenance').catch(() => ({}))]);
if (user) window.location.replace(home(user));
if (maintenance.enabled) {
  render($('#site-banner'), h('div', { class: 'site-banner' }, 'The student portal is under maintenance. Staff can still sign in.'));
}
