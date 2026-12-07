/* SuperHeat offline support: the app itself is cached on first visit, and each
   emulator core is cached the first time a game for that console is played. */
const CACHE = 'superheat-v1.7.1';
const SHELL = [
  'lib/pokerando.js','lib/cxi.js','lib/patcher.js', 'lib/pokerando-data.js',
  './', 'index.html', 'manifest.webmanifest', 'logo-64.png', 'logo-192.png', 'logo-384.png', 'logo-512.png',
  'fonts/archivo.css', 'fonts/archivo-400.woff2', 'fonts/archivo-500.woff2', 'fonts/archivo-700.woff2', 'fonts/archivo-800.woff2', 'fonts/archivo-900.woff2',
  'lib/audio.js', 'lib/jszip.min.js', 'lib/peerjs.min.js', 'lib/qrcode.js',
  'data/loader.js', 'data/emulator.css', 'data/version.json',
  'data/src/emulator.js', 'data/src/nipplejs.js', 'data/src/shaders.js', 'data/src/storage.js', 'data/src/gamepad.js',
  'data/src/GameManager.js', 'data/src/socket.io.min.js', 'data/src/compression.js',
  'data/compression/extract7z.js', 'data/compression/extractzip.js'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // Pages: network first so updates arrive; everything else: cache first.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put('index.html', copy)); return r; }).catch(() => caches.match('index.html')));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return r;
  })));
});
