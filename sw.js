// Network first, so updates arrive at once; the saved copy is used when offline.
const CACHE = 'soldier-run-v27';
const FILES = ['./', 'index.html', 'game.js?v=27', 'look.js?v=27', 'fonts/rubik-he.woff2', 'fonts/rubik-la.woff2', 'models/hero.bin?v=27', 'models/hero.jpg?v=27', 'models/mp.bin?v=27', 'models/mp.jpg?v=27', 'models/truck.bin?v=27', 'models/truck.jpg?v=27', 'models/mpcar.bin?v=27', 'models/mpcar.jpg?v=27', 'models/cont.bin?v=27', 'models/cont.jpg?v=27', 'ui/emblem.webp?v=27', 'ui/chars.webp?v=27', 'ui/trophy.webp?v=27', 'ui/siren.webp?v=27', 'ui/run.webp?v=27', 'ui/again.webp?v=27', 'ui/home.webp?v=27', 'ui/pause.webp?v=27', 'ui/snd-on.webp?v=27', 'ui/snd-off.webp?v=27', 'ui/coin.webp?v=27', 'ui/medal.webp?v=27', 'ui/p-magnet.webp?v=27', 'ui/p-shield.webp?v=27', 'ui/p-x2.webp?v=27', 'ui/p-chute.webp?v=27', 'lib/three.module.min.js', 'lib/three.core.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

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
