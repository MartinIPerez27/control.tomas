/* Service worker: la app abre sin conexión. Los datos NO pasan por acá (van directo a Apps Script).
 * Estrategia: sirve lo guardado al instante y lo actualiza de fondo; la versión nueva se ve en la
 * siguiente apertura. Subí VERSION solo si borrás o renombrás archivos. */
const VERSION = 'v3';
const CACHE = 'tomas-' + VERSION;
const ARCHIVOS = [
  './', 'index.html', 'styles.css', 'app.js', 'bebe.js', 'logica.js', 'salud.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' = bajar del servidor, no del caché HTTP (evita precachear archivos viejos).
  const frescos = ARCHIVOS.map((u) => new Request(u, { cache: 'reload' }));
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(frescos)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((claves) => Promise.all(claves.filter((k) => k.startsWith('tomas-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  const cacheP = caches.open(CACHE);
  const red = cacheP.then(async (cache) => {
    const resp = await fetch(req);
    if (resp.ok) await cache.put(req, resp.clone()).catch(() => {});
    return resp;
  });
  e.waitUntil(red.catch(() => {}));   // que el navegador no corte la actualización de fondo
  e.respondWith(
    cacheP.then(async (cache) => {
      const guardado = await cache.match(req, { ignoreSearch: true });
      if (guardado) return guardado;
      return red.catch(() => (req.mode === 'navigate' ? cache.match('index.html') : Response.error()));
    })
  );
});
