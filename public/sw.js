// Loomis LMS service worker: network-first for everything static, so a deploy is picked
// up immediately; the cache is only an offline fallback. API calls are never touched.
const CACHE = 'loomis-lms-v100';
const SHELL = [
  '/', '/index.html', '/admin-dashboard.html', '/student-dashboard.html', '/styles/app.css',
  '/js/core/dom.js', '/js/core/api.js', '/js/core/ui.js', '/js/core/format.js', '/js/core/catalog.js', '/js/core/shell.js', '/js/core/pwa.js',
  '/js/pages/login.js', '/js/student/main.js', '/data/courses.js', '/data/center.js', '/assets/logo.svg', '/manifest.json'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request)
    .then(res => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(cache => cache.put(event.request, copy));
      }
      return res;
    })
    .catch(() => caches.match(event.request)));
});
