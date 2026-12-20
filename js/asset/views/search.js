// 통합 검색 — 국내·미국 주식, ETF, 단지, 동네, 공시 회사를 한 번에.
import { searchIndex, snapshot, uniBase } from '../data.js';
import { sec, empty, logo, aptThumb, shakeEl } from '../ui.js?v=20261220a';
import { n, pctS, eok, esc, icon, MARKET_LABEL, money } from '../fmt.js';

let idxPromise = null;
const cache = new Map();

function load() {
  if (!idxPromise) idxPromise = searchIndex();
  return idxPromise;
}

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

function score(name, q) {
  const s = norm(name);
  if (s === q) return 0;
  if (s.startsWith(q)) return 1;
  const i = s.indexOf(q);
  if (i === 0) return 2;
  if (i > 0) return 3 + i / 1000;
  return -1;
}

function krKey(code, market) {
  return /^\d{6}$/.test(String(code)) ? `${code}.${market === 'KOSDAQ' ? 'KQ' : 'KS'}` : code;
}

export async function search(q) {
  const idx = await load();
  const key = norm(q);
  if (!key) return { stocks: [], apts: [], dongs: [], regions: [], corps: [] };
  if (cache.has(key)) return cache.get(key);

  const stocks = [];
  const snap = await snapshot().catch(() => null);
  for (const r of idx.stocks) {
    const sc = Math.min(...[score(r.n, key), score(r.k, key)].filter((x) => x >= 0));
    if (!Number.isFinite(sc)) continue;
    const it = snap ? (r.m === 'KOSPI' || r.m === 'KOSDAQ' ? snap._byCode.get(r.k) : snap._idx.get(r.k)) : null;
    stocks.push({ r, sc, it });
  }
  stocks.sort((a, b) => a.sc - b.sc || (b.r.cap || 0) - (a.r.cap || 0));
  const apts = [];
  for (const a of idx.apts) {
    const sc = score(a.apt, key);
    if (sc >= 0) apts.push({ a, sc });
  }
  apts.sort((x, y) => x.sc - y.sc || y.a.n - x.a.n);
  const dongs = idx.dongs.map((d) => ({ d, sc: score(d.umd, key) })).filter((x) => x.sc >= 0).sort((a, b) => a.sc - b.sc).slice(0, 30);
  const regions = idx.regions.map((r) => ({ r, sc: score(r.name, key) })).filter((x) => x.sc >= 0).sort((a, b) => a.sc - b.sc).slice(0, 20);
  const corps = idx.corps.map((c) => ({ c, sc: score(c.name, key) })).filter((x) => x.sc >= 0).sort((a, b) => a.sc - b.sc).slice(0, 20);

  const out = {
    stocks: stocks.slice(0, 60).map(({ r, it }) => ({
      title: r.n, sub: `${MARKET_LABEL[r.m] || r.m} · ${uniBase(r.k)}`,
      value: (it ? it.last : r.p) === null || (it ? it.last : r.p) === undefined ? '' : money(it ? it.last : r.p, r.m === 'KOSPI' || r.m === 'KOSDAQ' ? 'KRW' : 'USD'),
      chg: it ? it.chg1d : r.c, href: `#/s/${encodeURIComponent(r.m === 'KOSPI' || r.m === 'KOSDAQ' ? krKey(r.k, r.m) : uniBase(r.k))}`,
      ico: logo(r.m === 'KOSPI' || r.m === 'KOSDAQ' ? krKey(r.k, r.m) : uniBase(r.k), r.n),
    })),
    apts: apts.slice(0, 60).map(({ a }) => ({
      title: a.apt, sub: `${a.umd} · ${a.n}건`, value: '', href: `#/hood/a/${a.code}/${encodeURIComponent(a.apt)}`,
      ico: aptThumb(a.code, a.apt, 'xs'),
    })),
    dongs: dongs.map(({ d }) => ({ title: d.umd, sub: d.region, value: '', href: `#/hood/r/${d.code}/${encodeURIComponent(d.umd)}` })),
    regions: regions.map(({ r }) => ({ title: r.name, sub: r.group, value: '', href: `#/hood/r/${r.code}` })),
    corps: corps.map(({ c }) => ({
      title: c.name, sub: `${MARKET_LABEL[c.market] || c.market} · DART`, value: '',
      href: `#/s/${encodeURIComponent(krKey(c.code, c.market))}`,
    })),
  };
  cache.set(key, out);
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  return out;
}

// ---------- 헤더 검색 패널 ----------
export function mountHeaderSearch() {
  document.querySelectorAll('[data-searchbox]').forEach((box) => {
    const input = box.querySelector('[data-searchinput]');
    const panel = document.createElement('div');
    panel.className = 'sres';
    panel.hidden = true;
    box.appendChild(panel);
    let items = [];
    let sel = -1;
    let seq = 0;

    const close = () => { panel.hidden = true; sel = -1; input.setAttribute('aria-expanded', 'false'); };
    const go = (href) => { close(); input.value = ''; location.hash = href.replace(/^#/, '#'); };

    const renderPanel = (res) => {
      const groups = [
        ['종목 · ETF', res.stocks.slice(0, 6)],
        ['단지', res.apts.slice(0, 4)],
        ['동네', [...res.dongs.slice(0, 3), ...res.regions.slice(0, 2)]],
        ['공시', res.corps.slice(0, 3)],
      ];
      items = [];
      let html = '';
      for (const [label, list] of groups) {
        if (!list.length) continue;
        html += `<div class="grp">${label}</div>`;
        for (const x of list) {
          items.push(x);
          html += `<div class="opt" role="option" data-i="${items.length - 1}">
            <span class="nm">${esc(x.title)}<small>${esc(x.sub)}</small></span>
            <span class="vv">${x.value ? esc(x.value) : ''}${x.chg === undefined || x.chg === null ? '' : ` <span class="${x.chg > 0 ? 'up' : x.chg < 0 ? 'down' : 'flat'}">${x.chg > 0 ? '+' : ''}${n(x.chg, 2)}%</span>`}</span></div>`;
        }
      }
      if (!items.length) html = `<div class="none">‘${esc(input.value)}’와 맞는 것이 없습니다. 종목코드나 단지 이름 일부로 다시 찾아 보세요.</div>`;
      const total = res.stocks.length + res.apts.length + res.dongs.length + res.regions.length + res.corps.length;
      if (total) html += `<a class="all" href="#/search?q=${encodeURIComponent(input.value)}">전체 결과 보기 (${total}건) ${icon.arrow}</a>`;
      panel.innerHTML = html;
      panel.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      panel.querySelectorAll('.opt').forEach((el) => {
        el.addEventListener('mousedown', (e) => { e.preventDefault(); go(items[+el.dataset.i].href); });
      });
    };

    let timer = null;
    const run = async () => {
      const q = input.value.trim();
      if (!q) { close(); return; }
      const my = ++seq;
      panel.hidden = false;
      panel.innerHTML = '<div class="none">찾는 중…</div>';
      const res = await search(q).catch(() => null);
      if (my !== seq) return;
      if (!res) { panel.innerHTML = '<div class="none">검색 자료를 불러오지 못했습니다.</div>'; return; }
      renderPanel(res);
    };

    input.addEventListener('focus', () => { if (input.value.trim()) run(); });
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 160); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && panel.hidden) {
        if (input.value.trim()) { e.preventDefault(); go(`/search?q=${encodeURIComponent(input.value.trim())}`); }
        else { /* §32-4 흔들어 알리기 — 빈 검색어 */ e.preventDefault(); shakeEl(input.closest('.searchbox') || input); input.focus(); }
        return;
      }
      if (panel.hidden) return;
      const opts = [...panel.querySelectorAll('.opt')];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!opts.length) return;
        sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
        opts.forEach((o, i) => o.classList.toggle('sel', i === sel));
        opts[sel].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        if (sel >= 0 && items[sel]) { e.preventDefault(); go(items[sel].href); }
        else if (input.value.trim()) { e.preventDefault(); go(`/search?q=${encodeURIComponent(input.value.trim())}`); }
        else { /* §32-4 흔들어 알리기 — 빈 검색어 */ e.preventDefault(); shakeEl(input.closest('.searchbox') || input); input.focus(); }
      } else if (e.key === 'Escape') { close(); input.blur(); }
    });
    document.addEventListener('pointerdown', (e) => {
      if (!box.contains(e.target)) close();
    });
  });
}

// ---------- 검색 결과 화면 ----------
export async function renderSearch(root, route) {
  const q = (route.q || '').trim();
  const res = q ? await search(q) : null;
  const snap = await snapshot();
  const idx = await load();
  const total = res ? res.stocks.length + res.apts.length + res.dongs.length + res.regions.length + res.corps.length : 0;

  const groups = res ? [
    ['종목 · ETF', res.stocks, '주식·ETF'],
    ['단지', res.apts, '아파트'],
    ['동네', [...res.dongs, ...res.regions], '구·동'],
    ['공시', res.corps, 'DART'],
  ].filter(([, list]) => list.length) : [];

  root.innerHTML = `
  <section class="hero" style="padding-bottom:26px">
    <div class="kick"><span>통합 검색</span><span class="now">국내·미국 주식 · ETF · 단지 · 동네 · 공시</span></div>
    <h1 class="big" style="font-size:clamp(26px,3.6vw,40px)">${q ? `‘${esc(q)}’ ${total}건` : '무엇을 찾나'}</h1>
    ${q && !total ? '<p class="lede">맞는 것이 없습니다. 종목코드나 단지 이름 일부로 다시 찾아 보세요.</p>' : ''}
  </section>
  ${q && total ? groups.map(([label, list], gi) => sec(String(gi + 1).padStart(2, '0'), label, `${list.length}건${list.length >= 60 ? ' 이상' : ''}`,
    `<div class="list flat">${list.map((x) => `<a class="row" href="${esc(x.href)}">
      <span class="dt">${esc(x.dt || '')}</span>
      <span class="tt"><span class="ttico">${x.ico || ''}</span>${esc(x.title)}<small>${esc(x.sub)}</small></span>
      <span class="vv">${x.value ? esc(x.value) : ''}${x.chg === undefined || x.chg === null ? '' : `<span class="${x.chg > 0 ? 'up' : x.chg < 0 ? 'down' : 'flat'}"> ${x.chg > 0 ? '+' : ''}${n(x.chg, 2)}%</span>`}</span>
    </a>`).join('')}</div>`)).join('')
      : (q ? empty('다른 말로 찾아 보세요. 예: <b>삼성</b>, <b>005930</b>, <b>래미안</b>, <b>오류동</b>') : quickLinks(idx, snap))}
  `;
}

function quickLinks(idx, snap) {
  const kr = idx.stocks.filter((r) => r.m === 'KOSPI' || r.m === 'KOSDAQ').sort((a, b) => (b.cap || 0) - (a.cap || 0)).slice(0, 10);
  const us = idx.stocks.filter((r) => ['NASDAQ', 'NYSE', 'AMEX'].includes(r.m) && r.t === 'stock').sort((a, b) => (b.cap || 0) - (a.cap || 0)).slice(0, 10);
  const etf = idx.stocks.filter((r) => r.t === 'etf').slice(0, 10);
  const apt = idx.apts.slice(0, 10);
  return sec('01', '많이 찾는 것', '시가총액·거래 순',
    `<div class="cols3">
      <div><h3 class="h3">국내 주식</h3>${quickTable(kr, 'KOSPI')}</div>
      <div><h3 class="h3">미국 주식</h3>${quickTable(us, 'US')}</div>
      <div><h3 class="h3">ETF · 단지</h3>${quickTable(etf, 'ETF')}
        <table class="tbl mini" style="margin-top:10px">${apt.map((a) => `<tr><td><a href="#/hood/a/${a.code}/${encodeURIComponent(a.apt)}">${esc(a.apt)}</a><div class="sub">${esc(a.umd)}</div></td><td class="dim r">${a.n}건</td></tr>`).join('')}</table></div>
    </div>`);
}

function quickTable(rows, kind) {
  return `<table class="tbl mini">${rows.map((r) => `<tr>
    <td><a href="#/s/${encodeURIComponent(kind === 'KOSPI' ? krKey(r.k, r.m) : uniBase(r.k))}">${esc(r.n)}</a><div class="sub">${esc(uniBase(r.k))}</div></td>
    <td class="n r">${r.p === null ? '' : money(r.p, r.m === 'KOSPI' || r.m === 'KOSDAQ' ? 'KRW' : 'USD')}</td>
    <td class="dim r">${pctS(r.c)}</td></tr>`).join('')}</table>`;
}
