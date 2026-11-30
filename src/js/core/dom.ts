// Building and wiring DOM without HTML strings. Text is always inserted as text, so user
// data can never become markup; URLs are filtered; inline handlers and styles are refused
// (the CSP blocks them anyway).

const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'poster']);

type AttributeScalar = string | number | boolean | null | undefined;
type AttributeValue = AttributeScalar | readonly AttributeScalar[] | Readonly<Record<string, AttributeScalar>>;
type Attributes = Readonly<Record<string, AttributeValue>>;
export type Child = Node | string | number | boolean | null | undefined | readonly Child[];
export type DelegatedHandler = (element: HTMLElement, event: Event) => unknown;

function isChildArray(value: Child): value is readonly Child[] {
  return Array.isArray(value);
}

function isAttributeScalar(value: unknown): value is AttributeScalar {
  return value === null || value === undefined || typeof value === 'string'
    || typeof value === 'number' || typeof value === 'boolean';
}

function isAttributeValue(value: unknown): value is AttributeValue {
  if (isAttributeScalar(value)) return true;
  if (Array.isArray(value)) return value.every(isAttributeScalar);
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value).every(isAttributeScalar);
}

function isAttributes(value: unknown): value is Attributes {
  if (typeof value !== 'object' || value === null || Array.isArray(value)
    || (typeof Node !== 'undefined' && value instanceof Node)) return false;
  return Object.values(value).every(isAttributeValue);
}

// http(s) links, same-page #anchors, and (for images) inline data:image URLs. Anything
// else — javascript:, data:text/html, vbscript: — comes back as ''.
export function safeUrl(value: unknown, { media = false }: { media?: boolean } = {}): string {
  const v = String(value ?? '').trim();
  if (!v) return '';
  if (v.startsWith('#')) return v;
  if (media && /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(v)) return v;
  try {
    const url = new URL(v, window.location.origin);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

function appendChildren(el: Node, children: readonly Child[]): void {
  for (const child of children) {
    if (isChildArray(child)) {
      appendChildren(el, child);
      continue;
    }
    if (child === null || child === undefined || child === false || child === true) continue;
    el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

// h('a', { href, class: 'btn', dataset: { action: 'open' } }, 'Text', h('span', ...))
// The attrs object is optional: h('p', 'Hello').
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Attributes | Child,
  ...children: Child[]
): HTMLElementTagNameMap[K];
export function h<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs?: Attributes | Child,
  ...children: Child[]
): SVGElementTagNameMap[K];
export function h(
  tag: string,
  attrs?: Attributes | Child,
  ...children: Child[]
): HTMLElement | SVGElement {
  if (!isAttributes(attrs)) {
    children.unshift(attrs);
    attrs = {};
  }
  const el = tag === 'svg' || tag === 'path' || tag === 'circle'
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag);
  let value: string | undefined;
  for (const [key, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (/^on/i.test(key) || key === 'style' || key === 'innerHTML' || key === 'srcdoc') {
      throw new Error(`h(): "${key}" is not allowed`);
    }
    if (key === 'class') el.setAttribute('class', Array.isArray(v) ? v.filter(Boolean).join(' ') : String(v));
    else if (key === 'dataset' && typeof v === 'object' && !Array.isArray(v)) {
      Object.entries(v).forEach(([k, dv]) => {
        if (dv !== undefined && dv !== null) el instanceof HTMLElement && (el.dataset[k] = String(dv));
      });
    } else if (key === 'value') value = String(v);
    else if (URL_ATTRS.has(key)) {
      const safe = safeUrl(v, { media: key === 'src' || key === 'poster' });
      if (safe) el.setAttribute(key, safe);
    } else el.setAttribute(key, v === true ? '' : String(v));
  }
  appendChildren(el, children);
  // Set after children so <select value> can pick one of its options.
  if (value !== undefined && 'value' in el) el.value = value;
  return el;
}

export const $ = (selector: string, root: Document | Element = document): HTMLElement | null => {
  const element = root.querySelector(selector);
  return element instanceof HTMLElement ? element : null;
};

export const $$ = (selector: string, root: Document | Element = document): HTMLElement[] =>
  [...root.querySelectorAll(selector)].filter((element): element is HTMLElement => element instanceof HTMLElement);

export function asInput(element: HTMLElement): HTMLInputElement {
  if (!(element instanceof HTMLInputElement)) throw new TypeError('Expected an input element.');
  return element;
}

export function asSelect(element: HTMLElement): HTMLSelectElement {
  if (!(element instanceof HTMLSelectElement)) throw new TypeError('Expected a select element.');
  return element;
}

export function asForm(element: HTMLElement): HTMLFormElement {
  if (!(element instanceof HTMLFormElement)) throw new TypeError('Expected a form element.');
  return element;
}

export function asButton(element: HTMLElement): HTMLButtonElement {
  if (!(element instanceof HTMLButtonElement)) throw new TypeError('Expected a button element.');
  return element;
}

export function clear(el: HTMLElement): HTMLElement {
  el.replaceChildren();
  return el;
}

export function render<T extends Node & { replaceChildren(...nodes: (Node | string)[]): void }>(el: T, ...children: Child[]): T {
  el.replaceChildren();
  appendChildren(el, children);
  return el;
}

// One listener per event type for a whole page:
//   <button data-action="approve" data-id="…">   → handlers.approve(button, event)
//   <form data-action="save-student">            → handlers['save-student'](form, event)  (submit, default prevented)
//   <select data-change="filter">                → handlers.filter(select, event)
//   <input data-input="search">                  → handlers.search(input, event)
export function delegate(
  root: HTMLElement,
  handlers: Readonly<Record<string, DelegatedHandler | undefined>>
): void {
  const run = (attr: string, event: Event): void => {
    if (!(event.target instanceof Element)) return;
    const candidate = event.target.closest(`[${attr}]`);
    if (!(candidate instanceof HTMLElement) || !root.contains(candidate)) return;
    const el = candidate;
    const name = el.getAttribute(attr);
    if (!name) return;
    const handler = handlers[name];
    if (!handler) {
      console.warn(`No handler for ${attr}="${name}"`);
      return;
    }
    Promise.resolve(handler(el, event)).catch(err => console.error(err));
  };
  root.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const el = event.target.closest('[data-action]');
    if (!(el instanceof HTMLElement) || el instanceof HTMLFormElement) return;
    event.preventDefault();
    run('data-action', event);
  });
  root.addEventListener('submit', event => {
    if (!(event.target instanceof HTMLFormElement) || !event.target.matches('form[data-action]')) return;
    event.preventDefault();
    run('data-action', event);
  });
  root.addEventListener('change', event => run('data-change', event));
  root.addEventListener('input', event => run('data-input', event));
}
