// Service worker PokeMonaca : app disponible hors ligne + images de cartes en cache.
const V = 'pm-v8';
const SHELL = `${V}-shell`, IMG = `${V}-img`, FONT = `${V}-font`;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await c.addAll(['/', '/manifest.webmanifest', '/icon-192.png']);
    // tout le code de l'app (scanner, worker, OCR compris) : l'app entière marche hors ligne dès l'installation
    try {
      const list = await (await fetch('/precache.json', { cache: 'no-cache' })).json();
      for (const f of list.files || []) { try { if (!(await c.match(f))) await c.add(f); } catch { /* fichier suivant */ } }
    } catch { /* liste absente : cache au fil de l'eau */ }
    await self.skipWaiting();
  })());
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

// Images de cartes : demandées en CORS (les 3 hôtes le permettent) pour être gardées à leur vraie taille.
// Une réponse « opaque » compte ~7 Mo dans le quota du téléphone : 65 images suffisaient à le remplir.
async function imageFirst(req) {
  const c = await caches.open(IMG);
  const key = req.url;
  const hit = await c.match(key);
  if (hit) return hit;
  try {
    const res = await fetch(new Request(key, { mode: 'cors', credentials: 'omit' }));
    if (res.ok) { c.put(key, res.clone()); return res; }
  } catch { /* hôte sans CORS : on passe en direct, sans garder */ }
  return fetch(req);
}

async function networkFirst(req, name) {
  const c = await caches.open(name);
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) c.put(req, res.clone());
    return res;
  } catch {
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw new Error('hors ligne');
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/')) return;
  if (['assets.tcgdex.net', 'images.pokemontcg.io', 'images.scrydex.com'].includes(url.hostname)) return e.respondWith(imageFirst(req));
  if (url.hostname.endsWith('gstatic.com') || url.hostname === 'fonts.googleapis.com') return e.respondWith(cacheFirst(req, FONT));
  if (url.origin !== location.origin) return;
  // Index du scanner : géré par le scanner lui-même (téléchargé une fois, remplacé quand il change)
  if (url.pathname === '/scan/meta.json' || /^\/scan\/index-/.test(url.pathname)) return;
  // Données de l'app (surnoms, promos, compléments…) : la version du serveur d'abord, la copie locale hors ligne
  if (url.pathname.startsWith('/data/')) return e.respondWith(networkFirst(req, SHELL));
  if (req.mode === 'navigate') {
    return e.respondWith(
      fetch(req).then((res) => { caches.open(SHELL).then((c) => c.put('/', res.clone())); return res; })
        .catch(() => caches.match('/')),
    );
  }
  e.respondWith(cacheFirst(req, SHELL));
});

// Alertes de prix
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'PokeMonaca', body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'PokeMonaca', { body: d.body, icon: '/icon-192.png', badge: '/icon-192.png', data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => {
    for (const c of list) if ('focus' in c) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
