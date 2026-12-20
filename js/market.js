/* 렛츠에셋 시장 대시보드 — data/market/snapshot.json · hist/<심볼>.json · corr.json (scripts/market/collect_market.py 가 만든 실데이터)
   내 설정(관심 목록·보여줄 열·저장한 검색·비교 목록)은 이 브라우저(localStorage)에 저장한다. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(`lets_asset_${k}`); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(`lets_asset_${k}`, JSON.stringify(v)); } catch { /* 저장 불가 브라우저 */ } },
  };
  const safe = (s) => s.replace(/[^A-Za-z0-9._-]/g, '_');

  /* ── LDS v5.9 §32 마이크로인터랙션 — 공용 SDK(window.LDSMotion)만 부른다 ── */
  const motion = () => window.LDSMotion || window.LdsMotion || null;
  const motionWaiters = []; let motionTimer = 0;
  function whenMotion(fn) {
    const m = motion();
    if (m) { try { return fn(m); } catch (e) { /* SDK 오류는 화면을 막지 않는다 */ } return; }
    motionWaiters.push(fn);
    if (motionTimer) return;
    let tries = 0;
    motionTimer = setInterval(() => {
      const mm = motion();
      if (mm || ++tries > 100) { clearInterval(motionTimer); motionTimer = 0; if (!mm) return; motionWaiters.splice(0).forEach((f) => { try { f(mm); } catch (e) { /* noop */ } }); }
    }, 60);
  }
  const heartOn = (el) => { if (el) whenMotion((m) => { if (m.heartBurst) m.heartBurst(el, { size: 60 }); }); };
  const shakeEl = (el) => { if (el) whenMotion((m) => { if (m.shake) m.shake(el); }); };
  const btnLoading = (el, on) => { if (el) whenMotion((m) => { if (m.setButtonLoading) m.setButtonLoading(el, !!on); }); };
  const btnDone = (el, opts) => { if (el) whenMotion((m) => { if (m.setButtonDone) m.setButtonDone(el, opts || { resetAfter: 1600 }); }); };
  const flipOpen = (src, fn, opts = {}) => { const m = motion(); if (m && m.expandInPlace && src && src.getBoundingClientRect) { try { return m.expandInPlace(src, fn, opts); } catch (e) { /* noop */ } } return Promise.resolve().then(fn); };
  const rollNumbers = (rootEl) => { if (rootEl) whenMotion((m) => { if (!m.rollNumber) return; rootEl.querySelectorAll('[data-roll]').forEach((el) => { if (el.dataset.rolled) return; el.dataset.rolled = '1'; const to = el.getAttribute('data-roll'); if (to == null || to === '' || !/\d/.test(to)) return; el.textContent = '0'; m.rollNumber(el, to); }); }); };
  const skelHtml = (rows = 4) => '<div class="lds-skeleton-group" aria-busy="true" aria-label="불러오는 중">' + '<span class="lds-skeleton lds-skeleton--title" aria-hidden="true"></span>' + Array.from({ length: rows }, () => '<span class="lds-skeleton lds-skeleton--text" aria-hidden="true"></span>').join('') + '</div>';

  const dowOf = (v) => { const m = String(v || '').match(/^(\d{4})[-.](\d{2})[-.](\d{2})/); return m ? ['일','월','화','수','목','금','토'][new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()] : ''; };
  const ldsFallback = (value) => { const s = String(value || ''), m = s.match(/^(\d{4})[-.](\d{2})[-.](\d{2})[T ]?(\d{2}:\d{2}(?::\d{2})?)?/); if (!m) return s; return `${m[1]}.${m[2]}.${m[3]} (${dowOf(s)})` + (m[4] ? ` ${m[4].length === 5 ? m[4] + ':00' : m[4]}` : ''); };
  const ldsFmt = (value) => (window.LdsDate && window.LdsDate.format(value)) || ldsFallback(value);
  const ldsOnly = (value) => (window.LdsDate && window.LdsDate.dateOnly(value)) || (ldsFallback(value).split(' ').slice(0, 2).join(' '));
  const capturedAt = (value) => value ? `${ldsFmt(value)} KST` : '기록 없음';
  function marketName(it) {
    return ({
      'GC=F': '금 선물',
      'SI=F': '은 선물',
      GOLD_KRW_DON: '금 1돈 (선물 기준 원화 환산)',
      SILVER_KRW_DON: '은 1돈 (선물 기준 원화 환산)',
    })[it.y] || it.name;
  }
  /* 기준 시각 판단은 js/quote-state.js 한 곳에서 — 수집 시각만 보면 15:30 이후에도 '장중'이 남는다 */
  function quoteLabel(it) {
    if (window.LetsQuote) return window.LetsQuote.label(it, SNAP);
    const labels = { closed: '정규장 마감 후 일봉', previous: '이전 거래일 일봉', intraday: '장중 일봉',
      unconfirmed: '마감 미확인', cached: '이전 수집값', calculated: '계산값' };
    if (it.quote_status) return labels[it.quote_status] || labels.unconfirmed;
    if (it.derived) return labels.calculated;
    const stamp = SNAP.updated_at;
    if (['kr_index', 'kr_stock'].includes(it.group) && it.asof === stamp.slice(0, 10) && stamp.slice(11, 16) < '15:30') {
      return labels.intraday;
    }
    return it.asof < stamp.slice(0, 10) ? labels.previous : labels.unconfirmed;
  }
  function isIntradayQuote(it) {
    if (window.LetsQuote) return ['open', 'stale'].includes(window.LetsQuote.phase(it, SNAP));
    return ['장중 일봉', '마감 미확인'].includes(quoteLabel(it));
  }
  /* ⓘ — lds-tip.js(문서 단위 위임)가 동작을 맡는다. fmt.js tip()과 같은 마크업. */
  function tipBtn(text, label) {
    return `<button class="lds-i tip-d" type="button" aria-label="${esc(label || '자세히 보기')}" aria-expanded="false" data-tip="${esc(text)}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.7" r=".9" fill="currentColor" stroke="none"/></svg></button>`;
  }
  function quoteNotes(it) {
    const op = { mul: '×', div: '÷', sub: '−' };
    const expression = it.expression || ({ GOLD_KRW_DON: ['mul', 'GC=F', 'KRW=X', 0.120565],
      SILVER_KRW_DON: ['mul', 'SI=F', 'KRW=X', 0.120565] })[it.y];
    const symbols = expression ? expression.slice(1, 3) : [it.y];
    const sources = symbols.map((sym) => `<a href="https://finance.yahoo.com/quote/${encodeURIComponent(sym)}/history/" target="_blank" rel="noopener noreferrer">Yahoo Finance ${esc(sym)}</a>`).join(' · ');
    const naverIdx = { '^KS11': 'KOSPI', '^KQ11': 'KOSDAQ' }[it.y];
    const filled = it.filled_from && naverIdx ? ` · 최근 거래일 보충 <a href="https://m.stock.naver.com/domestic/index/${naverIdx}/total" target="_blank" rel="noopener noreferrer">${esc(it.filled_from)}</a>` : '';
    const basisTxt = `수집 ${capturedAt(it.fetched_at || (it.quote_status ? null : SNAP.updated_at))}${it.timezone ? ` · 거래일 기준 ${it.timezone}` : ''}${expression ? ` · 산식 ${symbols.join(` ${op[expression[0]]} `)}${expression[3] ? ` × ${expression[3]}` : ''} · 거래일이 다르면 직전 값 사용` : ''}`;
    return `<p class="hint quote-note">${sources} ${filled} ${tipBtn(basisTxt, '시세 기준')}</p>`;
  }

  let sheetTrigger = null;
  function showSheet(trigger) {
    if (!$('#sheet').classList.contains('on')) sheetTrigger = trigger instanceof HTMLElement ? trigger : document.activeElement;
    $('#sheet .t').id = 'sheet-title';
    $('#dim').classList.add('on');
    $('#sheet').classList.add('on');
    $('.top').inert = $('main').inert = true;
    $('#sheet').querySelector('[data-close]').focus();
  }

  /* ── 표시 형식 ── */
  const RATEY = new Set(['%', '%p']);
  function fmtPrice(v, it) {
    if (v == null || !isFinite(v)) return '—';
    const u = it?.unit || '';
    if (RATEY.has(u)) return v.toFixed(3);
    const a = Math.abs(v);
    const d = a >= 1000 ? 0 : a >= 100 ? 2 : a >= 1 ? 2 : 4;
    return v.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  const sgn = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
  const fmtPct = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
  const pctCell = (v) => `<span class="${sgn(v)}">${fmtPct(v)}</span>`;
  const icon = (d, cls = 'icon') => `<svg class="${cls}" viewBox="0 0 24 24">${d}</svg>`;
  const STAR = '<path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z"/>';
  const X = '<path d="M18 6 6 18M6 6l12 12"/>';
  const EXT = '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>';

  /* ── 네이버 증권·부동산 바로가기 ── */
  const NV = 'https://m.stock.naver.com';
  const NV_MAP = {
    '^KS11': 'domestic/index/KOSPI', '^KQ11': 'domestic/index/KOSDAQ', '^KS200': 'domestic/index/KPI200',
    '^GSPC': 'worldstock/index/.INX', '^IXIC': 'worldstock/index/.IXIC', '^NDX': 'worldstock/index/.NDX', '^DJI': 'worldstock/index/.DJI', '^SOX': 'worldstock/index/.SOX', '^VIX': 'worldstock/index/.VIX',
    '^N225': 'worldstock/index/.N225', '000001.SS': 'worldstock/index/.SSEC', '^HSI': 'worldstock/index/.HSI', '^TWII': 'worldstock/index/.TWII', '^GDAXI': 'worldstock/index/.GDAXI', '^STOXX50E': 'worldstock/index/.STOXX50E',
    'GC=F': 'marketindex/metals/GCcv1', 'SI=F': 'marketindex/metals/SIcv1', 'PL=F': 'marketindex/metals/PLcv1', 'PA=F': 'marketindex/metals/PAcv1', 'HG=F': 'marketindex/metals/HGcv1',
    'CL=F': 'marketindex/energy/CLcv1', 'BZ=F': 'marketindex/energy/LCOcv1', 'NG=F': 'marketindex/energy/NGcv1', 'ZC=F': 'marketindex/agricultural/Ccv1', 'ZW=F': 'marketindex/agricultural/Wcv1',
    'KRW=X': 'marketindex/exchange/FX_USDKRW', 'JPYKRW=X': 'marketindex/exchange/FX_JPYKRW', 'EURKRW=X': 'marketindex/exchange/FX_EURKRW', 'CNYKRW=X': 'marketindex/exchange/FX_CNYKRW',
    GOLD_KRW_DON: 'marketindex/metals/GCcv1', SILVER_KRW_DON: 'marketindex/metals/SIcv1',
  };
  const uniUrl = (x) => (isKR(x) ? `${NV}/domestic/stock/${x[0]}` : `${NV}/worldstock/stock/${x[0]}`);
  function naverUrl(it) {
    if (NV_MAP[it.y]) return `${NV}/${NV_MAP[it.y]}`;
    const kr = String(it.code || it.y).match(/^(\d{6})(\.K[SQ])?$/) || String(it.y).match(/^(\d{6})\.K[SQ]$/);
    if (kr) return `${NV}/domestic/stock/${kr[1]}`;
    const u = USYM[String(it.y).replace('-', '.')] || USYM[it.y];
    return u ? uniUrl(u) : null;
  }
  const nvLink = (url, label = '네이버', cls = 'nv') => (url ? `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener" title="네이버에서 보기">${label}${icon(EXT, 'icon ext')}</a>` : '');
  const landUrl = (apt) => `https://m.land.naver.com/search/result/${encodeURIComponent(apt)}`;

  /* ── 열 정의 ── */
  const COLS = [
    { k: 'last', l: '최근 가격', t: 'price', on: true },
    { k: 'chg1d', l: '1일', t: 'pct', on: true },
    { k: 'chg1w', l: '1주', t: 'pct' },
    { k: 'chg1m', l: '1개월', t: 'pct', on: true },
    { k: 'chg3m', l: '3개월', t: 'pct' },
    { k: 'chg6m', l: '6개월', t: 'pct' },
    { k: 'chgytd', l: '올해', t: 'pct', on: true },
    { k: 'chg1y', l: '1년', t: 'pct', on: true },
    { k: 'chg3y', l: '3년', t: 'pct' },
    { k: 'chg5y', l: '5년', t: 'pct' },
    { k: 'chg10y', l: '10년', t: 'pct' },
    { k: 'offhi52', l: '52주 고점 대비', t: 'pct', on: true },
    { k: 'offlo52', l: '52주 저점 대비', t: 'pct' },
    { k: 'dma20', l: '20일선 대비', t: 'pct' },
    { k: 'dma60', l: '60일선 대비', t: 'pct' },
    { k: 'dma200', l: '200일선 대비', t: 'pct', on: true },
    { k: 'rsi14', l: 'RSI(14)', t: 'num', on: true },
    { k: 'vol20', l: '변동성(20일, 연)', t: 'num1' },
    { k: 'mdd1y', l: '1년 최대 낙폭', t: 'pct' },
    { k: 'streak', l: '연속 상승·하락', t: 'streak' },
    { k: 'vratio', l: '거래량(20일 평균 대비)', t: 'x' },
    { k: 'spark', l: '3개월', t: 'spark', on: true },
  ];
  const COLMAP = Object.fromEntries(COLS.map((c) => [c.k, c]));
  function cell(c, it) {
    const v = it[c.k];
    if (c.t === 'price') return `<span class="num">${fmtPrice(v, it)}</span>${it.unit && !['pt', '원'].includes(it.unit) ? ` <span class="muted" style="font-size:12px">${esc(it.unit)}</span>` : ''}<span class="quote-status"><span>${esc(ldsOnly(it.asof))}</span><span>${quoteLabel(it)}</span></span>`;
    if (c.t === 'pct') return pctCell(v);
    if (c.t === 'num') return v == null ? '—' : `<span class="${v >= 70 ? 'up' : v <= 30 ? 'down' : ''}">${v.toFixed(1)}</span>`;
    if (c.t === 'num1') return v == null ? '—' : `${v.toFixed(1)}%`;
    if (c.t === 'x') return v == null ? '—' : `<span class="${v >= 2 ? 'up' : ''}">${v.toFixed(2)}배</span>`;
    if (c.t === 'streak') return !v ? '—' : `<span class="${sgn(v)}">${Math.abs(v)}일 ${v > 0 ? '상승' : '하락'}</span>`;
    if (c.t === 'spark') return `<canvas data-spark="${esc(it.y)}"></canvas>`;
    return esc(v);
  }

  /* ── 전 종목 (data/market/universe.json · 하루치 시세 · scripts/market/collect_universe.py) ── */
  let UNI = null; let UBY = {}; let USYM = {};
  const isKR = (x) => x[2] === 'KOSPI' || x[2] === 'KOSDAQ';
  const UGROUPS = [
    ['u_kospi', '코스피 전체', (x) => x[2] === 'KOSPI' && x[3] === 'stock'],
    ['u_kosdaq', '코스닥 전체', (x) => x[2] === 'KOSDAQ'],
    ['u_kretf', '국내 ETF·ETN', (x) => x[2] === 'KOSPI' && x[3] !== 'stock'],
    ['u_us', '미국 주식 전체', (x) => !isKR(x) && x[3] !== 'etf'],
    ['u_usetf', '미국 ETF', (x) => !isKR(x) && x[3] === 'etf'],
  ];
  const UCOLS = [[1, '이름'], [4, '최근 가격'], [5, '1일'], [6, '시가총액'], [7, '거래대금'], [10, '3개월']];
  const ust = { sort: store.get('usort', { k: 6, dir: -1 }), more: 100 };
  const capFmt = (x) => { const v = x[6]; if (v == null) return '—'; if (isKR(x)) return v >= 10000 ? `${(v / 10000).toFixed(1)}조` : `${Math.round(v).toLocaleString('ko-KR')}억`; return v >= 1e6 ? `$${(v / 1e6).toFixed(2)}T` : v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${Math.round(v)}M`; };
  const tvFmt = (x) => { const v = x[7]; if (v == null) return '—'; if (isKR(x)) return v >= 100 ? `${Math.round(v / 100).toLocaleString('ko-KR')}억` : `${Math.round(v)}백만`; return v >= 1000 ? `$${(v / 1000).toFixed(1)}M` : `$${Math.round(v)}K`; };
  const upFmt = (x) => (x[4] == null ? '—' : isKR(x) ? `${x[4].toLocaleString('ko-KR')}원` : `$${x[4].toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  const uKind = (x) => ({ etf: 'ETF', etn: 'ETN' }[x[3]] || '');
  const uSym = (x) => (isKR(x) ? x[0] : (x[8] || '').split('|')[0] || x[0]);
  const uInd = (x) => (isKR(x) ? '' : (x[8] || '').split('|')[2] || '');
  // 차트(일봉 기록)가 있는 종목이면 그 항목
  const snapOf = (x) => (isKR(x) ? BY[`${x[0]}.KS`] || BY[`${x[0]}.KQ`] : BY[uSym(x)] || BY[uSym(x).replace('.', '-')]);
  function uniTable(rows, { more = false } = {}) {
    if (!rows.length) return '<div class="empty">조건에 맞는 종목이 없습니다.</div>';
    const { k, dir } = ust.sort;
    const th = (i, l) => `<th data-usort="${i}" class="${k === i ? 'sorted' : ''}">${l}${k === i ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    const star = (x) => `<button class="starb ${st.watch.includes(`u:${x[0]}`) ? 'on' : ''}" data-star="u:${esc(x[0])}" aria-label="관심 목록">${icon(STAR)}</button>`;
    const sub = (x) => `${esc(uSym(x))} · ${esc(x[2])}${uKind(x) ? ` · ${uKind(x)}` : ''}${snapOf(x) ? ' · 차트' : ''}${uInd(x) ? ` · ${esc(uInd(x))}` : ''}`;
    return `<table class="mk"><thead><tr><th></th>${UCOLS.map(([i, l]) => th(i, l)).join('')}<th></th></tr></thead><tbody>
      ${rows.map((x) => `<tr data-uk="${esc(x[0])}"><td class="star">${star(x)}</td><td><button type="button" class="nm" data-uk="${esc(x[0])}">${esc(x[1])}</button><span class="sym">${sub(x)}</span></td>
        <td class="num">${upFmt(x)}</td><td>${pctCell(x[5])}</td><td class="num">${capFmt(x)}</td><td class="num">${tvFmt(x)}</td><td>${x[10] == null ? '—' : pctCell(x[10])}</td><td>${nvLink(uniUrl(x))}</td></tr>`).join('')}</tbody></table>
      <div class="cards">${rows.map((x) => `<div class="rowc" data-uk="${esc(x[0])}"><span class="nm">${star(x)} <button type="button" data-uk="${esc(x[0])}">${esc(x[1])}</button></span><span class="v num">${upFmt(x)}</span>
        <div class="facts"><span><b>${esc(uSym(x))}</b>${esc(x[2])}${uKind(x) ? ` ${uKind(x)}` : ''}</span><span><b>1일</b>${pctCell(x[5])}</span><span><b>시총</b>${capFmt(x)}</span>${x[10] == null ? '' : `<span><b>3개월</b>${pctCell(x[10])}</span>`}<span>${nvLink(uniUrl(x))}</span></div></div>`).join('')}</div>
      ${more ? `<div style="padding:10px 14px"><button class="btn sm" data-umore>100개 더 보기</button></div>` : ''}`;
  }
  function sortUni(rows) {
    const { k, dir } = ust.sort;
    if (k === 1) return rows.slice().sort((a, b) => a[1].localeCompare(b[1], 'ko') * dir);
    return rows.slice().sort((a, b) => (a[k] == null ? 1 : b[k] == null ? -1 : (a[k] - b[k]) * dir));
  }
  function uniMatch(q) {
    const n = q.replace(/\s+/g, '').toLowerCase();
    const hit = (x) => `${x[1]}${x[0]}${x[8] || ''}`.replace(/\s+/g, '').toLowerCase().includes(n);
    const exact = (x) => x[1].toLowerCase() === q || uSym(x).toLowerCase() === q;
    return (UNI?.items || []).filter(hit).sort((a, b) => exact(b) - exact(a) || (b[6] || 0) * (isKR(b) ? 1 : 1400) / 1e4 - (a[6] || 0) * (isKR(a) ? 1 : 1400) / 1e4);
  }
  function openUni(key, trigger) {
    const x = UBY[key]; if (!x) return;
    const s = snapOf(x); if (s) { openSheet(s.y, trigger); return; }
    const F = (l, v) => `<div class="fact"><div class="l">${esc(l)}</div><div class="v num">${v}</div></div>`;
    $('#sheet').innerHTML = `<div class="sh-h"><div><div class="t">${esc(x[1])}</div><div class="s fav-s"><span class="pt">${esc(uSym(x))} · ${esc(x[2])}${uKind(x) ? ` · ${uKind(x)}` : ''}</span><span class="pt">${tipBtn(`목록 수집 ${capturedAt(UNI.updated_at)} · 개별 거래 시각 미제공`, '목록 기준')}</span></div></div>
      <button class="btn starb ${st.watch.includes(`u:${key}`) ? 'on' : ''}" data-star="u:${esc(key)}">${icon(STAR)}관심</button>
      <button class="btn x" data-close aria-label="닫기">${icon(X)}</button></div>
      <div class="sh-v"><span class="v">${upFmt(x)}</span><span class="c ${sgn(x[5])}">${fmtPct(x[5])}</span></div>
      <div class="facts-g">${[F('시가총액', capFmt(x)), F('거래대금', tvFmt(x)), x[9] != null ? F('NAV', x[9].toLocaleString('ko-KR')) : '', x[10] != null ? F('3개월 수익률', pctCell(x[10])) : '', uInd(x) ? F('업종', esc(uInd(x))) : '', !isKR(x) && (x[8] || '').split('|')[1] ? F('영문 이름', esc((x[8] || '').split('|')[1])) : ''].join('')}</div>
      <p class="hint" style="margin:14px 0 10px">${tipBtn('이 종목은 일봉 기록을 따로 받지 않아 여기서는 차트가 없습니다. 차트·재무·뉴스는 네이버 증권에서 보실 수 있습니다.', '차트가 없는 이유')}</p>
      ${nvLink(uniUrl(x), '네이버 증권에서 보기', 'btn pri nvb')}`;
    showSheet(trigger);
  }

  /* ── 상태 ── */
  let SNAP = null; let BY = {};
  const st = {
    view: 'market', group: store.get('group', 'kr_index'), q: '',
    sort: store.get('sort', { k: null, dir: -1 }),
    cols: store.get('cols', COLS.filter((c) => c.on).map((c) => c.k)),
    watch: store.get('watch', ['^KS11', '^KQ11', '^GSPC', '^IXIC', 'GC=F', 'SI=F', 'KRW=X', 'GOLD_KRW_DON']),
  };

  /* ── 스파크라인 ── */
  function drawSpark(cv, arr) {
    if (!cv || !arr || arr.length < 2) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth || 96; const h = cv.clientHeight || 28;
    cv.width = w * dpr; cv.height = h * dpr;
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const mn = Math.min(...arr); const mx = Math.max(...arr); const rg = mx - mn || 1;
    const up = arr[arr.length - 1] >= arr[0];
    g.strokeStyle = up ? '#f04452' : '#3182f6'; g.lineWidth = 1.6; g.lineJoin = 'round';
    g.beginPath();
    arr.forEach((v, i) => { const x = (i / (arr.length - 1)) * (w - 2) + 1; const y = h - 2 - ((v - mn) / rg) * (h - 4); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke();
  }
  // 화면 배치가 끝난 뒤 실제 폭으로 그린다(먼저 그리면 늘어나 흐릿해진다)
  const paintSparks = (root) => requestAnimationFrame(() => $$('canvas[data-spark]', root).forEach((cv) => { if (cv.clientWidth) drawSpark(cv, BY[cv.dataset.spark]?.spark); }));

  /* ── 요약 카드 ── */
  const PULSE = ['^KS11', '^KQ11', '^GSPC', '^IXIC', '^SOX', 'GC=F', 'SI=F', 'GOLD_KRW_DON', 'KRW=X', '^TNX', 'CL=F', 'BTC-USD'];
  function renderPulse() {
    $('#pulse').innerHTML = PULSE.map((s) => BY[s]).filter(Boolean).map((it) => `<button type="button" class="pc" data-sym="${esc(it.y)}">
      <span class="n">${esc(marketName(it))}</span><span class="v num">${fmtPrice(it.last, it)}</span>
      <span class="c num ${sgn(it.chg1d)}">${fmtPct(it.chg1d)} <span class="muted" style="font-weight:600">· 올해 ${fmtPct(it.chgytd)}</span></span>
      <span class="quote-status"><span>${esc(ldsOnly(it.asof))}</span><span>${quoteLabel(it)}</span></span><canvas data-spark="${esc(it.y)}"></canvas></button>`).join('');
    paintSparks($('#pulse'));
    const ups = SNAP.items.filter((x) => x.chg1d > 0).length; const downs = SNAP.items.filter((x) => x.chg1d < 0).length;
    $('#pulse-meta').textContent = `전체 ${SNAP.items.length}종 · 오른 것 ${ups} · 내린 것 ${downs}`;
  }

  /* ── 시세 표 ── */
  function sortRows(rows) {
    const { k, dir } = st.sort;
    if (!k) return rows;
    return rows.slice().sort((a, b) => { const x = a[k]; const y = b[k]; if (x == null) return 1; if (y == null) return -1; return (x > y ? 1 : x < y ? -1 : 0) * dir; });
  }
  function tableHTML(rows, { id = 'main' } = {}) {
    if (!rows.length) return '<div class="empty">조건에 맞는 항목이 없습니다.</div>';
    const cols = st.cols.map((k) => COLMAP[k]).filter(Boolean);
    const head = `<tr><th></th><th data-sort="name">이름</th>${cols.map((c) => `<th data-sort="${c.k}" class="${st.sort.k === c.k ? 'sorted' : ''}">${esc(c.l)}${st.sort.k === c.k ? (st.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr>`;
    const body = rows.map((it) => `<tr data-sym="${esc(it.y)}"><td class="star"><button class="starb ${st.watch.includes(it.y) ? 'on' : ''}" data-star="${esc(it.y)}" aria-label="관심 목록">${icon(STAR)}</button></td>
      <td><button type="button" class="nm" data-sym="${esc(it.y)}">${esc(marketName(it))}</button><span class="sym">${esc(it.code || it.y)}${it.cap_100m ? ` · 시총 ${(it.cap_100m / 10000).toFixed(1)}조` : ''} ${nvLink(naverUrl(it))}</span></td>
      ${cols.map((c) => `<td class="${c.t === 'spark' ? 'spark-td' : ''}">${cell(c, it)}</td>`).join('')}</tr>`).join('');
    // 좁은 화면: 칸을 줄여 세로로 쌓는 카드
    const facts = cols.filter((c) => !['last', 'spark'].includes(c.k));
    const cards = rows.map((it) => `<div class="rowc" data-sym="${esc(it.y)}"><span class="nm"><button class="starb ${st.watch.includes(it.y) ? 'on' : ''}" data-star="${esc(it.y)}" aria-pressed="${st.watch.includes(it.y)}" aria-label="관심 목록">${icon(STAR)}</button> <button type="button" data-sym="${esc(it.y)}">${esc(marketName(it))}</button></span><span class="v num">${fmtPrice(it.last, it)}<span class="quote-status"><span>${esc(ldsOnly(it.asof))}</span><span>${quoteLabel(it)}</span></span></span>
      <div class="facts">${facts.map((c) => `<span><b>${esc(c.l)}</b>${cell(c, it)}</span>`).join('')}${naverUrl(it) ? `<span>${nvLink(naverUrl(it))}</span>` : ''}</div></div>`).join('');
    return `<table class="mk" data-tbl="${id}"><thead>${head}</thead><tbody>${body}</tbody></table><div class="cards">${cards}</div>`;
  }
  function renderGroups() {
    $('#groups').innerHTML = SNAP.groups.map((g) => `<button class="chip ${g.id === st.group ? 'on' : ''}" data-group="${g.id}">${esc(g.label)} <span class="muted" style="font-weight:600">${SNAP.items.filter((x) => x.group === g.id).length}</span></button>`).join('')
      + (UNI ? `<span class="chip-sep">전 종목 · 하루치 시세</span>${UGROUPS.map(([id, l, f]) => `<button class="chip ${id === st.group ? 'on' : ''}" data-group="${id}">${esc(l)} <span class="muted" style="font-weight:600">${UNI.items.filter(f).length.toLocaleString('ko-KR')}</span></button>`).join('')}` : '');
  }
  function renderTable() {
    const q = st.q.trim().toLowerCase();
    if (!q && st.group.startsWith('u_')) {
      if (!UNI) { $('#tbl').innerHTML = skelHtml(4); return; }
      const f = (UGROUPS.find((g) => g[0] === st.group) || UGROUPS[0])[2];
      const all = sortUni((UNI?.items || []).filter(f));
      $('#tbl').innerHTML = `<div class="hint" style="padding:10px 14px">${all.length.toLocaleString('ko-KR')}종목 중 ${Math.min(ust.more, all.length).toLocaleString('ko-KR')}개</div>${uniTable(all.slice(0, ust.more), { more: all.length > ust.more })}`;
      return;
    }
    let rows = q ? SNAP.items.filter((x) => `${x.name} ${x.y} ${x.code || ''}`.toLowerCase().includes(q)) : SNAP.items.filter((x) => x.group === st.group);
    rows = st.sort.k === 'name' ? rows.slice().sort((a, b) => a.name.localeCompare(b.name, 'ko') * st.sort.dir) : sortRows(rows);
    let extra = '';
    if (q && UNI) {
      const shown = new Set(rows.map((it) => it.y));
      const um = uniMatch(q).filter((x) => !shown.has(snapOf(x)?.y));
      extra = um.length ? `<div class="sub-h">전 종목에서 찾은 결과 <span class="muted">${um.length.toLocaleString('ko-KR')}개${um.length > 100 ? ' 중 100개' : ''}</span></div>${uniTable(um.slice(0, 100))}` : '';
    }
    $('#tbl').innerHTML = (rows.length || !extra ? tableHTML(rows) : '') + extra;
    paintSparks($('#tbl'));
  }
  function renderColPick() {
    $('#colpick').innerHTML = COLS.map((c) => `<button class="chip sm ${st.cols.includes(c.k) ? 'on' : ''}" data-col="${c.k}">${esc(c.l)}</button>`).join('');
  }

  /* ── 관심 목록 ── */
  function renderWatch() {
    const rows = st.watch.map((s) => BY[s]).filter(Boolean);
    const urows = st.watch.filter((s) => s.startsWith('u:')).map((s) => UBY[s.slice(2)]).filter(Boolean);
    $('#watch').innerHTML = rows.length || urows.length ? `${rows.length ? tableHTML(rows, { id: 'watch' }) : ''}${urows.length ? `${rows.length ? '<div class="sub-h">전 종목에서 담은 종목</div>' : ''}${uniTable(urows)}` : ''}` : '<div class="empty">아직 관심 종목이 없습니다. 시세 표에서 별을 눌러 주세요.</div>';
    paintSparks($('#watch'));
  }

  /* ── 조건 검색 ── */
  const METRICS = COLS.filter((c) => !['spark'].includes(c.k));
  const PRESETS = [
    { name: '52주 고점에서 20% 넘게 빠짐', g: 'all', c: [['offhi52', '<=', -20]] },
    { name: '과매도 (RSI 30 이하)', g: 'all', c: [['rsi14', '<=', 30]] },
    { name: '과열 (RSI 70 이상)', g: 'all', c: [['rsi14', '>=', 70]] },
    { name: '상승 추세 (200일선 위 · RSI 50~70)', g: 'all', c: [['dma200', '>=', 0], ['rsi14', '>=', 50], ['rsi14', '<=', 70]] },
    { name: '오늘 거래량 2배 이상', g: 'all', c: [['vratio', '>=', 2]] },
    { name: '한 달 +10% 이상', g: 'all', c: [['chg1m', '>=', 10]] },
    { name: '올해 하락했지만 1개월 반등', g: 'all', c: [['chgytd', '<=', 0], ['chg1m', '>=', 5]] },
    { name: '국내 종목 낙폭 과대 (고점 -30%·200일선 아래)', g: 'kr_stock', c: [['offhi52', '<=', -30], ['dma200', '<=', 0]] },
  ];
  let scr = store.get('scr_last', { g: 'all', c: [['offhi52', '<=', -20]] });
  function renderScreener() {
    const count = (predicate) => SNAP.items.filter(predicate).length.toLocaleString('ko-KR');
    const watched = watchSymbols();
    $('#scr-group').innerHTML = `<option value="all">일봉 전체 (${SNAP.items.length.toLocaleString('ko-KR')}개)</option><option value="watch">내 관심 종목의 일봉 (${watched.size}개)</option>${SNAP.groups.map((g) => `<option value="${g.id}">${esc(g.label)} (${count((x) => x.group === g.id)}개)</option>`).join('')}`;
    $('#scr-group').value = scr.g;
    $('#conds').innerHTML = scr.c.map(([k, op, v], i) => `<div class="cond" data-i="${i}">
      <select data-f="k">${METRICS.map((m) => `<option value="${m.k}" ${m.k === k ? 'selected' : ''}>${esc(m.l)}</option>`).join('')}</select>
      <select data-f="op"><option value=">=" ${op === '>=' ? 'selected' : ''}>이상</option><option value="<=" ${op === '<=' ? 'selected' : ''}>이하</option></select>
      <input data-f="v" type="number" step="any" value="${esc(v)}" aria-label="값">
      <button class="btn" data-del="${i}" aria-label="조건 빼기">${icon(X)}</button></div>`).join('') || '<div class="hint">조건이 없으면 범위 전체를 보여 줍니다.</div>';
    $('#presets').innerHTML = `<span class="hint" style="align-self:center">바로 쓰기</span>${PRESETS.map((p, i) => `<button class="chip sm" data-preset="${i}">${esc(p.name)}</button>`).join('')}`;
    const saved = store.get('screens', []);
    $('#saved').innerHTML = saved.length ? `<span class="hint" style="align-self:center">내가 저장한 검색</span>${saved.map((p, i) => `<span class="chip sm"><button data-load="${i}">${esc(p.name)}</button><button data-unsave="${i}" aria-label="저장 지우기">${icon(X, 'icon')}</button></span>`).join('')}` : '';
    runScreener();
  }
  function watchSymbols() {
    return new Set(st.watch.map((key) => key.startsWith('u:') ? snapOf(UBY[key.slice(2)] || [])?.y : key).filter((sym) => BY[sym]));
  }
  function runScreener() {
    store.set('scr_last', scr);
    const watched = watchSymbols();
    const rows = SNAP.items.filter((x) => (scr.g === 'all' || (scr.g === 'watch' ? watched.has(x.y) : x.group === scr.g)) && scr.c.every(([k, op, v]) => {
      const a = x[k]; const b = String(v).trim() === '' ? NaN : Number(v);
      if (a == null || !isFinite(b)) return false;
      return op === '>=' ? a >= b : a <= b;
    }));
    $('#scr-res').innerHTML = `<div class="hint" style="padding:10px 14px">${rows.length}개 찾음</div>${tableHTML(sortRows(rows), { id: 'scr' })}`;
    paintSparks($('#scr-res'));
  }

  /* ── 기록(일봉) 불러오기 ── */
  const HCACHE = {};
  async function hist(sym) {
    if (HCACHE[sym]) return HCACHE[sym];
    const r = await fetch(`data/market/hist/${safe(sym)}.json`);
    if (!r.ok) throw new Error('기록을 불러오지 못했습니다.');
    const d = (await r.json()).d || [];
    HCACHE[sym] = d;
    return d;
  }
  const RANGES = [['1m', '1개월', 31], ['3m', '3개월', 92], ['6m', '6개월', 183], ['1y', '1년', 366], ['3y', '3년', 1096], ['5y', '5년', 1827], ['10y', '10년', 3653], ['all', '전체', 99999]];
  function cut(rows, days) {
    if (!rows.length) return rows;
    const end = new Date(rows[rows.length - 1][0]); const from = new Date(end - days * 864e5).toISOString().slice(0, 10);
    return rows.filter((r) => r[0] >= from);
  }
  function thin(rows, max = 700) {
    if (rows.length <= max) return rows;
    const step = rows.length / max; const out = [];
    for (let i = 0; i < max; i += 1) out.push(rows[Math.floor(i * step)]);
    out.push(rows[rows.length - 1]);
    return out;
  }
  /* 결과 표(.results)는 좁은 화면에서 줄마다 카드로 쌓는다 — 칸마다 머리글 이름을 붙여 두면 CSS 가 세로로 펼친다 */
  function labelResultTables(root = document) {
    root.querySelectorAll('table.results:not([data-labeled])').forEach((t) => {
      const heads = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
      t.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => { td.dataset.label = heads[i] || ''; }));
      t.dataset.labeled = '1';
    });
  }
  new MutationObserver(() => labelResultTables()).observe(document.body, { childList: true, subtree: true });

  const charts = {};
  function lineChart(id, labels, datasets, { pct = false } = {}) {
    if (!window.Chart) return;
    charts[id]?.destroy();
    charts[id] = new Chart(document.getElementById(id), {
      type: 'line',
      data: { labels, datasets: datasets.map((d) => ({ pointRadius: 0, borderWidth: d.w || 2, tension: 0, spanGaps: true, ...d })) },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: datasets.length > 1, labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8 } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${pct ? c.parsed.y?.toFixed(1) : c.parsed.y?.toLocaleString('ko-KR', { maximumFractionDigits: 4 })}` } } },
        scales: { x: { ticks: { maxTicksLimit: innerWidth < 600 ? 4 : 8, maxRotation: 0, autoSkipPadding: 12,
          // 좁은 화면은 날짜를 '26.06' 처럼 줄여 이름표끼리 겹치지 않게 한다
          callback(v) { const l = String(this.getLabelForValue(v) ?? ''); return innerWidth < 600 && /^\d{4}-\d{2}/.test(l) ? `${l.slice(2, 4)}.${l.slice(5, 7)}` : l; } }, grid: { display: false } }, y: { position: 'right', grid: { color: 'rgba(0,0,0,.05)' } } },
      },
    });
  }
  const PAL = ['#3182f6', '#f04452', '#00a661', '#ff9500', '#8b5cf6', '#14b8a6'];
  const ma = (arr, n) => arr.map((_, i) => (i + 1 >= n ? arr.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n : null));

  /* ── 상세 시트 ── */
  let sheetSym = null; let sheetRange = store.get('sheet_range', '1y');
  async function openSheet(sym, trigger) {
    const it = BY[sym]; if (!it) return;
    sheetSym = sym;
    const F = (l, v) => `<div class="fact"><div class="l">${esc(l)}</div><div class="v num">${v}</div></div>`;
    $('#sheet').innerHTML = `<div class="sh-h"><div><div class="t">${esc(marketName(it))}</div><div class="s">${esc(it.code || it.y)} · ${esc(SNAP.groups.find((g) => g.id === it.group)?.label || '')} · ${esc(ldsOnly(it.asof))} 기준 · ${quoteLabel(it)}</div></div>
      ${nvLink(naverUrl(it), '네이버', 'btn nvb')}<button class="btn starb ${st.watch.includes(sym) ? 'on' : ''}" data-star="${esc(sym)}">${icon(STAR)}관심</button>
      <button class="btn x" data-close aria-label="닫기">${icon(X)}</button></div>
      <div class="sh-v"><span class="v">${fmtPrice(it.last, it)}</span><span class="muted">${esc(it.unit || '')}</span><span class="c ${sgn(it.chg1d)}">${fmtPct(it.chg1d)}</span></div>
      ${quoteNotes(it)}
      <div class="chips">${RANGES.map(([k, l]) => `<button class="chip sm ${k === sheetRange ? 'on' : ''}" data-srange="${k}">${l}</button>`).join('')}</div>
      <div class="ind-bar"><span class="hint" id="ind-sum"></span><button class="btn sm" data-indset>${icon('<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>')}지표 설정</button></div>
      <div class="ind-panel" id="ind-panel" hidden></div>
      <div class="chart-box"><canvas id="sh-chart"></canvas></div>
      <div id="sh-panes"></div>
      <div class="facts-g">${[
        F('올해', pctCell(it.chgytd)), F('1년', pctCell(it.chg1y)), F('3년', pctCell(it.chg3y)), F('5년', pctCell(it.chg5y)),
        F('52주 최고', fmtPrice(it.hi52, it)), F('52주 최저', fmtPrice(it.lo52, it)), F('고점 대비', pctCell(it.offhi52)), F('1년 최대 낙폭', pctCell(it.mdd1y)),
        F('20일선 대비', pctCell(it.dma20)), F('60일선 대비', pctCell(it.dma60)), F('200일선 대비', pctCell(it.dma200)), F('RSI(14)', it.rsi14 ?? '—'),
        F('변동성(연)', it.vol20 == null ? '—' : `${it.vol20}%`), F('연속', cell(COLMAP.streak, it)), F('기록 시작', esc(it.since)), F('일봉 수', it.n.toLocaleString('ko-KR')),
      ].join('')}</div>`;
    showSheet(trigger);
    drawSheet();
  }
  /* ── 보조지표 (설정은 이 브라우저에 저장 · 지표 설정에서 추가·삭제) ── */
  const IND_DEFAULT = { ma: [{ n: 20, on: true }, { n: 40, on: true }, { n: 60, on: true }, { n: 120, on: false }, { n: 200, on: true }], ema: [{ n: 12, on: false }, { n: 26, on: false }],
    bb: { on: false, n: 20, k: 2 }, vol: false, rsi: { on: false, n: 14 }, macd: { on: false, f: 12, s: 26, g: 9 } };
  let IND = { ...IND_DEFAULT, ...store.get('ind', {}) };
  const saveInd = () => store.set('ind', IND);
  const MA_COLORS = ['#ff9500', '#a855f7', '#00a661', '#14b8a6', '#8b95a1', '#ec4899', '#0ea5e9', '#84cc16'];
  const sma = ma;
  const ema = (arr, n) => { const k = 2 / (n + 1); let e = null; return arr.map((v, i) => { if (v == null) return e; e = e == null ? v : v * k + e * (1 - k); return i + 1 >= n ? e : null; }); };
  function bands(arr, n, k) {
    const m = sma(arr, n);
    return arr.map((_, i) => { if (m[i] == null) return [null, null]; const seg = arr.slice(i + 1 - n, i + 1); const sd = Math.sqrt(seg.reduce((a, v) => a + (v - m[i]) ** 2, 0) / n); return [m[i] + k * sd, m[i] - k * sd]; });
  }
  function rsiSeries(arr, n) {
    const out = Array(arr.length).fill(null); let ag = 0; let al = 0;
    for (let i = 1; i < arr.length; i += 1) {
      const d = arr[i] - arr[i - 1]; const g = Math.max(d, 0); const l = Math.max(-d, 0);
      if (i <= n) { ag += g / n; al += l / n; if (i === n) out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al); continue; }
      ag = (ag * (n - 1) + g) / n; al = (al * (n - 1) + l) / n; out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    }
    return out;
  }
  function indSummary() {
    const xs = [...IND.ma.filter((m) => m.on).map((m) => `${m.n}일선`), ...IND.ema.filter((m) => m.on).map((m) => `EMA${m.n}`)];
    if (IND.bb.on) xs.push(`볼린저(${IND.bb.n},${IND.bb.k})`);
    if (IND.vol) xs.push('거래량'); if (IND.rsi.on) xs.push(`RSI(${IND.rsi.n})`); if (IND.macd.on) xs.push(`MACD(${IND.macd.f},${IND.macd.s},${IND.macd.g})`);
    return xs.length ? `지표: ${xs.join(' · ')}` : '지표 없음';
  }
  function renderIndPanel(el) {
    const line = (arr, kind) => arr.map((m, i) => `<span class="chip sm ${m.on ? 'on' : ''}"><button data-indtog="${kind}:${i}">${kind === 'ema' ? 'EMA ' : ''}${m.n}일</button><button data-inddel="${kind}:${i}" aria-label="지우기">${icon(X)}</button></span>`).join('');
    el.innerHTML = `<div class="ind-row"><b>이동평균선</b>${line(IND.ma, 'ma')}<span class="ind-add"><input type="number" min="2" max="400" placeholder="n" data-indn="ma" aria-label="추가할 이동평균 일수"><button class="btn sm" data-indadd="ma">추가</button></span></div>
      <div class="ind-row"><b>지수이동평균</b>${line(IND.ema, 'ema')}<span class="ind-add"><input type="number" min="2" max="400" placeholder="n" data-indn="ema" aria-label="추가할 지수이동평균 일수"><button class="btn sm" data-indadd="ema">추가</button></span></div>
      <div class="ind-row"><b>볼린저 밴드</b><button class="chip sm ${IND.bb.on ? 'on' : ''}" data-indflag="bb">켜기</button><label class="ind-num">기간<input type="number" min="5" max="100" value="${IND.bb.n}" data-indset-v="bb.n"></label><label class="ind-num">배수<input type="number" min="1" max="4" step="0.5" value="${IND.bb.k}" data-indset-v="bb.k"></label></div>
      <div class="ind-row"><b>아래 보조 차트</b><button class="chip sm ${IND.vol ? 'on' : ''}" data-indflag="vol">거래량</button>
        <button class="chip sm ${IND.rsi.on ? 'on' : ''}" data-indflag="rsi">RSI</button><label class="ind-num">기간<input type="number" min="2" max="50" value="${IND.rsi.n}" data-indset-v="rsi.n"></label>
        <button class="chip sm ${IND.macd.on ? 'on' : ''}" data-indflag="macd">MACD</button><label class="ind-num">단기<input type="number" min="2" max="50" value="${IND.macd.f}" data-indset-v="macd.f"></label><label class="ind-num">장기<input type="number" min="3" max="100" value="${IND.macd.s}" data-indset-v="macd.s"></label><label class="ind-num">신호<input type="number" min="2" max="50" value="${IND.macd.g}" data-indset-v="macd.g"></label></div>
      <div class="ind-row"><button class="btn sm" data-indreset>기본값으로</button><span class="hint">설정은 모든 종목 차트에 함께 적용되고 이 브라우저에 저장됩니다.</span></div>`;
  }
  function paneChart(id, labels, datasets, { min, max, bars = false, lines = [] } = {}) {
    if (!window.Chart) return;
    charts[id]?.destroy();
    charts[id] = new Chart(document.getElementById(id), {
      data: { labels, datasets: [...datasets.map((d) => ({ type: d.type || (bars ? 'bar' : 'line'), pointRadius: 0, borderWidth: 1.4, spanGaps: true, ...d })),
        ...lines.map((v) => ({ type: 'line', data: labels.map(() => v), borderColor: '#c4c9d0', borderDash: [4, 4], borderWidth: 1, pointRadius: 0, label: '' }))] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false }, tooltip: { filter: (c) => c.dataset.label !== '' } },
        scales: { x: { display: false }, y: { position: 'right', min, max, grid: { color: 'rgba(0,0,0,.05)' }, ticks: { maxTicksLimit: 4 } } } },
    });
  }
  function openSettings(trigger) {
    sheetSym = null;
    $('#sheet').innerHTML = `<div class="sh-h"><div><div class="t">설정</div><div class="s">차트 보조지표 — 모든 종목 상세 차트에 함께 적용됩니다</div></div><button class="btn x" data-close aria-label="닫기">${icon(X)}</button></div>
      <div class="ind-panel" id="ind-panel"></div>
      <div class="ind-row" style="margin-top:14px"><b>내 화면 자료</b><button class="btn sm" data-resetmine>관심 목록·저장한 검색 비우기</button><span class="hint">이 브라우저에만 저장돼 있습니다.</span></div>`;
    renderIndPanel($('#ind-panel'));
    showSheet(trigger);
  }
  async function drawSheet() {
    const symbol = sheetSym;
    if (!symbol) return;
    $('#ind-sum') && ($('#ind-sum').textContent = indSummary());
    try {
      const all = await hist(symbol);
      if (sheetSym !== symbol || !$('#sh-chart')) return;
      const days = RANGES.find((r) => r[0] === sheetRange)[2];
      const closes = all.map((r) => r[1]);
      const series = [];  // [label, values[], color, width, dash]
      IND.ma.filter((m) => m.on).forEach((m, i) => series.push([`${m.n}일선`, sma(closes, m.n), MA_COLORS[i % MA_COLORS.length], 1]));
      IND.ema.filter((m) => m.on).forEach((m, i) => series.push([`EMA${m.n}`, ema(closes, m.n), MA_COLORS[(i + 4) % MA_COLORS.length], 1, [5, 3]]));
      if (IND.bb.on) { const b = bands(closes, IND.bb.n, IND.bb.k); series.push([`볼린저 위`, b.map((x) => x[0]), '#94a3b8', 1, [2, 3]], [`볼린저 아래`, b.map((x) => x[1]), '#94a3b8', 1, [2, 3]]); }
      const idx = []; const from = cut(all.map((r, i) => [r[0], i]), days);
      const keep = thin(from).map((r) => r[1]);
      keep.forEach((i) => idx.push(i));
      const lab = idx.map((i) => all[i][0]);
      const up = idx.length > 1 && closes[idx[idx.length - 1]] >= closes[idx[0]];
      lineChart('sh-chart', lab, [
        { label: marketName(BY[symbol]), data: idx.map((i) => closes[i]), borderColor: up ? '#f04452' : '#3182f6', w: 2 },
        ...series.map(([l, v, c, w, dash]) => ({ label: l, data: idx.map((i) => v[i]), borderColor: c, w, borderDash: dash })),
      ]);
      // 아래 보조 차트
      const panes = [];
      if (IND.vol) panes.push('vol'); if (IND.rsi.on) panes.push('rsi'); if (IND.macd.on) panes.push('macd');
      Object.keys(charts).filter((k) => k.startsWith('pane-')).forEach((k) => { charts[k].destroy(); delete charts[k]; });
      $('#sh-panes').innerHTML = panes.map((p) => `<div class="pane"><div class="pane-l">${p === 'vol' ? '거래량' : p === 'rsi' ? `RSI(${IND.rsi.n})` : `MACD(${IND.macd.f},${IND.macd.s},${IND.macd.g})`}</div><div class="pane-box"><canvas id="pane-${p}"></canvas></div></div>`).join('');
      if (IND.vol) {
        const v = idx.map((i) => all[i][2] || null);
        if (v.some(Boolean)) paneChart('pane-vol', lab, [{ label: '거래량', data: v, backgroundColor: idx.map((i, j) => (j && closes[i] < closes[idx[j - 1]] ? 'rgba(49,130,246,.55)' : 'rgba(240,68,82,.55)')) }], { bars: true, min: 0 });
        else $('#pane-vol').parentElement.innerHTML = '<div class="hint" style="padding:8px">이 항목은 거래량 자료가 없습니다.</div>';
      }
      if (IND.rsi.on) { const r = rsiSeries(closes, IND.rsi.n); paneChart('pane-rsi', lab, [{ label: 'RSI', data: idx.map((i) => (r[i] == null ? null : +r[i].toFixed(1))), borderColor: '#8b5cf6' }], { min: 0, max: 100, lines: [30, 70] }); }
      if (IND.macd.on) {
        const ef = ema(closes, IND.macd.f); const es = ema(closes, IND.macd.s);
        const m = closes.map((_, i) => (ef[i] != null && es[i] != null ? ef[i] - es[i] : null));
        const firstM = m.findIndex((x) => x != null); const sig = Array(m.length).fill(null);
        if (firstM >= 0) ema(m.slice(firstM), IND.macd.g).forEach((v, j) => { sig[firstM + j] = v; });
        paneChart('pane-macd', lab, [
          { label: '히스토그램', type: 'bar', data: idx.map((i) => (m[i] != null && sig[i] != null ? m[i] - sig[i] : null)), backgroundColor: idx.map((i) => ((m[i] ?? 0) - (sig[i] ?? 0) >= 0 ? 'rgba(240,68,82,.5)' : 'rgba(49,130,246,.5)')) },
          { label: 'MACD', data: idx.map((i) => m[i]), borderColor: '#3182f6' }, { label: '신호', data: idx.map((i) => sig[i]), borderColor: '#ff9500' },
        ], { lines: [0] });
      }
    } catch (e) {
      if (sheetSym === symbol && $('#sh-chart')) $('#sh-chart').parentElement.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
    }
  }
  function closeSheet() {
    if (!$('#sheet').classList.contains('on')) return;
    $('#dim').classList.remove('on');
    $('#sheet').classList.remove('on');
    $('.top').inert = $('main').inert = false;
    sheetSym = null;
    Object.keys(charts).filter((k) => k === 'sh-chart' || k.startsWith('pane-')).forEach(clearChart);
    const trigger = sheetTrigger;
    sheetTrigger = null;
    function restoreFocus() {
      if ($('#sheet').classList.contains('on')) return;
      const symbol = trigger?.dataset.sym;
      const key = trigger?.dataset.uk;
      const replacement = symbol ? `button[data-sym="${CSS.escape(symbol)}"]`
        : key ? `button[data-uk="${CSS.escape(key)}"]` : '';
      const candidate = trigger?.isConnected && trigger.offsetWidth ? trigger
        : replacement ? $$(replacement).find((el) => el.offsetWidth) : null;
      (candidate || $('#btn-settings')).focus({ preventScroll: true });
    }
    restoreFocus();
    if (document.activeElement === document.body) requestAnimationFrame(restoreFocus);
  }

  /* ── 비교 ── */
  let cmp = store.get('cmp', ['^KS11', '^GSPC', 'GC=F', 'BTC-USD']);
  let cmpRange = store.get('cmp_range', '1y');
  const CMP_PRESETS = [
    { name: '한·미 증시', s: ['^KS11', '^KQ11', '^GSPC', '^IXIC'] },
    { name: '금·은·구리·원유', s: ['GC=F', 'SI=F', 'HG=F', 'CL=F'] },
    { name: '반도체', s: ['^SOX', '005930.KS', '000660.KS', 'NVDA', 'TSM'] },
    { name: '안전자산 vs 위험자산', s: ['GC=F', 'TLT', '^GSPC', 'BTC-USD'] },
    { name: '빅테크', s: ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'META'] },
  ];
  const symOf = (txt) => { const m = String(txt).match(/\(([^)]+)\)\s*$/); if (m && BY[m[1]]) return m[1]; const t = String(txt).trim(); return BY[t] ? t : SNAP.items.find((x) => x.name === t)?.y; };
  const analysis = window.AssetAnalysis;
  const options = { currency: 'krw', returns: 'price', through: '' };
  const FX = { USD: 'KRW=X', JPY: 'JPYKRW=X', EUR: 'EURKRW=X', CNY: 'CNYKRW=X' };
  let comparisonResult = null;
  let compareRequest = 0;

  function currencyOf(it) {
    if (['rate', 'ratio'].includes(it.group) || ['^VIX', 'DX-Y.NYB'].includes(it.y)) return null;
    if (it.unit === '원' || ['kr_index', 'kr_stock'].includes(it.group)) return 'KRW';
    return it.currency || ({ '^N225': 'JPY', '000001.SS': 'CNY', '^HSI': 'HKD', '^TWII': 'TWD', '^GDAXI': 'EUR', '^STOXX50E': 'EUR' }[it.y])
      || (['us_index', 'us_stock', 'commodity', 'crypto', 'etf'].includes(it.group) ? 'USD' : null);
  }

  async function comparisonSeries(symbol, currency, returns) {
    const it = BY[symbol];
    if (!it) throw new Error(`${symbol} 일봉을 찾을 수 없습니다.`);
    const name = marketName(it);
    if (returns === 'adjusted' && !['kr_stock', 'us_stock', 'etf'].includes(it.group)) {
      throw new Error(`${name}의 배당·분배금 포함 수익률을 지원하지 않습니다.`);
    }
    const local = currencyOf(it);
    const fx = currency === 'krw' && local !== 'KRW' ? FX[local] : null;
    if (currency === 'krw' && local !== 'KRW' && !fx) throw new Error(`${name}의 원화 환산에 필요한 통화를 지원하지 않습니다.`);
    const [history, rates] = await Promise.all([hist(symbol), fx ? hist(fx) : []]);
    const rateByDay = new Map(rates.filter((r) => !['intraday', 'unconfirmed'].includes(r[4])));
    const values = history.filter((r) => {
      if (['intraday', 'unconfirmed'].includes(r[4])) return false;
      return r.length > 4 || r[0] !== it.asof || !isIntradayQuote(it);
    }).map((r) => {
      const value = r[returns === 'adjusted' ? 3 : 1];
      return [r[0], value == null ? null : value * (fx ? rateByDay.get(r[0]) : 1)];
    });
    if (!values.some(([, value]) => Number.isFinite(value) && value > 0)) {
      throw new Error(`${name}의 ${returns === 'adjusted' ? '조정종가' : '일봉 또는 환율'}가 아직 없습니다.`);
    }
    return values;
  }

  function restoreComparison() {
    const p = new URLSearchParams(location.search);
    if (!p.has('assets')) return;
    const requested = [...new Set(p.get('assets').split(','))].slice(0, 6);
    if (requested.length && requested.every((s) => BY[s])) cmp = requested;
    if (RANGES.some(([key]) => key === p.get('period'))) cmpRange = p.get('period');
    if (['krw', 'local'].includes(p.get('currency'))) options.currency = p.get('currency');
    if (['price', 'adjusted'].includes(p.get('returns'))) options.returns = p.get('returns');
    if (/^\d{4}-\d{2}-\d{2}$/.test(p.get('through') || '') && Number.isFinite(Date.parse(p.get('through')))) {
      options.through = p.get('through');
    }
  }

  function changeComparison() {
    options.through = '';
    const url = new URL(location.href);
    ['assets', 'period', 'currency', 'returns', 'through'].forEach((k) => url.searchParams.delete(k));
    if (url.href !== location.href) window.history.replaceState(null, '', url);
    renderCompare();
  }

  function clearChart(id) {
    charts[id]?.destroy();
    delete charts[id];
  }

  function showCorrelation(rows, symbols) {
    const matrix = analysis.correlation(rows.slice(-91));
    const start = rows.slice(-91)[0]?.[0];
    const end = rows.at(-1)?.[0];
    $('#corr-meta').textContent = matrix.length ? `${rows.slice(-91).length - 1}개 구간 · ${start} ~ ${end}` : '';
    const nm = (s) => esc(marketName(BY[s]));
    $('#corr').innerHTML = matrix.length < 2 ? '<p class="empty">비교 자산 2개 이상과 공통 일봉 4개 이상이 필요합니다.</p>' :
      `<table><thead><tr><th scope="col">자산</th>${symbols.map((s) => `<th scope="col">${nm(s)}</th>`).join('')}</tr></thead>
      <tbody>${matrix.map((row, i) => `<tr><th scope="row">${nm(symbols[i])}</th>${row.map((v) => {
        const shade = v == null ? 'var(--subtle)' : `rgba(${v >= 0 ? '240,68,82' : '49,130,246'},${Math.abs(v) * 0.30})`;
        return `<td style="background:${shade}">${v == null ? '—' : v.toFixed(2)}</td>`;
      }).join('')}</tr>`).join('')}</tbody></table>`;
  }

  async function renderCompare() {
    const request = ++compareRequest;
    const symbols = cmp.slice();
    const settings = { ...options };
    store.set('cmp', cmp);
    store.set('cmp_range', cmpRange);
    store.set('cmp_options', { currency: options.currency, returns: options.returns });
    $('#cmp-currency').value = settings.currency;
    $('#cmp-return').value = settings.returns;
    $('#cmp-range').innerHTML = RANGES.map(([k, l]) => `<button class="chip sm ${k === cmpRange ? 'on' : ''}" data-crange="${k}">${l}</button>`).join('');
    $('#cmp-picked').innerHTML = symbols.map((s, i) => `<span class="chip" style="border-color:${PAL[i]};color:${PAL[i]}">${esc(marketName(BY[s]))}<button data-cdel="${esc(s)}" aria-label="${esc(marketName(BY[s]))} 빼기">${icon(X)}</button></span>`).join('');
    $('#cmp-presets').innerHTML = `<span class="hint" style="align-self:center">묶음</span>${CMP_PRESETS.map((p, i) => `<button class="chip sm" data-cpreset="${i}">${esc(p.name)}</button>`).join('')}`;
    $('#cmp-share').disabled = $('#cmp-csv').disabled = true;
    $('#cmp-share-url').hidden = true;
    $('#cmp-meta').textContent = '공통 거래일을 확인하고 있습니다.';
    clearChart('cmp-chart');
    showCorrelation([], []);
    comparisonResult = null;
    try {
      const days = RANGES.find((r) => r[0] === cmpRange)[2];
      const series = await Promise.all(symbols.map((s) => comparisonSeries(s, settings.currency, settings.returns)));
      if (request !== compareRequest) return;
      const aligned = analysis.align(series, { days, through: settings.through });
      if (aligned.length < 2) throw new Error('비교에 필요한 공통 거래일이 부족합니다.');
      const rows = analysis.normalize(aligned);
      comparisonResult = { symbols, settings, rows };
      const points = thin(rows);
      lineChart('cmp-chart', points.map((r) => r[0]), symbols.map((s, i) => ({
        label: marketName(BY[s]), data: points.map((r) => r[i + 1]), borderColor: PAL[i],
      })), { pct: true });
      const basis = settings.returns === 'adjusted' ? 'Yahoo 조정종가 기준 · 배당·분배금 재투자 및 분할 반영' : '공급원 일봉 가격 · 배당·분배금 별도 반영 없음';
      const currency = settings.currency === 'krw' ? '원화 환산 · 해당일 환율 적용' : '각 자산의 표시 통화';
      $('#cmp-meta').textContent = `${rows[0][0]} ~ ${rows.at(-1)[0]} · 공통 ${rows.length}일 · ${currency} · ${basis}`;
      showCorrelation(aligned, symbols);
      $('#cmp-share').disabled = $('#cmp-csv').disabled = false;
    } catch (error) {
      if (request === compareRequest) $('#cmp-meta').textContent = error.message;
    }
  }

  async function shareComparison() {
    if (!comparisonResult) return;
    const { symbols, settings, rows } = comparisonResult;
    const url = new URL(location.href);
    url.hash = 'compare';
    for (const [k, v] of Object.entries({ assets: symbols.join(','), period: cmpRange,
      currency: settings.currency, returns: settings.returns, through: rows.at(-1)[0] })) url.searchParams.set(k, v);
    try {
      btnLoading($('#cmp-share'), true);
      await navigator.clipboard.writeText(url.href);
      btnLoading($('#cmp-share'), false);
      btnDone($('#cmp-share'), { resetAfter: 1600 }); // §32-9 체크로 끝내기
    } catch {
      btnLoading($('#cmp-share'), false);
      const input = $('#cmp-share-url');
      input.hidden = false;
      input.value = url.href;
      input.select();
    }
  }

  function exportComparison() {
    if (!comparisonResult) return;
    const { symbols, rows, settings } = comparisonResult;
    const contents = [
      ['date', 'currency', 'return_basis', ...symbols].join(','),
      ...rows.map(([day, ...values]) => [day, settings.currency, settings.returns, ...values.map((v) => v.toFixed(6))].join(',')),
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff', contents], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `lets-asset-${rows[0][0]}-${rows.at(-1)[0]}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    btnDone($('#cmp-csv'), { resetAfter: 1600 }); // §32-9
  }

  const PORTFOLIOS = [
    { name: '60/40', symbols: ['SPY', 'IEF'], weights: [0.60, 0.40] },
    { name: '올웨더 예시', symbols: ['SPY', 'TLT', 'IEF', 'GLD', 'DBC'], weights: [0.30, 0.40, 0.15, 0.075, 0.075] },
  ];
  let portfolioIndex = 0;
  let portfolioRequest = 0;
  let retirementCloses = [];
  const decimalPct = (value) => fmtPct(value * 100);

  async function renderPortfolio() {
    const request = ++portfolioRequest;
    const model = PORTFOLIOS[portfolioIndex];
    $('#portfolio-options').innerHTML = PORTFOLIOS.map((p, i) => `<button class="chip ${i === portfolioIndex ? 'on' : ''}" data-portfolio="${i}" aria-pressed="${i === portfolioIndex}">${p.name}</button>`).join('');
    $('#portfolio-meta').textContent = '공통 조정종가를 불러오고 있습니다.';
    $('#portfolio-starts').replaceChildren();
    $('#retirement-run').disabled = true;
    $('#retirement-start').replaceChildren();
    $('#retirement-results').replaceChildren();
    $('#retirement-meta').textContent = '포트폴리오의 연간 수익률을 불러오고 있습니다.';
    retirementCloses = [];
    clearChart('portfolio-chart');
    clearChart('retirement-chart');
    try {
      const sources = await Promise.all(model.symbols.map((s) => comparisonSeries(s, 'krw', 'adjusted')));
      if (request !== portfolioRequest) return;
      const aligned = analysis.align(sources);
      if (aligned.length < 2) throw new Error('공통 조정종가를 확보한 뒤 백테스트를 제공할 수 있습니다.');
      const rows = analysis.portfolio(aligned, model.weights);
      const points = thin(rows);
      const stats = analysis.drawdown(rows);
      const allocation = model.symbols.map((s, i) => `${s} ${model.weights[i] * 100}%`).join(' · ');
      $('#portfolio-meta').textContent = `${allocation} · ${rows[0][0]} ~ ${rows.at(-1)[0]} · 원화 조정종가 · 연초 첫 공통 거래일에 리밸런싱 · 거래 비용·세금 제외`;
      lineChart('portfolio-chart', points.map((r) => r[0]), [{ label: model.name, data: points.map((r) => r[1]), borderColor: PAL[0] }]);
      const startingRows = aligned.filter((row, i) => !i || row[0].slice(0, 4) !== aligned[i - 1][0].slice(0, 4))
        .filter((row) => Date.parse(aligned.at(-1)[0]) - Date.parse(row[0]) >= 365 * 86400000);
      const results = startingRows.map((point) => {
        const path = analysis.portfolio(aligned.filter((r) => r[0] >= point[0]), model.weights);
        const result = analysis.drawdown(path);
        const years = (Date.parse(path.at(-1)[0]) - Date.parse(point[0])) / (365.25 * 86400000);
        const growth = path.at(-1)[1] / 100;
        return `<tr><th scope="row">${point[0]}</th><td>${decimalPct(growth - 1)}</td><td>${decimalPct(growth ** (1 / years) - 1)}</td><td>${decimalPct(result.max)}</td><td>${result.recovery}일${result.unrecovered ? ' · 진행 중인 낙폭 있음' : ''}</td></tr>`;
      }).join('');
      $('#portfolio-starts').innerHTML = `<p class="hint">전체 기간 최대 낙폭 ${decimalPct(stats.max)} · 완료된 최장 회복 ${stats.recovery}일${stats.unrecovered ? ' · 마지막 고점 미회복' : ''}</p>
        ${results ? `<table class="results"><thead><tr><th scope="col">시작일</th><th scope="col">누적 수익률</th><th scope="col">연환산 수익률</th><th scope="col">최대 낙폭</th><th scope="col">완료된 최장 회복</th></tr></thead><tbody>${results}</tbody></table>` : ''}`;
      const final = new Date(rows.at(-1)[0]);
      const lastFullYear = final.getUTCMonth() === 11 && final.getUTCDate() >= 28 && final.getUTCFullYear() < new Date().getUTCFullYear()
        ? final.getUTCFullYear() : final.getUTCFullYear() - 1;
      retirementCloses = analysis.yearlyCloses(rows).filter((r) => +r[0].slice(0, 4) <= lastFullYear);
      $('#retirement-start').innerHTML = retirementCloses.slice(1).map(([day], i) => `<option value="${i}">${day.slice(0, 4)}년</option>`).join('');
      $('#retirement-run').disabled = retirementCloses.length < 2;
      renderRetirement();
    } catch (error) {
      if (request !== portfolioRequest) return;
      $('#portfolio-meta').textContent = error.message;
      $('#retirement-meta').textContent = '은퇴 비교에는 완결된 과거 연간 수익률이 필요합니다.';
    }
  }

  function renderRetirement() {
    const form = $('#retirement');
    if (retirementCloses.length < 2) {
      $('#retirement-meta').textContent = '은퇴 비교에는 완결된 과거 연간 수익률이 필요합니다.';
      return;
    }
    if (!form.checkValidity()) return;
    const { capital, base, alternative, inflation, start, delay } = Object.fromEntries(new FormData(form));
    const closes = retirementCloses.slice(Number(start));
    const returns = closes.slice(1).map((row, i) => row[1] / closes[i][1] - 1);
    const scenarios = [base, alternative].map((withdrawal, i) => analysis.retirement(
      returns, Number(capital), Number(withdrawal), Number(inflation) / 100, i ? Number(delay) : 0,
    ));
    const years = closes.map((r) => r[0].slice(0, 4));
    const shortage = ({ failure }) => failure ? `${years[failure]}년 인출 부족` : '기간 중 인출 충족';
    const names = ['기준안', '변경안'];
    lineChart('retirement-chart', years.map((year, i) => i ? year : '시작'), scenarios.map((s, i) => ({
      label: names[i], data: s.rows.map((row) => Math.round(row.balance)), borderColor: PAL[i],
    })));
    $('#retirement-meta').textContent = `${years[1]}~${years.at(-1)}년 · 매년 초 인출 후 수익률 적용 · 세금·수수료 제외 · 기준안 ${shortage(scenarios[0])} · 변경안 ${Number(delay) >= returns.length ? '기간 중 인출 시작 전' : shortage(scenarios[1])}`;
    const amount = (value) => Math.round(value).toLocaleString('ko-KR');
    $('#retirement-results').innerHTML = `<table class="results"><thead><tr><th scope="col">연도</th><th scope="col">기준안 인출 (만원)</th><th scope="col">기준안 잔액</th><th scope="col">변경안 인출 (만원)</th><th scope="col">변경안 잔액</th></tr></thead>
      <tbody>${years.slice(1).map((year, i) => `<tr><th scope="row">${year}</th>${scenarios.map((s) => `<td>${amount(s.rows[i + 1].withdrawal)}</td><td>${amount(s.rows[i + 1].balance)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }

  /* ── 비율 ── */
  let ratio = store.get('ratio', { a: 'GC=F', b: 'SI=F', r: '5y' });
  const RATIO_PRESETS = [
    { name: '금/은 비율', a: 'GC=F', b: 'SI=F' }, { name: '구리/금 (경기)', a: 'HG=F', b: 'GC=F' },
    { name: 'S&P500/코스피', a: '^GSPC', b: '^KS11' }, { name: '나스닥/S&P500', a: '^IXIC', b: '^GSPC' },
    { name: '코스닥/코스피', a: '^KQ11', b: '^KS11' }, { name: '비트코인/금', a: 'BTC-USD', b: 'GC=F' },
    { name: '삼성전자/SK하이닉스', a: '005930.KS', b: '000660.KS' },
  ];
  async function renderRatio() {
    store.set('ratio', ratio);
    $('#ratio-a').value = BY[ratio.a] ? `${BY[ratio.a].name} (${ratio.a})` : '';
    $('#ratio-b').value = BY[ratio.b] ? `${BY[ratio.b].name} (${ratio.b})` : '';
    $('#ratio-range').innerHTML = RANGES.map(([k, l]) => `<button class="chip sm ${k === ratio.r ? 'on' : ''}" data-rrange="${k}">${l}</button>`).join('');
    $('#ratio-presets').innerHTML = `<span class="hint" style="align-self:center">바로 보기</span>${RATIO_PRESETS.map((p, i) => `<button class="chip sm" data-rpreset="${i}">${esc(p.name)}</button>`).join('')}`;
    if (!BY[ratio.a] || !BY[ratio.b]) return;
    const [A, B] = await Promise.all([hist(ratio.a), hist(ratio.b)]);
    const bm = Object.fromEntries(B.map((r) => [r[0], r[1]]));
    let lb = null;
    const days = [...new Set([...A.map((r) => r[0]), ...B.map((r) => r[0])])].sort();
    const am = Object.fromEntries(A.map((r) => [r[0], r[1]]));
    let la = null; const rows = [];
    for (const d of days) { if (am[d] != null) la = am[d]; if (bm[d] != null) lb = bm[d]; if (la != null && lb) rows.push([d, la / lb]); }
    const r = thin(cut(rows, RANGES.find((x) => x[0] === ratio.r)[2]));
    const vals = r.map((x) => x[1]); const avg = vals.reduce((s, v) => s + v, 0) / (vals.length || 1);
    lineChart('ratio-chart', r.map((x) => x[0]), [
      { label: `${marketName(BY[ratio.a])} ÷ ${marketName(BY[ratio.b])}`, data: vals, borderColor: '#3182f6' },
      { label: '기간 평균', data: vals.map(() => avg), borderColor: '#8b95a1', w: 1, borderDash: [4, 4] },
    ]);
  }

  /* ── 부동산 (국토교통부 아파트 매매 실거래가 · data/realestate) ── */
  let LAND = null;
  let landRequest;
  const LRECENT = {};
  const PYEONG = 3.305785;
  const eok = (man) => { if (man == null) return '—'; const e = Math.floor(man / 10000); const r = man % 10000; return e ? `${e}억${r ? ` ${r.toLocaleString('ko-KR')}만` : ''}` : `${man.toLocaleString('ko-KR')}만`; };
  const lst = {
    group: store.get('land_group', 'seoul'), sel: store.get('land_sel', ['11530', '11680', '41480']), metric: store.get('land_metric', 'ppy'),
    range: store.get('land_range', 36), region: store.get('land_region', '11530'), q: '', size: 'all', fav: store.get('land_fav', []), sort: { k: 'ppy3', dir: -1 },
  };
  const LMET = [['ppy', '평당 중위가'], ['p84', '84㎡ 중위가'], ['p59', '59㎡ 중위가'], ['n', '거래 수']];
  /* 지역 고르기 — 1단 시도(전국·서울·인천·경기…) → 오른쪽 2단 시군구(전체·강남구·서초구…). 모든 지역 필터가 같은 방식 */
  const RP = { tbl: { g: 'seoul', c: '' }, trd: { g: 'seoul', c: '11530' }, apt: { g: '', c: '' }, ...store.get('land_rp', {}) };
  const RP_OPT = { tbl: { nation: true }, trd: { nation: false }, apt: { nation: true } };
  const liveRegions = () => LAND.regions.filter((r) => r.months);
  function rpHTML(id) {
    const v = RP[id]; const nation = RP_OPT[id].nation;
    const groups = LAND.groups.filter((g) => liveRegions().some((r) => r.group === g.id));
    if (!groups.some((g) => g.id === v.g)) { v.g = nation ? '' : groups[0]?.id || ''; v.c = ''; }
    const regs = liveRegions().filter((r) => r.group === v.g);
    if (v.c && !regs.some((r) => r.code === v.c)) v.c = '';
    return `<select class="btn" data-rp="${id}" data-lv="g" aria-label="시도">${nation ? `<option value="" ${!v.g ? 'selected' : ''}>수집 지역 전체</option>` : ''}${groups.map((g) => `<option value="${g.id}" ${g.id === v.g ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}</select>${v.g ? `<select class="btn" data-rp="${id}" data-lv="c" aria-label="시군구"><option value="">전체</option>${regs.map((r) => `<option value="${r.code}" ${r.code === v.c ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>` : ''}`;
  }
  const rpCodes = (id) => { const v = RP[id]; return liveRegions().filter((r) => (!v.g || r.group === v.g) && (!v.c || r.code === v.c)).map((r) => r.code); };
  const regLabel = (code) => { const r = LAND?.regions.find((x) => x.code === code); return r ? `${r.group_label} ${r.name}` : code; };
  async function loadLand() {
    landRequest ??= readOptional('data/realestate/summary.json');
    LAND = await landRequest;
    return LAND;
  }
  async function renderLand() {
    const L = await loadLand();
    renderRent();
    if (!L?.regions?.some((r) => r.months)) {
      $('#land-meta').textContent = '매매 자료를 준비하고 있습니다.';
      return;
    }
    const RBY = Object.fromEntries(L.regions.map((r) => [r.code, r]));
    lst.sel = lst.sel.filter((c) => RBY[c]?.months);
    if (!lst.sel.length && store.get('land_sel', null) === null) lst.sel = liveRegions().slice(0, 3).map((r) => r.code);
    $('#land-meta').textContent = `수집 ${liveRegions().length}개 지역 · ${capturedAt(L.updated_at)} 집계`;
    $('#land-metric').innerHTML = LMET.map(([k, l]) => `<button class="chip sm ${k === lst.metric ? 'on' : ''}" data-lmetric="${k}">${l}</button>`).join('');
    $('#land-range').innerHTML = [[12, '1년'], [24, '2년'], [36, '3년']].map(([k, l]) => `<button class="chip sm ${k === lst.range ? 'on' : ''}" data-lrange="${k}">${l}</button>`).join('');
    $('#land-picked').innerHTML = lst.sel.map((c, i) => `<span class="chip" style="border-color:${PAL[i]};color:${PAL[i]}">${esc(regLabel(c))}<button data-lsel="${c}" aria-label="빼기">${icon(X)}</button></span>`).join('');
    const months = [...new Set(lst.sel.flatMap((c) => (L.series[c] || []).map((x) => x.ym)))].sort().slice(-lst.range);
    lineChart('land-chart', months.map((m) => `${m.slice(0, 4)}.${m.slice(4)}`), lst.sel.map((c, i) => {
      const m = Object.fromEntries((L.series[c] || []).map((x) => [x.ym, x[lst.metric]]));
      return { label: regLabel(c), data: months.map((ym) => m[ym] ?? null), borderColor: PAL[i], spanGaps: false };
    }));
    renderLandTbl();
    // 최근 거래 지역 고르기
    if (!store.get('land_rp', null) && lst.region) { const r0 = RBY[lst.region]; if (r0) RP.trd = { g: r0.group, c: r0.code }; }
    $('#rp-trd').innerHTML = rpHTML('trd');
    $('#rp-apt').innerHTML = rpHTML('apt');
    $('#land-size').innerHTML = [['all', '전체 면적'], ['59', '59㎡대'], ['84', '84㎡대'], ['big', '100㎡ 이상']].map(([k2, l]) => `<button class="chip sm ${k2 === lst.size ? 'on' : ''}" data-lsize="${k2}">${l}</button>`).join('');
    await defaultFav();
    renderTrades(); renderFav();
  }
  function renderLandTbl() {
    $('#rp-tbl').innerHTML = rpHTML('tbl');
    const set = new Set(rpCodes('tbl'));
    let rows = LAND.regions.filter((r) => r.months && set.has(r.code));
    const { k, dir } = lst.sort;
    rows = rows.slice().sort((a, b) => (a[k] == null ? 1 : b[k] == null ? -1 : (a[k] > b[k] ? 1 : -1) * dir));
    const th = (key, l) => `<th data-lsort="${key}" class="${k === key ? 'sorted' : ''}">${l}${k === key ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`;
    const coverage = (r) => {
      const range = r.from && r.to ? ` · ${r.from.slice(0, 4)}.${r.from.slice(4)}–${r.to.slice(0, 4)}.${r.to.slice(4)}` : '';
      return `${r.months}개월${range}${Number.isInteger(r.n3_months) ? ` · 최근 3개월 중 ${r.n3_months}개월` : ''}`;
    };
    $('#land-tbl').innerHTML = `<table class="mk"><thead><tr><th></th><th>지역</th>${th('ppy3', '평당 중위가')}${th('ppy3_yoy', '1년 전 대비')}${th('p84_3', '84㎡ 중위')}${th('p59_3', '59㎡ 중위')}${th('n3', '거래 수')}<th>마지막 거래</th></tr></thead><tbody>
      ${rows.map((r) => `<tr data-lsel="${r.code}"><td class="star">${lst.sel.includes(r.code) ? icon('<path d="M20 6 9 17l-5-5"/>', 'icon') : ''}</td><td><span class="nm">${esc(r.name)}</span><span class="sym">${esc(r.group_label)} · ${esc(coverage(r))}</span></td>
        <td class="num">${r.ppy3 ? `${Math.round(r.ppy3).toLocaleString('ko-KR')}만` : '—'}</td><td>${pctCell(r.ppy3_yoy)}</td><td class="num">${eok(r.p84_3)}</td><td class="num">${eok(r.p59_3)}</td><td class="num">${r.n3.toLocaleString('ko-KR')}건</td><td class="num">${esc(r.last_trade || '—')}</td></tr>`).join('')}</tbody></table>
      <div class="cards">${rows.map((r) => `<div class="rowc" data-lsel="${r.code}"><span class="nm">${esc(r.name)}</span><span class="v num">${r.ppy3 ? `평당 ${Math.round(r.ppy3).toLocaleString('ko-KR')}만` : '—'}</span>
        <div class="facts"><span><b>1년 전 대비</b>${pctCell(r.ppy3_yoy)}</span><span><b>84㎡</b>${eok(r.p84_3)}</span><span><b>59㎡</b>${eok(r.p59_3)}</span><span><b>거래</b>${r.n3}건</span><span>${esc(coverage(r))}</span></div></div>`).join('')}</div>`;
  }
  // 기본 관심 단지(2026-12-02 영우님): 이 브라우저에 관심 단지를 한 번도 저장하지 않았다면 우리 집 단지를 넣어 둔다
  const DEFAULT_FAV = [{ code: '11530', re: /천왕.*모아엘가|모아엘가.*트레뷰/ }];
  async function defaultFav() {
    if (store.get('land_fav', null) !== null) return;
    const add = [];
    for (const d of DEFAULT_FAV) {
      const hit = (await recent(d.code)).find((r) => d.re.test(r[1].replace(/\s+/g, '')));
      if (hit) add.push(favKey(d.code, hit[1]));
    }
    if (add.length) { lst.fav = [...new Set([...add, ...lst.fav])]; store.set('land_fav', lst.fav); }
  }
  async function recent(code) {
    if (LRECENT[code]) return LRECENT[code];
    LRECENT[code] = await fetch(`data/realestate/recent/${code}.json`).then((r) => (r.ok ? r.json() : [])).catch(() => []);
    return LRECENT[code];
  }
  const sizeOk = (a) => (lst.size === 'all' ? true : lst.size === '59' ? a >= 55 && a < 65 : lst.size === '84' ? a >= 80 && a < 90 : a >= 100);
  const favKey = (code, apt) => `${code}|${apt}`;
  // 행 [일, 단지, 법정동, 전용, 층, 거래가, 건축, 해제, 동, 직거래, (지역코드)]
  function tradeRows(rows, code, { star = true, region = false } = {}) {
    if (!rows.length) return '<div class="empty">조건에 맞는 거래가 없습니다.</div>';
    const cd = (r) => r[10] || code;
    const name = (r) => `${esc(r[1])}${r[8] ? ` <span class="muted">${esc(r[8])}동</span>` : ''}`;
    const where = (r) => `${region ? `${esc(regLabel(cd(r)))} ` : ''}${esc(r[2])}`;
    const tag = (r) => `${r[7] ? '<span class="pill down">해제</span> ' : ''}${r[9] ? '<span class="pill">직거래</span>' : ''}`;
    const st_ = (r) => (star ? `<button class="starb ${lst.fav.includes(favKey(cd(r), r[1])) ? 'on' : ''}" data-lfav="${esc(favKey(cd(r), r[1]))}" aria-label="관심 단지">${icon(STAR)}</button>` : '');
    return `<table class="mk"><thead><tr><th></th><th>단지</th><th>계약일</th><th>전용</th><th>층</th><th>거래가</th><th>평당</th><th>건축</th><th></th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr style="cursor:default"><td class="star">${st_(r)}</td><td><span class="nm">${name(r)}</span><span class="sym">${where(r)}</span></td><td class="num">${esc(r[0])}</td>
        <td class="num">${r[3]}㎡ <span class="muted">(${(r[3] / PYEONG).toFixed(0)}평)</span></td><td class="num">${r[4]}층</td><td class="num" style="font-weight:800">${eok(r[5])}</td>
        <td class="num">${Math.round(r[5] / (r[3] / PYEONG)).toLocaleString('ko-KR')}만</td><td class="num">${r[6] || '—'}</td><td>${tag(r)}</td><td>${nvLink(landUrl(r[1]))}</td></tr>`).join('')}</tbody></table>
      <div class="cards">${rows.map((r) => `<div class="rowc" style="cursor:default"><span class="nm">${st_(r)} ${name(r)}</span><span class="v num">${eok(r[5])}</span>
        <div class="facts"><span>${esc(r[0])}</span>${region ? `<span>${where(r)}</span>` : ''}<span>${r[3]}㎡ (${(r[3] / PYEONG).toFixed(0)}평)</span><span>${r[4]}층</span><span>평당 ${Math.round(r[5] / (r[3] / PYEONG)).toLocaleString('ko-KR')}만</span>${tag(r) ? `<span>${tag(r)}</span>` : ''}<span>${nvLink(landUrl(r[1]))}</span></div></div>`).join('')}</div>`;
  }
  async function renderTrades() {
    const codes = rpCodes('trd');
    const lists = await Promise.all(codes.map(async (c) => (await recent(c)).map((r) => (r.length > 10 ? r : [...r, c]))));
    const all = lists.flat().filter((r) => sizeOk(r[3]) && (!lst.q || `${r[1]} ${r[2]}`.replace(/\s+/g, '').includes(lst.q.replace(/\s+/g, ''))));
    if (codes.length > 1) all.sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
    const rows = all.slice(0, lst.more || 50);
    $('#land-trades').innerHTML = `<div class="hint" style="padding:10px 14px">${codes.length > 1 ? `${codes.length}개 시군구 · ` : ''}${all.length.toLocaleString('ko-KR')}건 중 ${rows.length}건</div>${tradeRows(rows, codes[0], { region: codes.length > 1 })}${all.length > rows.length ? `<div style="padding:10px 14px"><button class="btn sm" data-lmore>50건 더 보기</button></div>` : ''}`;
  }
  /* 관심 단지: 단지별 전체 기간 실거래 점 + 면적별 월 중위가 선 (data/realestate/apt/<코드>.json) */
  const LAPT = {}; let AIDX = null;
  async function aptData(code) {
    if (LAPT[code]) return LAPT[code];
    LAPT[code] = await fetch(`data/realestate/apt/${code}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    return LAPT[code];
  }
  async function aptIndex() {
    if (AIDX) return AIDX;
    AIDX = await fetch('data/realestate/apt_index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
    return AIDX;
  }
  // 띄어쓰기·대소문자 무시하고 찾는다 (예: '나노시티역 롯데캐슬' = '나노시티역롯데캐슬')
  const norm = (t) => String(t).replace(/\s+/g, '').toLowerCase();
  function aptHits(q) {
    const n = norm(q); if (!n) return [];
    const set = RP.apt.g ? new Set(rpCodes('apt')) : null;
    return (AIDX || []).filter((a) => (!set || set.has(a[0])) && norm(a[1]).includes(n))
      .sort((a, b) => (norm(b[1]).startsWith(n) - norm(a[1]).startsWith(n)) || b[3] - a[3]).slice(0, 30);
  }
  async function aptSuggest() {
    await aptIndex();
    const box = $('#apt-sug'); const q = $('#apt-add').value;
    if (!norm(q)) { box.hidden = true; return; }
    const hits = aptHits(q);
    box.innerHTML = hits.length ? hits.map((a) => `<button data-aptpick="${esc(`${a[0]}|${a[1]}`)}"><b>${esc(a[1])}</b><span>${esc(regLabel(a[0]))} ${esc(a[2])} · 거래 ${a[3].toLocaleString('ko-KR')}건 · 마지막 ${esc(a[4])}</span></button>`).join('')
      : `<div class="hint" style="padding:10px 12px">찾는 단지가 없습니다. ${RP.apt.g ? '지역을 전국으로 바꿔 보시거나, ' : ''}아직 실거래 자료를 받는 중인 지역일 수 있습니다(전국 수집은 며칠에 걸쳐 채워집니다).</div>`;
    box.hidden = false;
  }
  const AREA_CLS = [['59㎡대', (a) => a >= 55 && a < 65, '#3182f6'], ['84㎡대', (a) => a >= 80 && a < 90, '#f04452'], ['그 밖의 면적', () => true, '#00a661']];
  const clsOf = (a) => AREA_CLS.findIndex(([, f]) => f(a));
  let favRange = store.get('fav_range', 36);
  async function renderFav() {
    aptIndex();
    if (!lst.fav.length) { $('#land-fav').innerHTML = '<div class="card empty">아직 관심 단지가 없습니다. 위에서 단지 이름으로 찾아 추가해 주세요.</div>'; return; }
    Object.keys(charts).filter((k) => k.startsWith('apt-')).forEach((k) => { charts[k].destroy(); delete charts[k]; });
    const medOf = (xs) => { const a = xs.slice().sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2); };
    const day = (ms) => new Date(Date.now() - ms).toISOString().slice(0, 10);
    const cards = await Promise.all(lst.fav.map(async (f, n) => {
      const [code, apt] = f.split('|');
      const all = ((await aptData(code))[apt] || []).filter((r) => !r[4]);
      const reg = { name: regLabel(code) };
      const rows = all.filter((r) => r[0] >= day(favRange * 30.44 * 864e5));
      const six = all.filter((r) => r[0] >= day(183 * 864e5));
      const bySize = {};
      six.forEach((r) => { const k = `${Math.round(r[1])}㎡`; (bySize[k] ||= []).push(r[3]); });
      const last = all[all.length - 1];
      return { code, apt, n, rows, html: `<div class="card" style="margin-bottom:12px"><div class="sh-h fav-h"><div><div class="t" style="font-size:18px">${esc(apt)}</div>
          <div class="s"><span class="pt">${esc(reg?.name || code)} ${esc(last?.[6] || '')}</span><span class="pt">전체 ${all.length.toLocaleString('ko-KR')}건</span>${last ? `<span class="pt">마지막 거래 ${esc(last[0])} ${eok(last[3])}</span>` : ''}</div></div>
          <div class="sh-act">${nvLink(landUrl(apt), '네이버 부동산', 'btn sm nvb')}<button class="btn sm x" data-lfav="${esc(f)}" aria-label="관심 단지에서 빼기">${icon(X)}빼기</button></div></div>
        <div class="facts-g">${Object.entries(bySize).sort((a, b) => parseFloat(a[0]) - parseFloat(b[0])).map(([k2, xs]) => `<div class="fact"><div class="l">${k2} 최근 6개월 중위 (${xs.length}건)</div><div class="v num">${eok(medOf(xs))}</div></div>`).join('') || '<div class="hint">최근 6개월 거래가 없습니다.</div>'}</div>
        ${rows.length ? `<div class="chart-box" style="height:280px"><canvas id="apt-${n}"></canvas></div>` : '<div class="empty">선택한 기간에 거래가 없습니다.</div>'}
        ${six.length ? `<div class="tbl-wrap" style="margin-top:10px">${tradeRows(six.slice().reverse().slice(0, 8).map((r) => [r[0], apt, r[6], r[1], r[2], r[3], 0, 0, r[5], 0]), code, { star: false })}</div>` : ''}</div>` };
    }));
    $('#land-fav').innerHTML = `<div class="toolbar" style="margin-top:0"><span class="hint">실거래가 차트 기간</span>${[[12, '1년'], [24, '2년'], [36, '3년']].map(([k2, l]) => `<button class="chip sm ${k2 === favRange ? 'on' : ''}" data-favrange="${k2}">${l}</button>`).join('')}<span class="hint">점 = 거래 1건 · 선 = 면적별 월 중위가 · 해제 거래 제외</span></div>${cards.map((c) => c.html).join('')}`;
    if (!window.Chart) return;
    for (const c of cards) {
      if (!c.rows.length) continue;
      const ds = [];
      AREA_CLS.forEach(([label, , color], ci) => {
        const pts = c.rows.filter((r) => clsOf(r[1]) === ci);
        if (!pts.length) return;
        ds.push({ type: 'scatter', label: `${label} 거래`, data: pts.map((r) => ({ x: Date.parse(r[0]), y: r[3] / 10000, a: r[1], fl: r[2], d: r[0] })), backgroundColor: `${color}66`, borderColor: color, pointRadius: 3, pointHoverRadius: 5 });
        const bym = {};
        pts.forEach((r) => (bym[r[0].slice(0, 7)] ||= []).push(r[3]));
        ds.push({ type: 'line', label: `${label} 월 중위`, data: Object.keys(bym).sort().map((m) => ({ x: Date.parse(`${m}-15`), y: medOf(bym[m]) / 10000 })), borderColor: color, borderWidth: 2, pointRadius: 0, cubicInterpolationMode: 'monotone' });
      });
      charts[`apt-${c.n}`] = new Chart(document.getElementById(`apt-${c.n}`), {
        data: { datasets: ds },
        options: { responsive: true, maintainAspectRatio: false, animation: false,
          plugins: { legend: { labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8 } },
            tooltip: { callbacks: { label: (x) => (x.raw.d ? `${x.raw.d} · ${x.raw.a}㎡ · ${x.raw.fl}층 · ${eok(Math.round(x.raw.y * 10000))}` : `${x.dataset.label} ${new Date(x.raw.x).toISOString().slice(0, 7)} · ${eok(Math.round(x.raw.y * 10000))}`) } } },
          scales: { x: { type: 'linear', ticks: { maxTicksLimit: innerWidth < 600 ? 4 : 8, callback: (v) => new Date(v).toISOString().slice(0, 7).replace('-', '.') }, grid: { display: false } },
            y: { position: 'right', ticks: { callback: (v) => `${v}억` }, grid: { color: 'rgba(0,0,0,.05)' } } } },
      });
    }
  }
  function addApt(txt) {
    let code; let apt;
    const pick = String(txt).match(/^(\d{5})\|(.+)$/);
    if (pick) { [, code, apt] = pick; } else {
      const hit = (AIDX || []).find((a) => norm(a[1]) === norm(txt)) || aptHits(txt)[0];
      if (hit) { [code, apt] = hit; }
    }
    if (!code) { aptSuggest(); return; }
    const k = favKey(code, apt);
    if (!lst.fav.includes(k)) { lst.fav = [k, ...lst.fav]; store.set('land_fav', lst.fav); renderTrades(); renderFav(); }
    $('#apt-add').value = ''; $('#apt-sug').hidden = true;
  }

  /* ── 보기 전환 ── */
  let rentData;
  async function renderRent() {
    rentData ??= readOptional('data/intel/rent_summary.json');
    const data = await rentData;
    const target = $('#rent-summary');
    if (!target) return;
    $('#rent-meta').innerHTML = data?.updated_at ? tipBtn(`전월세 집계 수집 ${capturedAt(data.updated_at)}`, '전월세 집계 기준') : '';
    const regions = data?.regions || [];
    const area = RP.tbl;
    const selected = regions.filter((r) => (!area.g || r.group === area.g) && (!area.c || r.code === area.c));
    if (!selected.length) {
      target.innerHTML = '<p class="hint">이 지역의 공개 전월세 집계가 아직 없습니다.</p>';
      return;
    }
    target.innerHTML = `<p class="hint">${tipBtn('지역별 전용 59㎡·84㎡대 · 최근 6개월 · 전세가율은 같은 면적대의 전세 중위가 ÷ 매매 중위가', '전월세 집계 기준')}</p>
      <div class="result-scroll" tabindex="0" aria-label="지역별 전월세 집계"><table class="results"><thead><tr>
      <th scope="col">지역</th><th scope="col">거래 수</th><th scope="col">59㎡ 전세 중위가</th><th scope="col">59㎡ 전세가율</th>
      <th scope="col">84㎡ 전세 중위가</th><th scope="col">84㎡ 전세가율</th><th scope="col">월세 비중</th>
      </tr></thead><tbody>${selected.map((r) => `<tr><th scope="row">${esc(r.group_label)} ${esc(r.name)}</th><td>${countText(r.n)}</td>
        <td>${eok(r.jeonse59)}</td><td>${r.ratio59 == null ? '—' : `${r.ratio59}%`}</td>
        <td>${eok(r.jeonse84)}</td><td>${r.ratio84 == null ? '—' : `${r.ratio84}%`}</td>
        <td>${r.wolse_share == null ? '—' : `${r.wolse_share}%`}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint source-line">ⓘ <a href="https://rt.molit.go.kr/">국토교통부 전월세·매매 실거래가</a></p>`;
  }

  function show(view) {
    st.view = ['market', 'mine', 'compare', 'land'].includes(view) ? view : 'market';
    $$('.view').forEach((v) => v.classList.toggle('on', v.id === `v-${st.view}`));
    $$('.tabs a[data-view]').forEach((a) => {
      const selected = a.dataset.view === st.view;
      a.classList.toggle('on', selected);
      if (selected) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (st.view === 'mine') { renderWatch(); renderScreener(); }
    if (st.view === 'compare') { renderCompare(); renderRatio(); renderPortfolio(); }
    if (st.view === 'land') renderLand();
  }

  /* ── 이벤트 ── */
  function toggleStar(sym) {
    st.watch = st.watch.includes(sym) ? st.watch.filter((s) => s !== sym) : [...st.watch, sym];
    store.set('watch', st.watch);
    $$(`[data-star="${CSS.escape(sym)}"]`).forEach((b) => b.classList.toggle('on', st.watch.includes(sym)));
    if (st.view === 'mine') { renderWatch(); renderScreener(); }
  }
  document.addEventListener('click', async (e) => {
    if (e.target.closest('a.nv, a.nvb')) return; // 네이버 바로가기는 새 탭으로
    if (!e.target.closest('#apt-sug, #apt-add')) $('#apt-sug')?.setAttribute('hidden', '');
    const t = e.target.closest('button, [data-sym], [data-uk], th[data-sort], th[data-usort], th[data-lsort], [data-lsel], .dim, a[data-view]');
    if (!t) return;
    if (t.matches('a[data-view]')) return; // hashchange 가 처리
    if (t.dataset.star) { e.stopPropagation(); const was = st.watch.includes(t.dataset.star); toggleStar(t.dataset.star); if (!was) heartOn(t); return; }
    if (t.dataset.close !== undefined || t.id === 'dim') { closeSheet(); return; }
    if (t.dataset.group) { st.group = t.dataset.group; st.q = ''; $('#q').value = ''; ust.more = 100; store.set('group', st.group); renderGroups(); renderTable(); return; }
    if (t.matches('th[data-usort]')) { const k = +t.dataset.usort; ust.sort = { k, dir: ust.sort.k === k ? -ust.sort.dir : k === 1 ? 1 : -1 }; store.set('usort', ust.sort); renderTable(); if (st.view === 'mine') renderWatch(); return; }
    if (t.dataset.umore !== undefined) { ust.more += 100; renderTable(); return; }
    if (t.matches('th[data-sort]')) { const k = t.dataset.sort; st.sort = { k, dir: st.sort.k === k ? -st.sort.dir : -1 }; store.set('sort', st.sort); renderTable(); if (st.view === 'mine') { renderWatch(); runScreener(); } return; }
    if (t.id === 'btn-cols') { $('#colpick').hidden = !$('#colpick').hidden; renderColPick(); return; }
    if (t.dataset.col) { const k = t.dataset.col; st.cols = st.cols.includes(k) ? st.cols.filter((x) => x !== k) : COLS.map((c) => c.k).filter((x) => x === k || st.cols.includes(x)); store.set('cols', st.cols); renderColPick(); renderTable(); return; }
    if (t.id === 'btn-settings') { openSettings(t); return; }
    if (t.dataset.lmetric) { lst.metric = t.dataset.lmetric; store.set('land_metric', lst.metric); renderLand(); return; }
    if (t.dataset.lrange) { lst.range = +t.dataset.lrange; store.set('land_range', lst.range); renderLand(); return; }
    if (t.dataset.aptpick) { addApt(t.dataset.aptpick); return; }
    if (t.dataset.lsort) { const k = t.dataset.lsort; lst.sort = { k, dir: lst.sort.k === k ? -lst.sort.dir : -1 }; renderLandTbl(); return; }
    if (t.dataset.lsel) { const c = t.dataset.lsel; lst.sel = lst.sel.includes(c) ? lst.sel.filter((x) => x !== c) : [...lst.sel, c].slice(-6); store.set('land_sel', lst.sel); renderLand(); return; }
    if (t.dataset.favrange) { favRange = +t.dataset.favrange; store.set('fav_range', favRange); renderFav(); return; }
    if (t.id === 'apt-add-btn') { aptIndex().then(() => addApt($('#apt-add').value)); return; }
    if (t.id === 'apt-add') { aptSuggest(); return; }
    if (t.dataset.lmore !== undefined) { lst.more = (lst.more || 50) + 50; renderTrades(); return; }
    if (t.dataset.lsize) { lst.more = 50;  lst.size = t.dataset.lsize; $$('[data-lsize]').forEach((b) => b.classList.toggle('on', b === t)); renderTrades(); return; }
    if (t.dataset.lfav) { const f = t.dataset.lfav; lst.fav = lst.fav.includes(f) ? lst.fav.filter((x) => x !== f) : [...lst.fav, f]; store.set('land_fav', lst.fav); renderTrades(); renderFav(); return; }
    if (t.dataset.resetmine !== undefined) { if (await LDSC.confirm('관심 목록과 저장한 검색을 비울까요?', { title: '내 화면 비우기', okText: '비우기', danger: true })) { st.watch = []; store.set('watch', []); store.set('screens', []); if (st.view === 'mine') { renderWatch(); renderScreener(); } } return; }
    if (t.dataset.indset !== undefined) { const el = $('#ind-panel'); el.hidden = !el.hidden; if (!el.hidden) renderIndPanel(el); return; }
    if (t.dataset.indtog) { const [k, i] = t.dataset.indtog.split(':'); IND[k][+i].on = !IND[k][+i].on; saveInd(); renderIndPanel($('#ind-panel')); drawSheet(); return; }
    if (t.dataset.inddel) { const [k, i] = t.dataset.inddel.split(':'); IND[k].splice(+i, 1); saveInd(); renderIndPanel($('#ind-panel')); drawSheet(); return; }
    if (t.dataset.indadd) { const k = t.dataset.indadd; const n = Math.round(+$(`[data-indn="${k}"]`).value); if (n >= 2 && n <= 400 && !IND[k].some((m) => m.n === n)) { IND[k] = [...IND[k], { n, on: true }].sort((a, b) => a.n - b.n); saveInd(); renderIndPanel($('#ind-panel')); drawSheet(); } return; }
    if (t.dataset.indflag) { const k = t.dataset.indflag; if (k === 'vol') IND.vol = !IND.vol; else IND[k] = { ...IND[k], on: !IND[k].on }; saveInd(); renderIndPanel($('#ind-panel')); drawSheet(); return; }
    if (t.dataset.indreset !== undefined) { IND = JSON.parse(JSON.stringify(IND_DEFAULT)); saveInd(); renderIndPanel($('#ind-panel')); drawSheet(); return; }
    if (t.dataset.srange) { sheetRange = t.dataset.srange; store.set('sheet_range', sheetRange); $$('[data-srange]').forEach((b) => b.classList.toggle('on', b === t)); drawSheet(); return; }
    if (t.id === 'scr-add') { scr.c.push(['chg1m', '>=', 0]); renderScreener(); return; }
    if (t.dataset.del) { scr.c.splice(+t.dataset.del, 1); renderScreener(); return; }
    if (t.dataset.preset) { const p = PRESETS[+t.dataset.preset]; scr = { g: p.g, c: p.c.map((x) => [...x]) }; renderScreener(); return; }
    if (t.id === 'scr-save') { const name = await LDSC.prompt('저장할 이름을 입력해 주세요', '', { title: '검색 저장' }); if (name) { const s = store.get('screens', []); s.push({ name, ...JSON.parse(JSON.stringify(scr)) }); store.set('screens', s); renderScreener(); } return; }
    if (t.dataset.load) { const p = store.get('screens', [])[+t.dataset.load]; scr = { g: p.g, c: p.c }; renderScreener(); return; }
    if (t.dataset.unsave) { const s = store.get('screens', []); s.splice(+t.dataset.unsave, 1); store.set('screens', s); renderScreener(); return; }
    if (t.id === 'cmp-share') { shareComparison(); return; }
    if (t.id === 'cmp-csv') { exportComparison(); return; }
    if (t.dataset.portfolio !== undefined) { portfolioIndex = +t.dataset.portfolio; renderPortfolio(); return; }
    if (t.dataset.crange) { cmpRange = t.dataset.crange; changeComparison(); return; }
    if (t.dataset.cdel) { cmp = cmp.filter((s) => s !== t.dataset.cdel); changeComparison(); return; }
    if (t.dataset.cpreset) { cmp = CMP_PRESETS[+t.dataset.cpreset].s.filter((s) => BY[s]).slice(0, 6); changeComparison(); return; }
    if (t.dataset.rrange) { ratio.r = t.dataset.rrange; renderRatio(); return; }
    if (t.dataset.rpreset) { const p = RATIO_PRESETS[+t.dataset.rpreset]; ratio = { ...ratio, a: p.a, b: p.b }; renderRatio(); return; }
    if (t.id === 'ratio-go') { const a = symOf($('#ratio-a').value); const b = symOf($('#ratio-b').value); if (a && b) { ratio = { ...ratio, a, b }; renderRatio(); } else { /* §32-4 흔들어 알리기 — 빈 입력 */ const bad = !a ? $('#ratio-a') : $('#ratio-b'); bad.setAttribute('aria-invalid', 'true'); shakeEl(bad); bad.focus(); } return; }
    if (t.dataset.uk) { openUni(t.dataset.uk, t.querySelector('button[data-uk]') || t); return; }
    if (t.dataset.sym) {
      const src = t.querySelector('button[data-sym]') || t;
      /* §32-2 그 자리에서 펼치기 — 누른 줄의 자리에서 종목 시트가 이어서 펼쳐진다 */
      flipOpen(src, () => openSheet(t.dataset.sym, src), { target: '#sheet' });
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSheet();
    if (e.key === 'Tab' && $('#sheet').classList.contains('on')) {
      const focusable = $$('button, input, select, a[href]', $('#sheet')).filter((el) => el.offsetWidth && !el.disabled);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
    if (e.key === 'Enter' && e.target.id === 'apt-add') aptIndex().then(() => addApt(e.target.value));
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'q') { st.q = e.target.value; renderTable(); }
    if (e.target.id === 'land-q') { lst.q = e.target.value.trim(); lst.more = 50; renderTrades(); }
    if (e.target.id === 'apt-add') aptSuggest();
    const c = e.target.closest('.cond');
    if (c) { const i = +c.dataset.i; const f = e.target.dataset.f; const j = { k: 0, op: 1, v: 2 }[f]; scr.c[i][j] = f === 'v' ? e.target.value : e.target.value; runScreener(); }
    if (e.target.id === 'scr-group') { scr.g = e.target.value; runScreener(); }
  });
  document.addEventListener('change', (e) => {
    if (e.target.dataset.rp) {
      const id = e.target.dataset.rp;
      if (e.target.dataset.lv === 'g') RP[id] = { g: e.target.value, c: '' }; else RP[id].c = e.target.value;
      store.set('land_rp', RP);
      if (id === 'tbl') { renderLandTbl(); renderRent(); }
      if (id === 'trd') { lst.more = 50; $('#rp-trd').innerHTML = rpHTML('trd'); renderTrades(); }
      if (id === 'apt') { $('#rp-apt').innerHTML = rpHTML('apt'); aptSuggest(); }
      return;
    }
    if (e.target.dataset.indsetV) { const [a, b] = e.target.dataset.indsetV.split('.'); const v = +e.target.value; if (isFinite(v) && v > 0) { IND[a] = { ...IND[a], [b]: v }; saveInd(); drawSheet(); } return; }
    if (e.target.id === 'cmp-currency') { options.currency = e.target.value; changeComparison(); return; }
    if (e.target.id === 'cmp-return') { options.returns = e.target.value; changeComparison(); return; }
    if (e.target.id === 'cmp-add') { const s = symOf(e.target.value); if (s && !cmp.includes(s)) { cmp = [...cmp, s].slice(-6); changeComparison(); } e.target.value = ''; }
    if (e.target.id === 'scr-group') { scr.g = e.target.value; runScreener(); }
  });
  $('#retirement').addEventListener('submit', (e) => { e.preventDefault(); renderRetirement(); });
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => paintSparks(document), 150); });

  const readOptional = (path) => fetch(path, { cache: 'no-cache' }).then((r) => r.ok ? r.json() : null).catch(() => null);
  const countText = (value) => (value ?? 0).toLocaleString('ko-KR');
  let marketObservations = null;
  let universeObservations = null;
  let landObservations = null;
  let landForCoverage = null;

  function renderCoverage() {
    const market = SNAP ? `일봉 ${countText(SNAP.items.length)}개` : '일봉 준비 중';
    const alreadyIndexed = new Set(UNI?.items.map((x) => snapOf(x)?.y).filter(Boolean));
    const universe = UNI ? `종목 검색 ${countText(Object.keys(UBY).length + SNAP.items.filter((it) => !alreadyIndexed.has(it.y)).length)}개`
      : '추가 종목 목록 준비 중';
    const regions = landForCoverage?.regions?.filter((r) => r.months) || [];
    const sales = regions.length ? `매매 자료 ${countText(regions.length)}개 지역` : '실거래 준비 중';
    $('#coverage-summary').textContent = `· ${market} · ${universe} · ${sales}`;
    const outcomes = (obs, ok = 'ok', failed = 'failed') => obs?.counts
      ? ` · 최근 시도 성공 ${countText(obs.counts[ok])} / 실패 ${countText(obs.counts[failed])}` : '';
    const range = (landForCoverage?.series ? Object.values(landForCoverage.series).flat().map((m) => m.ym).sort() : []);
    const yearMonth = (m) => m ? `${m.slice(0, 4)}.${m.slice(4)}` : '—';
    const markets = UNI?.counts ? Object.entries(UNI.counts).map(([name, value]) => `${name} ${countText(value.got)} / ${countText(value.listed)}`).join(' · ') : '';
    $('#coverage-detail').innerHTML = `<dl>
      <div><dt>시세 일봉</dt><dd>${market} · 공개 ${esc(capturedAt(SNAP?.updated_at))}${outcomes(marketObservations, 'symbols_ok', 'symbols_failed')}</dd></div>
      <div><dt>네이버 종목 검색</dt><dd>${universe} · 공개 ${esc(capturedAt(UNI?.updated_at))}${outcomes(universeObservations)}${markets ? `<br>${esc(markets)} (수집 / 공급원 목록)` : ''}</dd></div>
      <div><dt>아파트 매매</dt><dd>${sales}${Number.isInteger(landForCoverage?.regions_target) ? ` / 대상 ${countText(landForCoverage.regions_target)}개` : ''} · 마지막 수집 성공 ${esc(capturedAt(landForCoverage?.last_success_at || landObservations?.last_success_at))} · 공개 집계 ${esc(capturedAt(landForCoverage?.updated_at))}${outcomes(landObservations || landForCoverage?.collection)}
      ${range.length ? `<br>확보된 전체 구간 ${yearMonth(range[0])} ~ ${yearMonth(range.at(-1))} · 지역별 수집 월은 표에 표시` : ''}</dd></div>
    </dl>`;
  }

  /* ── 시작 ── */
  (async () => {
    try {
      SNAP = await fetch('data/market/snapshot.json', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(); return r.json(); });
    } catch {
      $('main').innerHTML = '<div class="empty">시세 자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</div>';
      return;
    }
    BY = Object.fromEntries(SNAP.items.map((x) => [x.y, x]));
    SNAP.groups = SNAP.groups.map((g) => g.id === 'commodity' ? { ...g, label: '원자재 선물' } : g);
    cmp = cmp.filter((s) => BY[s]);
    if (!RANGES.some(([key]) => key === cmpRange)) cmpRange = '1y';
    Object.assign(options, store.get('cmp_options', {}));
    restoreComparison();
    if (!SNAP.groups.some((g) => g.id === st.group) && !UGROUPS.some((g) => g[0] === st.group)) st.group = 'kr_index';
    const asof = $('#asof');
    if (asof) { asof.textContent = ''; asof.hidden = true; }
    $('#all-syms').innerHTML = SNAP.items.map((x) => `<option value="${esc(marketName(x))} (${esc(x.y)})"></option>`).join('');
    renderCoverage();
    Promise.all([
      readOptional('data/observability/market.json'), readOptional('data/observability/universe.json'),
      loadLand(),  // 아파트 수집 결과는 summary.json 의 collection 에 함께 들어 있다(관측 파일은 배포되지 않음)
    ]).then(([market, universe, summary]) => {
      marketObservations = market;
      universeObservations = universe;
      landForCoverage = summary;
      renderCoverage();
    });
    const footEl = $('#foot');
    if (footEl) {
      const at = SNAP.updated_at ? ldsFmt(SNAP.updated_at) : '';
      footEl.innerHTML = `<button class="lds-i tip-r" type="button" aria-label="자료 기준과 출처" aria-expanded="false" data-tip="${esc(`${at} 갱신 · ${SNAP.source} · 시세는 일봉 기준 · 기준일과 상태는 항목별 표시 · ${SNAP.items.length}종 · 내 설정은 이 브라우저에만 저장됩니다`)}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.7" r=".9" fill="currentColor" stroke="none"/></svg></button>`;
    }
    renderPulse(); renderGroups(); renderTable();
    rollNumbers(document.querySelector('main'));
    /* §32-7 당기면 늘어나기 — 맨 위에서 당기면 시세를 다시 불러온다 */
    whenMotion((m) => { const el = document.documentElement; if (m.bindPull && !el.__ldsPullBound) m.bindPull(el, { threshold: 64, content: el, onRefresh: () => location.reload() }); });
    show(location.hash.slice(1) || 'market');
    UNI = await fetch('data/market/universe.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (UNI) {
      UBY = Object.fromEntries(UNI.items.map((x) => [x[0], x]));
      USYM = Object.fromEntries(UNI.items.filter((x) => !isKR(x)).map((x) => [uSym(x), x]));
      $('#foot').innerHTML += ` · 전 종목 ${UNI.items.length.toLocaleString('ko-KR')}개 (${esc(UNI.source)}, ${esc(ldsFmt(UNI.updated_at))})`;
      renderGroups(); renderTable(); if (st.view === 'mine') { renderWatch(); renderScreener(); }
    } else if (st.group.startsWith('u_')) { st.group = 'kr_index'; renderGroups(); renderTable(); }
    renderCoverage();
  })();
})();
