const CACHE_NAME = 'slot-tools-v2.25.0';
const PRECACHE_URLS = [
  './',
  './index.html',
  './estimator.html',
  './log.html',
  './help.html',
  './admin.html',
  './machines-data.js',
  './tuning-config.js',
  './ocr-engine.js',
  './qr-engine.js',
  './machine-info.js',
  './share-merge.js',
  './data-fix.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

function normalizedCacheKey(request) {
  const url = new URL(request.url);
  url.search = '';
  return url.toString();
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(
        PRECACHE_URLS.map((u) => fetch(u, { cache: 'reload' })
          .then((res) => (res && res.ok && res.type === 'basic') ? cache.put(normalizedCacheKey(new Request(new URL(u, self.location.href))), res) : null)
          .catch(() => null))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 外部オリジン（Tesseract CDN等）および /test/ テスト環境はキャッシュ対象外
  if (url.origin !== self.location.origin || /\/test(\/|$)/i.test(url.pathname)) {
    return;
  }

  const cacheKey = normalizedCacheKey(req);

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy));
          }
          return res;
        })
        .catch(() => caches.match(cacheKey).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy));
        }
        return res;
      })
      .catch(() => caches.match(cacheKey))
  );
});