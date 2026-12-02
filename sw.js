const CACHE_NAME = 'slot-tools-v2.0.0';
const NETWORK_TIMEOUT_MS = 2500;
const CORE_ASSETS = [
  './',
  './index.html',
  './estimator.html',
  './log.html',
  './help.html',
  './ocr-engine.js',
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

async function fetchWithTimeout(req, timeoutMs) {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(req, { signal: controller.signal });
  } finally {
    clearTimeout(timerId);
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 同一オリジン以外（OCR用CDN等）、または /test/ 環境はキャッシュ制御から除外
  if (url.origin !== self.location.origin || /\/test(\/|$)/i.test(url.pathname)) {
    return;
  }

  // クエリ文字列を除去した正規化URLをキャッシュキーとして使用（重複蓄積の防止）
  const normalizedUrl = url.origin + url.pathname;

  event.respondWith(
    fetchWithTimeout(req, NETWORK_TIMEOUT_MS)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(normalizedUrl, clone));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(normalizedUrl);
        if (cached) return cached;
        return caches.match(req, { ignoreSearch: true });
      })
  );
});