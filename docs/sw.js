/* Service worker: la app abre sin conexión. Los datos NO pasan por acá (van directo a Apps Script).
 * Estrategia: sirve lo guardado al instante y lo actualiza de fondo; la versión nueva se ve en la
 * siguiente apertura. Subí VERSION solo si borrás o renombrás archivos. */
const VERSION = 'v2';
const CACHE = 'tomas-' + VERSION;
const ARCHIVOS = [
  './', 'index.html', 'styles.css', 'app.js', 'bebe.js', 'logica.js', 'salud.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const guardado = await cache.match(req, { ignoreSearch: true });
      const red = fetch(req).then((resp) => {
        if (resp.ok) cache.put(req, resp.clone());
        return resp;
      });
      if (guardado) { red.catch(() => {}); return guardado; }
      return red.catch(() => (req.mode === 'navigate' ? cache.match('index.html') : Response.error()));
    })
  );
});
