// Offline support. Always tries the internet first, so updates show up
// right away; falls back to the saved copy when there is no connection.
// The leaderboard (script.google.com) is never cached.
const CACHE = 'pollen-panic';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll([
    './', 'index.html', 'style.css', 'game.js', 'audio.js', 'config.js', 'manifest.webmanifest',
    'fonts/archivo-black.woff2', 'fonts/source-sans-3.woff2', 'icons/icon-192.png', 'images/biobuzz.webp',
  ])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
