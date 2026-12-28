// Network first, so updates arrive at once; the saved copy is used when offline.
const CACHE = 'soldier-run-v29';
const FILES = ['./', 'index.html', 'game.js?v=29', 'look.js?v=29', 'fonts/rubik-he.woff2', 'fonts/rubik-la.woff2', 'models/hero.bin?v=29', 'models/hero.jpg?v=29', 'models/mp.bin?v=29', 'models/mp.jpg?v=29', 'models/truck.bin?v=29', 'models/truck.jpg?v=29', 'models/mpcar.bin?v=29', 'models/mpcar.jpg?v=29', 'models/cont.bin?v=29', 'models/cont.jpg?v=29', 'ui/emblem.webp?v=29', 'ui/chars.webp?v=29', 'ui/trophy.webp?v=29', 'ui/siren.webp?v=29', 'ui/run.webp?v=29', 'ui/again.webp?v=29', 'ui/home.webp?v=29', 'ui/pause.webp?v=29', 'ui/snd-on.webp?v=29', 'ui/snd-off.webp?v=29', 'ui/coin.webp?v=29', 'ui/medal.webp?v=29', 'ui/p-magnet.webp?v=29', 'ui/p-shield.webp?v=29', 'ui/p-x2.webp?v=29', 'ui/p-chute.webp?v=29', 'lib/three.module.min.js', 'lib/three.core.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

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
