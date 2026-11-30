// Shared UI pieces: dialogs, form values and errors, toasts, confirmations.
import { h, $, $$, type Child } from './dom.js';

export type FormValue = string | boolean | string[];
export type FormValues = Record<string, FormValue>;

// ---------------------------------------------------------------- toasts

export function toast(message: string, type: 'info' | 'success' | 'error' = 'info'): void {
  let region = $('#toasts');
  if (!region) {
    region = h('div', { id: 'toasts', class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(region);
  }
  const el = h('div', { class: `toast toast--${type}` }, message);
  region.appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? 7000 : 4000);
}

// ---------------------------------------------------------------- dialogs

// Opens a native modal <dialog> (focus trap, Esc, backdrop for free). Returns the element;
// it removes itself when closed. `onClose` runs once with the dialog's returnValue.
export function openDialog({
  title,
  body,
  wide = false,
  onClose
}: {
  title?: string;
  body?: Child;
  wide?: boolean;
  onClose?: (returnValue: string) => void;
} = {}): HTMLDialogElement {
  const dialog = h('dialog', { class: ['dialog', wide && 'dialog--wide'], 'aria-labelledby': 'dialog-title' },
    h('header', { class: 'dialog__header' },
      h('h2', { id: 'dialog-title', class: 'dialog__title' }, title),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', 'data-close': '' }, '×')),
    h('div', { class: 'dialog__body' }, body));
  dialog.addEventListener('click', event => {
    if (event.target === dialog || (event.target instanceof Element && event.target.closest('[data-close]'))) {
      dialog.close('cancel');
    }
  });
  dialog.addEventListener('close', () => {
    onClose?.(dialog.returnValue);
    dialog.remove();
  }, { once: true });
  document.body.appendChild(dialog);
  dialog.showModal();
  const initialFocus = dialog.querySelector('[autofocus], input:not([type=hidden]), select, textarea');
  if (initialFocus instanceof HTMLElement) initialFocus.focus();
  return dialog;
}

export function closeDialog(el: HTMLElement): void {
  el.closest('dialog')?.close('done');
}

export function confirmAction(
  message: string,
  { confirmLabel = 'Confirm', danger = false }: { confirmLabel?: string; danger?: boolean } = {}
): Promise<boolean> {
  return new Promise<boolean>(resolve => {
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
export function formValues(form: HTMLFormElement): FormValues {
  const values: FormValues = {};
  for (const el of form.elements) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement
      || el instanceof HTMLTextAreaElement || el instanceof HTMLButtonElement)) continue;
    if (!el.name || el.disabled) continue;
    if (el instanceof HTMLSelectElement && el.multiple) values[el.name] = [...el.selectedOptions].map(o => o.value);
    else if (el instanceof HTMLInputElement && el.type === 'checkbox') values[el.name] = el.checked;
    else if (el instanceof HTMLInputElement && el.type === 'radio') { if (el.checked) values[el.name] = el.value; }
    else values[el.name] = el.value.trim();
  }
  return values;
}

export function clearErrors(form: HTMLFormElement): void {
  $$('[aria-invalid]', form).forEach(el => el.removeAttribute('aria-invalid'));
  $$('.field__error, .form-error', form).forEach(el => el.remove());
}

// Shows an API error next to the field it names, or at the bottom of the form.
export function showError(form: HTMLFormElement, err: unknown): void {
  clearErrors(form);
  const message = err instanceof Error
    ? err.message
    : typeof err === 'object' && err !== null && 'message' in err && typeof err.message === 'string'
      ? err.message
      : 'Something went wrong. Please try again.';
  const fieldName = typeof err === 'object' && err !== null && 'field' in err && typeof err.field === 'string'
    ? err.field
    : undefined;
  const control = fieldName ? form.elements.namedItem(fieldName) : null;
  if (control instanceof HTMLElement) {
    control.setAttribute('aria-invalid', 'true');
    control.closest('.field')?.appendChild(h('p', { class: 'field__error' }, message));
    control.focus();
  } else {
    const actions = $('.form-actions', form);
    const msg = h('p', { class: 'form-error', role: 'alert' }, message);
    if (actions?.parentNode) actions.parentNode.insertBefore(msg, actions);
    else form.appendChild(msg);
  }
}

// Runs an async submit with the form's buttons disabled; errors are shown in the form.
export async function submitForm<T>(
  form: HTMLFormElement,
  fn: (values: FormValues) => T | Promise<T>
): Promise<T | undefined> {
  const buttons = $$('button', form).filter((element): element is HTMLButtonElement => element instanceof HTMLButtonElement);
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
export function field(label: string, control: Child, hint?: string): HTMLLabelElement {
  return h('label', { class: 'field' },
    h('span', { class: 'field__label' }, label),
    control,
    hint ? h('span', { class: 'field__hint' }, hint) : null);
}

export function empty(text: string): HTMLParagraphElement {
  return h('p', { class: 'empty' }, text);
}

export function badge(text: string, tone = 'muted'): HTMLSpanElement {
  return h('span', { class: `badge badge--${tone}` }, text);
}

export const STATUS_TONE: Readonly<Record<string, string>> = { active: 'success', pending: 'warning', suspended: 'danger', paid: 'success', due: 'warning', overdue: 'danger',
  present: 'success', absent: 'danger', late: 'warning', excused: 'muted' };

// Reads an image file into a data URL, refusing anything over `maxBytes`.
export function readImage(file: File | null | undefined, maxBytes = 700 * 1024): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    if (!file) return resolve('');
    if (!/^image\/(png|jpe?g|gif|webp)$/.test(file.type)) return reject(new Error('Choose a PNG, JPG, GIF or WebP image.'));
    if (file.size > maxBytes) return reject(new Error(`Image is too large (max ${Math.round(maxBytes / 1024)} KB).`));
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('Could not read the image.'));
    reader.onerror = () => reject(new Error('Could not read the image.'));
    reader.readAsDataURL(file);
  });
}
