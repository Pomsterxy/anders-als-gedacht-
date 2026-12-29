// Hält die App offline verfügbar. Sieht nie Inhalte: Der Teil hinter „#“ gehört nicht zur Anfrage.
const CACHE = 'aag-7d8d417fd5bc';
const FILES = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())); });
// Andere Apps auf derselben Adresse nicht anfassen
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('aag-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
  if (e.request.mode === 'navigate') { e.respondWith(page()); return; }
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
/** Neueste Fassung laden, bei fehlendem oder langsamem Netz die gespeicherte nehmen */
async function page() {
  const cache = await caches.open(CACHE);
  const stored = await cache.match('./');
  const fresh = fetch(new Request('./', { cache: 'no-cache' })).then((r) => { if (r.ok) cache.put('./', r.clone()); return r; });
  if (!stored) return fresh;
  const slow = new Promise((done) => { setTimeout(() => done(stored), 3000); });
  return Promise.race([fresh.then((r) => (r.ok ? r : stored)), slow]).catch(() => stored);
}
