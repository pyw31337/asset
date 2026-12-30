// 렛츠에셋 v3-C — 12개 스토리 블록 렌더러 (라이브 자료 D 를 읽는다)
import { $, $$, comma, pct, cls, eok, jo, esc, int, num, areaChart, sparkArea, tablist, toast, countUp } from './core.js'; import { safeRatio, ratioLabel, ratioCounts } from './ratio.js';

export const IMG = {
  logo: (f) => (f ? `data/img/logo/${f}` : ''),
  people: (f) => (f ? `data/img/people/${f}` : ''),
  aptmap: (f) => (f ? `data/img/aptmap/${f}` : ''),
  photo: (f) => `assets/v3c/photos/${f}`,
};

const GU_PHOTO = {
  11680: 'gangnam-night.jpg', 11650: 'gangnam-sunset.jpg', 11710: 'seoul-sunset.jpg', 11215: 'hanriver-bridge.jpg', 11170: 'seoul-purple-night.jpg',
  11200: 'yeouido-skyline.jpg', 11590: 'seoul-night.jpg', 11140: 'seoul-night-wide.jpg', 11740: 'seoul-dusk.jpg', 11560: 'yeouido-night.jpg',
  11440: 'banpo-fountain.jpg', 11110: 'seoul-night-wide.jpg', 11470: 'apt-nowon-wide.jpg', 11410: 'seoul-dusk.jpg', 11500: 'seoul-night-wide.jpg',
  11230: 'seoul-traffic.jpg', 11290: 'apt-blossom.jpg', 11380: 'apt-nowon-wide.jpg', 11305: 'apt-nowon-wide.jpg', 11620: 'seoul-traffic.jpg',
  11350: 'apt-nowon-wide.jpg', 11530: 'apt-blossom.jpg', 11260: 'apt-nowon-wide.jpg', 11320: 'apt-nowon-wide.jpg', 11545: 'construction-crane.jpg',
};

/* ---------- 공용 계산 ---------- */
export function goldDon(D) {
  const gold = D.market.S.get('GC=F'); const usd = D.market.S.get('KRW=X');
  if (!gold || !usd) return null;
  return gold.last / 31.1035 * 3.75 * usd.last;
}
export const bySym = (D, y) => D.market.S.get(y) || null;
export function hogaComplexes(D) {
  return D.realestate.complexes.filter((c) => c.hoga && c.hoga.sale_med && c.med84).map((c) => ({ ...c, gap: (c.hoga.sale_med / c.med84 - 1) * 100 }));
}
export function maxHogaGap(D) {
  const hs = hogaComplexes(D);
  return hs.length ? Math.max(...hs.map((h) => h.gap)) : null;
}
export function convertRows(D) {
  const rc = D.realestate; const S = D.market.S;
  const B = rc.stats.seoul_p84_med * 10000;
  const seoul = rc.seoulByCode;
  const gd = goldDon(D);
  const sam = S.get('005930.KS'); const kodex = S.get('069500.KS'); const spy = S.get('SPY'); const btc = S.get('BTC-USD'); const usd = S.get('KRW=X');
  const bases = [
    { k: 'seoul', label: '서울 84㎡ 중위', krw: B, note: '서울 25개 구 84㎡ 중위 (국토부 실거래)' },
    { k: 'gangnam', label: '강남 84㎡', krw: seoul['11680'] ? seoul['11680'].p84_eok * 1e8 : null, note: '강남구 84㎡ 중위' },
    { k: 'guro', label: '구로 84㎡', krw: seoul['11530'] ? seoul['11530'].p84_eok * 1e8 : null, note: rc.guro ? `구로구 84㎡ 중위 · 3개월 ${int(rc.guro.n3)}건` : '구로구 84㎡ 중위' },
  ].filter((b) => b.krw);
  const targets = [
    gd ? { n: '금', u: '돈', p: gd, logo: null } : null,
    sam ? { n: '삼성전자', u: '주', p: sam.last, logo: D.capital.logoForCode('005930') } : null,
    kodex ? { n: 'KODEX 200', u: '주', p: kodex.last, logo: D.capital.logoForCode('069500') } : null,
    spy && usd ? { n: 'S&P 500 (SPY)', u: '주', p: spy.last * usd.last, logo: null } : null,
    btc && usd ? { n: '비트코인', u: '개', p: btc.last * usd.last, logo: null } : null,
    { n: '월급 300만원 (가정)', u: '개월', p: 3000000, logo: null },
  ].filter(Boolean);
  return { bases, targets, B, sam, kodex, spy, btc, usd, gd };
}
const fc = (n) => (n >= 100 ? int(n) : n >= 1 ? n.toFixed(2) : n.toFixed(4));
const setText = (root, sel, text) => { const el = $(sel, root); if (el) el.textContent = text; };
const setHtml = (root, sel, html) => { const el = $(sel, root); if (el) el.innerHTML = html; };

/* =========================================================
   1. 포토 아틀라스 히어로 캐러셀 (슬림)
   ========================================================= */
export function hero(root, D) {
  /* 첫 페인트 뒤 무거운 자료가 도착하면 이 블록을 다시 그린다 — 이전 타이머를 멈추고, 리스너가 붙는 노드는 새 노드로 바꿔 중복을 막는다. */
  if (typeof root.__heroStop === 'function') { try { root.__heroStop(); } catch { /* 무시 */ } root.__heroStop = null; }
  const prevThumbs = $('.thumbs', root); if (prevThumbs) prevThumbs.replaceWith(prevThumbs.cloneNode(false));
  const prevPause = $('.hpause', root); if (prevPause) prevPause.replaceWith(prevPause.cloneNode(true));
  const m = D.meta; const S = D.market.S; const rc = D.realestate;
  const ks = S.get('^KS11') || {}; const usd = S.get('KRW=X') || {}; const spx = S.get('^GSPC') || {}; const tnx = S.get('^TNX') || {};
  const sam = S.get('005930.KS') || {}; const gold = S.get('GC=F') || {}; const btc = S.get('BTC-USD') || {};
  const gd = goldDon(D); const guro = rc.guro || {}; const gr = rc.guro_rent || {};
  const gapMax = maxHogaGap(D);
  const conv = convertRows(D); const base = conv.bases.find((b) => b.k === 'seoul');
  const amounts = base ? conv.targets.slice(0, 4).map((t) => `${t.n} ${fc(base.krw / t.p)}${t.u}`).join(', ') : '';
  const ac = (D.capital.laws && D.capital.laws.alerts.counts) || {};
  const acN = (k) => (D.capital.laws ? int(ac[k] || 0) : '—');
  const seoulMed = rc.stats.seoul_p84_med != null ? (rc.stats.seoul_p84_med / 10000).toFixed(1) + '억' : '—';
  const uniN = D.market.counts.universe != null ? int(D.market.counts.universe) : '—';
  const slides = [
    {
      img: 'seoul-dusk.jpg', credit: '사진: Wikimedia Commons · Nidhi Chakma · CC BY-SA 3.0', kicker: 'SEOUL · 오늘의 장면', title: '오늘 시장과 내 동네를<br>눈으로 바로 훑기',
      lede: '렛츠에셋 포토 아틀라스 — 서울 스카이라인부터 구로구 아파트 단지, 여의도 공시까지 사진으로 들어갑니다.',
      stats: [`코스피 ${num(ks.last, 2)} <b class="${cls(ks.chg1d)}">${pct(ks.chg1d)}</b>`, `서울 84㎡ 중위 <b>${seoulMed}</b>`, `원/달러 <b>${num(usd.last, 2)}</b>`], thumb: '서울의 저녁',
    },
    {
      img: 'apt-centreville.jpg', credit: '사진: Wikimedia Commons · kallerna · CC BY-SA 4.0', kicker: '구로구 · 내 동네', title: `구로구 84㎡ ${guro.p84_eok != null ? guro.p84_eok.toFixed(2).replace(/0$/, '') : '—'}억,<br>1년 새 평당 ${pct(guro.ppy3_yoy, 1)}`,
      lede: `개봉·고척·항동·신도림 ${int(rc.complexes.length ? rc.complexes.length : 0)}개 표본 단지의 실거래와 호가를 한 장면에서 비교합니다. 서울 25개 구 중위는 ${seoulMed}.`,
      stats: [`3개월 거래 <b>${int(guro.n3)}건</b>`, `전세가율 <b>${ratioLabel(gr.ratio84)}</b>`, `호가−실거래 갭 최대 <b>${gapMax != null ? pct(gapMax, 1) : '—'}</b>`], thumb: '아파트 단지',
    },
    {
      img: 'yeouido-skyline.jpg', credit: '사진: Wikimedia Commons · TurnOnTheNight · CC BY-SA 4.0', kicker: '여의도 · 오늘 시장', title: `국내외 ${uniN}종목,<br>오늘 시장이 움직입니다`,
      lede: '코스피 40일선·스파크라인·환율·금리·금·원자재까지, 모든 숫자에 40일선이 기본으로 켜집니다.',
      stats: [`S&P 500 ${num(spx.last, 1)} <b class="${cls(spx.chg1d)}">${pct(spx.chg1d)}</b>`, `금 1돈 <b>${gd ? int(gd) + '원' : '—'}</b>`, `미 10년 <b>${num(tnx.last, 2)}%</b>`], thumb: '여의도',
    },
    {
      img: 'hanriver-bridge.jpg', credit: '사진: Wikimedia Commons · Katsujiro Maekawa · CC0', kicker: '교차 환산', title: '집 한 채로 무엇을<br>얼마나 살 수 있나',
      lede: `서울 84㎡ 중위 ${seoulMed}은 ${amounts}입니다.`,
      stats: [`삼성전자 1년 <b class="${cls(sam.chg1y)}">${pct(sam.chg1y)}</b>`, `금 1년 <b class="${cls(gold.chg1y)}">${pct(gold.chg1y)}</b>`, `비트코인 1년 <b class="${cls(btc.chg1y)}">${pct(btc.chg1y)}</b>`], thumb: '한강 다리',
    },
    {
      img: 'seoul-night.jpg', credit: '사진: Wikimedia Commons · Zubro · CC BY-SA 4.0', kicker: '흐름 · 공시와 법안', title: '누가 사고팔고,<br>어떤 법이 가격을 움직였나',
      lede: `DART 공시 ${int(D.capital.disclosure_count)}건, 임원·주요주주 매매 ${int(D.capital.insider_count)}건, 5% 대량보유 ${int(D.capital.major5_count)}건, 부동산 법안 ${D.capital.laws ? int(D.capital.laws.count) : '—'}건을 한 화면에.`,
      stats: [`시행 법안 <b>${acN('시행')}건</b>`, `가결 <b>${acN('가결')}건</b>`, `사건 원장 <b>${D.record ? int(D.record.count) : 0}건</b>`], thumb: '서울의 밤',
    },
  ];
  setText(root, '.hbadge', '렛츠에셋 · 오늘의 장면');
  setText(root, '.hdate', `시세 ${String(m.market_asof || '').slice(0, 10).replace(/-/g, '.')} · 공시 ${String(m.disclosure_asof || '').slice(0, 10).replace(/-/g, '.')} · 실거래 ${String(m.trade_asof || '').slice(0, 10).replace(/-/g, '.')}`);
  $('.hslides', root).innerHTML = slides.map((s, i) => `<div class="hslide${i === 0 ? ' on' : ''}" data-i="${i}"><img src="${IMG.photo(s.img)}" alt="" ${i === 0 ? '' : 'loading="lazy"'} width="1600" height="1000"></div>`).join('');
  const thumbs = $('.thumbs', root);
  thumbs.innerHTML = slides.map((s, i) => `<button type="button" data-i="${i}" class="${i === 0 ? 'on' : ''}" role="tab" aria-label="${esc(s.thumb)}"><img src="${IMG.photo(s.img)}" alt="" loading="lazy" width="156" height="92"><span>${esc(s.thumb)}</span></button>`).join('');
  let cur = 0; let paused = false; let timer = null;
  const kicker = $('.kicker', root); const h1 = $('.hero-copy h1', root); const lede = $('.hero-copy p', root); const stats = $('.hero-stats', root);
  const credit = $('.hero-credit', root); const idxEl = $('.hidx', root); const pauseBtn = $('.hpause', root);
  const totalEl = $('.htotal', root); if (totalEl) totalEl.textContent = String(slides.length).padStart(2, '0');
  function show(i) {
    cur = (i + slides.length) % slides.length;
    const s = slides[cur];
    $$('.hslide', root).forEach((el, k) => el.classList.toggle('on', k === cur));
    $$('button', thumbs).forEach((el, k) => { el.classList.toggle('on', k === cur); el.setAttribute('aria-selected', k === cur ? 'true' : 'false'); });
    kicker.textContent = s.kicker; h1.innerHTML = s.title; lede.textContent = s.lede;
    stats.innerHTML = s.stats.map((x) => `<span>${x}</span>`).join('');
    credit.textContent = s.credit; idxEl.textContent = String(cur + 1).padStart(2, '0');
    restart();
  }
  function restart() { clearInterval(timer); if (!paused) timer = setInterval(() => show(cur + 1), 6500); }
  thumbs.addEventListener('click', (e) => { const b = e.target.closest('button[data-i]'); if (b) show(+b.dataset.i); });
  pauseBtn.addEventListener('click', () => {
    paused = !paused;
    pauseBtn.innerHTML = paused ? '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>' : '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>';
    pauseBtn.setAttribute('aria-label', paused ? '자동 넘김 시작' : '자동 넘김 멈춤');
    restart();
  });
  show(0);
  root.__heroStop = () => clearInterval(timer);
  return () => clearInterval(timer);
}

/* =========================================================
   1b. 도킹 검색
   ========================================================= */
export function dock(root, D) {
  const QUICK = ['삼성전자', '코스피', '금', '원/달러', '구로구', '한마을', '5% 대량보유', '건축법'];
  const dq = $('.dock-q', root); const dres = $('.dock-res', root);
  $('.dock-quick', root).innerHTML = '<span>많이 찾는 것</span>' + QUICK.map((q) => `<button type="button" data-q="${esc(q)}">${esc(q)}</button>`).join('');
  function render(q) {
    const query = (q || '').trim().toLowerCase();
    if (!query) { dres.hidden = true; dres.innerHTML = ''; return; }
    const list = D.search.filter((it) => (it.n + ' ' + (it.s || '') + ' ' + it.t + ' ' + (it.u || '')).toLowerCase().includes(query)).slice(0, 8);
    dres.hidden = false;
    dres.innerHTML = list.length ? list.map((it) => {
      const v = it.t === '단지' || it.t === '지역' ? eok(it.v, it.t === '지역') : num(it.v, it.v != null && it.v >= 1000 ? 0 : 2);
      return `<button type="button" class="dock-res-row" data-href="${esc(it.href || '#')}"><span class="ty">${esc(it.t)}</span><b>${esc(it.n)} <small style="font-weight:500">${esc(it.s || '')}</small></b><small>${it.v != null ? esc(v) : ''}${it.u && it.u !== 'pt' ? ' ' + esc(it.u) : ''}${it.c != null ? ` <span class="${cls(it.c)}">${pct(it.c)}</span>` : ''}</small></button>`;
    }).join('') : `<p class="ax-empty">'${esc(q)}'에 해당하는 결과가 없습니다. 헤더의 통합 검색(⌘K)에서 전체 색인을 찾아보세요.</p>`;
  }
  dq.addEventListener('input', () => render(dq.value));
  $('.dock-quick', root).addEventListener('click', (e) => { const b = e.target.closest('button[data-q]'); if (b) { dq.value = b.dataset.q; render(dq.value); dq.focus(); } });
  dres.addEventListener('click', (e) => {
    const r = e.target.closest('.dock-res-row'); if (!r) return;
    const h = r.dataset.href; dres.hidden = true;
    if (h && h !== '#') location.hash = h;
  });
  const form = $('.dock-form', root);
  if (form) form.addEventListener('submit', (e) => { e.preventDefault(); if (dq.value.trim()) render(dq.value); });
}

/* =========================================================
   1c. 8개 벤토 사진 타일
   ========================================================= */
export function bento(root, D) {
  const S = D.market.S; const ks = S.get('^KS11') || {}; const rc = D.realestate; const guro = rc.guro || {};
  const conv = convertRows(D); const b = conv.bases.find((x) => x.k === 'seoul');
  const samT = conv.targets.find((t) => t.n === '삼성전자');
  const ac = (D.capital.laws && D.capital.laws.alerts.counts) || {};
  const tiles = [
    { cat: '부동산', img: 'apt-centreville.jpg', h: '내 동네 — 실거래·호가·전세', stat: `서울 25개 구 · 구로구 84㎡ <b>${guro.p84_eok != null ? guro.p84_eok.toFixed(2).replace(/0$/, '') : '—'}억</b>`, cls: 't-big', href: '#/hood' },
    { cat: '주식 · ETF', img: 'gangnam-night.jpg', h: '오늘 시장 한눈에', stat: `국내외 <b>${D.market.counts.universe != null ? int(D.market.counts.universe) : '—'}종목</b> · 코스피 <b class="${cls(ks.chg1d)}">${pct(ks.chg1d)}</b>`, cls: 't-wide', href: '#/today#market' },
    { cat: '교차 환산', img: 'gold-bars.jpg', h: '집 한 채 = ?', stat: samT && b ? `<b>${fc(b.krw / samT.p)}주</b> 삼성전자` : '교차 환산', href: '#/convert' },
    { cat: '정비사업', img: 'apt-nowon-wide.jpg', h: '재건축·재개발', stat: D.dev ? `서울 <b>${int(D.dev.count)}곳</b> · 구로 <b>${int(D.dev.guro_count)}곳</b>` : '정비사업', href: '#/hood' },
    { cat: '공시', img: 'seoul-traffic.jpg', h: 'DART 공시 스트림', stat: `최근 공시 <b>${int(D.capital.disclosure_count)}건</b> · 임원 매매 <b>${int(D.capital.insider_count)}건</b>`, cls: 't-wide', href: '#/flow' },
    { cat: '법안', img: 'assembly.jpg', h: '부동산 법안', stat: D.capital.laws ? `<b>${int(D.capital.laws.count)}건</b> · 시행 <b>${ac['시행'] || 0}</b>` : '법안', href: '#/flow' },
    { cat: '인물', img: 'seoul-night-wide.jpg', h: '자본과 관계', stat: `상장주식 부자 <b>${int(D.capital.rich_count)}명</b>`, href: '#/flow' },
    { cat: '기록', img: 'seoul-dusk.jpg', h: '가격×사건 블랙박스', stat: `사건 <b>${D.record ? int(D.record.count) : 0}건</b>`, cls: 't-wide', href: '#/record' },
    { cat: '내 자산', cta: true, h: '내 자산 컨트롤타워', p: '관심 단지·종목을 담으면 이 숫자들이 내 것으로 다시 계산됩니다.', href: '#/me', cls: 't-wide' },
  ];
  $('.bento', root).innerHTML = tiles.map((t) => (t.cta
    ? `<a class="tile t-cta ${t.cls || ''}" href="${t.href}"><div class="tin"><span class="tcat">${t.cat}</span><h3>${t.h}</h3><p>${t.p}</p><span class="go">내 자산 시작 →</span></div></a>`
    : `<a class="tile ${t.cls || ''}" href="${t.href}"><img src="${IMG.photo(t.img)}" alt="" loading="lazy" width="1600" height="1000"><div class="tin"><span class="tcat">${t.cat}</span><h3>${t.h}</h3><div class="tstat">${t.stat}</div></div></a>`)).join('');
}

/* =========================================================
   2. 시장 스파크라인 8카드 + 환율·금리 보드
   ========================================================= */
export function marketCards(root, D) {
  const S = D.market.S;
  const cards = ['^KS11', '^KQ11', '^GSPC', '^IXIC', '^SOX', '^N225', '^HSI', '^VIX'];
  const idxBox = $('.idx-cards', root);
  if (idxBox) idxBox.innerHTML = cards.map((s) => {
    const i = S.get(s); if (!i) return '';
    return `<div class="icard"><div class="it"><b>${esc(i.name)}</b><small>${String(i.asof || '').slice(5)}</small></div>
      <div class="iv">${num(i.last, 2)}</div>
      ${sparkArea(i.spark, { cls: cls(i.chg1y), w: 200, h: 34 })}
      <div class="ic-d"><span class="${cls(i.chg1d)}">1일 ${pct(i.chg1d)}</span><span class="${cls(i.chg1y)}">1년 ${pct(i.chg1y)}</span></div></div>`;
  }).join('');
  const list = ['GC=F', 'SI=F', 'HG=F', 'CL=F', 'BZ=F', 'KRW=X', 'JPYKRW=X', 'EURKRW=X', '^TNX', '^TYX', '^IRX', 'BTC-USD', 'ETH-USD', 'DX-Y.NYB', 'GOLD_SILVER', 'SPX_KOSPI'];
  const rateBox = $('.rates', root);
  if (rateBox) rateBox.innerHTML = list.map((s) => {
    const i = S.get(s); if (!i) return '';
    return `<div class="rate-row"><span>${esc(i.name)}</span><span><b>${num(i.last, i.last >= 1000 ? 1 : 2)}${i.unit === 'pt' || i.unit === '%' ? ' ' + i.unit : (i.unit === '$' ? ' $' : ' ' + (i.unit || ''))}</b><em class="${cls(i.chg1d)}">${pct(i.chg1d)}</em></span></div>`;
  }).join('');
}

/* =========================================================
   3. 40일선 큰 면적 차트 + 우측 4개 지수 스파크라인
   ========================================================= */
export function flowChart(root, D) {
  const S = D.market.S;
  const histMap = {
    kospi: { name: '코스피', fmt: (v) => comma(Math.round(v)), stroke: '#D6291E', cur: S.get('^KS11') || {} },
    samsung: { name: '삼성전자', fmt: (v) => comma(Math.round(v)) + '원', stroke: '#2563EB', cur: S.get('005930.KS') || {} },
    hynix: { name: 'SK하이닉스', fmt: (v) => comma(Math.round(v)) + '원', stroke: '#0E9F7A', cur: S.get('000660.KS') || {} },
    gold: { name: '금 선물', fmt: (v) => '$' + comma(Math.round(v)), stroke: '#B8860B', cur: S.get('GC=F') || {} },
    usdkrw: { name: '원/달러', fmt: (v) => comma(Math.round(v)) + '원', stroke: '#334155', cur: S.get('KRW=X') || {} },
  };
  function draw(k) {
    const cfg = histMap[k]; const h = D.market.hist[k];
    if (!h) { $('.chwrap', root).innerHTML = '<p class="ax-empty">일봉 자료를 불러오지 못했습니다.</p>'; return; }
    $('.chwrap', root).innerHTML = areaChart({ dates: h.dates, close: h.close, ma: h.ma, w: 900, h: 380, id: 'v3ch-' + k, stroke: cfg.stroke, fillA: cfg.stroke, fillB: cfg.stroke, fillOpacity: 0.18, maColor: '#D98A17', pad: { t: 18, r: 10, b: 26, l: 8 }, fmtY: cfg.fmt, xTickCount: 5, strokeWidth: 2.6, label: cfg.name + ' 40일선 차트' });
    const cur = cfg.cur;
    const dec = cur.unit === 'pt' || cur.unit === '$' ? 2 : cur.last < 10000 ? 2 : 0;
    const numEl = $('.cnum b', root); if (numEl) numEl.textContent = num(cur.last, dec);
    const chg = cur.chg1d; const chip = $('.cnum .chip', root);
    if (chip) { chip.textContent = (chg > 0 ? '▲ ' : chg < 0 ? '▼ ' : '') + Math.abs(chg || 0).toFixed(2) + '%'; chip.className = 'chip ' + (chg > 0 ? 'up' : chg < 0 ? 'down' : 'flat'); }
    setText(root, '.chname', cfg.name);
    setText(root, '.chrange', h.dates[0].replace(/-/g, '.') + ' – ' + h.dates[h.dates.length - 1].replace(/-/g, '.'));
  }
  tablist($('.ctabs', root), 'data-k', (v) => draw(v));
  draw('kospi');
  const minis = ['코스닥', 'S&P 500', '닛케이 225', '다우존스'];
  const miniBox = $('.minis', root);
  if (miniBox) miniBox.innerHTML = minis.map((n) => {
    const it = [...S.values()].find((x) => x.name === n); if (!it) return '';
    const c = it.chg1d;
    return `<div class="mini"><small>${esc(n)}</small><b>${comma(it.last, it.last < 1000 ? 2 : 0)}</b><span class="mc ${cls(c)}">${c > 0 ? '▲' : c < 0 ? '▼' : ''} ${Math.abs(c || 0).toFixed(2)}%</span>${sparkArea(it.spark, { cls: cls(c), w: 104, h: 40 })}</div>`;
  }).join('');
}

/* =========================================================
   4. 전세가율 × 평당가 버블 차트
   ========================================================= */
export function bubble(root, D) {
  const svg = $('.bub-svg', root); const tip = $('.bub-tip', root); const wrap = $('.bub-wrap', root);
  const rc = D.realestate; const rent = rc.rent;
  const pts = rc.seoul.map((g) => {
    const r = rent[g.code] || {};
    return { code: g.code, n: g.name, x: g.ppy3, y: safeRatio(r.ratio84), ratio: r.ratio84, r3: g.n3, wolse: r.wolse_share, p84: g.p84_eok, yoy: g.ppy3_yoy };
  }).filter((p) => p.x != null && p.y != null); const rcnt = ratioCounts(rc.seoul.map((g) => (rent[g.code] || {}).ratio84)); const noteEl = $('.sec-note', root); if (noteEl && !noteEl.dataset.ratioCounts) { noteEl.dataset.ratioCounts = '1'; noteEl.textContent += ' · 전세가율 전체 ' + rcnt.total + '곳 = 정상 ' + rcnt.ok + ' + 확인 필요 ' + rcnt.check + ' + 결측 ' + rcnt.missing + ' (100% 초과는 차트·중위 제외)'; }
  if (!pts.length) { svg.innerHTML = ''; return; }
  function hx(h) { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function mix(c1, c2, t) { const a = hx(c1); const b = hx(c2); return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',') + ')'; }
  function seqColor(t) { t = Math.max(0, Math.min(1, t)); return t < 0.5 ? mix('#0E9F7A', '#E8B63A', t * 2) : mix('#E8B63A', '#E5484D', (t - 0.5) * 2); }
  const W = 1000; const H = 520; const L = 54; const R = 22; const T = 22; const B = 46;
  const cw = W - L - R; const ch = H - T - B;
  const xs = pts.map((p) => p.x); const ys = pts.map((p) => p.y);
  const x0 = Math.floor(Math.min(...xs) / 500) * 500 - 300; const x1 = Math.ceil(Math.max(...xs) / 500) * 500 + 300;
  const y0 = Math.floor(Math.min(...ys) / 5) * 5 - 3; const y1 = Math.ceil(Math.max(...ys) / 5) * 5 + 3;
  const Xp = (v) => L + (v - x0) / (x1 - x0) * cw; const Yp = (v) => T + ch - (v - y0) / (y1 - y0) * ch;
  const xmed = xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const ymed = rc.seoul_rent_ratio_med || medianNum(ys);
  const rMax = Math.max(...pts.map((p) => p.r3 || 1));
  const rad = (v) => 5 + Math.sqrt(v / rMax) * 25;
  let s = '';
  for (let v = Math.ceil(x0 / 1000) * 1000; v <= x1; v += 1000) s += `<line x1="${Xp(v).toFixed(1)}" x2="${Xp(v).toFixed(1)}" y1="${T}" y2="${T + ch}" stroke="#EDF1F5" stroke-width="1"/><text class="axis-t" x="${Xp(v).toFixed(1)}" y="${H - 22}" text-anchor="middle">${comma(v)}</text>`;
  for (let v = Math.ceil(y0 / 10) * 10; v <= y1; v += 10) s += `<line x1="${L}" x2="${W - R}" y1="${Yp(v).toFixed(1)}" y2="${Yp(v).toFixed(1)}" stroke="#EDF1F5" stroke-width="1"/><text class="axis-t" x="${L - 8}" y="${(Yp(v) + 4).toFixed(1)}" text-anchor="end">${v}%</text>`;
  s += `<line x1="${Xp(xmed).toFixed(1)}" x2="${Xp(xmed).toFixed(1)}" y1="${T}" y2="${T + ch}" stroke="#0F172A" stroke-width="1.2" stroke-dasharray="5 5" opacity=".38"/><text class="axis-t" x="${(Xp(xmed) + 6).toFixed(1)}" y="${T + 14}" font-weight="800" fill="#0F172A">평당 중위 ${comma(xmed)}만</text>`;
  s += `<line x1="${L}" x2="${W - R}" y1="${Yp(ymed).toFixed(1)}" y2="${Yp(ymed).toFixed(1)}" stroke="#0F172A" stroke-width="1.2" stroke-dasharray="5 5" opacity=".38"/><text class="axis-t" x="${W - R - 4}" y="${(Yp(ymed) - 6).toFixed(1)}" text-anchor="end" font-weight="800" fill="#0F172A">서울 중위 전세가율 ${ymed}%</text>`;
  s += `<text class="axis-l" x="${L}" y="${H - 4}">평당가 (만원)</text><text class="axis-l" x="${L}" y="14">전세가율</text>`;
  pts.slice().sort((a, b) => b.r3 - a.r3).forEach((p) => {
    const rr = rad(p.r3 || 1);
    const k = (p.x - Math.min(...xs)) / ((Math.max(...xs) - Math.min(...xs)) || 1);
    s += `<circle class="bb" data-c="${p.code}" cx="${Xp(p.x).toFixed(1)}" cy="${Yp(p.y).toFixed(1)}" r="${rr.toFixed(1)}" fill="${seqColor(k)}" fill-opacity=".82" stroke="#fff" stroke-width="1.8"/>`;
    if (rr >= 15) s += `<text x="${Xp(p.x).toFixed(1)}" y="${(Yp(p.y) + 4).toFixed(1)}" text-anchor="middle" font-size="${rr >= 21 ? 12 : 10.5}" font-weight="900" fill="#fff" paint-order="stroke" stroke="rgba(15,23,42,.3)" stroke-width="2.4" pointer-events="none">${esc(p.n.replace('구', ''))}</text>`;
  });
  svg.innerHTML = s;
  const showTip = (p) => {
    tip.innerHTML = `<b>${esc(p.n)}</b><div class="r"><span>평당가</span><b>${comma(p.x)}만</b></div><div class="r"><span>전세가율 (84㎡)</span><b>${p.y}%</b></div><div class="r"><span>3개월 거래</span><b>${comma(p.r3)}건</b></div><div class="r"><span>월세 비중</span><b>${p.wolse != null ? p.wolse + '%' : '—'}</b></div><div class="r"><span>84㎡ 중위</span><b>${p.p84 != null ? p.p84.toFixed(1) + '억' : '—'}</b></div>`;
    tip.classList.add('on');
  };
  $$('.bb', svg).forEach((c) => {
    const p = pts.find((x) => x.code === c.dataset.c);
    c.addEventListener('mouseenter', () => showTip(p));
    c.addEventListener('click', () => showTip(p));
    c.addEventListener('mousemove', (e) => {
      const rect = wrap.getBoundingClientRect();
      let lx = e.clientX - rect.left + 14; let ly = e.clientY - rect.top - 10;
      const tw = tip.offsetWidth || 170; const th = tip.offsetHeight || 120;
      if (lx + tw > rect.width - 6) lx = e.clientX - rect.left - tw - 14;
      if (ly + th > rect.height - 6) ly = rect.height - th - 6;
      if (ly < 4) ly = 4;
      tip.style.transform = `translate(${lx}px,${ly}px)`;
    });
    c.addEventListener('mouseleave', () => tip.classList.remove('on'));
  });
}
function medianNum(a) { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; }

/* =========================================================
   5. 가격 곡선 위 사건 핀 + 이벤트 스트립
   ========================================================= */
export function pins(root, D) {
  const hist = D.market.hist.kospi;
  if (!hist) return;
  const CW = 1000; const CH = 420; const padT = 18; const padB = 26; const padL = 8; const padR = 10;
  const closes = hist.close; const dates = hist.dates; const n = closes.length;
  const vals = closes.concat(hist.ma.filter((v) => v != null));
  let hlo = Math.min(...vals); let hhi = Math.max(...vals);
  const hsp = hhi - hlo; hlo -= hsp * 0.06; hhi += hsp * 0.06;
  const HX = (i) => padL + (i / (n - 1)) * (CW - padL - padR);
  const HY = (v) => padT + (CH - padT - padB) - ((v - hlo) / (hhi - hlo)) * (CH - padT - padB);
  function nearestIdx(d) { let lo = 0; let hi = n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (dates[m] < d) lo = m + 1; else hi = m; } if (lo > 0 && Math.abs(new Date(dates[lo - 1]) - new Date(d)) < Math.abs(new Date(dates[lo]) - new Date(d))) lo -= 1; return Math.max(0, Math.min(n - 1, lo)); }
  // 대표 사건 핀: 사건 원장의 월별 대표 사건에서 7개를 고르게 고른다.
  const tl = (D.record && D.record.timeline) || [];
  const preferred = tl.filter((e) => ['저점', '고점', '최고가 거래', '매수', '매도', '5% 대량보유', '대규모 공급계약', '신고가', '합병'].includes(e.kind));
  const pool = preferred.length >= 4 ? preferred : tl;
  const picks = [];
  const want = Math.min(7, pool.length);
  for (let j = 0; j < want; j++) picks.push(pool[Math.round(j * (pool.length - 1) / Math.max(1, want - 1))]);
  const uniq = [...new Map(picks.map((e) => [e.id, e])).values()];
  const catPhoto = { 시장: 'gangnam-sunset.jpg', 부동산: 'gangnam-night.jpg', 자본: 'apt-centreville.jpg' };
  $('.tl-chart', root).innerHTML = areaChart({ dates, close: closes, ma: hist.ma, w: CW, h: CH, id: 'tlch', stroke: '#2563EB', fillA: '#2563EB', fillB: '#2563EB', fillOpacity: 0.16, maColor: '#D98A17', pad: { t: padT, r: padR, b: padB, l: padL }, fmtY: (v) => comma(Math.round(v)), xTickCount: 6, strokeWidth: 2.4, label: '코스피 1년 사건 핀 차트' });
  let html = '';
  uniq.forEach((e) => {
    const i = nearestIdx(e.date); const v = closes[i];
    const xPct = HX(i) / CW * 100; const yPct = HY(v) / CH * 100;
    const logo = e.category === '자본' ? (D.capital.logoForName(e.title) || null) : null;
    const img = logo ? `<img src="${IMG.logo(logo)}" alt="" loading="lazy">` : `<img src="${IMG.photo(catPhoto[e.category] || 'seoul-dusk.jpg')}" alt="" loading="lazy">`;
    const edge = xPct > 80 ? ' edge-r' : xPct < 12 ? ' edge-l' : '';
    const hot = e.kind === '저점' || e.kind === '고점';
    html += `<button class="pin${hot ? ' hot' : ''}${e.kind === '저점' ? ' below' : ''}${edge}" type="button" style="left:${xPct.toFixed(2)}%;top:${yPct.toFixed(2)}%" aria-label="${esc(e.title)}"><span class="pw">${img}</span><span class="pl"><i>${e.date.replace(/-/g, '.')}</i>${esc(e.title)}</span></button>`;
  });
  $('.tl-pins', root).innerHTML = html;
  const catCol = { 시장: 'var(--c1)', 부동산: 'var(--c6)', 자본: 'var(--c2)' };
  const rec = (D.record && D.record.recent) || [];
  $('.ev-strip', root).innerHTML = rec.slice(0, 10).map((e) => `<div class="evc"><time>${esc(String(e.date).slice(5))}</time><span class="rk" style="background:${catCol[e.category] || 'var(--c5)'}">${esc(e.category)} · ${esc(e.kind)}</span><b>${esc(e.title)}</b><span class="es">${esc(e.sub)}</span></div>`).join('');
  // 절 머리말·각주 최신 숫자로
  const rng = (D.record && D.record.range) || {};
  setText(root, '.sec-hd h2', `가격은 무엇을 기억하나 — 사건 핀 ${uniq.length}개와 최근 사건 스트립`);
  const note = $('.sec-note', root);
  if (note && D.record) note.textContent = `사건 원장 ${int(D.record.count)}건(부동산 ${D.record.categories['부동산'] || 0} · 자본 ${D.record.categories['자본'] || 0} · 시장 ${D.record.categories['시장'] || 0} · ${rng.from || ''}~${rng.to || ''}) 중 월별 대표 사건 ${uniq.length}개를 차트 핀으로 · 핀은 코스피 종가 위치에 꽂힘.`;
  const lead = $('.sec-hd .lead', root);
  if (lead) lead.textContent = `코스피 ${n}거래일 위에 그날의 사건을 사진·로고 핀으로 꽂았습니다. 점을 올리면 날짜와 사건이 열리고, 아래 스트립은 최근 사건 10건입니다.`;
}

/* =========================================================
   6. 1년의 고점과 저점 타임라인 스트립
   ========================================================= */
export function recStrip(root, D) {
  const tl = (D.record && D.record.timeline) || [];
  const catCol = { 시장: 'var(--c1)', 부동산: 'var(--c6)', 자본: 'var(--c2)' };
  $('.rec-strip', root).innerHTML = tl.map((t) => `<div class="rec"><small>${esc(t.date)}</small><span class="rk" style="background:${catCol[t.category] || 'var(--c5)'}">${esc(t.category)} · ${esc(t.kind)}</span><b>${esc(t.title)}</b><span>${esc(t.sub)}</span></div>`).join('');
  const hist = D.market.hist.kospi;
  if (hist) {
    let lo = 0; let hi = 0;
    hist.close.forEach((v, i) => { if (v < hist.close[lo]) lo = i; if (v > hist.close[hi]) hi = i; });
    setText(root, '.sec-hd h2', `코스피 ${comma(Math.round(hist.close[lo]))} → ${comma(Math.round(hist.close[hi]))}, 그리고 그 사이의 사건들`);
  }
  const note = $('.sec-note', root);
  if (note && D.record) note.textContent = `사건 원장 ${int(D.record.count)}건(${D.record.range.from}~${D.record.range.to}) 중 1년 고점·저점·최고가 거래·지분 매매 대표 순간 ${tl.length}개 · 시장(파랑) · 부동산(빨강) · 자본(초록).`;
}

/* =========================================================
   7. 상장주식 부자 10 + 판검사 출신 로펌
   ========================================================= */
export function rich(root, D) {
  const P = D.people; const C = D.capital;
  $('.people', root).innerHTML = C.rich_top.map((r, i) => {
    const p = P[r.name];
    const av = p && p.f ? `<img src="${IMG.people(p.f)}" alt="${esc(r.name)}" loading="lazy">` : `<div class="mono">${esc(r.name.slice(0, 1))}</div>`;
    const logo = r.logo ? `<span class="cl"><img src="${IMG.logo(r.logo)}" alt="" loading="lazy"></span>` : '';
    // 렛츠피플 프로필(person.html?id=…) · 동명이인·미등재는 검색(people.html?q=) 폴백
    const nm = r.people_url ? `<a class="plink" href="${esc(r.people_url)}" target="_blank" rel="noopener" title="렛츠피플에서 보기" aria-label="${esc(r.name)} — 렛츠피플에서 보기 (새 탭)">${esc(r.name)}</a>` : esc(r.name);
    return `<div class="pc${i === 0 ? ' big' : ''}"><div class="av">${av}${logo}</div><div class="nm">${nm} <span class="chip ${cls(r.chg1d_pct)}">${r.chg1d_pct > 0 ? '▲' : r.chg1d_pct < 0 ? '▼' : ''} ${Math.abs(r.chg1d_pct || 0).toFixed(2)}%</span></div><div class="vl">${Number(r.value_jo).toFixed(2)}조</div><div class="su">${esc(r.top_corp || '')}${r.pct != null ? ' · ' + r.pct + '%' : ''}</div></div>`;
  }).join('');
  const note = $('.sec-note', root);
  if (note) note.textContent = `얼굴은 위키데이터, 평가액은 ${String(D.meta.market_asof || '').slice(0, 10)} 시세 기준 · 상장주식 ${int(C.rich_count)}명 · ${int(C.rich_companies)}개사. 사진이 없는 사람은 회사 로고와 첫 글자로 표시합니다.`;
  if ($('.lawyer-big', root)) lawyers(root, D);
}

export function lawyers(root, D) {
  const L = D.capital.lawyers;
  if (!L) { $('.lawyer-big', root).innerHTML = '<p class="ax-empty">판검사 출신 로펌 원장을 불러오지 못했습니다.</p>'; return; }
  const lc = L.counts;
  $('.lawyer-big', root).innerHTML = `<div><small>판검사 경력 (위키백과)</small><b>${int(lc.judicial_people)}</b></div><div><small>로펌 소속 확인</small><b>${int(lc.with_firm)}</b></div><div><small>로펌</small><b>${int(lc.firms)}</b></div>`;
  $('.firmrows', root).innerHTML = L.top_firms.map((f) => `<div class="firmrow"><b>${esc(f.firm)}</b><span>${f.count}명</span></div>`).join('');
  const span = $('.fbox-h span', root); if (span) span.textContent = `위키백과 공개 자료 · ${String(L.updated_at || '').slice(0, 10)}`;
}

/* =========================================================
   8. DART 공시 · 임원 매매 · 5% 대량보유 변동
   ========================================================= */
export function capital(root, D) {
  const C = D.capital;
  const logoHtml = (logo, corp) => (logo ? `<img class="logo" src="${IMG.logo(logo)}" alt="" loading="lazy">` : `<span class="mono">${esc(String(corp || '').slice(0, 1))}</span>`);
  $('.disc-rows', root).innerHTML = C.disclosures.slice(0, 7).map((d) => `<div class="frow">
      ${logoHtml(d.logo, d.corp)}
      <div class="fm"><b>${esc(d.corp)} <span class="tagpill">${esc(d.tag)}</span></b><small>${esc(d.report)} · ${esc(d.filer)}</small></div>
      <div class="fv">${eok(d.cap_eok, 1)}<small>${String(d.date).slice(4, 6)}.${String(d.date).slice(6)} 시총</small></div></div>`).join('');
  $('.insider-rows', root).innerHTML = C.insider_top.slice(0, 5).map((x) => `<div class="frow">
      ${logoHtml(x.logo, x.corp)}
      <div class="fm"><b>${esc(x.corp)} · ${esc(x.reporter)}</b><small>${esc(x.position && x.position !== '-' ? x.position : '기관')} · ${x.change > 0 ? '매수' : '매도'} ${int(Math.abs(x.change))}주 · 지분 ${x.pct_after}%</small></div>
      <div class="fv ${cls(x.change)}">${x.change > 0 ? '+' : ''}${num(x.value_eok, 0)}억<small>${String(x.date).slice(5)}</small></div></div>`).join('');
  $('.major-rows', root).innerHTML = C.major5.slice(0, 5).map((x) => `<div class="frow">
      ${logoHtml(x.logo, x.corp)}
      <div class="fm"><b>${esc(x.corp)} · ${esc(x.reporter)}</b><small>${esc((x.reason || '').slice(0, 34))}${(x.reason || '').length > 34 ? '…' : ''}</small></div>
      <div class="fv">${x.pct}%<small class="${cls(x.pct_change)}">${x.pct_change > 0 ? '+' : ''}${Number(x.pct_change).toFixed(2)}%p · ${String(x.date).slice(5)}</small></div></div>`).join('');
  const spans = $$('.fbox-h span', root);
  if (spans[0]) spans[0].textContent = `최근 ${int(C.disclosure_count)}건 중 표본`;
  if (spans[1]) spans[1].textContent = `최근 45일 · ${int(C.insider_count)}건 중 금액 상위`;
  if (spans[2]) spans[2].textContent = `${int(C.major5_count)}건 중 변동 상위`;
  const tagNote = $('.disc-rows', root).parentElement.querySelector('.sec-note.in');
  if (tagNote) tagNote.textContent = C.tags.slice(0, 6).map(([t, c]) => `${t} ${int(c)}`).join(' · ') + ' (태그별 건수).';
}

/* =========================================================
   9. 라이트 모드 인물 관계 네트워크 그래프
   ========================================================= */
export function graph(root, D) {
  const gr = D.capital.graph;
  const svg = $('.gsvg', root); const detail = $('.gdpanel', root);
  if (!gr || !gr.nodes || !gr.nodes.length) { if (svg) svg.innerHTML = ''; if (detail) detail.innerHTML = '<p class="ax-empty">관계 그래프 자료를 불러오지 못했습니다.</p>'; return; }
  const P = D.people;
  const W = 900; const H = 560; const cx = 450; const cy = 280;
  const pos = {};
  const isSamsung = gr.nodes.some((n) => n.id === 'h:삼성전자');
  if (isSamsung) {
    Object.assign(pos, {
      'h:삼성전자': [cx, cy],
      'p:이재용': [450, 108], 'p:홍라희': [600, 196], 'p:김준성': [600, 368], 'p:노태문': [450, 452], 'p:최명환': [300, 368], 'p:한상욱': [300, 196],
      'c:이건희': [372, 42], 'c:임세령': [716, 226], 'c:최상림': [356, 508],
    });
  }
  const hubs = gr.nodes.filter((n) => n.kind === 'hub');
  const persons = gr.nodes.filter((n) => n.kind === 'person');
  const ctxs = gr.nodes.filter((n) => n.kind !== 'hub' && n.kind !== 'person');
  hubs.forEach((h, i) => { if (!pos[h.id]) pos[h.id] = hubs.length === 1 ? [cx, cy] : [cx - 150 + i * 300, cy]; });
  const R1 = Math.min(230, 160 + persons.length * 7);
  persons.forEach((p, i) => {
    if (pos[p.id]) return;
    const ang = -Math.PI / 2 + (i / Math.max(1, persons.length)) * Math.PI * 2;
    pos[p.id] = [cx + Math.cos(ang) * R1, cy + Math.sin(ang) * R1 * 0.86];
  });
  ctxs.forEach((c, i) => {
    if (pos[c.id]) return;
    const link = gr.edges.find((e) => (e.a === c.id && pos[e.b]) || (e.b === c.id && pos[e.a]));
    const anchor = link ? pos[link.a === c.id ? link.b : link.a] : null;
    if (anchor) {
      const dx = anchor[0] - cx; const dy = anchor[1] - cy; const d = Math.hypot(dx, dy) || 1;
      pos[c.id] = [cx + dx / d * (R1 + 62), cy + dy / d * (R1 + 54)];
    } else {
      const ang = -Math.PI / 2 + ((i + 0.5) / Math.max(1, ctxs.length)) * Math.PI * 2;
      pos[c.id] = [cx + Math.cos(ang) * (R1 + 62), cy + Math.sin(ang) * (R1 + 54)];
    }
  });
  const nodeById = {}; gr.nodes.forEach((n) => { nodeById[n.id] = n; });
  const titleEl = $('.gtitle', root);
  if (titleEl) titleEl.textContent = `${gr.title} · ${gr.date}`;
  const secH2 = root.querySelector('.sec-hd h2');
  if (secH2) secH2.textContent = `${gr.title.replace(/ — .*$/, '')} · 관계 ${gr.nodes.length}노드 — 누가 누구와 얽혀 있나`;
  const lead = root.querySelector('.sec-hd .lead'); if (lead && gr.lede) lead.innerHTML = gr.lede;
  const note = root.querySelector('.sec-note');
  if (note) note.textContent = `관계 근거: 렛츠피플 위키데이터 가족 기록(P22·P25·P26·P40) + DART 공시 · ${gr.date} 기준 · 사실과 추정을 구분해 표기합니다.`;
  const edgeTypes = [...new Set(gr.edges.map((e) => e.type))];
  const legend = $('.glegend', root);
  if (legend) legend.innerHTML = edgeTypes.slice(0, 4).map((t) => `<span><i class="${t === '가족' ? 'fa' : t === '공동 지분' ? 'sh' : ''}"></i>${esc(t)}</span>`).join('');
  function edgeStyle(e) {
    if (e.type === '가족') return { stroke: '#E5484D', w: 2.2, dash: '6 5', op: 0.85 };
    if (e.type === '한 회사') return { stroke: '#2563EB', w: 1.8, dash: '', op: e.a.startsWith('h:') ? 0.6 : 0.25 };
    if (e.type === '공동 지분') return { stroke: '#0E9F7A', w: 1, dash: '2 4', op: 0.36 };
    return { stroke: '#D98A17', w: 1.3, dash: '3 4', op: 0.45 };
  }
  let es = '';
  const order = ['공동 지분', '한 회사', '가족', ...edgeTypes.filter((t) => !['공동 지분', '한 회사', '가족'].includes(t))];
  order.forEach((tp) => gr.edges.filter((e) => e.type === tp).forEach((e) => {
    const a = pos[e.a]; const b = pos[e.b]; if (!a || !b) return;
    const st = edgeStyle(e);
    es += `<line class="gedge" x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="${st.stroke}" stroke-width="${st.w}" stroke-dasharray="${st.dash}" opacity="${st.op}" stroke-linecap="round"/>`;
  }));
  let ns = '';
  gr.nodes.forEach((n) => {
    const xy = pos[n.id]; if (!xy) return;
    const [x, y] = xy;
    const isHub = n.kind === 'hub'; const isCtx = n.kind !== 'hub' && n.kind !== 'person';
    const r = isHub ? 60 : isCtx ? 22 : 31;
    const ppl = P[n.name] && P[n.name].f;
    const key = n.id.replace(/[^a-zA-Z0-9가-힣]/g, '') + '-' + Math.random().toString(36).slice(2, 5);
    ns += `<g class="nn${isHub ? ' hub' : ''}${isCtx ? ' ctx' : ''}" data-id="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.name)}">`;
    if (isHub) ns += `<circle class="pulse" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r + 16}" fill="none" stroke="rgba(37,99,235,.35)" stroke-width="1.5"><animate attributeName="r" values="${r + 8};${r + 24};${r + 8}" dur="3.2s" repeatCount="indefinite"/><animate attributeName="opacity" values=".7;.1;.7" dur="3.2s" repeatCount="indefinite"/></circle>`;
    ns += `<circle class="nr" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}"/>`;
    if (isHub) {
      const lg = n.logo || D.capital.logoForName(n.name);
      ns += `<circle cx="${x.toFixed(1)}" cy="${(y - 8).toFixed(1)}" r="27" fill="#fff" stroke="#E5E8EC" stroke-width="1"/>`;
      if (lg) ns += `<image href="${IMG.logo(lg)}" x="${(x - 18).toFixed(1)}" y="${(y - 26).toFixed(1)}" width="36" height="36" preserveAspectRatio="xMidYMid meet"/>`;
      else ns += `<text x="${x.toFixed(1)}" y="${(y - 1).toFixed(1)}" text-anchor="middle" font-size="18" font-weight="900" fill="#0F172A">${esc(n.name.slice(0, 1))}</text>`;
      ns += `<text class="hub-n" x="${x.toFixed(1)}" y="${(y + 32).toFixed(1)}" text-anchor="middle">${esc(n.name.length > 8 ? n.name.slice(0, 8) + '…' : n.name)}</text>`;
    } else if (ppl) {
      ns += `<clipPath id="cp-${key}"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r - 3}"/></clipPath>`;
      ns += `<image href="${IMG.people(ppl)}" x="${(x - r).toFixed(1)}" y="${(y - r).toFixed(1)}" width="${r * 2}" height="${r * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#cp-${key})" style="pointer-events:none"/>`;
    } else {
      ns += `<text class="ini" x="${x.toFixed(1)}" y="${(y + (isCtx ? 5 : 7)).toFixed(1)}" text-anchor="middle">${esc(n.name.slice(0, 1))}</text>`;
    }
    if (!isHub) {
      const lbl = isCtx ? `${n.name}${n.rel ? ' · ' + n.rel : ''}` : n.name;
      ns += `<text class="nl" x="${x.toFixed(1)}" y="${(y + r + 17).toFixed(1)}" text-anchor="middle">${esc(lbl)}</text>`;
    }
    ns += '</g>';
  });
  svg.innerHTML = es + ns;
  function show(id) {
    const n = nodeById[id] || nodeById[persons[0] && persons[0].id] || gr.nodes[0];
    if (!n) return;
    const ppl = P[n.name] && P[n.name].f;
    const flows = (gr.flows || []).filter((f) => f.person === n.name).slice(0, 3);
    const av = ppl ? `<img src="${IMG.people(ppl)}" alt="${esc(n.name)}">` : esc(n.name.slice(0, 1));
    const roleTxt = n.role || n.rel || n.type || (n.kind === 'hub' ? '허브' : n.kind === 'context' ? '가족 기록' : '인물');
    let fh = '';
    if (flows.length) fh = flows.map((f) => `<div class="flowrow"><span><b>${esc(f.corp)}</b> <span class="em">${esc(f.kind)}</span></span><b>${f.shares > 0 ? '+' : ''}${comma(f.shares)}주</b></div>`).join('');
    else if (n.kind === 'hub') fh = `<div class="flowrow"><span><b>${esc(n.name)}</b> <span class="em">같은 회사로 묶인 사람</span></span><b>${n.count || persons.length}명</b></div><div class="flowrow"><span><b>관계 연결</b> <span class="em">${esc(gr.title.split(' — ')[0])}</span></span><b>${gr.edges.length}쌍</b></div>`;
    else fh = `<div class="flowrow"><span><b>${esc((gr.facts[0] || {}).label || '관계')}</b></span><b>${esc((gr.facts[0] || {}).value || '—')}</b></div>`;
    detail.innerHTML = `<div class="gd-k">${esc(roleTxt)} · ${gr.date}</div>
      <div class="gd-top"><span class="gd-av">${av}</span><div><h4>${esc(n.name)}</h4><div class="gd-role">${esc(n.top_corp || '')}${n.pct != null ? ' · 지분 ' + n.pct + '%' : ''}${n.cap_krw ? ' · ' + (n.cap_krw / 1e12).toFixed(2) + '조' : ''}</div></div></div>
      <p class="gd-para">${esc(String(n.desc || '').replace(/<[^>]+>/g, '').slice(0, 110) || '공개 자료로 확인된 관계입니다.')}</p>
      <div class="gd-flows">${fh}</div>
      <div class="pchips">${(gr.facts || []).map((f) => `<span class="chip">${esc(f.label)} <b>${esc(f.value)}</b></span>`).join('')}</div>
      <a class="gd-btn" href="https://dart.fss.or.kr/" target="_blank" rel="noopener">DART 공시 보기 ↗</a>`;
  }
  const onClick = (e) => { const g = e.target.closest('.nn'); if (g) show(g.dataset.id); };
  svg.addEventListener('click', onClick);
  svg.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { const g = e.target.closest('.nn'); if (g) { e.preventDefault(); show(g.dataset.id); } } });
  show((persons.find((p) => P[p.name] && P[p.name].f) || persons[0] || gr.nodes[0]).id);
  $$('.nn', svg).forEach((g) => g.classList.toggle('sel', g.dataset.id === ((persons.find((p) => P[p.name] && P[p.name].f) || persons[0] || gr.nodes[0]).id)));
}

/* =========================================================
   10. 부동산 법안 (분류 바 + 상태 탭 + 오늘의 소식)
   ========================================================= */
export function laws(root, D) {
  const L = D.capital.laws;
  if (!L) { $('.law-big', root).innerHTML = '<p class="ax-empty">법안 원장을 불러오지 못했습니다.</p>'; return; }
  $('.law-big', root).innerHTML = `<small>부동산 법안</small><b>${int(L.count)}</b><em>건 · ${L.cats.length}개 분류</em>`;
  const cmax = Math.max(...L.cats.map((c) => c.n));
  $('.catbars', root).innerHTML = L.cats.map((c) => `<div class="catbar"><span>${esc(c.cat)}</span><span class="b"><i style="width:${(c.n / cmax * 100).toFixed(1)}%"></i></span><b>${int(c.n)}</b></div>`).join('');
  const ac = (L.alerts && L.alerts.counts) || {};
  $('.alertstats', root).innerHTML = [['시행', ac['시행'] || 0], ['가결', ac['가결'] || 0], ['공포', ac['공포'] || 0], ['발의', ac['발의'] || 0]].map(([l, v]) => `<div><small>${l}</small><b>${v}</b></div>`).join('');
  const stages = ['시행', '가결', '공포', '발의'];
  const tabs = $('.feedtabs', root);
  tabs.innerHTML = stages.map((s, i) => `<button type="button" data-st="${s}" class="${i === 0 ? 'on' : ''}" role="tab" aria-selected="${i === 0}">${s} ${ac[s] || 0}</button>`).join('');
  const items = (L.alerts && L.alerts.items) || [];
  function draw(st) {
    const list = items.filter((a) => a.stage === st).slice(0, 5);
    $('.lawcards', root).innerHTML = (list.length ? list : items.slice(0, 4)).map((a) => `<div class="lawcard">
        <div class="lc-main"><b>${esc(a.name)}</b><small>${esc(a.why || a.full || '')}</small><small class="meta">${esc(a.ministry || '')} · ${a.when ? String(a.when).slice(0, 10) : ''} · ${esc(a.status || '')}</small></div>
        <span class="ls">${esc(a.stage)}</span>${a.link ? `<a class="ll" href="${esc(a.link)}" target="_blank" rel="noopener" aria-label="렛츠로 법안 원문">원문 ↗</a>` : ''}</div>`).join('') || '<p class="ax-empty">표시할 법안이 없습니다.</p>';
  }
  draw('시행');
  tabs.onclick = (e) => {
    const b = e.target.closest('button[data-st]'); if (!b) return;
    $$('button', tabs).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); });
    draw(b.dataset.st);
  };
  const stList = D.stories.slice(0, 6);
  $('.stories', root).innerHTML = stList.map((s) => `<div class="story"><b>${esc(s.title)}</b><small>${esc(s.lede)}</small></div>`).join('');
  const sh4 = root.querySelector('.story-list h4'); if (sh4 && D.meta.story_date) sh4.textContent = `오늘의 소식 — ${D.meta.story_date}`;
  const secH2 = root.querySelector('.sec-hd h2'); if (secH2) secH2.textContent = `국회에서 지금 움직이는 부동산 법안 ${int(L.count)}건`;
  const lead = root.querySelector('.sec-hd .lead');
  if (lead) lead.textContent = `발의부터 시행까지 ${L.cats.length}개 분류 ${int(L.count)}건. 세로 국회의사당 사진 옆에서 ${stages.map((s) => `${s} ${ac[s] || 0}`).join(' · ')}건을 상태별로 봅니다.`;
  const cap = root.querySelector('.feedpic .cap b'); if (cap) cap.textContent = `부동산 법안 ${int(L.count)}건, ${L.cats.length}개 분류`;
  const capSpan = root.querySelector('.feedpic .cap span');
  if (capSpan) capSpan.textContent = `${L.cats.slice(0, 3).map((c) => `${c.cat} ${int(c.n)}`).join(' · ')} — 사진: Wikimedia Commons · Cjb8293 · CC BY-SA 4.0`;
}

/* =========================================================
   11. 구로 16개 행정동 SGIS 지도 + KPI 4 + 카카오 정적지도
   ========================================================= */
export function guroDong(root, D) {
  const rc = D.realestate; const dongs = rc.guroDong;
  const svg = $('.guro-svg', root);
  if (!svg) return;
  if (!dongs.length) { svg.innerHTML = ''; return; }
  const KK = Math.cos(37.55 * Math.PI / 180);
  let dmn1 = Infinity; let dmx1 = -Infinity; let dmn2 = Infinity; let dmx2 = -Infinity;
  dongs.forEach((d) => d.rings.forEach((r) => r.forEach((p) => { if (p[0] < dmn1) dmn1 = p[0]; if (p[0] > dmx1) dmx1 = p[0]; if (p[1] < dmn2) dmn2 = p[1]; if (p[1] > dmx2) dmx2 = p[1]; })));
  const GVW = 520; const GVH = 480; const GP = 20;
  const gSpanX = (dmx1 - dmn1) * KK; const gSpanY = dmx2 - dmn2;
  const gSC = Math.min((GVW - GP * 2) / gSpanX, (GVH - GP * 2) / gSpanY);
  const gOX = (GVW - gSpanX * gSC) / 2; const gOY = (GVH - gSpanY * gSC) / 2;
  const gpx = (lon) => gOX + (lon - dmn1) * KK * gSC;
  const gpy = (lat) => gOY + (dmx2 - lat) * gSC;
  const HOT = { '오류1동': 1, '오류2동': 1 };
  function mix(c1, c2, t) { const a = [parseInt(c1.slice(1, 3), 16), parseInt(c1.slice(3, 5), 16), parseInt(c1.slice(5, 7), 16)]; const b = [parseInt(c2.slice(1, 3), 16), parseInt(c2.slice(3, 5), 16), parseInt(c2.slice(5, 7), 16)]; return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',') + ')'; }
  let gs = '';
  dongs.forEach((d, i) => {
    const hot = !!HOT[d.n];
    const fill = hot ? '#E5484D' : mix('#0E9F7A', '#B7E6D8', ((i * 37) % 10) / 10 * 0.55);
    const path = d.rings.map((r) => 'M' + r.map((p) => gpx(p[0]).toFixed(1) + ' ' + gpy(p[1]).toFixed(1)).join('L') + 'Z').join('');
    gs += `<path class="dg${hot ? ' hot' : ''}" data-n="${esc(d.n)}" d="${path}" fill="${fill}"><title>${esc(d.n)}</title></path>`;
  });
  dongs.forEach((d) => { gs += `<text class="dg-t${HOT[d.n] ? ' hot' : ''}" x="${gpx(d.cx).toFixed(1)}" y="${(gpy(d.cy) + 4).toFixed(1)}" text-anchor="middle">${esc(d.n)}</text>`; });
  svg.innerHTML = gs;
  const cap = $('.gcap', root);
  $$('.dg', svg).forEach((el) => {
    el.addEventListener('click', () => { if (cap) cap.textContent = el.dataset.n; $$('.dg', svg).forEach((x) => x.classList.toggle('sel', x === el)); });
    el.addEventListener('mouseenter', () => { if (cap) cap.textContent = el.dataset.n; });
  });
  const gu = rc.guro || {}; const gr = rc.guro_rent || {};
  $('.gstats', root).innerHTML = `
    <div class="gst"><small>84㎡ 중위</small><b>${gu.p84_eok != null ? gu.p84_eok.toFixed(2).replace(/0$/, '') : '—'}억</b><span>${gr.jeonse84 ? eok(gr.jeonse84) + ' 전세' : ''}</span></div>
    <div class="gst"><small>전세가율</small><b>${ratioLabel(gr.ratio84)}</b><span>서울 중위 ${rc.seoul_rent_ratio_med != null ? rc.seoul_rent_ratio_med + '%' : '—'}</span></div>
    <div class="gst"><small>월세 비중</small><b>${gr.wolse_share != null ? gr.wolse_share + '%' : '—'}</b><span>재계약 ${gr.renewal_share != null ? gr.renewal_share + '%' : '—'}</span></div>
    <div class="gst"><small>평당가</small><b>${comma(gu.ppy3)}만</b><span class="${cls(gu.ppy3_yoy)}">${gu.ppy3_yoy > 0 ? '▲' : gu.ppy3_yoy < 0 ? '▼' : ''} ${Math.abs(gu.ppy3_yoy || 0)}%</span></div>`;
  // 단지 지도 카드 — 구로구 단지 중 정적지도(© Kakao)가 있는 곳에서 고른다.
  const mapKeys = Object.keys(rc.aptmap).filter((k) => k.startsWith('11530|'));
  const picks = [];
  for (const nm of ['한마을', '개봉푸르지오', '온수힐스테이트']) if (rc.aptmap['11530|' + nm]) picks.push(nm);
  for (const k of mapKeys) { const nm = k.split('|')[1]; if (picks.length >= 3) break; if (!picks.includes(nm)) picks.push(nm); }
  $('.mapcards', root).innerHTML = picks.slice(0, 3).map((nm) => {
    const c = rc.complexes.find((x) => x.name === nm); const m = rc.aptmap['11530|' + nm];
    if (!m) return '';
    return `<a class="mapcard" href="#/apt/11530/${encodeURIComponent(nm)}/${encodeURIComponent(c ? c.dong : '')}"><div class="mc-img"><img src="${IMG.aptmap(m.f)}" alt="${esc(nm)} 위치 지도" loading="lazy"><span>© Kakao</span></div><div class="mc-b"><b>${esc(nm)}</b><div class="p">${c ? eok(c.med84) : '—'}</div><small>84㎡${c ? ' · ' + esc(c.dong) : ''}${c && c.households ? ' · ' + Math.round(c.households).toLocaleString('ko-KR') + '세대' : ''}</small></div></a>`;
  }).join('');
  const secH2 = root.querySelector('.sec-hd h2'); if (secH2) secH2.textContent = `구로 ${dongs.length}개 동 SGIS 지도 + 카카오 정적지도 3단지`;
  const capB = root.querySelector('.panel.guro-map .cap b'); if (capB) capB.textContent = `· ${dongs.length}개 동`;
}

/* =========================================================
   12. 서울 25개 구 가로 바 랭킹 + 선택 구 상세
   ========================================================= */
export function guRank(root, D) {
  let cur = '11530';
  const rc = D.realestate; const seoulByCode = rc.seoulByCode; const rent = rc.rent;
  const rowsBox = $('.dist-rows', root); const detail = $('.gu-detail', root);
  if (!rowsBox) return;
  function draw(sort) {
    const arr = rc.seoul.slice().sort((a, b) => (sort === 'price' ? b.p84_3 - a.p84_3 : (b.ppy3_yoy || 0) - (a.ppy3_yoy || 0)));
    const max = Math.max(...arr.map((x) => (sort === 'price' ? x.p84_3 : Math.abs(x.ppy3_yoy || 0))));
    rowsBox.innerHTML = arr.map((x, i) => `<button type="button" class="dist-row${x.code === cur ? ' hi' : ''}" data-c="${x.code}" aria-pressed="${x.code === cur}">
      <span class="rk">${i + 1}</span><span class="dn">${x.name}</span>
      <span class="bar"><i style="width:${(Math.abs(sort === 'price' ? x.p84_3 : x.ppy3_yoy) / max * 100).toFixed(1)}%"></i></span>
      <span class="pv">${(x.p84_3 / 10000).toFixed(2)}억</span>
      <span class="yv ${cls(x.ppy3_yoy)}">${pct(x.ppy3_yoy)}</span></button>`).join('');
  }
  function show(code) {
    cur = code;
    $$('.dist-row', rowsBox).forEach((r) => { const on = r.dataset.c === code; r.classList.toggle('hi', on); r.setAttribute('aria-pressed', String(on)); });
    const g = seoulByCode[code]; if (!g) return;
    const r = rent[code] || {};
    const photo = IMG.photo(GU_PHOTO[code] || 'seoul-dusk.jpg');
    const isGuro = code === '11530';
    const hs = hogaComplexes(D);
    let hogaHtml;
    if (isGuro && hs.length) {
      hogaHtml = hs.slice(0, 4).map((c) => {
        const gap = c.gap; const mx = Math.max(c.hoga.sale_med, c.med84);
        return `<div class="hg-row"><span class="hn">${esc(c.name)}</span>
          <span class="hb hg"><i style="width:${(c.hoga.sale_med / mx * 100).toFixed(1)}%"></i></span><b>${eok(c.hoga.sale_med, 2)}</b>
          <span class="hb rl"><i style="width:${(c.med84 / mx * 100).toFixed(1)}%"></i></span><b>${eok(c.med84, 2)}</b>
          <em class="${cls(gap)}">${pct(gap)}</em></div>`;
      }).join('');
    } else {
      const mx = Math.max(r.sale84 || 1, r.jeonse84 || 1);
      hogaHtml = `<div class="hg-row"><span class="hn">매매 84㎡</span><span class="hb rl"><i style="width:${((r.sale84 || 0) / mx * 100).toFixed(1)}%"></i></span><b>${r.sale84 ? eok(r.sale84, 2) : '—'}</b><span class="hb hg"><i style="width:${((r.jeonse84 || 0) / mx * 100).toFixed(1)}%"></i></span><b>${r.jeonse84 ? eok(r.jeonse84, 2) : '—'}</b><em class="flat">전세 ${ratioLabel(r.ratio84)}</em></div>`;
    }
    detail.innerHTML = `<figure class="gd-photo"><img src="${photo}" alt="${esc(g.name)} 아파트·도시 사진" loading="lazy" width="1600" height="1000">
        <figcaption class="gd-cap"><span class="gd-k">선택한 구 · 84㎡ 중위</span><b>${esc(g.name)}</b><span class="gd-num">${g.p84_eok.toFixed(2).replace(/0$/, '')}억 <em class="${cls(g.ppy3_yoy)}">${g.ppy3_yoy > 0 ? '▲' : '▼'} ${Math.abs(g.ppy3_yoy).toFixed(1)}%</em></span></figcaption>
      </figure>
      <div class="gd-body">
        <div class="gd-stats">
          <div><small>평당가</small><b>${comma(g.ppy3)}만</b></div>
          <div><small>전세가율 84㎡</small><b>${ratioLabel(r.ratio84)}</b></div>
          <div><small>월세 비중</small><b>${r.wolse_share != null ? r.wolse_share + '%' : '—'}</b></div>
          <div><small>3개월 거래</small><b>${comma(g.n3)}건</b></div>
          <div><small>전세 84㎡</small><b>${r.jeonse84 ? eok(r.jeonse84, 2) : '—'}</b></div>
          <div><small>평당 1년 변화</small><b class="${cls(g.ppy3_yoy)}">${pct(g.ppy3_yoy, 1)}</b></div>
        </div>
        <div class="gd-hoga">
          <div class="gd-hoga-h"><b>호가 vs 실거래</b><span>${isGuro ? `구로구 ${Math.min(4, hs.length)}단지 · 호가 ${rc.ls_updated || ''} · 실거래 3개월 중위` : '호가는 구로구 단지만 수집 · 매매·전세 84㎡ 중위'}</span></div>
          <div class="hg-legend"><span><i class="hg"></i>호가</span><span><i class="rl"></i>실거래</span></div>
          ${hogaHtml}
        </div>
      </div>`;
  }
  rowsBox.addEventListener('click', (e) => { const b = e.target.closest('.dist-row'); if (b) show(b.dataset.c); });
  tablist($('.seg', root), 'data-sort', (v) => draw(v));
  draw('price'); show(cur);
  const note = root.querySelector('.sec-note');
  if (note) note.textContent = `국토교통부 아파트 매매 실거래가(${String(D.meta.trade_asof || '').slice(0, 10)} 갱신) · 최근 3개월 거래 중위 · 서울 25개 구 평균 ${(rc.stats.seoul_p84_avg / 10000).toFixed(1)}억, 중위 ${(rc.stats.seoul_p84_med / 10000).toFixed(1)}억. 구를 누르면 오른쪽 상세가 바뀝니다.`;
}

/* =========================================================
   13. 호가 vs 실거래 사진 카드 3장 + 단지 탭 & 15개월 월별 실거래 바
   ========================================================= */
export function hoga(root, D) {
  const rc = D.realestate;
  const hs = hogaComplexes(D).sort((a, b) => b.gap - a.gap);
  const picks = hs.slice(0, 3);
  const photos = ['apt-blossom.jpg', 'apt-centreville.jpg', 'apt-nowon-wide.jpg'];
  const tags = ['갭 최대', '호가 프리미엄', '실거래 중심'];
  $('.hoga-cards', root).innerHTML = picks.map((c, i) => {
    const gap = c.gap; const maxv = Math.max(c.hoga.sale_med, c.med84);
    return `<article class="hcard">
      <figure class="ph"><img src="${IMG.photo(photos[i % 3])}" alt="${esc(c.name)} 아파트" loading="lazy" width="1600" height="1000"><span class="tag">${tags[i]}</span></figure>
      <div class="bd">
        <h3>${esc(c.name)} <small>구로구 ${esc(c.dong)}</small></h3>
        <div class="sub">${c.households ? int(c.households) + '세대' : ''}${c.useDate ? ' · ' + String(c.useDate).slice(0, 4) + '년 사용승인' : ''} · 84㎡ 최근 3개월 ${c.n84}건</div>
        <div class="hcmp">
          <div class="hcmp-row hoga"><span class="l">호가</span><span class="bar"><i style="width:${(c.hoga.sale_med / maxv * 100).toFixed(1)}%"></i></span><b>${eok(c.hoga.sale_med, 2)}</b></div>
          <div class="hcmp-row"><span class="l">실거래</span><span class="bar"><i style="width:${(c.med84 / maxv * 100).toFixed(1)}%"></i></span><b>${eok(c.med84, 2)}</b></div>
        </div>
        <div class="foot"><span>호가 − 실거래</span><b class="${cls(gap)}">${pct(gap)}</b></div>
        <div class="foot"><span>최근 거래 ${String(c.last.date).slice(5)} · ${c.last.floor}층</span><b>${eok(c.last.price, 2)}</b></div>
      </div></article>`;
  }).join('') || '<p class="ax-empty">호가·실거래를 함께 비교할 단지가 아직 없습니다.</p>';
  const cxs = rc.complexes.filter((c) => c.series && c.series.length >= 4).slice(0, 8);
  const tabs = $('.cxtabs', root); const panel = $('.cxpanel', root);
  if (!tabs || !panel) return;
  tabs.innerHTML = cxs.map((c, i) => `<button type="button" data-i="${i}" class="${i === 0 ? 'on' : ''}" role="tab" aria-selected="${i === 0}">${esc(c.name)}</button>`).join('');
  function draw(i) {
    const c = cxs[i]; if (!c) return;
    const max = Math.max(...c.series.map((s) => s.med));
    panel.innerHTML = `<div class="l">
        <h3>${esc(c.name)}</h3>
        <div class="meta">구로구 ${esc(c.dong)}</div>
        <div class="cxbig">${eok(c.med84, 2)}<small>84㎡ 최근 3개월 중위</small></div>
        <div class="cxstats">
          <div><small>최근 거래</small><b>${eok(c.last.price, 2)} <span>${String(c.last.date).slice(5)} · ${c.last.floor}층</span></b></div>
          <div><small>1년 84㎡ 최고가</small><b>${eok(c.high, 2)}</b></div>
          <div><small>세대수</small><b>${c.households ? int(c.households) + '세대' : '—'}</b></div>
          <div><small>사용승인</small><b>${c.useDate ? String(c.useDate).slice(0, 4) + '년' : '—'}</b></div>
          <div><small>호가 (84㎡ 중위)</small><b>${c.hoga && c.hoga.sale_med ? eok(c.hoga.sale_med, 2) : '수집 범위 밖'}</b></div>
          <div><small>최고 층수 · 동</small><b>${c.floorUp ? Math.round(c.floorUp) + '층' : '—'}${c.dongN ? ' · ' + c.dongN + '개동' : ''}</b></div>
        </div>
      </div>
      <div class="r">
        <div class="rt"><b>84㎡ 월별 실거래 중위</b><span>최근 ${c.series.length}개월 · 막대에 올리면 값</span></div>
        <div class="mchart">${c.series.map((s) => `<div class="mb" title="${s.m} · ${eok(s.med, 2)} · ${s.n}건"><em class="mv">${(s.med / 10000).toFixed(1)}</em><i style="height:${(s.med / max * 100).toFixed(1)}%"></i><em>${s.m.slice(5)}</em></div>`).join('')}</div>
        <div class="cxtrades">${c.trades.slice(0, 4).map((t) => `<div class="ct"><span>${String(t.d).slice(5)}</span><b>${t.a}㎡ · ${t.f}층</b><span class="p">${eok(t.p, 2)}</span></div>`).join('')}</div>
      </div>`;
  }
  draw(0);
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    $$('button', tabs).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
    draw(+b.dataset.i);
  });
  const secH2 = root.querySelector('.sec-hd h2'); if (secH2) secH2.textContent = `호가 vs 실거래 사진 카드 ${picks.length}장 & ${cxs.length ? '월별 실거래 바' : '단지별 실거래'}`;
  const lead = root.querySelector('.sec-hd .lead');
  if (lead && rc.guro) lead.textContent = `집주인은 호가로, 국토부는 실거래로 말합니다. 구로구 84㎡ 중위 ${eok(rc.guro.p84_3)}${rc.guro.ppy3_yoy != null ? ', 1년 새 평당 ' + pct(rc.guro.ppy3_yoy, 1) : ''}${rc.guro_rent && rc.guro_rent.ratio84 != null ? ', 전세가율 ' + rc.guro_rent.ratio84 + '%' : ''}.`;
  const notes = $$('.sec-note', root);
  if (notes[0] && rc.ls_updated) notes[0].textContent = `호가: 단지 매매 호가 중위(${rc.ls_updated}) · 실거래: 국토교통부 84㎡ 최근 3개월 중위 · 전세가율: 최근 6개월 전세 중위 ÷ 매매 중위.`;
}

/* =========================================================
   14. 5+1 메뉴 미리보기 · 교차 환산기
   ========================================================= */
export function menu(root, D) {
  const MENUS = ['오늘', '환산', '흐름', '내 동네', '기록', '내 자산'];
  const conv = convertRows(D);
  const bases = conv.bases; const targets = conv.targets;
  const C = D.capital; const rc = D.realestate; const S = D.market.S;
  const ks = S.get('^KS11') || {};
  const guro = rc.guro || {};
  const ac = (C.laws && C.laws.alerts.counts) || {};
  const hs = hogaComplexes(D);
  const gapsMax = hs.length ? Math.max(...hs.map((h) => h.gap)) : null;
  const storiesCount = D.stories.length;
  const CARDS = {
    '오늘': [
      ['시장 온도계', '코스피·코스닥·S&P 500·닛케이·VIX 8종 스파크라인', `코스피 ${num(ks.last, 0)}`, '#/today'],
      ['40일선 차트', '코스피·삼성전자·SK하이닉스·금·원/달러 270거래일', '5개 탭', '#/today#flow'],
      ['오늘의 스토리', '시총 1조↑ 상승·하락, 공시, 실거래, 매크로', `${storiesCount}건`, '#/today#laws'],
      ['환율·금리·원자재 보드', '금·은·구리·유가·국채금리·코인·달러인덱스', '16종', '#/today#market'],
      ['오늘의 DART 공시', '15개 태그로 좁혀 보는 최근 공시', `${int(C.disclosure_count)}건`, '#/flow'],
      ['내 자산 오늘 영향', '로그인 후 관심 종목·단지의 오늘 변동만', '로그인 후', '#/me'],
    ],
    '흐름': [
      ['DART 공시 탐색', `${C.tags.length}개 태그 필터 · 회사 로고 · DART 원문 링크`, `${int(C.disclosure_count)}건`, '#/flow'],
      ['임원·주요주주 매매', '금액 상위 매수·매도 · 지분 변동', `${int(C.insider_count)}건`, '#/flow'],
      ['5% 대량보유 변동', '지분율과 변동폭(%p) 추적', `${int(C.major5_count)}건`, '#/flow'],
      ['인물 관계 지도', C.graph ? `${C.graph.title.split(' — ')[0]} 허브 ${C.graph.nodes.length}노드` : '인물 관계 지도', C.graph ? `${C.graph.edges.length}개 연결` : '—', '#/flow#graph'],
      ['부자 300 · 판검사 로펌', `상장주식 부자 10 + ${C.lawyers ? int(C.lawyers.counts.judicial_people) + ' → ' + int(C.lawyers.counts.with_firm) + ' → ' + int(C.lawyers.counts.firms) : '—'}`, `${int(C.rich_count)}명`, '#/flow'],
      ['부동산 법안', C.laws ? `${C.laws.cats.length}개 분류 · 시행/가결/공포/발의 · 렛츠로 원문` : '부동산 법안', C.laws ? `${int(C.laws.count)}건` : '—', '#/flow#laws'],
      ['정비사업', D.dev ? `7단계 추진 현황 · 구별 (구로 ${int(D.dev.guro_count)}곳)` : '정비사업 현황', D.dev ? `${int(D.dev.count)}곳` : '—', '#/hood'],
    ],
    '내 동네': [
      ['구로 16개 행정동 지도', '통계청 SGIS 경계 · 동을 누르면 이름이 바뀜', `${rc.guroDong.length}개 동`, '#/hood'],
      ['서울 25개 구 비교', '84㎡ 중위가 · 1년 상승률 정렬 바 랭킹', `${rc.seoul.length}개 구`, '#/hood#gu-rank'],
      ['단지 비교', '최근 3개월 84㎡ · 세대수 · 사용승인 · 노후도', `${rc.complexes.length}단지 표본`, '#/hood#hoga'],
      ['호가 vs 실거래', `호가 ${rc.ls_updated || ''} · 실거래 3개월 중위 · 갭%`, `구로 ${hs.length}단지`, '#/hood#hoga'],
      ['전세가율 × 평당가 버블', '서울 25구 · 원 크기 = 3개월 거래량', '25점', '#/hood#bubble'],
      ['재건축·노후도', D.dev ? `서울 정비사업 ${int(D.dev.count)}곳` : '정비사업', D.dev ? `구로 ${int(D.dev.guro_count)}곳` : '—', '#/hood'],
      ['외부 딥링크 6종', '네이버부동산·호갱노노·직방·아실·리치고·S-MAP', '© Kakao 지도', '#/hood'],
    ],
    '기록': [
      ['가격×사건 타임라인', `부동산 ${D.record ? D.record.categories['부동산'] : 0} · 자본 ${D.record ? D.record.categories['자본'] : 0} · 시장 ${D.record ? D.record.categories['시장'] : 0}`, `${D.record ? int(D.record.count) : 0}건`, '#/record'],
      ['1년의 고점과 저점', '코스피 52주 최저·최고 종가', `${D.record ? D.record.timeline.length : 0}개`, '#/record'],
      ['최고가 거래 TOP', D.prime && D.prime.trades[0] ? `${D.prime.trades[0].apt} ${eok(D.prime.trades[0].price_man, 1)}` : '최고가 거래', D.prime ? `${D.prime.trades.length}건` : '—', '#/record'],
      ['신고가 갱신', D.prime && D.prime.highs[0] ? `${D.prime.highs[0].apt} ${eok(D.prime.highs[0].price_man, 1)} (+${D.prime.highs[0].jump_pct}%)` : '신고가 갱신', D.prime ? `${D.prime.highs.length}건` : '—', '#/record'],
      ['가격 곡선 위 사건 핀', '270거래일 코스피 위 사진·로고 핀', '7핀', '#/record'],
      ['공시·신고가 기록', '관심 종목·단지의 공시와 신고가를 확인합니다', '로그인 후', '#/me'],
    ],
    '내 자산': [
      ['비공개 원장', '렛츠 통합 로그인 뒤에만 열리는 나만의 원장', '본인만', '#/me'],
      ['자산 배분', '부동산·국내주식·해외주식·현금·금 한 판에', '도넛', '#/me'],
      ['관심 단지 호가 추적', '오늘 중위 호가와 실거래 갭 변동', '관심 단지', '#/me'],
      ['관심 종목', '52주 고점 대비 · 40일선 이탈 확인', '확인', '#/me'],
      ['런웨이·연금 경고', '위험자산 비중과 생활비 런웨이 개월', '경고', '#/me'],
      ['맞춤 리서치', '내 자산·내 동네 기준으로 다시 계산한 오늘', '매일', '#/me'],
    ],
  };
  const tabsBox = $('.menu-tabs', root); const panel = $('.menu-panel', root);
  if (!tabsBox || !panel) return;
  tabsBox.innerHTML = MENUS.map((m) => `<button type="button" data-m="${m}" class="${m === '환산' ? 'on' : ''}" role="tab" aria-selected="${m === '환산'}">${m}${m === '내 자산' ? ' <small>🔒</small>' : ''}</button>`).join('');
  let curBase = bases[0] ? bases[0].k : 'seoul';
  function cardsHtml(arr) {
    return `<div class="mcards">` + arr.map((c, i) => `<a class="mcard" href="${c[3]}"><span class="mi">${String(i + 1).padStart(2, '0')}</span><div class="mc-b"><b>${esc(c[0])}</b><p>${esc(c[1])}</p></div><span class="mv">${esc(c[2])}</span></a>`).join('') + `</div>`;
  }
  function drawConvert() {
    const b = bases.find((x) => x.k === curBase) || bases[0];
    $('.conv-row', panel).innerHTML = targets.map((t) => `<div class="crow">${t.logo ? `<img src="${IMG.logo(t.logo)}" alt="" loading="lazy">` : '<span class="cd"></span>'}<span class="cl">${esc(t.n)}</span><b>${fc(b.krw / t.p)}<small>${t.u}</small></b></div>`).join('');
    $('.conv-base', panel).innerHTML = `<small>${esc(b.label)}</small><b>${eok(b.krw / 10000, 2)}원</b><span>${esc(b.note)}</span>`;
    $$('.basing button', panel).forEach((x) => { const on = x.dataset.b === curBase; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    const note = $('.conv-l .sec-note', panel);
    if (note) note.textContent = `${String(D.meta.market_asof || '').slice(0, 10)} 기준 종가 · S&P 500·비트코인은 원/달러 ${num(conv.usd ? conv.usd.last : null, 2)}원 환산 · 배당·세금 제외 · 월급 300만원은 설명용 가정.`;
  }
  function draw(m) {
    $$('button', tabsBox).forEach((x) => { const on = x.dataset.m === m; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
    if (m === '환산') {
      const seoul = rc.seoulByCode; const gango = seoul['11680']; const guch = seoul['11530'];
      const ratio = gango && guch ? (gango.p84_3 / guch.p84_3).toFixed(2) : '—';
      panel.innerHTML = `<div class="conv-wrap">
          <div class="conv-l">
            <div class="basing" role="group" aria-label="환산 기준">${bases.map((b) => `<button type="button" data-b="${b.k}" class="${b.k === curBase ? 'on' : ''}">${esc(b.label)}</button>`).join('')}</div>
            <div class="conv-base"></div>
            <div class="conv-row"></div>
            <p class="sec-note in"></p>
          </div>
          <div class="conv-r">
            <h4>같은 돈, 다른 단위 — 1초에 바뀌는 환산</h4>
            <p>기준을 서울 중위·강남·구로로 바꾸면 금 몇 돈, 삼성전자 몇 주, KODEX 200 몇 주, S&amp;P 500 몇 주, 비트코인 몇 개인지 바로 다시 계산됩니다.</p>
            ${cardsHtml([['같은 돈 다른 집 수', `강남 1채 = 구로 ${ratio}채`, `1 : ${ratio}`, '#/convert'], ['자산 1억의 환산', `1억 = 금 ${conv.gd ? int(1e8 / conv.gd) : '—'}돈 = 삼성전자 ${conv.sam ? int(1e8 / conv.sam.last) : '—'}주`, '1억', '#/convert'], ['1년 전 같은 돈', '1년 수익률로 되돌려 본 현재 가치', '1년', '#/convert'], ['시간으로 환산', '코스피 1포인트 = 월급 몇 분', '시간', '#/convert']])}
          </div>
        </div>`;
      const basing = $('.basing', panel);
      if (basing) basing.addEventListener('click', (e) => { const x = e.target.closest('button[data-b]'); if (x) { curBase = x.dataset.b; drawConvert(); } });
      drawConvert();
      return;
    }
    panel.innerHTML = `<div class="mp-head"><b>${m}</b> 메뉴에서 더 볼 수 있는 콘텐츠 <span>${CARDS[m].length}가지</span></div>${cardsHtml(CARDS[m])}`;
  }
  tabsBox.onclick = (e) => { const b = e.target.closest('button[data-m]'); if (b) draw(b.dataset.m); };
  draw('환산');
}

export const REG = { hero, dock, bento, 'market-cards': marketCards, 'flow-chart': flowChart, bubble, pins, 'gu-rank': guRank, 'guro-dong': guroDong, hoga, capital, graph, rich, lawyers, laws, 'rec-strip': recStrip, menu };
