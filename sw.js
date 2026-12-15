/* Offline support and fast start: keeps a copy of the app files on the phone. Guest data is never cached here.
   Version 2.2.0: the app opens straight from the saved copy (instant, also on weak signal). All files of one version
   are saved together in one store, so the page and the code always match. When a new version is uploaded, the phone
   fetches it in the background (this file changes, so the browser installs the new set) and the app shows
   "New version ready — tap to update". */
var CACHE = 'athulyam-v2.4.0a';
var FILES = ['./', './index.html', './app.js', './welcome-pdf.js', './leave-logic.js', './staff-leave.js', './laundry-logic.js', './laundry.js', './pricing-logic.js', './pricing.js', './properties-logic.js', './properties.js', './logic.js', './xlsx.js', './lib/qr.js', './lib/fflate.js', './guest.html', './manifest.json', './fonts/inter-latin-wght-normal.woff2', './fonts/playfair-display-latin-600-normal.woff2',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return; // sync calls to Google go straight to the network
  e.respondWith(caches.open(CACHE).then(function (c) {
    var key = req.mode === 'navigate' ? (/guest\.html$/.test(url.pathname) ? './guest.html' : './index.html') : req;
    return c.match(key, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) { if (res && res.ok && req.mode !== 'navigate') c.put(req, res.clone()); return res; });
    });
  }).catch(function () { return fetch(req); }));
});
