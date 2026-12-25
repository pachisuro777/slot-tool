const CACHE_NAME = 'slot-tools-v3.4.8-r14';
const FETCH_TIMEOUT_MS = 2800;
const PRECACHE_URLS = [
  './',
  './index.html',
  './estimator.html',
  './support.html',
  './log.html',
  './help.html',
  './admin.html',
  './app-common.css',
  './app-core.js',
  './machines-data.js',
  './tuning-config.js',
  './bayes-core.js',
  './ocr-engine.js',
  './qr-engine.js',
  './machine-info.js',
  './share-merge.js',
  './data-fix.js',
  './workflow-helper.js',
  './ai-prompt-helper.js',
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

function networkFirstWithTimeout(event, req, cacheKey, fallbackToIndex) {
  const netPromise = fetch(req).then((res) => {
    if (res && res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, copy)).catch(() => null);
    }
    return res;
  });

  return caches.match(cacheKey).then((cachedHit) => {
    if (!cachedHit) {
      return netPromise.catch(() => (fallbackToIndex ? caches.match('./index.html') : undefined));
    }
    // 裏側での最新キャッシュ更新は応答後も継続
    event.waitUntil(netPromise.catch(() => null));

    let timerId = null;
    const timeoutPromise = new Promise((resolve) => {
      timerId = setTimeout(() => resolve(cachedHit), FETCH_TIMEOUT_MS);
    });

    return Promise.race([
      netPromise.then((res) => {
        if (timerId) clearTimeout(timerId);
        return res || cachedHit;
      }).catch(() => {
        if (timerId) clearTimeout(timerId);
        return cachedHit;
      }),
      timeoutPromise
    ]);
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 外部オリジン（Tesseract CDN等）、/test/ テスト環境、独立サブアプリ /guide/ はキャッシュ対象外
  if (url.origin !== self.location.origin || /\/(?:test|guide)(\/|$)/i.test(url.pathname)) {
    return;
  }

  const cacheKey = normalizedCacheKey(req);
  const isNav = req.mode === 'navigate';
  event.respondWith(networkFirstWithTimeout(event, req, cacheKey, isNav));
});
