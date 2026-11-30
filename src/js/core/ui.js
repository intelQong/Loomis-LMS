// Shared UI pieces: dialogs, form values and errors, toasts, confirmations.
import { h, $, $$ } from './dom.js';

// ---------------------------------------------------------------- toasts

export function toast(message, type = 'info') {
  let region = $('#toasts');
  if (!region) {
    region = h('div', { id: 'toasts', class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(region);
  }
  const el = h('div', { class: `toast toast--${type}` }, message);
  region.append(el);
  setTimeout(() => el.remove(), type === 'error' ? 7000 : 4000);
}

// ---------------------------------------------------------------- dialogs

// Opens a native modal <dialog> (focus trap, Esc, backdrop for free). Returns the element;
// it removes itself when closed. `onClose` runs once with the dialog's returnValue.
export function openDialog({ title, body, wide = false, onClose } = {}) {
  const dialog = h('dialog', { class: ['dialog', wide && 'dialog--wide'], 'aria-labelledby': 'dialog-title' },
    h('header', { class: 'dialog__header' },
      h('h2', { id: 'dialog-title', class: 'dialog__title' }, title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', 'data-close': '' }, '×')),
    h('div', { class: 'dialog__body' }, body));
  dialog.addEventListener('click', event => {
    if (event.target === dialog || event.target.closest('[data-close]')) dialog.close('cancel');
  });
  dialog.addEventListener('close', () => {
    onClose?.(dialog.returnValue);
    dialog.remove();
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('[autofocus], input:not([type=hidden]), select, textarea')?.focus();
  return dialog;
}

export function closeDialog(el) {
  el.closest('dialog')?.close('done');
}

export function confirmAction(message, { confirmLabel = 'Confirm', danger = false } = {}) {
  return new Promise(resolve => {
    let answer = false;
    const yes = h('button', { type: 'button', class: ['btn', danger ? 'btn--danger' : 'btn--primary'] }, confirmLabel);
    const dialog = openDialog({
      title: 'Please confirm',
      body: [
        h('p', { class: 'dialog__text' }, message),
        h('div', { class: 'form-actions' },
          h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Cancel'), yes)
      ],
      onClose: () => resolve(answer)
    });
    yes.addEventListener('click', () => { answer = true; dialog.close('ok'); });
    yes.focus();
  });
}

// ---------------------------------------------------------------- forms

// { name: value } for every named control; multi-selects give arrays, checkboxes booleans.
export function formValues(form) {
  const values = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'select-multiple') values[el.name] = [...el.selectedOptions].map(o => o.value);
    else if (el.type === 'checkbox') values[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) values[el.name] = el.value; }
    else values[el.name] = el.value.trim();
  }
  return values;
}

export function clearErrors(form) {
  $$('[aria-invalid]', form).forEach(el => el.removeAttribute('aria-invalid'));
  $$('.field__error, .form-error', form).forEach(el => el.remove());
}

// Shows an API error next to the field it names, or at the bottom of the form.
export function showError(form, err) {
  clearErrors(form);
  const field = err.field && form.elements.namedItem(err.field);
  if (field && field.nodeType === 1) {
    field.setAttribute('aria-invalid', 'true');
    field.closest('.field')?.append(h('p', { class: 'field__error' }, err.message));
    field.focus();
  } else {
    const actions = $('.form-actions', form);
    const msg = h('p', { class: 'form-error', role: 'alert' }, err.message);
    actions ? actions.before(msg) : form.append(msg);
  }
}

// Runs an async submit with the form's buttons disabled; errors are shown in the form.
export async function submitForm(form, fn) {
  const buttons = $$('button', form);
  buttons.forEach(b => { b.disabled = true; });
  form.setAttribute('aria-busy', 'true');
  clearErrors(form);
  try {
    return await fn(formValues(form));
  } catch (err) {
    showError(form, err);
    return undefined;
  } finally {
    buttons.forEach(b => { b.disabled = false; });
    form.removeAttribute('aria-busy');
  }
}

// <label class="field"> with label text and a control (or several).
export function field(label, control, hint) {
  return h('label', { class: 'field' },
    h('span', { class: 'field__label' }, label),
    control,
    hint ? h('span', { class: 'field__hint' }, hint) : null);
}

export function empty(text) {
  return h('p', { class: 'empty' }, text);
}

export function badge(text, tone = 'muted') {
  return h('span', { class: `badge badge--${tone}` }, text);
}

export const STATUS_TONE = { active: 'success', pending: 'warning', suspended: 'danger', paid: 'success', due: 'warning', overdue: 'danger',
  present: 'success', absent: 'danger', late: 'warning', excused: 'muted' };

// Reads an image file into a data URL, refusing anything over `maxBytes`.
export function readImage(file, maxBytes = 700 * 1024) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve('');
    if (!/^image\/(png|jpe?g|gif|webp)$/.test(file.type)) return reject(new Error('Choose a PNG, JPG, GIF or WebP image.'));
    if (file.size > maxBytes) return reject(new Error(`Image is too large (max ${Math.round(maxBytes / 1024)} KB).`));
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the image.'));
    reader.readAsDataURL(file);
  });
}
