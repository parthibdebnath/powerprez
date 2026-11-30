// Powerprez service worker: the app keeps working (and presenting) offline once loaded.
// - /assets/* (content-hashed JS/CSS/fonts): cache-first, immutable
// - navigations: network-first, falling back to the cached app shell
// - /api/*: never cached (publishing / published decks are always fresh)
const CACHE = 'powerprez-v1';
// Scope path: '/' at the domain root, '/powerprez/' on GitHub Pages.
const BASE = new URL(self.registration.scope).pathname;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith(BASE + 'api/')) return;

  if (url.pathname.startsWith(BASE + 'assets/')) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(BASE, res.clone());
        return res;
      } catch {
        return (await cache.match(BASE)) || Response.error();
      }
    })());
    return;
  }

  // small static files (icon): stale-while-revalidate
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  })());
});
