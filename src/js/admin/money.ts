// Money: record ledger entries, print receipts, edit installment plans, the Money page.
import { h, render, asForm, type DelegatedHandler } from '../core/dom.js';
import {
  api,
  apiData,
  isLedgerEntryCreatedResponse,
  isMoneySummaryResponse,
  type AllocatedInstallment,
  type LedgerRecord,
  type Student
} from '../core/api.js';
import { openDialog, closeDialog, field, submitForm, toast, empty, badge } from '../core/ui.js';
import { money, date, todayIn, fullName, splitPlan } from '../core/format.js';
import { courseNames } from '../core/catalog.js';
import { pageHead } from '../core/shell.js';
import { CENTER } from '../../data/center.js';
import { currentUser, invalidateStudents } from './state.js';
import type { LedgerEntryCreatedResponse, PaymentKind } from '../../../functions/_lib/model.js';

const KINDS: Record<PaymentKind, { title: string; button: string; sign: number }> = {
  payment: { title: 'Record payment', button: 'Record payment', sign: -1 },
  discount: { title: 'Give discount', button: 'Apply discount', sign: -1 },
  refund: { title: 'Refund', button: 'Record refund', sign: 1 },
  correction: { title: 'Correct the ledger', button: 'Save correction', sign: -1 }
};
const METHODS = ['Cash', 'bKash', 'Nagad', 'Bank transfer', 'Card'];

interface Receipt {
  student: Student;
  amount: number;
  method: string;
  note: string;
  balance: number;
  id: string;
}

interface InstallmentDraft {
  dueDate: string;
  amount: number;
}

function formString(values: Record<string, unknown>, key: string): string {
  const value = values[key];
  return typeof value === 'string' ? value : '';
}

// Opens the entry dialog; resolves after a successful save (so callers can refresh).
export function recordEntry(
  student: Student,
  kind: PaymentKind = 'payment',
  { correcting }: { correcting?: LedgerRecord } = {}
): Promise<LedgerEntryCreatedResponse> {
  return new Promise<LedgerEntryCreatedResponse>(resolve => {
    const spec = KINDS[kind];
    const amount = h('input', { name: 'amount', type: 'number', inputmode: 'numeric', step: 1, required: true, autofocus: true,
      ...(kind === 'correction' ? {} : { min: 1 }) });
    const after = h('strong', money(student.balance));
    const update = () => { after.textContent = money(student.balance + spec.sign * (Number(amount.value) || 0)); };
    amount.addEventListener('input', update);

    const form = h('form', { class: 'form', novalidate: true },
      h('div', { class: 'preview' },
        h('span', h('span', { class: 'muted small' }, `${fullName(student)} · balance `), h('b', money(student.balance))),
        h('span', h('span', { class: 'muted small' }, 'after '), after)),
      correcting ? h('p', { class: 'form-note' }, `Correcting: ${correcting.kind} of ${money(correcting.amount)} on ${date(correcting.date)}. Use a negative amount to add back to the balance.`) : null,
      h('div', { class: 'form-grid' },
        field(kind === 'correction' ? 'Amount (− adds to balance)' : 'Amount (৳)', amount),
        kind === 'payment'
          ? field('Method', h('select', { name: 'method' }, METHODS.map(m => h('option', { value: m }, m))))
          : h('span')),
      field(kind === 'correction' ? 'Reason (required)' : 'Note', h('input', { name: 'note', maxlength: 200, required: kind === 'correction',
        placeholder: kind === 'payment' ? 'e.g. October installment' : '' })),
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Cancel'),
        h('button', { class: 'btn btn--primary' }, spec.button)));

    form.addEventListener('submit', event => {
      event.preventDefault();
      submitForm(form, async values => {
        const body = {
          kind,
          amount: Number(values.amount),
          method: formString(values, 'method'),
          note: formString(values, 'note'),
          correctsId: correcting?.id
        };
        const result = await apiData(`students/${student.id}/ledger`, isLedgerEntryCreatedResponse, { method: 'POST', body });
        invalidateStudents();
        resolve(result);
        if (kind === 'payment') {
          showReceiptOffer(form, { student, amount: body.amount, method: body.method, note: body.note, balance: result.balance, id: result.entry.id });
        } else {
          closeDialog(form);
          toast(`${spec.title.replace(/^Record /, '')} saved. Balance ${money(result.balance)}.`, 'success');
        }
      });
    });
    openDialog({ title: spec.title, body: form });
  });
}

function showReceiptOffer(form: HTMLFormElement, receipt: Receipt): void {
  render(form,
    h('div', { class: 'success-box' }, `${money(receipt.amount)} received. New balance ${money(receipt.balance)}.`),
    h('div', { class: 'form-actions' },
      h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Done'),
      h('button', { type: 'button', class: 'btn btn--primary', 'data-print': '' }, 'Print receipt')));
  const printButton = form.querySelector('[data-print]');
  if (printButton instanceof HTMLButtonElement) printButton.addEventListener('click', () => printReceipt(receipt));
}

export function printReceipt({
  student,
  amount,
  method,
  note,
  balance,
  id,
  when = new Date().toISOString()
}: Receipt & { when?: string }): void {
  const receipt = h('div', { class: 'receipt' },
    h('div', { class: 'receipt__head' },
      h('div', h('h2', CENTER.name), h('div', CENTER.address), h('div', `${CENTER.phone} · ${CENTER.email}`)),
      h('div', h('strong', 'Money receipt'), h('div', `No. ${String(id).slice(0, 8).toUpperCase()}`), h('div', date(when)))),
    h('p', `Received from ${fullName(student)} (${student.studentId || student.email})`),
    h('div', { class: 'receipt__amount' }, money(amount)),
    h('table', h('tbody',
      h('tr', h('td', 'Course'), h('td', courseNames(student.courses))),
      h('tr', h('td', 'Method'), h('td', method || '—')),
      note ? h('tr', h('td', 'Note'), h('td', note)) : null,
      h('tr', h('td', 'Balance remaining'), h('td', money(balance))),
      h('tr', h('td', 'Received by'), h('td', fullName(currentUser()))))),
    h('p', { class: 'receipt__foot' }, 'Thank you. Please keep this receipt for your records.'));
  document.body.appendChild(receipt);
  document.body.classList.add('printing');
  const done = () => { receipt.remove(); document.body.classList.remove('printing'); };
  window.addEventListener('afterprint', done, { once: true });
  window.print();
  setTimeout(done, 60_000); // in case afterprint never fires
}

// ---------------------------------------------------------------- plan editor

export function editPlan(student: Student, current: AllocatedInstallment[]): Promise<void> {
  return new Promise<void>(resolve => {
    const rows = h('div', { class: 'stack stack--sm' });
    const total = h('strong', '');
    const addRow = (inst: Partial<InstallmentDraft> = {}): void => {
      const removeButton = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Remove installment' }, '×');
      const row = h('div', { class: 'plan-row' },
        h('input', { type: 'date', 'aria-label': 'Due date', value: inst.dueDate || '', required: true }),
        h('input', { type: 'number', 'aria-label': 'Amount', min: 1, step: 1, inputmode: 'numeric', value: inst.amount || '', required: true }),
        removeButton);
      removeButton.addEventListener('click', () => { row.remove(); sum(); });
      row.addEventListener('input', sum);
      rows.appendChild(row);
    };
    const values = (): InstallmentDraft[] => [...rows.children].map(element => {
      if (!(element instanceof HTMLElement)) throw new Error('Invalid installment row.');
      const dateInput = element.querySelector('input[type="date"]');
      const amountInput = element.querySelector('input[type="number"]');
      if (!(dateInput instanceof HTMLInputElement) || !(amountInput instanceof HTMLInputElement)) {
        throw new Error('An installment field is missing.');
      }
      return { dueDate: dateInput.value, amount: Number(amountInput.value) };
    });
    function sum() {
      const s = values().reduce((a, i) => a + (i.amount || 0), 0);
      total.textContent = `${money(s)} of ${money(student.feesCharged)} fee`;
    }
    current.forEach(addRow);
    if (!current.length) addRow();
    sum();

    const count = h('input', { type: 'number', min: 1, max: 24, value: 3, 'aria-label': 'Number of installments' });
    const first = h('input', { type: 'date', value: todayIn(), 'aria-label': 'First due date' });
    const split = h('button', { type: 'button', class: 'btn btn--sm' }, 'Split fee evenly');
    split.addEventListener('click', () => {
      const n = Math.max(1, Math.min(24, Number(count.value) || 1));
      rows.replaceChildren();
      splitPlan(student.feesCharged, n, first.value || todayIn()).forEach(addRow);
      sum();
    });

    const form = h('form', { class: 'form', novalidate: true },
      h('p', { class: 'form-note' }, 'A plan covers the whole course fee. Payments already made count towards the earliest installments.'),
      h('div', { class: 'row' }, field('Installments', count), field('First due', first), split),
      h('div', { class: 'plan-row muted small' }, h('span', 'Due date'), h('span', 'Amount (৳)'), h('span')),
      rows,
      h('div', { class: 'row row--between' },
        h('button', { type: 'button', class: 'btn btn--sm', 'data-add': '' }, '+ Add installment'), total),
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn btn--ghost', 'data-close': '' }, 'Cancel'),
        h('button', { class: 'btn btn--primary' }, 'Save plan')));
    const addButton = form.querySelector('[data-add]');
    if (addButton instanceof HTMLButtonElement) addButton.addEventListener('click', () => { addRow(); sum(); });
    form.addEventListener('submit', event => {
      event.preventDefault();
      submitForm(form, async () => {
        const installments = values().filter(i => i.dueDate || i.amount);
        await api('installments', { method: 'POST', body: { userId: student.id, installments } });
        closeDialog(form);
        toast('Payment plan saved.', 'success');
        resolve();
      });
    });
    openDialog({ title: `Payment plan · ${fullName(student)}`, body: form, wide: true });
  });
}

// ---------------------------------------------------------------- Money page

export async function moneyPage(arg = ''): Promise<HTMLDivElement> {
  const [fromArg, toArg] = arg ? arg.split('..') : [];
  const today = todayIn();
  const from = fromArg || `${today.slice(0, 7)}-01`;
  const to = toArg || today;
  const s = await apiData(`money/summary?from=${from}&to=${to}`, isMoneySummaryResponse);

  const range = h('form', { class: 'row', 'data-action': 'money-range' },
    field('From', h('input', { type: 'date', name: 'from', value: from })),
    field('To', h('input', { type: 'date', name: 'to', value: to })),
    h('button', { class: 'btn' }, 'Show'));

  const rows = s.owing.map(o => h('tr',
    h('td', h('a', { class: 'cell-link', href: `#student/${o.studentId}` }, o.name), h('div', { class: 'faint small' }, o.studentCode)),
    h('td', { 'data-label': 'Balance', class: 'right money' }, money(o.balance)),
    h('td', { 'data-label': 'Next due' }, o.nextDueDate ? `${money(o.nextDueAmount)} · ${date(o.nextDueDate)}` : 'No plan'),
    h('td', { 'data-label': 'Status' }, o.overdue ? badge('overdue', 'danger') : o.dueSoon ? badge('due soon', 'warning') : badge('open')),
    h('td', { class: 'right' }, h('button', { type: 'button', class: 'btn btn--sm btn--primary', 'data-action': 'pay', 'data-id': o.studentId }, 'Record payment'))));

  return h('div', { class: 'stack stack--lg' },
    pageHead('Money', 'Collections and who owes what.'),
    h('div', { class: 'card' }, range),
    h('div', { class: 'grid grid--stats' },
      h('div', { class: 'card stat' }, h('span', { class: 'stat__label' }, `Collected ${date(from)} – ${date(to)}`), h('span', { class: 'stat__value stat__value--success' }, money(s.collected)), h('span', { class: 'stat__hint' }, 'Payments minus refunds')),
      h('div', { class: 'card stat' }, h('span', { class: 'stat__label' }, 'Outstanding now'), h('span', { class: 'stat__value stat__value--danger' }, money(s.outstanding)), h('span', { class: 'stat__hint' }, `${s.owing.length} students with a balance`)),
      h('div', { class: 'card stat' }, h('span', { class: 'stat__label' }, 'Overdue'), h('span', { class: 'stat__value' }, String(s.owing.filter(o => o.overdue).length)), h('span', { class: 'stat__hint' }, 'students past an installment date'))),
    h('div', { class: 'card card--flush' },
      h('div', { class: 'card__head' }, h('h2', 'Balances due')),
      rows.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'table table--stack' },
          h('thead', h('tr', h('th', 'Student'), h('th', { class: 'right' }, 'Balance'), h('th', 'Next due'), h('th', 'Status'), h('th'))),
          h('tbody', rows)))
        : empty('Nobody owes anything. 🎉')));
}

export const moneyActions: Record<string, DelegatedHandler> = {
  'money-range': element => {
    const form = asForm(element);
    const formData = new FormData(form);
    const fromValue = formData.get('from');
    const toValue = formData.get('to');
    const from = typeof fromValue === 'string' ? fromValue : '';
    const to = typeof toValue === 'string' ? toValue : '';
    window.location.hash = `money/${from}..${to}`;
  }
};
