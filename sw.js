/* Service worker: permite abrir la app sin internet.
   Cada vez que publiques cambios, sube el número de VERSION. */
const VERSION = 'insede-v91';
const ARCHIVOS = ['./', 'index.html', 'drive.js', 'orto.js', 'orto-worker.js', 'config.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS))); self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && !k.startsWith('insede-dic-')).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
/* Primero intenta internet (para recibir actualizaciones); si no hay, usa la copia guardada. */
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.includes('/dic/')) {   // diccionario: se descarga una sola vez y se usa la copia guardada
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((x) => { const c = x.clone(); caches.open('insede-dic-1').then((ca) => ca.put(e.request, c)); return x; })));
    return;
  }
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => { const c = r.clone(); caches.open(VERSION).then((ca) => ca.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});
