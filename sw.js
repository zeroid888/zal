// sw.js — оффлайн через app shell. Версионируемый кеш + явный update-prompt.
const VERSION = 'zal-v2';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/store.js',
  './js/db.js',
  './js/seed.js',
  './js/progression.js',
  './js/charts.js',
  './js/timer.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // внешние (видео и т.п.) не трогаем

  // навигации: network-first, fallback на закешированный index.html (оффлайн)
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const net = await fetch(req);
        return net;
      } catch {
        const cache = await caches.open(VERSION);
        return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
      }
    })());
    return;
  }

  // статика: stale-while-revalidate. Отдаём из кеша мгновенно (оффлайн в зале),
  // параллельно тянем свежую версию в кеш, так обновления доезжают на следующий
  // заход без ручного бампа версии. Полностью оффлайн — остаётся кеш.
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req);
    const fetching = fetch(req).then((net) => {
      if (net && net.ok && net.type === 'basic') cache.put(req, net.clone());
      return net;
    }).catch(() => null);
    return hit || (await fetching) || Response.error();
  })());
});
