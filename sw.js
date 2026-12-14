// Tyga Financials: intentionally disable the legacy HTML-rewriting service worker.
// This worker removes itself and clears old caches; it does not intercept page or asset requests.
self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(key => caches.delete(key)));
    await self.registration.unregister();
    await self.clients.claim();
  })());
});
