// Building and wiring DOM without HTML strings. Text is always inserted as text, so user
// data can never become markup; URLs are filtered; inline handlers and styles are refused
// (the CSP blocks them anyway).

const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'poster']);

// http(s) links, same-page #anchors, and (for images) inline data:image URLs. Anything
// else — javascript:, data:text/html, vbscript: — comes back as ''.
export function safeUrl(value, { media = false } = {}) {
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

function appendChildren(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === true) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

// h('a', { href, class: 'btn', dataset: { action: 'open' } }, 'Text', h('span', ...))
// The attrs object is optional: h('p', 'Hello').
export function h(tag, attrs, ...children) {
  if (attrs === null || attrs === undefined || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    children.unshift(attrs);
    attrs = {};
  }
  const el = tag === 'svg' || tag === 'path' || tag === 'circle'
    ? document.createElementNS('http://www.w3.org/2000/svg', tag)
    : document.createElement(tag);
  let value;
  for (const [key, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (/^on/i.test(key) || key === 'style' || key === 'innerHTML' || key === 'srcdoc') {
      throw new Error(`h(): "${key}" is not allowed`);
    }
    if (key === 'class') el.setAttribute('class', Array.isArray(v) ? v.filter(Boolean).join(' ') : v);
    else if (key === 'dataset') Object.entries(v).forEach(([k, dv]) => { if (dv !== undefined && dv !== null) el.dataset[k] = dv; });
    else if (key === 'value') value = v;
    else if (URL_ATTRS.has(key)) {
      const safe = safeUrl(v, { media: key === 'src' || key === 'poster' });
      if (safe) el.setAttribute(key, safe);
    } else el.setAttribute(key, v === true ? '' : String(v));
  }
  appendChildren(el, children);
  // Set after children so <select value> can pick one of its options.
  if (value !== undefined) el.value = value;
  return el;
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function clear(el) {
  el.replaceChildren();
  return el;
}

export function render(el, ...children) {
  el.replaceChildren();
  appendChildren(el, children);
  return el;
}

// One listener per event type for a whole page:
//   <button data-action="approve" data-id="…">   → handlers.approve(button, event)
//   <form data-action="save-student">            → handlers['save-student'](form, event)  (submit, default prevented)
//   <select data-change="filter">                → handlers.filter(select, event)
//   <input data-input="search">                  → handlers.search(input, event)
export function delegate(root, handlers) {
  const run = (attr, event) => {
    const el = event.target.closest(`[${attr}]`);
    if (!el || !root.contains(el)) return;
    const name = el.getAttribute(attr);
    const handler = handlers[name];
    if (!handler) {
      console.warn(`No handler for ${attr}="${name}"`);
      return;
    }
    Promise.resolve(handler(el, event)).catch(err => console.error(err));
  };
  root.addEventListener('click', event => {
    const el = event.target.closest('[data-action]');
    if (!el || el.tagName === 'FORM') return;
    event.preventDefault();
    run('data-action', event);
  });
  root.addEventListener('submit', event => {
    if (!event.target.matches('form[data-action]')) return;
    event.preventDefault();
    run('data-action', event);
  });
  root.addEventListener('change', event => run('data-change', event));
  root.addEventListener('input', event => run('data-input', event));
}
