// 내 취향 — 좋아요(관심)한 종목·동네·단지를 자산군·시장·규모·가격대·밸류에이션으로 겹쳐 보고,
// 이유가 붙은 종목·단지를 추천한다. 계산은 브라우저에서 하고 후보 색인(data/taste_pool.json)만 받는다.
import { optional } from '../data.js';
import { watch, mergeAccountWatch } from '../store.js';
import { esc, n, pctS } from '../fmt.js';

const KIND_W = { 자산군: 1.0, 시장: 0.45, 규모: 0.55, 가격대: 0.35, 밸류: 0.4, 수익성: 0.3, 추세: 0.25, 섹터: 0.5, 지역: 0.8, 지역구: 0.4 };
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.2s-7.4-4.6-9.2-9.1C1.2 7.6 3.4 4.6 6.6 4.6c2 0 3.6 1.1 4.4 2.7.8-1.6 2.4-2.7 4.4-2.7 3.2 0 5.4 3 4.8 6.5-1.8 4.5-9.2 9.1-9.2 9.1z"/></svg>';

const state = { pool: null, error: null, rendered: false };

// 데일리 로테이션 — 한국 시간 날짜 시드. 같은 날은 같고, 자정이 지나면 새 추천 묶음.
function dayKey() { return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10); }
function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function dailyNoise(id) { return (hash32(dayKey() + '|asset|' + id) % 1000) / 1000; }

function bandApt(v) {
  if (!v) return '가격 미상';
  if (v < 30000) return '평균 3억 미만';
  if (v < 60000) return '평균 3~6억';
  if (v < 90000) return '평균 6~9억';
  if (v < 150000) return '평균 9~15억';
  return '평균 15억 이상';
}

function facetsOfApt(a, regions) {
  const r = regions[a.c] || {};
  const f = [];
  if (r.groupLabel) f.push('지역:' + r.groupLabel);
  if (r.name) f.push('지역구:' + r.name);
  if (r.p59) f.push('가격대:' + bandApt(r.p59));
  return f;
}
function facetsOfSymbol(s) {
  const f = [];
  if (s.g) f.push('자산군:' + s.g);
  if (s.m) f.push('시장:' + s.m);
  if (s.size) f.push('규모:' + s.size);
  if (s.band) f.push('가격대:' + s.band);
  if (s.perBand) f.push('밸류:' + s.perBand);
  if (s.roeBand) f.push('수익성:' + s.roeBand);
  if (s.y1 != null) f.push('추세:' + (s.y1 >= 30 ? '1년 +30% 이상' : s.y1 >= 0 ? '1년 상승' : '1년 하락'));
  if (s.sector) f.push('섹터:' + s.sector);
  return f;
}
function facetsOfHood(h, regions) {
  const r = regions[h.code] || {};
  const f = [];
  if (r.groupLabel || h.group) f.push('지역:' + (r.groupLabel || h.group));
  if (r.name || h.name) f.push('지역구:' + (r.name || h.name));
  return f;
}

function compute(rows) {
  const counts = new Map();
  rows.forEach((row) => row.facets.forEach((f) => {
    const c = counts.get(f) || { n: 0 };
    c.n += 1;
    counts.set(f, c);
  }));
  const total = rows.length;
  const weights = [];
  counts.forEach((c, f) => {
    const kind = f.split(':')[0];
    const share = c.n / Math.max(1, total);
    const w = share * (KIND_W[kind] || 0.3) + (c.n >= 2 ? 0.04 : 0);
    if (w > 0.02) weights.push({ f, w, share, n: c.n, kind });
  });
  weights.sort((a, b) => b.w - a.w);
  const wmap = {};
  weights.forEach((x) => { wmap[x.f] = x.w; });
  return { weights, wmap, total };
}

function labelOf(f) {
  const i = f.indexOf(':');
  return { kind: f.slice(0, i), label: f.slice(i + 1) };
}

function score(facets, wmap) {
  let s = 0;
  const reasons = [];
  facets.forEach((f) => {
    const w = wmap[f];
    if (!w) return;
    s += w;
    reasons.push({ f, w });
  });
  reasons.sort((a, b) => b.w - a.w);
  return { s, reasons };
}

function diversify(list, keyOf, cap, limit) {
  const out = [];
  const by = {};
  for (const x of list) {
    if (out.length >= limit) break;
    const k = keyOf(x);
    if ((by[k] || 0) >= cap) continue;
    by[k] = (by[k] || 0) + 1;
    out.push(x);
  }
  return out;
}

function sentence(t, rows) {
  const top = (kind, k) => t.weights.filter((x) => x.kind === kind).slice(0, k).map((x) => labelOf(x.f).label);
  const parts = [];
  const k = top('자산군', 2);
  if (k.length) parts.push(k.join(' · ') + ' 쪽을 봅니다');
  const size = top('규모', 1);
  if (size.length) parts.push(size[0] + '을 고릅니다');
  const val = top('밸류', 1);
  if (val.length) parts.push(val[0] + '을 선호합니다');
  const reg = top('지역', 1);
  if (reg.length) parts.push(reg[0] + ' 단지를 지켜봅니다');
  const price = top('가격대', 1);
  if (price.length) parts.push(price[0] + ' 근처입니다');
  return parts.length ? parts.join(', ') + '.' : '관심을 조금 더 담으면 취향이 또렷해집니다.';
}

function heart(id, title, subtitle, url) {
  return `<button type="button" class="t-heart" data-lets-like="${esc(id)}" data-lets-title="${esc(title)}" data-lets-subtitle="${esc(subtitle || '')}" data-lets-url="${esc(url || '')}" aria-pressed="false" aria-label="좋아요 ${esc(title)}">${HEART}</button>`;
}

function barsHTML(t) {
  const top = t.weights.slice(0, 12);
  const max = top.length ? top[0].w : 1;
  return `<div class="t-bars">${top.map((x, i) => {
    const l = labelOf(x.f);
    return `<div class="t-bar"><span class="k" title="${esc(l.kind)}">${esc(l.kind)} · ${esc(l.label)}</span><span class="t"><i class="${i < 3 ? 'on' : ''}" style="width:${Math.max(7, Math.round(x.w / max * 100))}%"></i></span><span class="p">${Math.round(x.share * 100)}%</span></div>`;
  }).join('')}</div>`;
}

function reasonsHTML(rs) {
  if (!rs || !rs.length) return '';
  return `<div class="t-reasons">${rs.slice(0, 3).map((r, i) => {
    const l = labelOf(r.f);
    return `<span class="t-reason ${i === 0 ? 'on' : ''}">${esc(l.kind)} · ${esc(l.label)}</span>`;
  }).join('')}</div>`;
}

function symbolRows(pool, t, liked) {
  const scored = pool.symbols.filter((s) => !liked.has('s:' + s.k)).map((s) => {
    const r = score(facetsOfSymbol(s), t.wmap);
    return { s, score: r.s + dailyNoise(s.k) * 0.32, reasons: r.reasons };
  }).filter((x) => x.score > 0.08).sort((a, b) => b.score - a.score);
  return diversify(scored, (x) => x.s.g || '', 4, 12);
}

function aptRows(pool, t, liked, regions) {
  const scored = pool.apts.filter((a) => !liked.has('a:' + a.c + ':' + a.a)).map((a) => {
    const r = score(facetsOfApt(a, regions), t.wmap);
    const active = a.n ? Math.min(0.12, Math.log10(a.n + 1) * 0.03) : 0;
    return { a, score: r.s + active + dailyNoise(a.c + ':' + a.a) * 0.3, reasons: r.reasons };
  }).filter((x) => x.score > 0.08).sort((a, b) => b.score - a.score);
  return diversify(scored, (x) => x.a.c, 2, 8);
}

function popularSymbols(pool) {
  return pool.symbols.filter((s) => s.cap).slice().sort((a, b) => (Math.log10((b.cap || 1) + 10) + dailyNoise(b.k) * 2) - (Math.log10((a.cap || 1) + 10) + dailyNoise(a.k) * 2)).slice(0, 8);
}
function activeApts(pool) {
  return pool.apts.slice().sort((a, b) => (Math.log10((b.n || 0) + 1) + dailyNoise(b.c + ':' + b.a) * 1.2) - (Math.log10((a.n || 0) + 1) + dailyNoise(a.c + ':' + a.a) * 1.2)).slice(0, 8);
}

function symbolCard(x, regions, compact) {
  const s = x.s || x;
  const price = s.p == null ? '—' : (s.m && ['NASDAQ', 'NYSE', 'AMEX', 'US_ETF'].includes(s.m) ? '$' + n(s.p) : n(s.p) + '원');
  return `<a class="t-scard" href="#/s/${encodeURIComponent(s.k)}">
    <div class="t-scard-top"><span class="nm">${esc(s.n)}</span><span class="code">${esc(String(s.k).replace(/\.(KS|KQ|O)$/, ''))}</span></div>
    <div class="t-scard-mid"><b>${price}</b><span class="${s.y1 >= 0 ? 'up' : 'down'}">${s.y1 == null ? '' : pctS(s.y1, 1)}</span></div>
    <div class="t-scard-meta">${esc([s.g, s.m, s.size].filter(Boolean).join(' · '))}</div>
    ${x.reasons ? reasonsHTML(x.reasons) : ''}
  </a>`;
}

function aptCard(x, pool) {
  const a = (x && x.a && typeof x.a === 'object') ? x.a : x;
  const r = (pool.regions || []).find((z) => z.code === a.c) || {};
  return `<a class="t-acard" href="#/hood/a/${a.c}/${encodeURIComponent(a.a)}">
    <div class="t-acard-top"><span class="nm">${esc(a.a)}</span><span class="code">${esc(a.u || r.name || '')}</span></div>
    <div class="t-acard-meta">${esc([r.groupLabel, r.name].filter(Boolean).join(' '))}${r.p59 ? ` · 지역 59㎡ 중위 ${n(r.p59)}만원` : ''}</div>
    ${x.fallback ? '<div class="t-reasons"><span class="t-reason on">최근 거래 활발</span></div>' : (x.reasons ? reasonsHTML(x.reasons) : '')}
  </a>`;
}

export async function render(root) {
  root.innerHTML = '<div class="loading">취향을 계산하는 중…</div>';
  let pool = state.pool;
  if (!pool) {
    pool = await optional('data/taste_pool.json').catch(() => null);
    state.pool = pool;
  }
  if (!pool || !pool.symbols) {
    root.innerHTML = '<div class="empty">취향 후보 자료를 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요.</div>';
    return;
  }
  if (typeof mergeAccountWatch === 'function') mergeAccountWatch();

  const regions = {};
  (pool.regions || []).forEach((r) => { regions[r.code] = r; });

  const liked = new Set();
  const rows = [];
  watch.symbols.forEach((s) => {
    liked.add('s:' + s.k);
    const full = pool.symbols.find((x) => x.k === s.k) || { k: s.k, n: s.n, m: s.m, g: '' };
    rows.push({ kind: 'symbol', obj: full, facets: facetsOfSymbol(full) });
  });
  watch.hoods.forEach((h) => {
    liked.add('h:' + h.code + ':' + (h.umd || ''));
    rows.push({ kind: 'hood', obj: h, facets: facetsOfHood(h, regions) });
  });
  watch.apts.forEach((a) => {
    liked.add('a:' + a.code + ':' + a.apt);
    rows.push({ kind: 'apt', obj: a, facets: facetsOfApt({ c: a.code, a: a.apt }, regions) });
  });

  const signedIn = !!(window.LetsAuth && window.LetsAuth.token);
  const head = `<div class="t-head"><div><span class="eyebrow">MY TASTE</span><h1>내 취향</h1>
    <p class="lede">별(관심)한 종목·동네·단지를 <b>자산군 · 시장 · 규모 · 가격대 · 밸류에이션</b>으로 겹쳐 봅니다. 별은 이 기기에 저장되고, 로그인하면 렛츠 통합 계정에도 남아 다른 기기와 이어집니다.</p></div>
    <span class="t-count">${rows.length ? `<b>${rows.length}</b>개 관심` : (signedIn ? '관심 0개' : '로그인 전')}</span></div>`;

  if (!rows.length) {
    root.innerHTML = head + `<div class="t-empty"><h3>별을 누르면 취향이 시작됩니다</h3>
      <p>종목 상세·내 동네·단지 목록에서 <b>★</b>를 누르거나, 아래 인기 종목·거래 활발 단지의 ♥를 눌러 보세요. 좋아요가 쌓이면 자산군·규모·밸류에이션을 겹친 추천이 여기에 나옵니다.</p>
      ${window.LetsAuth && !signedIn ? '<button type="button" class="t-cta" data-lauth="login">로그인하고 이어서 보기</button>' : ''}</div>
      <section class="sec"><div class="sh"><h2>지금 큰 종목</h2><span class="more">시총 순</span></div><div class="t-cards">${popularSymbols(pool).map((s) => `<div class="t-cardwrap">${symbolCard(s, regions)}${heart('s:' + s.k, s.n + ' 좋아요', s.g, 'https://pyw31337.github.io/asset/#/s/' + encodeURIComponent(s.k))}</div>`).join('')}</div></section>
      <section class="sec"><div class="sh"><h2>거래가 많은 단지</h2><span class="more">최근 거래</span></div><div class="t-acards">${activeApts(pool).map((a) => `<div class="t-cardwrap">${aptCard(a, pool)}${heart('a:' + a.c + ':' + a.a, a.a + ' 좋아요', '단지', 'https://pyw31337.github.io/asset/#/hood/a/' + a.c + '/' + encodeURIComponent(a.a))}</div>`).join('')}</div></section>`;
    bindHearts(root, pool);
    return;
  }

  const t = compute(rows);
  const sp = sentence(t, rows);
  const syms = symbolRows(pool, t, liked);
  let apts = aptRows(pool, t, liked, regions);
  if (!apts.length) apts = activeApts(pool).map((a) => ({ a: a, fallback: true, reasons: [] }));
  root.innerHTML = head + `<div class="t-sum"><p>${esc(sp)}</p><span>${t.total}개 관심 · ${t.weights.length}개 취향 축</span></div>
    <section class="sec"><div class="sh"><h2>취향 요소</h2><span class="more">가중치 순</span></div>${barsHTML(t)}</section>
    <section class="sec"><div class="sh"><h2>오늘의 맞춤 종목</h2><span class="more">${dayKey().replace(/-/g, ".")} · 매일 0시 새로 골라집니다</span></div>
      ${syms.length ? `<div class="t-cards">${syms.map((x) => `<div class="t-cardwrap">${symbolCard(x, regions)}${heart('s:' + x.s.k, x.s.n + ' 좋아요', x.s.g, 'https://pyw31337.github.io/asset/#/s/' + encodeURIComponent(x.s.k))}</div>`).join('')}</div>` : '<p class="t-quiet">추천할 종목이 아직 없습니다. 관심 종목을 조금 더 담아 보세요.</p>'}
    </section>
    <section class="sec"><div class="sh"><h2>오늘의 맞춤 단지</h2><span class="more">관심 지역·가격대 · 매일 0시 갱신</span></div>
      ${apts.length ? `<div class="t-acards">${apts.map((x) => `<div class="t-cardwrap">${aptCard(x, pool)}${heart('a:' + x.a.c + ':' + x.a.a, x.a.a + ' 좋아요', '단지', 'https://pyw31337.github.io/asset/#/hood/a/' + x.a.c + '/' + encodeURIComponent(x.a.a))}</div>`).join('')}</div>` : '<p class="t-quiet">관심 단지·동네를 담으면 비슷한 단지를 골라 드립니다.</p>'}
    </section>
    <p class="t-fine">★(이 기기 관심)과 ♥(렛츠 계정 좋아요)는 함께 움직입니다. 시세·실거래는 수집 시점 기준이며 투자 권유가 아닙니다.</p>`;
  bindHearts(root, pool);
  state.rendered = true;
}

function bindHearts(root, pool) {
  if (!window.__assetTasteHooked) {
    window.__assetTasteHooked = true;
    document.addEventListener('lets:reactions', () => {
      try { mergeAccountWatch(); } catch (e) { /* 무시 */ }
      if (location.hash.indexOf('#/taste') === 0) {
        const app = document.getElementById('app');
        if (app) render(app);
      }
    });
  }
}
