// Service worker: la app funciona sin conexión (formularios, firma y exportación).
// La consulta a ENAIRE y la cartografía siempre van a la red.
const CACHE = 'uas-checklists-v20';
const SHELL = [
  './', 'index.html', 'styles.css', 'app.js', 'schema.js', 'positions.js', 'geo.js', 'enaire.js', 'mapshot.js', 'popgrid.js', 'data/pop2018.bin',
  'pdfexport.js', 'signature.js', 'db.js', 'manifest.webmanifest', 'img/escudo.png',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'vendor/pdf-lib.min.js', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'templates/01.pdf', 'templates/02.pdf', 'templates/03.pdf', 'templates/04.pdf', 'templates/05.pdf',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
