// 페이지(MAIN 세계)에서 네이버 화면이 스스로 받는 JSON 응답을 기록한다.
// '#lets-crawl' 로 열린 탭에서만 다음 쪽을 이어 받는다(같은 요청을 사람 속도로, 최대 30쪽).
(() => {
  const TAG = 'lets-listing';
  const CRAWL = location.hash.includes('lets-crawl');
  const post = (m) => window.postMessage({ src: TAG, ...m }, '*');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const interesting = (u) => /land\.naver\.com/.test(u) && /(api|front-api)/.test(u);
  let replaying = false;

  const origFetch = window.fetch;
  const isList = (u) => /articles|article\/list|\/list/.test(u);

  async function replayPages(url, headers) {
    if (replaying) return;
    replaying = true;
    try {
      const u = new URL(url, location.href);
      if (!u.searchParams.has('page')) { post({ type: 'done', reason: 'nopage' }); return; }
      let page = parseInt(u.searchParams.get('page'), 10) || 1;
      for (let i = 0; i < 30; i++) {
        await sleep(1800 + Math.random() * 2200);
        page += 1; u.searchParams.set('page', String(page));
        const r = await origFetch(u.href, { headers, credentials: 'include' });
        if (r.status === 429 || r.status === 403) { post({ type: 'done', reason: 'blocked', status: r.status }); return; }
        if (!r.ok) { post({ type: 'done', reason: 'http' + r.status }); return; }
        const body = await r.json().catch(() => null);
        post({ type: 'cap', url: u.href, status: r.status, body, replay: true });
        const more = typeof body?.isMoreData === 'boolean' ? body.isMoreData : typeof body?.result?.hasNextPage === 'boolean' ? body.result.hasNextPage : null;
        const items = body?.articleList || body?.result?.list || [];
        if (more === false || !items.length) { post({ type: 'done', reason: 'end' }); return; }
      }
      post({ type: 'done', reason: 'maxpages' });
    } catch (e) { post({ type: 'done', reason: 'error:' + String(e).slice(0, 60) }); }
  }

  function seen(url, status, body, headers, method) {
    if (!interesting(url) || body == null) return;
    post({ type: 'cap', url, status, body, method });
    if (CRAWL && isList(url) && status === 200) {
      const more = typeof body?.isMoreData === 'boolean' ? body.isMoreData : typeof body?.result?.hasNextPage === 'boolean' ? body.result.hasNextPage : null;
      const items = body?.articleList || body?.result?.list || [];
      if (more === false || !items.length) post({ type: 'done', reason: 'end' });
      else replayPages(url, headers);
    }
  }

  window.fetch = async function (input, init) {
    const res = await origFetch.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : input?.url;
      if (url && interesting(url) && (res.headers.get('content-type') || '').includes('json')) {
        const hdr = {};
        const h = init?.headers || (typeof input !== 'string' ? input.headers : null);
        if (h) (h.forEach ? h.forEach((v, k) => { hdr[k] = v; }) : Object.assign(hdr, h));
        res.clone().json().then((b) => seen(new URL(url, location.href).href, res.status, b, hdr, init?.method || 'GET')).catch(() => {});
      }
    } catch { /* 페이지 동작에 영향 주지 않는다 */ }
    return res;
  };

  const XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send, XH = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (m, u) { this._lets = { url: new URL(u, location.href).href, method: m, hdr: {} }; return XO.apply(this, arguments); };
  XMLHttpRequest.prototype.setRequestHeader = function (k, v) { if (this._lets) this._lets.hdr[k] = v; return XH.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener('load', () => {
      try {
        const m = this._lets;
        if (!m || !interesting(m.url) || !(this.getResponseHeader('content-type') || '').includes('json')) return;
        seen(m.url, this.status, JSON.parse(this.responseText), m.hdr, m.method);
      } catch { /* 무시 */ }
    });
    return XS.apply(this, arguments);
  };
})();
