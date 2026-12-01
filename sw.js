const CACHE_NAME = 'slot-tools-v1.10.0';
const CORE_ASSETS = [
  './',
  './index.html',
  './estimator.html',
  './log.html',
  './help.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 同一オリジン以外、または /test/ 環境はキャッシュ制御から除外
  if (url.origin !== self.location.origin || /\/test(\/|$)/i.test(url.pathname)) {
    return;
  }

  // Network First: オンライン時は最新を取得してキャッシュ更新、オフライン時はキャッシュ返却
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});