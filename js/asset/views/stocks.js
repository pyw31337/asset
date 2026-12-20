// 주식 — 국내·미국·ETF·원자재/환율/금리·전 종목. 수집한 전 종목(universe.json)을 검색·정렬·필터로 찾아본다.
// 숫자는 모두 수집 파일에서 센 값이다(가짜 개수 금지). 시세만 있는 종목과 일봉 차트가 있는 종목을 구분해 알린다.
import { snapshot, universe, usEtfList, uniBase } from '../data.js';
import { esc, n, pct, pctS, MARKET_LABEL } from '../fmt.js';
import { sec, empty, logo } from '../ui.js?v=20261220a';
import { spark } from '../lists.js';

export const STOCK_TABS = [
  ['today', '시장', '#/today'], ['kr', '국내', '#/stocks/kr'], ['us', '미국', '#/stocks/us'],
  ['etf', 'ETF·ETN', '#/stocks/etf'], ['macro', '원자재·환율·금리', '#/stocks/macro'],
  ['capital', '공시', '#/capital'], ['all', '전 종목', '#/stocks/all'],
];

const SPEC = {
  kr: { label: '국내 주식', pick: (r) => (r.m === 'KOSPI' || r.m === 'KOSDAQ') && r.t === 'stock', markets: ['KOSPI', 'KOSDAQ'], cov: ['KOSPI', 'KOSDAQ'] },
  us: { label: '미국 주식', pick: (r) => ['NASDAQ', 'NYSE', 'AMEX'].includes(r.m) && r.t === 'stock', markets: ['NASDAQ', 'NYSE', 'AMEX'], cov: ['NASDAQ', 'NYSE', 'AMEX'] },
  etf: { label: 'ETF·ETN', pick: (r) => r.t === 'etf' || r.t === 'etn', markets: null, cov: ['US_ETF'] },
  all: { label: '전 종목', pick: () => true, markets: null },
};
const isKR = (r) => r.m === 'KOSPI' || r.m === 'KOSDAQ';
const TYPE_LABEL = { stock: '주식', etf: 'ETF', etn: 'ETN' };
const PAGE = 100;

/** 시총: 국내는 억원, 미국은 백만 달러로 수집된다. */
function capText(r) {
  if (r.cap === null || r.cap === undefined) return '—';
  if (isKR(r)) return r.cap >= 10000 ? `${n(r.cap / 10000, 1)}조` : `${n(r.cap)}억`;
  const eokUsd = r.cap / 100; // 백만 달러 → 억 달러
  return eokUsd >= 10000 ? `$${n(eokUsd / 10000, 1)}조` : `$${n(eokUsd)}억`;
}
/** 거래대금: 국내 백만원, 미국 천 달러. */
function tvText(r) {
  if (r.tv === null || r.tv === undefined) return '—';
  if (isKR(r)) return r.tv >= 10000 ? `${n(r.tv / 10000, 1)}억` : `${n(r.tv)}백만`;
  const m = r.tv / 1000; // 백만 달러
  return m >= 100 ? `$${n(m / 100, 1)}억` : `$${n(m, 1)}백만`;
}
const priceText = (r) => (r.p === null || r.p === undefined ? '—' : isKR(r) ? `${n(r.p)}원` : `$${n(r.p, 2)}`);
const issuerOf = (r) => (isKR(r) && r.t === 'etf' ? String(r.n).split(/[\s]/)[0] : '');

export async function render(root, { tab = 'kr' } = {}) {
  if (tab === 'macro') return renderMacro(root);
  const spec = SPEC[tab] || SPEC.kr;
  const [uni, snap, etfList] = await Promise.all([universe(), snapshot(), tab === 'etf' ? usEtfList().catch(() => null) : null]);
  const base = uni._rows.filter(spec.pick);
  // 미국 ETF·ETN 전체 목록(나스닥 스크리너) — 상세·일봉이 있는 선별 종목과 겹치면 선별 쪽을 쓴다. 시세만 있고 상세 화면은 없다.
  let extra = 0;
  if (etfList?.items?.length) {
    const have = new Set(base.map((r) => uniBase(r.k).toUpperCase()));
    for (const [sym, name, price, chg, y1] of etfList.items) {
      if (have.has(sym.toUpperCase())) continue;
      base.push({ k: sym, n: name, m: 'US_LIST', t: 'etf', p: price, c: chg, cap: null, tv: null, y1, extra: true });
      extra += 1;
    }
  }
  const st = { q: '', mk: '', ty: '', is: '', sort: 'cap', dir: -1, shown: PAGE };

  // 수집 범위 — 거래소가 알려 준 상장 수(listed)와 실제로 받은 수(got)를 그대로 보인다.
  const counts = uni.counts || {};
  const marketRows = (spec.cov || Object.keys(counts)).filter((m) => counts[m])
    .map((m) => `${esc(MARKET_LABEL[m] || m)} ${n(counts[m].got)}/${n(counts[m].listed)}`).join(' · ');
  const nChart = (snap.items || []).length;
  const cover = `<p class="cov-note"><b>수집 범위</b> — ${esc(spec.label)} ${n(base.length)}개의 오늘 시세와 등락을 모두 조회할 수 있습니다(시총·거래대금은 받은 종목만). `
    + `${marketRows ? `(받은 수/상장 수 — ${marketRows}) ` : ''}`
    + `일봉 차트와 상세 지표는 선별한 ${n(nChart)}개 자산에만 있고, 나머지는 오늘 시세만 보입니다.${extra ? ` 미국 ETF·ETN 중 ${n(extra)}개는 나스닥 상장 목록(${esc(etfList.as_of || '')} 기준)에서 가져와 종가·등락률·1년 수익률만 있고 상세 화면이 없습니다.` : ''} 아직 수집하지 못한 시장(코넥스 등)은 목록에 없습니다.</p>`;

  const issuers = new Map();
  base.forEach((r) => { const i = issuerOf(r); if (i) issuers.set(i, (issuers.get(i) || 0) + 1); });
  const issuerChips = [...issuers].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const mkChips = spec.markets ? spec.markets : [...new Set(base.map((r) => r.m))];
  const tyChips = [...new Set(base.map((r) => r.t))];

  root.innerHTML = `
    <div class="kick"><span>주식 · ${esc(spec.label)}</span></div>
    <h1 class="lede" style="margin-top:8px">${esc(spec.label)} ${n(base.length)}개, 이름·코드로 바로 찾습니다.</h1>
    ${cover}
    ${sec('01', spec.label, '검색 · 정렬 · 필터', `
      <div class="scr-bar">
        <label class="search"><input data-q type="search" placeholder="종목명·코드 검색" aria-label="종목 검색" autocomplete="off"></label>
        <div class="chips" data-mk>${mkChips.length > 1 ? chip('mk', '', '전체 시장') + mkChips.map((m) => chip('mk', m, MARKET_LABEL[m] || m)).join('') : ''}</div>
        <div class="chips" data-ty>${tyChips.length > 1 ? chip('ty', '', '전체 유형') + tyChips.map((t) => chip('ty', t, TYPE_LABEL[t] || t)).join('') : ''}</div>
        ${issuerChips.length ? `<div class="chips" data-is>${chip('is', '', '전체 운용사') + issuerChips.map(([i, c]) => chip('is', i, `${i} ${c}`)).join('')}</div>` : ''}
      </div>
      <div class="tw" data-table></div>`)}`;

  const table = root.querySelector('[data-table]');
  function chip(k, v, label) { return `<button type="button" data-f="${k}" data-v="${esc(v)}" class="${v === '' ? 'on' : ''}">${esc(label)}</button>`; }

  function rows() {
    const q = st.q.trim().toLowerCase();
    let list = base.filter((r) => (!st.mk || r.m === st.mk) && (!st.ty || r.t === st.ty) && (!st.is || issuerOf(r) === st.is)
      && (!q || r.n.toLowerCase().includes(q) || r.k.toLowerCase().includes(q)));
    const val = (r) => (st.sort === 'chg' ? r.c : st.sort === 'tv' ? r.tv : st.sort === 'c3' ? r.c3 : r.cap);
    list = list.slice().sort((a, b) => {
      const x = val(a); const y = val(b);
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (x - y) * st.dir;
    });
    return list;
  }
  const arrow = (k) => (st.sort === k ? (st.dir < 0 ? ' ↓' : ' ↑') : '');
  function paint() {
    const list = rows();
    const part = list.slice(0, st.shown);
    table.innerHTML = list.length ? `<table class="tbl assets scr">
      <thead><tr><th>종목</th><th class="r">현재가</th>
        <th class="r"><button type="button" class="linklike thb" data-s="chg">1일${arrow('chg')}</button></th>
        <th class="r hide-m"><button type="button" class="linklike thb" data-s="cap">시총${arrow('cap')}</button></th>
        <th class="r hide-m"><button type="button" class="linklike thb" data-s="tv">거래대금${arrow('tv')}</button></th></tr></thead>
      <tbody>${part.map((r) => `<tr class="arow">
        <td>${r.extra ? `<span class="nm">${esc(r.n)}</span>` : `<a href="#/s/${encodeURIComponent(r.k)}">${logo(r.k, r.n)} <span class="nm">${esc(r.n)}</span></a>`}
          <div class="sub">${esc(r.k)} · ${esc(MARKET_LABEL[r.m] || r.m)} · ${esc(TYPE_LABEL[r.t] || r.t)}${r.extra && r.y1 !== null && r.y1 !== undefined ? ` · 1년 ${pct(r.y1, 1)}` : ''}</div></td>
        <td class="n r">${priceText(r)}</td><td class="n r">${pctS(r.c)}</td>
        <td class="n r hide-m">${capText(r)}</td><td class="n r hide-m">${tvText(r)}</td></tr>`).join('')}</tbody></table>
      <p class="note" style="margin-top:10px">${n(list.length)}개 중 ${n(part.length)}개${part.length < list.length ? ` · <button type="button" class="linklike" data-more>${n(Math.min(PAGE, list.length - part.length))}개 더 보기</button>` : ''}</p>`
      : empty('조건에 맞는 종목이 없습니다. 검색어나 필터를 바꿔 보세요.');
  }
  root.querySelector('[data-q]').addEventListener('input', (e) => { st.q = e.target.value; st.shown = PAGE; paint(); });
  root.addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]');
    if (f) {
      st[f.dataset.f] = f.dataset.v; st.shown = PAGE;
      f.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === f));
      paint(); return;
    }
    const s = e.target.closest('[data-s]');
    if (s) { st.dir = st.sort === s.dataset.s ? -st.dir : -1; st.sort = s.dataset.s; paint(); return; }
    if (e.target.closest('[data-more]')) { st.shown += PAGE; paint(); }
  });
  paint();
}

async function renderMacro(root) {
  const snap = await snapshot();
  const groups = [['commodity', '원자재'], ['fx', '환율'], ['rate', '금리'], ['crypto', '가상자산']];
  const items = (snap.items || []).filter((i) => groups.some(([g]) => g === i.group));
  root.innerHTML = `
    <div class="kick"><span>주식 · 원자재·환율·금리</span></div>
    <h1 class="lede" style="margin-top:8px">원자재·환율·금리·가상자산 ${n(items.length)}개를 한곳에서 봅니다.</h1>
    ${groups.map(([g, label], i) => {
      const rows = items.filter((x) => x.group === g);
      return sec(String(i + 1).padStart(2, '0'), label, `${n(rows.length)}개`, rows.length ? `<div class="tw"><table class="tbl assets">
        <thead><tr><th>자산</th><th class="r">현재</th><th class="r">1일</th><th class="r hide-m">1년</th><th class="r hide-m">추이</th></tr></thead>
        <tbody>${rows.map((r) => `<tr class="arow"><td><a href="#/s/${encodeURIComponent(r.y)}"><span class="nm">${esc(r.name)}</span></a></td>
          <td class="n r">${n(r.last, r.last < 100 ? 2 : 0)}${esc(r.unit && r.unit !== '원' ? ' ' + r.unit : '')}</td><td class="n r">${pctS(r.chg1d)}</td>
          <td class="n r hide-m">${pctS(r.chg1y, 1)}</td><td class="r hide-m">${r.spark ? spark(r.spark, { w: 90, h: 26 }) : '—'}</td></tr>`).join('')}</tbody></table></div>` : empty('수집된 자산이 없습니다.'));
    }).join('')}
    <p class="cov-note"><b>수집 범위</b> — 위 목록은 현재 수집하는 자산 전체입니다. 목록에 없는 품목(농산물 등)은 아직 수집하지 않습니다.</p>`;
}
