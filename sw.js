/* ConvoLab · Service Worker
 * - Precache del "app shell" local (funciona 100% offline tras la primera visita).
 * - Bootstrap (CDN) se precachea en la instalación y se guarda en runtime.
 * - Navegación: red primero (siempre la última versión) con respaldo en caché.
 * - Estáticos locales: stale-while-revalidate.
 * Para publicar una nueva versión, incrementar VERSION. */
const VERSION = 'v1.0.2';
const SHELL_CACHE = `convolab-shell-${VERSION}`;
const CDN_CACHE = 'convolab-cdn-v1';

const SHELL = [
  './',
  'index.html',
  'offline.html',
  'manifest.webmanifest',
  'css/styles.css',
  'js/theme-init.js',
  'js/app.js',
  'js/ui.js',
  'js/pwa.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png'
];
const CDN = [
  'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css',
  'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
    // CDN: mejor esfuerzo (si falla la red, se completa en runtime)
    const cdn = await caches.open(CDN_CACHE);
    await Promise.all(CDN.map(async (u) => {
      try { if (!(await cdn.match(u))) await cdn.add(new Request(u, { mode: 'cors' })); } catch (e) { /* offline */ }
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = [SHELL_CACHE, CDN_CACHE];
    for (const k of await caches.keys()) {
      if (k.startsWith('convolab-') && !keep.includes(k)) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Navegación (HTML)
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        const cache = await caches.open(SHELL_CACHE);
        cache.put('index.html', fresh.clone());
        return fresh;
      } catch (e) {
        return (await caches.match('index.html')) || (await caches.match('offline.html'));
      }
    })());
    return;
  }

  // CDN de Bootstrap: caché primero
  if (CDN.includes(req.url) || url.hostname === 'cdn.jsdelivr.net') {
    event.respondWith((async () => {
      const cache = await caches.open(CDN_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
        return res;
      } catch (e) {
        return Response.error();
      }
    })());
    return;
  }

  // Estáticos locales: stale-while-revalidate
  if (url.origin === self.location.origin) {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      const net = fetch(req).then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      }).catch(() => null);
      return hit || (await net) || Response.error();
    })());
  }
});
