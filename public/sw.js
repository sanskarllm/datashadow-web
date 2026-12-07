// Caches the app shell so DataShadow HR keeps working with no network at all.
// Only static code is cached — never employee data (that exists only in tab memory).
const CACHE = 'datashadow-hr-v6';
const SHELL = ['/', '/index.html', '/styles.css', '/js/app.js', '/js/store.js', '/js/crypto.js', '/js/classifier.js', '/js/extractor.js', '/js/search.js', '/js/transforms.js', '/js/seed.js', '/js/workspace.js', '/js/assistant.js', '/js/auth.js', '/js/accountui.js', '/js/decide.js', '/js/market.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // network-first so updates show immediately; cache fallback when offline
  e.respondWith(
    fetch(e.request)
      .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('/index.html'))),
  );
});
