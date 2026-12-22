const CACHE_NAME = 'slot-guide-v1.0.0-r1';
const PRECACHE_URLS = [
  './',
  './index.html',
  './guide-data.json'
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
          .then((res) => (res && res.ok && res.type === 'basic')
            ? cache.put(normalizedCacheKey(new Request(new URL(u, self.location.href))), res)
            : null)
          .catch(() => null))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('slot-guide-') && k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

async function notifyMasterUpdated(masterVersion) {
  try {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: false });
    clients.forEach((c) => c.postMessage({ type: 'GUIDE_DATA_UPDATED', masterVersion: masterVersion || '' }));
  } catch (e) {}
}

function staleWhileRevalidate(event, req, cacheKey, isMasterJson, isNav) {
  return caches.open(CACHE_NAME).then((cache) => {
    return cache.match(cacheKey).then((cachedHit) => {
      const netUpdate = fetch(req, { cache: 'no-cache' }).then(async (res) => {
        if (res && res.ok && res.type === 'basic') {
          let changedMasterVer = null;
          if (isMasterJson && cachedHit) {
            try {
              const [oldTxt, newTxt] = await Promise.all([cachedHit.clone().text(), res.clone().text()]);
              if (oldTxt !== newTxt) {
                const parsed = JSON.parse(newTxt);
                changedMasterVer = parsed && parsed.masterVersion ? String(parsed.masterVersion) : 'updated';
              }
            } catch (e) {}
          }
          await cache.put(cacheKey, res.clone());
          if (changedMasterVer) {
            await notifyMasterUpdated(changedMasterVer);
          }
        }
        return res;
      }).catch(() => null);

      if (cachedHit) {
        event.waitUntil(netUpdate);
        return cachedHit;
      }

      return netUpdate.then((res) => {
        if (res) return res;
        if (isNav) return cache.match(normalizedCacheKey(new Request(new URL('./index.html', self.location.href))));
        return new Response('', { status: 503, statusText: 'Offline' });
      });
    });
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin || /\/test(\/|$)/i.test(url.pathname)) {
    return;
  }

  const cacheKey = normalizedCacheKey(req);
  const isMasterJson = /\/guide-data\.json$/i.test(url.pathname);
  const isNav = req.mode === 'navigate';
  event.respondWith(staleWhileRevalidate(event, req, cacheKey, isMasterJson, isNav));
});
