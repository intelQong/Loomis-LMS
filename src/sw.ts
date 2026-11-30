/// <reference lib="webworker" />

// Loomis LMS service worker: network-first for everything static, so a deploy is picked
// up immediately; the cache is only an offline fallback. API calls are never touched.
const CACHE = 'loomis-lms-v100';
const SHELL: readonly string[] = [
  '/', '/index.html', '/admin-dashboard.html', '/student-dashboard.html', '/styles/app.css',
  '/js/core/dom.js', '/js/core/api.js', '/js/core/ui.js', '/js/core/format.js', '/js/core/catalog.js', '/js/core/shell.js', '/js/core/pwa.js',
  '/js/pages/login.js', '/js/student/main.js', '/data/courses.js', '/data/center.js', '/assets/logo.svg', '/manifest.json'
];

function isServiceWorkerScope(value: unknown): value is ServiceWorkerGlobalScope {
  return typeof value === 'object' && value !== null
    && 'skipWaiting' in value && typeof value.skipWaiting === 'function'
    && 'clients' in value && typeof value.clients === 'object' && value.clients !== null
    && 'caches' in value && typeof value.caches === 'object' && value.caches !== null
    && 'location' in value && typeof value.location === 'object' && value.location !== null
    && 'addEventListener' in value && typeof value.addEventListener === 'function';
}

const serviceWorker: unknown = globalThis;
if (!isServiceWorkerScope(serviceWorker)) throw new Error('This script must run in a service worker.');

serviceWorker.addEventListener('install', (event: ExtendableEvent) => {
  serviceWorker.skipWaiting();
  event.waitUntil(serviceWorker.caches.open(CACHE).then(cache => cache.addAll(SHELL)).catch(() => {}));
});

serviceWorker.addEventListener('activate', (event: ExtendableEvent) => {
  event.waitUntil(serviceWorker.caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => serviceWorker.caches.delete(k))))
    .then(() => serviceWorker.clients.claim()));
});

serviceWorker.addEventListener('fetch', (event: FetchEvent) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== serviceWorker.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request)
    .then(res => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        serviceWorker.caches.open(CACHE).then(cache => cache.put(event.request, copy));
      }
      return res;
    })
    .catch(() => serviceWorker.caches.match(event.request).then(cached => cached ?? Response.error())));
});
