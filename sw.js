// 렛츠에셋 서비스워커 — 항상 새 파일을 먼저 받고(네트워크 우선), 끊겼을 때만 저장본을 쓴다.
// 저장은 화면을 여는 데 필요한 것(HTML·CSS·JS)과 작은 핵심 자료만, 개수 상한을 둔다.
// 일봉(data/market/hist)·실거래(data/realestate/trades)·이미지는 크고 많아 저장하지 않는다(2026-12-05).
const CACHE = 'lets-asset-v10';
const MAX_ENTRIES = 160;
const SKIP = /\/data\/(market\/hist|realestate\/(trades|rent)|img|raw)\//;
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('lets-asset-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
async function put(req, res) {
  const c = await caches.open(CACHE);
  await c.put(req, res);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i += 1) await c.delete(keys[i]); // 오래된 것부터 정리
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    try {
      const r = await fetch(e.request);
      if (r.ok && !SKIP.test(url.pathname)) e.waitUntil(put(e.request, r.clone()));
      return r;
    } catch {
      return (await caches.match(e.request)) || Response.error();
    }
  })());
});
