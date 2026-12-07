// Powerprez service worker: the app keeps working (and presenting) offline once loaded.
// - /assets/* (content-hashed JS/CSS/fonts): cache-first, immutable
// - navigations: network-first, falling back to the cached app shell
// - /api/*: never cached (publishing / published decks are always fresh)
const CACHE = 'powerprez-v1';
// Scope path: '/' at the domain root, '/powerprez/' on GitHub Pages.
const BASE = new URL(self.registration.scope).pathname;

// The whole app (every JS/CSS file and the test deck's clip, listed by the build in precache.json) is stored on install,
// so screens never opened on this device (the slideshow, presenter view, a shared link) still
// open with no network. Fonts are stored as they're used.
async function precache() {
  try {
    const res = await fetch(BASE + 'precache.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const files = await res.json();
    const cache = await caches.open(CACHE);
    await Promise.all(files.map(async (f) => {
      const url = BASE + f;
      if (await cache.match(url)) return;
      try { const r = await fetch(url); if (r.ok) await cache.put(url, r); } catch { /* next visit */ }
    }));
    return new Set(files.map((f) => BASE + f));
  } catch { return null; }
}
let current = null;
self.addEventListener('install', (e) => {
  e.waitUntil((async () => { current = await precache(); await self.skipWaiting(); })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    // Drop code from older versions once it's two weeks old. Not sooner: a tab still open on an
    // older version (mid-presentation, say) may yet load a screen from it. Fonts stay.
    if (current) {
      const cache = await caches.open(CACHE);
      for (const req of await cache.keys()) {
        const p = new URL(req.url).pathname;
        if (!/\.(js|css)$/.test(p) || !p.startsWith(BASE + 'assets/') || current.has(p)) continue;
        const res = await cache.match(req);
        const at = Date.parse(res?.headers.get('date') || '');
        if (!at || Date.now() - at > 14 * 864e5) await cache.delete(req);
      }
    }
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
