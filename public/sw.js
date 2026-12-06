// Service worker PokeMonaca : app disponible hors ligne + images de cartes en cache.
const V = 'pm-v2';
const SHELL = `${V}-shell`, IMG = `${V}-img`, FONT = `${V}-font`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon-192.png'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => !k.startsWith(V)).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

async function cacheFirst(req, name) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') c.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/')) return;
  if (['assets.tcgdex.net', 'images.pokemontcg.io', 'images.scrydex.com'].includes(url.hostname)) return e.respondWith(cacheFirst(req, IMG));
  if (url.hostname.endsWith('gstatic.com') || url.hostname === 'fonts.googleapis.com') return e.respondWith(cacheFirst(req, FONT));
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    return e.respondWith(
      fetch(req).then((res) => { caches.open(SHELL).then((c) => c.put('/', res.clone())); return res; })
        .catch(() => caches.match('/')),
    );
  }
  e.respondWith(cacheFirst(req, SHELL));
});
