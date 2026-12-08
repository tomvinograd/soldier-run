// Network first, so updates arrive at once; the saved copy is used when offline.
const CACHE = 'soldier-run-v17';
const FILES = ['./', 'index.html', 'game.js?v=17', 'models/hero.bin?v=17', 'models/hero.jpg?v=17', 'models/mp.bin?v=17', 'models/mp.jpg?v=17', 'models/truck.bin?v=17', 'models/truck.jpg?v=17', 'models/mpcar.bin?v=17', 'models/mpcar.jpg?v=17', 'lib/three.module.min.js', 'lib/three.core.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {   // drop old copies, take over open pages
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache' })   // always ask the server (GitHub lets browsers keep files 10 min)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(e.request)),
  );
});
