// 렛츠에셋 서비스워커 — 항상 새 파일을 먼저 받고(네트워크 우선), 끊겼을 때만 저장본을 쓴다.
// 예전 v1 은 첫 화면을 한 번 저장한 뒤 계속 저장본만 보여줘 새 시장 화면이 안 보일 수 있었다(2026-12-02).
const CACHE = 'lets-asset-v2';
self.addEventListener('install', (e) => { self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    try {
      const r = await fetch(e.request);
      if (r.ok) { const c = await caches.open(CACHE); c.put(e.request, r.clone()); }
      return r;
    } catch {
      return (await caches.match(e.request)) || Response.error();
    }
  })());
});
