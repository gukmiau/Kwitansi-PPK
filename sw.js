// sw.js - hanya menyimpan kerangka tampilan. Data transaksi & foto TIDAK disimpan di cache.
// Naikkan nomor VERSI setiap kali mengubah file tampilan.
const VERSI = 'kuitansi-v1';
const BERKAS = ['./', 'index.html', 'styles.css', 'config.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSI).then(c => c.addAll(BERKAS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(x => x !== VERSI).map(x => caches.delete(x))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Utamakan versi terbaru; pakai cache hanya saat jaringan gagal.
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const salin = res.clone(); caches.open(VERSI).then(c => c.put(e.request, salin)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
