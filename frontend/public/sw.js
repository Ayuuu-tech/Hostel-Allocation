/* HAAS service worker.
 * - App code under /_next/static is content-hashed, so it's cached forever (cache-first).
 * - Icons/brand images: served from cache, refreshed in the background.
 * - Pages: network first; if offline, the last cached copy, else the offline page.
 * - API calls (another origin) and anything non-GET are never touched, so room availability,
 *   allocations and personal data are always live.
 */
const VERSION = 'v4';
const STATIC = `haas-static-${VERSION}`;
const PAGES = `haas-pages-${VERSION}`;
const OFFLINE_URL = '/offline.html';
const PRECACHE = [OFFLINE_URL, '/icons/icon-192.png', '/brand/bmu-logo-white.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(PAGES).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('haas-') && ![STATIC, PAGES].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // API, tours, fonts CDN: untouched

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.open(STATIC).then(async (cache) => (await cache.match(req, { ignoreVary: true })) || fetch(req).then((res) => (res.ok && cache.put(req, res.clone()), res))),
    );
    return;
  }

  if (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/brand/')) {
    event.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const cached = await caches.match(req, { ignoreVary: true }); // any cache (the logo is precached for the offline page)
        const fresh = fetch(req).then((res) => (res.ok && cache.put(req, res.clone()), res)).catch(() => cached);
        return cached || fresh;
      }),
    );
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          // Copy before handing the response to the page: its body can only be read once.
          if (res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(PAGES).then((c) => c.put(req, copy)));
          }
          return res;
        })
        .catch(async () => (await caches.match(req, { ignoreVary: true })) || (await caches.match(OFFLINE_URL))),
    );
  }
});
