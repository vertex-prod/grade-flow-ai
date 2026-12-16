/* GradeFlow AI service worker: makes the app installable and keeps its own files (not anyone's data) for a faster start.
 * It never stores pages with data, sign-in calls or /api requests. Learners and grades live in the browser's own storage, not here. */
const CACHE = 'gradeflow-static-v1';
const OFFLINE = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([OFFLINE, '/assets/icon-192.png'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return; // other sites (sign-in service, fonts) and every POST go straight to the network
  if (url.pathname.startsWith('/api/')) return;

  // Pages: always from the network; only when there is no connection, a small "you are offline" page.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE)));
    return;
  }

  // The app's own files (they carry a version in their name, or never change): from the cache first, filled the first time they are used.
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((hit) => hit || fetch(request).then((response) => {
        if (response.ok) { const copy = response.clone(); caches.open(CACHE).then((cache) => cache.put(request, copy)); }
        return response;
      }))
    );
  }
});
