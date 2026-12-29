// Network first, so updates arrive at once; the saved copy is used when offline.
const CACHE = 'soldier-run-v30';
const FILES = ['./', 'index.html', 'game.js?v=30', 'look.js?v=30', 'fonts/rubik-he.woff2', 'fonts/rubik-la.woff2', 'models/hero.bin?v=30', 'models/hero.jpg?v=30', 'models/mp.bin?v=30', 'models/mp.jpg?v=30', 'models/truck.bin?v=30', 'models/truck.jpg?v=30', 'models/mpcar.bin?v=30', 'models/mpcar.jpg?v=30', 'models/cont.bin?v=30', 'models/cont.jpg?v=30', 'ui/emblem.webp?v=30', 'ui/chars.webp?v=30', 'ui/trophy.webp?v=30', 'ui/siren.webp?v=30', 'ui/run.webp?v=30', 'ui/again.webp?v=30', 'ui/home.webp?v=30', 'ui/pause.webp?v=30', 'ui/snd-on.webp?v=30', 'ui/snd-off.webp?v=30', 'ui/coin.webp?v=30', 'ui/medal.webp?v=30', 'ui/p-magnet.webp?v=30', 'ui/p-shield.webp?v=30', 'ui/p-x2.webp?v=30', 'ui/p-chute.webp?v=30', 'lib/three.module.min.js', 'lib/three.core.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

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
