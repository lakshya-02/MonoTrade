// Only public static resources can fall back to cache. Room traffic stays live.
const CACHE = 'monotrade-shell-v2';
self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([caches.delete('monopoly-v1'), self.clients.claim()]));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || request.headers.has('range') ||
      url.search || !(/^\/(assets|fonts|pieces)\//.test(url.pathname) ||
        /^\/lobby(-portrait)?-poster\.jpg$/.test(url.pathname) || url.pathname === '/skyline.svg' || url.pathname === '/')) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.status === 200) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)).catch(() => {}));
      }
      if (response.status >= 500) return (await caches.match(request, { cacheName: CACHE })) || response;
      return response;
    } catch {
      return (await caches.match(request, { cacheName: CACHE })) || Response.error();
    }
  })());
});
