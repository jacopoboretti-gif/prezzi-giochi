// Prezzi giochi — service worker: la pagina si apre anche senza rete, con gli ultimi dati visti.
// Pagina e file: prima la rete, se manca la copia salvata. Le API non passano mai dalla cache
// (contengono la lista personale): ci pensa la pagina a ricordare l'ultimo stato.
const CACHE = 'prezzi-giochi-v10';
const FILE = ['/', '/app.js', '/stile.css', '/favicon.svg', '/manifest.webmanifest', '/fonts/jetbrains-mono-latin.woff2', '/fonts/inter-latin.woff2', '/icone/icona-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((k) => Promise.all(k.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request.mode === 'navigate' ? '/' : e.request, copia)); }
        return r;
      })
      .catch(() => caches.match(e.request.mode === 'navigate' ? '/' : e.request)),
  );
});
