// Service worker mínimo: deja la app instalable y siempre carga lo último de internet.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(function () {
    return new Response('<meta charset="utf-8"><meta name="viewport" content="width=device-width"><p style="font-family:sans-serif;padding:30px;text-align:center">Sin conexión. Conéctate a internet y vuelve a abrir la app.</p>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }));
});
