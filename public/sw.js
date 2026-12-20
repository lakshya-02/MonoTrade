// Multiplayer requires a live server. Only cache the shell as a network fallback.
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
  if (request.method !== 'GET' || url.origin !== self.location.origin ||
      !(/^\/(assets|fonts)\//.test(url.pathname) || url.pathname === '/')) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)));
      }
      return response;
    } catch {
      return (await caches.match(request, { cacheName: CACHE })) || Response.error();
    }
  })());
});
