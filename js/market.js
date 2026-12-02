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

  /* ── 열 정의 ── */
  const COLS = [
    { k: 'last', l: '현재가', t: 'price', on: true },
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
    if (c.t === 'price') return `<span class="num">${fmtPrice(v, it)}</span>${it.unit && !['pt', '원'].includes(it.unit) ? ` <span class="muted" style="font-size:11.5px">${esc(it.unit)}</span>` : ''}`;
    if (c.t === 'pct') return pctCell(v);
    if (c.t === 'num') return v == null ? '—' : `<span class="${v >= 70 ? 'up' : v <= 30 ? 'down' : ''}">${v.toFixed(1)}</span>`;
    if (c.t === 'num1') return v == null ? '—' : `${v.toFixed(1)}%`;
    if (c.t === 'x') return v == null ? '—' : `<span class="${v >= 2 ? 'up' : ''}">${v.toFixed(2)}배</span>`;
    if (c.t === 'streak') return !v ? '—' : `<span class="${sgn(v)}">${Math.abs(v)}일 ${v > 0 ? '상승' : '하락'}</span>`;
    if (c.t === 'spark') return `<canvas data-spark="${esc(it.y)}"></canvas>`;
    return esc(v);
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
    $('#pulse').innerHTML = PULSE.map((s) => BY[s]).filter(Boolean).map((it) => `<div class="pc" data-sym="${esc(it.y)}">
      <div class="n">${esc(it.name)}</div><div class="v num">${fmtPrice(it.last, it)}</div>
      <div class="c num ${sgn(it.chg1d)}">${fmtPct(it.chg1d)} <span class="muted" style="font-weight:600">· 올해 ${fmtPct(it.chgytd)}</span></div>
      <canvas data-spark="${esc(it.y)}"></canvas></div>`).join('');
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
      <td><span class="nm">${esc(it.name)}</span><span class="sym">${esc(it.code || it.y)}${it.cap_100m ? ` · 시총 ${(it.cap_100m / 10000).toFixed(1)}조` : ''}</span></td>
      ${cols.map((c) => `<td class="${c.t === 'spark' ? 'spark-td' : ''}">${cell(c, it)}</td>`).join('')}</tr>`).join('');
    // 좁은 화면: 칸을 줄여 세로로 쌓는 카드
    const facts = cols.filter((c) => !['last', 'spark'].includes(c.k));
    const cards = rows.map((it) => `<div class="rowc" data-sym="${esc(it.y)}"><span class="nm">${st.watch.includes(it.y) ? icon(STAR, 'icon starb on') : ''} ${esc(it.name)}</span><span class="v num">${fmtPrice(it.last, it)}</span>
      <div class="facts">${facts.map((c) => `<span><b>${esc(c.l)}</b>${cell(c, it)}</span>`).join('')}</div></div>`).join('');
    return `<table class="mk" data-tbl="${id}"><thead>${head}</thead><tbody>${body}</tbody></table><div class="cards">${cards}</div>`;
  }
  function renderGroups() {
    $('#groups').innerHTML = SNAP.groups.map((g) => `<button class="chip ${g.id === st.group ? 'on' : ''}" data-group="${g.id}">${esc(g.label)} <span class="muted" style="font-weight:600">${SNAP.items.filter((x) => x.group === g.id).length}</span></button>`).join('');
  }
  function renderTable() {
    const q = st.q.trim().toLowerCase();
    let rows = q ? SNAP.items.filter((x) => `${x.name} ${x.y} ${x.code || ''}`.toLowerCase().includes(q)) : SNAP.items.filter((x) => x.group === st.group);
    rows = st.sort.k === 'name' ? rows.slice().sort((a, b) => a.name.localeCompare(b.name, 'ko') * st.sort.dir) : sortRows(rows);
    $('#tbl').innerHTML = tableHTML(rows);
    paintSparks($('#tbl'));
  }
  function renderColPick() {
    $('#colpick').innerHTML = COLS.map((c) => `<button class="chip sm ${st.cols.includes(c.k) ? 'on' : ''}" data-col="${c.k}">${esc(c.l)}</button>`).join('');
  }

  /* ── 관심 목록 ── */
  function renderWatch() {
    const rows = st.watch.map((s) => BY[s]).filter(Boolean);
    $('#watch').innerHTML = rows.length ? tableHTML(rows, { id: 'watch' }) : '<div class="empty">아직 관심 종목이 없습니다. 시세 표에서 별을 눌러 주세요.</div>';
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
    $('#scr-group').innerHTML = `<option value="all">전체 범위</option>${SNAP.groups.map((g) => `<option value="${g.id}" ${scr.g === g.id ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}`;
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
  function runScreener() {
    store.set('scr_last', scr);
    const rows = SNAP.items.filter((x) => (scr.g === 'all' || x.group === scr.g) && scr.c.every(([k, op, v]) => {
      const a = x[k]; const b = Number(v);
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
        scales: { x: { ticks: { maxTicksLimit: 8, maxRotation: 0 }, grid: { display: false } }, y: { position: 'right', grid: { color: 'rgba(0,0,0,.05)' } } },
      },
    });
  }
  const PAL = ['#3182f6', '#f04452', '#00a661', '#ff9500', '#8b5cf6', '#14b8a6'];
  const ma = (arr, n) => arr.map((_, i) => (i + 1 >= n ? arr.slice(i + 1 - n, i + 1).reduce((a, b) => a + b, 0) / n : null));

  /* ── 상세 시트 ── */
  let sheetSym = null; let sheetRange = store.get('sheet_range', '1y');
  async function openSheet(sym) {
    const it = BY[sym]; if (!it) return;
    sheetSym = sym;
    const F = (l, v) => `<div class="fact"><div class="l">${esc(l)}</div><div class="v num">${v}</div></div>`;
    $('#sheet').innerHTML = `<div class="sh-h"><div><div class="t">${esc(it.name)}</div><div class="s">${esc(it.code || it.y)} · ${esc(SNAP.groups.find((g) => g.id === it.group)?.label || '')} · ${esc(it.asof)} 기준${it.derived ? ' · 계산값' : ''}</div></div>
      <button class="btn starb ${st.watch.includes(sym) ? 'on' : ''}" data-star="${esc(sym)}">${icon(STAR)}관심</button>
      <button class="btn x" data-close aria-label="닫기">${icon(X)}</button></div>
      <div class="sh-v"><span class="v">${fmtPrice(it.last, it)}</span><span class="muted">${esc(it.unit || '')}</span><span class="c ${sgn(it.chg1d)}">${fmtPct(it.chg1d)}</span></div>
      <div class="chips">${RANGES.map(([k, l]) => `<button class="chip sm ${k === sheetRange ? 'on' : ''}" data-srange="${k}">${l}</button>`).join('')}</div>
      <div class="chart-box"><canvas id="sh-chart"></canvas></div>
      <div class="facts-g">${[
        F('올해', pctCell(it.chgytd)), F('1년', pctCell(it.chg1y)), F('3년', pctCell(it.chg3y)), F('5년', pctCell(it.chg5y)),
        F('52주 최고', fmtPrice(it.hi52, it)), F('52주 최저', fmtPrice(it.lo52, it)), F('고점 대비', pctCell(it.offhi52)), F('1년 최대 낙폭', pctCell(it.mdd1y)),
        F('20일선 대비', pctCell(it.dma20)), F('60일선 대비', pctCell(it.dma60)), F('200일선 대비', pctCell(it.dma200)), F('RSI(14)', it.rsi14 ?? '—'),
        F('변동성(연)', it.vol20 == null ? '—' : `${it.vol20}%`), F('연속', cell(COLMAP.streak, it)), F('기록 시작', esc(it.since)), F('일봉 수', it.n.toLocaleString('ko-KR')),
      ].join('')}</div>`;
    $('#dim').classList.add('on'); $('#sheet').classList.add('on');
    drawSheet();
  }
  async function drawSheet() {
    try {
      const all = await hist(sheetSym);
      const days = RANGES.find((r) => r[0] === sheetRange)[2];
      const closes = all.map((r) => r[1]);
      const m20 = ma(closes, 20); const m60 = ma(closes, 60); const m200 = ma(closes, 200);
      const full = all.map((r, i) => [r[0], r[1], m20[i], m60[i], m200[i]]);
      const rows = thin(cut(full, days));
      const up = rows.length > 1 && rows[rows.length - 1][1] >= rows[0][1];
      lineChart('sh-chart', rows.map((r) => r[0]), [
        { label: BY[sheetSym].name, data: rows.map((r) => r[1]), borderColor: up ? '#f04452' : '#3182f6', w: 2 },
        { label: '20일선', data: rows.map((r) => r[2]), borderColor: '#ff9500', w: 1 },
        { label: '60일선', data: rows.map((r) => r[3]), borderColor: '#00a661', w: 1 },
        { label: '200일선', data: rows.map((r) => r[4]), borderColor: '#8b95a1', w: 1 },
      ]);
    } catch (e) { $('#sh-chart').parentElement.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  const closeSheet = () => { $('#dim').classList.remove('on'); $('#sheet').classList.remove('on'); charts['sh-chart']?.destroy(); };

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
  async function renderCompare() {
    store.set('cmp', cmp); store.set('cmp_range', cmpRange);
    $('#cmp-range').innerHTML = RANGES.map(([k, l]) => `<button class="chip sm ${k === cmpRange ? 'on' : ''}" data-crange="${k}">${l}</button>`).join('');
    $('#cmp-picked').innerHTML = cmp.map((s, i) => `<span class="chip" style="border-color:${PAL[i]};color:${PAL[i]}">${esc(BY[s]?.name || s)}<button data-cdel="${esc(s)}" aria-label="빼기">${icon(X)}</button></span>`).join('');
    $('#cmp-presets').innerHTML = `<span class="hint" style="align-self:center">묶음</span>${CMP_PRESETS.map((p, i) => `<button class="chip sm" data-cpreset="${i}">${esc(p.name)}</button>`).join('')}`;
    const days = RANGES.find((r) => r[0] === cmpRange)[2];
    const sets = await Promise.all(cmp.map((s) => hist(s).then((d) => cut(d, days)).catch(() => [])));
    const dates = [...new Set(sets.flat().map((r) => r[0]))].sort();
    const lab = thin(dates.map((d) => [d]), 700).map((r) => r[0]);
    lineChart('cmp-chart', lab, sets.map((rows, i) => {
      const m = Object.fromEntries(rows.map((r) => [r[0], r[1]])); const base = rows[0]?.[1]; let last = null;
      const filled = dates.map((d) => { if (m[d] != null) last = m[d]; return last; });
      const fm = Object.fromEntries(dates.map((d, j) => [d, filled[j]]));
      return { label: BY[cmp[i]]?.name || cmp[i], data: lab.map((d) => (fm[d] != null && base ? (fm[d] / base) * 100 : null)), borderColor: PAL[i] };
    }), { pct: true });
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
      { label: `${BY[ratio.a].name} ÷ ${BY[ratio.b].name}`, data: vals, borderColor: '#3182f6' },
      { label: '기간 평균', data: vals.map(() => avg), borderColor: '#8b95a1', w: 1, borderDash: [4, 4] },
    ]);
  }

  /* ── 상관계수 ── */
  async function renderCorr() {
    const r = await fetch('data/market/corr.json').then((x) => (x.ok ? x.json() : null)).catch(() => null);
    if (!r?.matrix) { $('#corr').innerHTML = '<div class="empty">상관계수 자료가 없습니다.</div>'; return; }
    $('#corr-meta').textContent = `최근 ${r.days}거래일 (${r.from} ~ ${r.to}) 일간 수익률`;
    const nm = (s) => esc(BY[s]?.name || s);
    const color = (v) => (v == null ? '#f2f4f6' : v >= 0 ? `rgba(240,68,82,${Math.min(1, Math.abs(v)) * 0.85})` : `rgba(49,130,246,${Math.min(1, Math.abs(v)) * 0.85})`);
    $('#corr').innerHTML = `<table><tr><th></th>${r.symbols.map((s) => `<th>${nm(s)}</th>`).join('')}</tr>${r.matrix.map((row, i) => `<tr><th style="text-align:left">${nm(r.symbols[i])}</th>${row.map((v) => `<td style="background:${color(v)};color:${v != null && Math.abs(v) > 0.55 ? '#fff' : 'inherit'}">${v == null ? '—' : v.toFixed(2)}</td>`).join('')}</tr>`).join('')}</table>
      <p class="hint" style="margin-top:8px">+1 에 가까우면 같이 움직이고(빨강), −1 에 가까우면 반대로 움직입니다(파랑).</p>`;
  }

  /* ── 보기 전환 ── */
  function show(view) {
    st.view = ['market', 'mine', 'compare'].includes(view) ? view : 'market';
    $$('.view').forEach((v) => v.classList.toggle('on', v.id === `v-${st.view}`));
    $$('.tabs a[data-view]').forEach((a) => a.classList.toggle('on', a.dataset.view === st.view));
    if (st.view === 'mine') { renderWatch(); renderScreener(); }
    if (st.view === 'compare') { renderCompare(); renderRatio(); renderCorr(); }
  }

  /* ── 이벤트 ── */
  function toggleStar(sym) {
    st.watch = st.watch.includes(sym) ? st.watch.filter((s) => s !== sym) : [...st.watch, sym];
    store.set('watch', st.watch);
    $$(`[data-star="${CSS.escape(sym)}"]`).forEach((b) => b.classList.toggle('on', st.watch.includes(sym)));
    if (st.view === 'mine') renderWatch();
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, [data-sym], th[data-sort], .dim, a[data-view]');
    if (!t) return;
    if (t.matches('a[data-view]')) return; // hashchange 가 처리
    if (t.dataset.star) { e.stopPropagation(); toggleStar(t.dataset.star); return; }
    if (t.dataset.close !== undefined || t.id === 'dim') { closeSheet(); return; }
    if (t.dataset.group) { st.group = t.dataset.group; st.q = ''; $('#q').value = ''; store.set('group', st.group); renderGroups(); renderTable(); return; }
    if (t.matches('th[data-sort]')) { const k = t.dataset.sort; st.sort = { k, dir: st.sort.k === k ? -st.sort.dir : -1 }; store.set('sort', st.sort); renderTable(); if (st.view === 'mine') { renderWatch(); runScreener(); } return; }
    if (t.id === 'btn-cols') { $('#colpick').hidden = !$('#colpick').hidden; renderColPick(); return; }
    if (t.dataset.col) { const k = t.dataset.col; st.cols = st.cols.includes(k) ? st.cols.filter((x) => x !== k) : COLS.map((c) => c.k).filter((x) => x === k || st.cols.includes(x)); store.set('cols', st.cols); renderColPick(); renderTable(); return; }
    if (t.dataset.srange) { sheetRange = t.dataset.srange; store.set('sheet_range', sheetRange); $$('[data-srange]').forEach((b) => b.classList.toggle('on', b === t)); drawSheet(); return; }
    if (t.id === 'scr-add') { scr.c.push(['chg1m', '>=', 0]); renderScreener(); return; }
    if (t.dataset.del) { scr.c.splice(+t.dataset.del, 1); renderScreener(); return; }
    if (t.dataset.preset) { const p = PRESETS[+t.dataset.preset]; scr = { g: p.g, c: p.c.map((x) => [...x]) }; renderScreener(); return; }
    if (t.id === 'scr-save') { const name = prompt('저장할 이름을 입력해 주세요', ''); if (name) { const s = store.get('screens', []); s.push({ name, ...JSON.parse(JSON.stringify(scr)) }); store.set('screens', s); renderScreener(); } return; }
    if (t.dataset.load) { const p = store.get('screens', [])[+t.dataset.load]; scr = { g: p.g, c: p.c }; renderScreener(); return; }
    if (t.dataset.unsave) { const s = store.get('screens', []); s.splice(+t.dataset.unsave, 1); store.set('screens', s); renderScreener(); return; }
    if (t.dataset.crange) { cmpRange = t.dataset.crange; renderCompare(); return; }
    if (t.dataset.cdel) { cmp = cmp.filter((s) => s !== t.dataset.cdel); renderCompare(); return; }
    if (t.dataset.cpreset) { cmp = CMP_PRESETS[+t.dataset.cpreset].s.filter((s) => BY[s]).slice(0, 6); renderCompare(); return; }
    if (t.dataset.rrange) { ratio.r = t.dataset.rrange; renderRatio(); return; }
    if (t.dataset.rpreset) { const p = RATIO_PRESETS[+t.dataset.rpreset]; ratio = { ...ratio, a: p.a, b: p.b }; renderRatio(); return; }
    if (t.id === 'ratio-go') { const a = symOf($('#ratio-a').value); const b = symOf($('#ratio-b').value); if (a && b) { ratio = { ...ratio, a, b }; renderRatio(); } return; }
    if (t.dataset.sym) openSheet(t.dataset.sym);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'q') { st.q = e.target.value; renderTable(); }
    const c = e.target.closest('.cond');
    if (c) { const i = +c.dataset.i; const f = e.target.dataset.f; const j = { k: 0, op: 1, v: 2 }[f]; scr.c[i][j] = f === 'v' ? e.target.value : e.target.value; runScreener(); }
    if (e.target.id === 'scr-group') { scr.g = e.target.value; runScreener(); }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'cmp-add') { const s = symOf(e.target.value); if (s && !cmp.includes(s)) { cmp = [...cmp, s].slice(-6); renderCompare(); } e.target.value = ''; }
    if (e.target.id === 'scr-group') { scr.g = e.target.value; runScreener(); }
  });
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => paintSparks(document), 150); });

  /* ── 시작 ── */
  (async () => {
    try {
      SNAP = await fetch('data/market/snapshot.json', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(); return r.json(); });
    } catch {
      $('main').innerHTML = '<div class="empty">시세 자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</div>';
      return;
    }
    BY = Object.fromEntries(SNAP.items.map((x) => [x.y, x]));
    if (!SNAP.groups.some((g) => g.id === st.group)) st.group = 'kr_index';
    $('#asof').textContent = `${SNAP.updated_at.slice(0, 16).replace('T', ' ')} 갱신`;
    $('#all-syms').innerHTML = SNAP.items.map((x) => `<option value="${esc(x.name)} (${esc(x.y)})"></option>`).join('');
    const obs = await fetch('data/observability/market.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    $('#foot').innerHTML = `ⓘ ${esc(SNAP.source)} · 일봉 종가 기준(실시간 아님) · ${SNAP.items.length}종${obs ? ` · 이번 수집 성공 ${obs.counts.symbols_ok} / 실패 ${obs.counts.symbols_failed}` : ''} · 내 설정은 이 브라우저에만 저장됩니다`;
    renderPulse(); renderGroups(); renderTable();
    show(location.hash.slice(1) || 'market');
  })();
})();
