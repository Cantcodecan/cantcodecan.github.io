// Offline-Betrieb: Netz zuerst, sonst Zwischenspeicher. Bilder laufen nie hierüber (IndexedDB).
const CACHE = 'erinnerungen-v1';
const FILES = ['./', 'css/style.css', 'js/app.js', 'js/store.js', 'js/image.js', 'js/book.js', 'js/backup.js', 'js/crypt.js', 'manifest.webmanifest', 'icons/192.png', 'icons/180.png', 'icons/512.png'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('erinnerungen-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request, { cache: 'no-cache' });
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch (err) {
      return (await cache.match(e.request, { ignoreSearch: true })) || Response.error();
    }
  })());
});
