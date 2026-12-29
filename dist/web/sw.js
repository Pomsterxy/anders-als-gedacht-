// Hält die App offline verfügbar. Sieht nie Inhalte: Der Teil hinter „#“ gehört nicht zur Anfrage.
const CACHE = 'aag-f76bda312ea6';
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
/** Die Seite bittet um die neueste Fassung, wenn ein Link nicht zur gespeicherten passt. Ohne Netz bleibt die gespeicherte. */
self.addEventListener('message', (e) => {
  if (e.data !== 'aag:frisch') return;
  const load = async () => { const r = await fetch(new Request('./', { cache: 'reload' })); if (!r.ok) return false; await (await caches.open(CACHE)).put('./', r); return true; };
  e.waitUntil(load().catch(() => false).then((ok) => e.ports[0]?.postMessage(ok)));
});
