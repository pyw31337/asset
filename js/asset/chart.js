// 공통 차트 엔진 — 주식·ETF·부동산 실거래에 같은 엔진을 쓴다.
// 기본 40일 이동평균선, 20/60/120/200일선·볼린저(20,2)·RSI(14)·거래량을 켜고 끈다.
import { chartSaved, chartStore } from './store.js';
import { dShort, n, tip } from './fmt.js';

// 색은 CSS 토큰에서 읽는다 — 다크 모드에서 선·축·글자가 배경에 묻히지 않게.
function cssv(name, fb) {
  try { const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return v || fb; } catch (e) { return fb; }
}
const MA_COLORS = { 20: 'var(--bar-3)', 40: 'var(--bar-2)', 60: 'var(--bar-3)', 120: 'var(--bar-2)', 200: 'var(--bar-4)' };
const MA_DASH = { 20: '', 40: '', 60: '5 3', 120: '3 3', 200: '2 3' };
const MA_W = { 20: 1, 40: 1.7, 60: 1, 120: 1, 200: 1 };

const DEFAULTS = {
  range: '1Y',
  ma: { 40: true, 20: false, 60: false, 120: false, 200: false },
  boll: false,
  rsi: false,
  vol: true,
};

const RANGES = [['1M', '1개월'], ['3M', '3개월'], ['6M', '6개월'], ['1Y', '1년'], ['3Y', '3년'], ['ALL', '전체']];
const RANGE_DAYS = { '1M': 31, '3M': 92, '6M': 183, '1Y': 366, '3Y': 1096 };

function sma(vals, p) {
  const out = new Array(vals.length).fill(null);
  let acc = 0;
  for (let i = 0; i < vals.length; i++) {
    acc += vals[i];
    if (i >= p) acc -= vals[i - p];
    if (i >= p - 1) out[i] = acc / p;
  }
  return out;
}

function bollinger(vals, p = 20, k = 2) {
  const mid = sma(vals, p);
  const up = new Array(vals.length).fill(null);
  const lo = new Array(vals.length).fill(null);
  for (let i = p - 1; i < vals.length; i++) {
    let s = 0;
    for (let j = i - p + 1; j <= i; j++) s += (vals[j] - mid[i]) ** 2;
    const sd = Math.sqrt(s / p);
    up[i] = mid[i] + k * sd;
    lo[i] = mid[i] - k * sd;
  }
  return { mid, up, lo };
}

function rsi(vals, p = 14) {
  const out = new Array(vals.length).fill(null);
  if (vals.length <= p) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= p; i++) {
    const d = vals[i] - vals[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= p; loss /= p;
  out[p] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = p + 1; i < vals.length; i++) {
    const d = vals[i] - vals[i - 1];
    gain = (gain * (p - 1) + Math.max(d, 0)) / p;
    loss = (loss * (p - 1) + Math.max(-d, 0)) / p;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

function path(points, X, Y) {
  let s = '';
  let started = false;
  for (const p of points) {
    if (p.y === null || p.y === undefined || Number.isNaN(p.y)) { started = false; continue; }
    s += `${started ? 'L' : 'M'}${X(p.i).toFixed(1)},${Y(p.y).toFixed(1)}`;
    started = true;
  }
  return s;
}

export function chart(host, spec) {
  const key = spec.key || 'default';
  const saved = chartSaved(key, DEFAULTS);
  const state = {
    range: saved.range && RANGES.some((r) => r[0] === saved.range) ? saved.range : DEFAULTS.range,
    ma: { ...DEFAULTS.ma, ...(saved.ma || {}) },
    boll: !!saved.boll,
    rsi: !!saved.rsi,
    vol: saved.vol !== false,
  };
  const series = spec.series || [];
  const fmtV = spec.fmtV || ((v) => n(v, Math.abs(v) < 20 ? 2 : 0));
  const unit = spec.unit || '';
  const marks = (spec.marks || []).filter((m) => m && m.d);
  let open = false;

  host.classList.add('chart');
  host.innerHTML = `
    <div class="chtop">
      <div class="legend" data-legend></div>
      <div class="chbtns">
        <div class="ranges" data-ranges></div>
        <button class="cfgbtn" type="button" data-cfg aria-expanded="false">지표 · 기간
          <svg class="ic" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>
        </button>
      </div>
    </div>
    <div class="cfgpop" data-pop hidden></div>
    <div class="cbody">
      <div class="cplot" data-plot style="height:${spec.height || 340}px">
        <div class="cxr" data-cxr></div>
        <div class="cxline" data-cross hidden></div>
        <div class="ctip" data-tip hidden></div>
      </div>
      <div class="csub" data-vol hidden style="height:62px"><span class="sl">거래량</span></div>
      <div class="csub" data-rsi hidden style="height:82px"><span class="sl">RSI(14일)</span></div>
      <div class="cx" data-xaxis></div>
    </div>
    <div class="cfoot"><span data-asof></span><span data-src></span></div>
    ${spec.note ? `<p class="note cnote">${spec.note}</p>` : ''}`;

  const $ = (sel) => host.querySelector(sel);
  const plot = $('[data-plot]');
  const pop = $('[data-pop]');
  const cfgBtn = $('[data-cfg]');

  // ---------- 계산 ----------
  function windowIndices() {
    if (!series.length) return { a: 0, b: -1 };
    const last = series[series.length - 1].d;
    if (state.range === 'ALL') return { a: 0, b: series.length - 1 };
    const days = RANGE_DAYS[state.range] || 366;
    const t = new Date(last + 'T00:00:00Z');
    t.setUTCDate(t.getUTCDate() - days);
    const cut = t.toISOString().slice(0, 10);
    let a = 0;
    for (let i = 0; i < series.length; i++) { if (series[i].d >= cut) { a = i; break; } }
    return { a, b: series.length - 1 };
  }

  function indicators() {
    const vals = series.map((p) => p.v);
    const mas = {};
    for (const p of [20, 40, 60, 120, 200]) if (state.ma[p]) mas[p] = sma(vals, p);
    const boll = state.boll ? bollinger(vals, 20, 2) : null;
    const rs = state.rsi ? rsi(vals, 14) : null;
    return { mas, boll, rsi: rs };
  }

  function draw() {
    const { a, b } = windowIndices();
    const nPts = b - a + 1;
    if (nPts < 2) {
      plot.innerHTML = '<div class="loading">차트를 그릴 만큼의 자료가 없습니다.</div>';
      return;
    }
    const ind = indicators();
    const view = series.slice(a, b + 1);
    const X = (i) => (nPts === 1 ? 0 : ((i - a) / (nPts - 1)) * 1000);

    // Y 범위 — 가격 + 켜진 보조지표
    let lo = Infinity, hi = -Infinity;
    for (let i = a; i <= b; i++) {
      lo = Math.min(lo, series[i].v); hi = Math.max(hi, series[i].v);
      for (const p of Object.keys(ind.mas)) {
        const v = ind.mas[p][i]; if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      }
      if (ind.boll) {
        for (const v of [ind.boll.up[i], ind.boll.lo[i]]) if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      }
    }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    const span = (hi - lo) || Math.abs(hi) * 0.01 || 1;
    lo -= span * 0.08; hi += span * 0.08;
    const Y = (v) => (1 - (v - lo) / (hi - lo)) * 400;

    // 눈금
    let grid = '';
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const v = lo + (hi - lo) * i / ticks;
      const top = (1 - i / ticks) * 100;
      grid += `<div class="gl" style="top:${top.toFixed(2)}%"><span>${fmtV(v)}${unit && Math.abs(v) > 1000 ? '' : ''}</span></div>`;
    }

    // 선
    const strided = [];
    const step = nPts > 1400 ? Math.ceil(nPts / 1400) : 1;
    for (let i = a; i <= b; i += step) strided.push({ i, y: series[i].v });
    if (strided[strided.length - 1]?.i !== b) strided.push({ i: b, y: series[b].v });
    const pricePts = strided.map((p, i) => `${i === 0 ? 'M' : 'L'}${X(p.i).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
    // 면적은 시작·끝을 바닥으로 닫는다
    const areaPts = pricePts + `L${X(b).toFixed(1)},410L${X(a).toFixed(1)},410Z`;

    let lines = '';
    for (const p of [200, 120, 60, 20, 40]) {
      if (!ind.mas[p]) continue;
      const pts = [];
      for (let i = a; i <= b; i += step) if (ind.mas[p][i] !== null) pts.push({ i, y: ind.mas[p][i] });
      if (ind.mas[p][b] !== null && pts[pts.length - 1]?.i !== b) pts.push({ i: b, y: ind.mas[p][b] });
      if (pts.length < 2) continue;
      // 실선(20/40일)은 가격선과 같은 그리기 애니메이션(.pdraw),
      // 점선(60/120/200일)은 대시 패턴을 유지해야 해서 같은 길이의 페이드인(.pfade).
      const solid = !MA_DASH[p];
      lines += `<path ${solid ? 'class="pdraw" pathLength="1"' : 'class="pfade"'} d="${path(pts, X, Y)}" style="fill:none;stroke:${MA_COLORS[p]}" stroke-width="${MA_W[p]}"
        ${MA_DASH[p] ? `stroke-dasharray="${MA_DASH[p]}"` : ''} vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
    }
    let band = '';
    if (ind.boll) {
      const upPts = [], loPts = [];
      for (let i = a; i <= b; i += step) {
        if (ind.boll.up[i] !== null) { upPts.push({ i, y: ind.boll.up[i] }); loPts.push({ i, y: ind.boll.lo[i] }); }
      }
      if (upPts.length > 1) {
        const up = upPts.map((p) => `${X(p.i).toFixed(1)},${Y(p.y).toFixed(1)}`);
        const lo = loPts.map((p) => `${X(p.i).toFixed(1)},${Y(p.y).toFixed(1)}`).reverse();
        band = `<polygon class="pfade" points="${up.concat(lo).join(' ')}" style="fill:var(--ink);fill-opacity:.05" stroke="none"/>
          <path class="pfade" d="M${up.join('L')}" style="fill:none;stroke:var(--line-2)" stroke-width="1" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>
          <path class="pfade" d="M${loPts.map((p) => `${X(p.i).toFixed(1)},${Y(p.y).toFixed(1)}`).join('L')}" style="fill:none;stroke:var(--line-2)" stroke-width="1" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>`;
      }
    }

    // 사건 표시
    let mk = '';
    marks.forEach((m, idx) => {
      let at = -1;
      for (let i = b; i >= a; i--) { if (series[i].d <= m.d) { at = i; break; } }
      if (at < 0) return;
      const x = X(at) / 10;
      const y = Y(series[at].v) / 400 * 100;
      const side = (x > 80 ? 'end' : '') + (x < 10 ? ' start' : '') + (y > 78 ? ' above' : '');
      mk += `<div class="cmk ${side}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%"><span class="no">${m.n ?? idx + 1}</span>
        ${m.label ? `<span class="lb"><b>${m.label}</b>${m.sub || ''}</span>` : ''}</div>`;
    });

    plot.innerHTML = `${grid}
      <svg viewBox="0 0 1000 400" preserveAspectRatio="none" aria-hidden="true">
        <path d="${areaPts}" style="fill:var(--ink);fill-opacity:.035" stroke="none"/>
        ${band}
        <path class="pdraw" pathLength="1" d="${pricePts}" style="fill:none;stroke:var(--ink)" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
        ${lines}
      </svg>${mk}
      <div class="cxr" data-cxr></div><div class="cxline" data-cross hidden></div>
      <div class="ctip" data-tip hidden></div>`;

    // x축
    const xa = $('[data-xaxis]');
    const labels = [];
    const count = 6;
    for (let i = 0; i < count; i++) {
      const idx = a + Math.round((nPts - 1) * i / (count - 1));
      labels.push({ idx, d: series[idx].d });
    }
    xa.innerHTML = labels.map((l, i) => {
      const left = (i / (count - 1)) * 100;
      const fmt = (state.range === '1M' || state.range === '3M') ? dShort(l.d)
        : (state.range === '6M' || state.range === '1Y') ? `${l.d.slice(2, 4)}.${l.d.slice(5, 7)}`
          : `${l.d.slice(0, 4)}.${l.d.slice(5, 7)}`;
      return `<span style="left:${left}%">${fmt}</span>`;
    }).join('');

    // 거래량
    const vol = $('[data-vol]');
    if (state.vol && series.some((p) => Number.isFinite(p.n))) {
      vol.hidden = false;
      const groups = Math.max(40, Math.min(160, Math.floor(plot.clientWidth / 6) || 100));
      const per = Math.max(1, Math.ceil(nPts / groups));
      const bars = [];
      for (let i = a; i <= b; i += per) {
        let total = 0, cnt = 0, firstV = null, lastV = null;
        for (let j = i; j < Math.min(b + 1, i + per); j++) {
          if (Number.isFinite(series[j].n)) total += series[j].n;
          if (firstV === null) firstV = series[j].v;
          lastV = series[j].v;
          cnt++;
        }
        bars.push({ i, total, up: lastV >= firstV });
      }
      const vmax = Math.max(...bars.map((x) => x.total), 1);
      vol.innerHTML = `<span class="sl">거래량</span><svg class="pfade" viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        ${bars.map((bar) => {
        const w = Math.max(0.6, (per / nPts) * 1000 * 0.72);
        const h = (bar.total / vmax) * 92;
        const x = X(bar.i) - w / 2;
        return `<rect x="${x.toFixed(1)}" y="${(100 - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" style="fill:${bar.up ? 'var(--up)' : 'var(--down)'}" fill-opacity=".28"/>`;
      }).join('')}</svg>`;
    } else { vol.hidden = true; vol.innerHTML = ''; }

    // RSI
    const rsiEl = $('[data-rsi]');
    if (state.rsi && ind.rsi) {
      rsiEl.hidden = false;
      const pts = [];
      for (let i = a; i <= b; i += step) if (ind.rsi[i] !== null) pts.push({ i, y: ind.rsi[i] });
      if (pts.length > 1) {
        rsiEl.innerHTML = `<span class="sl">RSI(14일)</span>
          <div class="gl" style="top:30%"><span>70</span></div>
          <div class="gl" style="top:70%"><span>30</span></div>
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
            <path class="pdraw" pathLength="1" d="${pts.map((p) => `${X(p.i).toFixed(1)},${(100 - p.y).toFixed(1)}`).join('L')}" style="fill:none;stroke:var(--sub)" stroke-width="1" vector-effect="non-scaling-stroke"/>
          </svg>`;
      } else { rsiEl.innerHTML = '<span class="sl">RSI(14일)</span><span class="note" style="position:absolute;left:0;top:20px">자료가 짧아 표시할 수 없습니다</span>'; }
    } else { rsiEl.hidden = true; rsiEl.innerHTML = ''; }

    // 범례 (마지막 값 기준)
    const last = series[b];
    const items = [`<span class="lg"><i style="border-color:var(--ink)"></i>가격<b>${fmtV(last.v)}${unit}</b></span>`];
    for (const p of [20, 40, 60, 120, 200]) {
      if (!state.ma[p]) continue;
      const v = ind.mas[p]?.[b];
      items.push(`<span class="lg"><i style="border-color:${MA_COLORS[p]}"></i>${p}일선<b>${v === null || v === undefined ? '—' : fmtV(v) + unit}</b></span>`);
    }
    if (state.boll) items.push(`<span class="lg"><i style="border-color:var(--line-2);border-top-style:dashed"></i>볼린저 20,2</span>`);
    if (state.rsi) items.push(`<span class="lg">RSI<b>${ind.rsi[b] === null ? '—' : ind.rsi[b].toFixed(1)}</b></span>`);
    $('[data-legend]').innerHTML = items.join('');

    // 기간 버튼
    $('[data-ranges]').innerHTML = RANGES.filter(([k]) => {
      if (k === 'ALL') return true;
      const first = series[0].d;
      const lastD = series[series.length - 1].d;
      const span = (new Date(lastD) - new Date(first)) / 86400000;
      return span >= (RANGE_DAYS[k] || 0) * 0.55;
    }).map(([k, label]) => `<button type="button" data-range="${k}" class="${state.range === k ? 'on' : ''}">${label}</button>`)
      .join('') + (RANGES.some(([k]) => k === state.range) ? '' : '');

    $('[data-asof]').textContent = `${series[a].d.replace(/-/g, '.')} – ${series[b].d.replace(/-/g, '.')} · ${nPts.toLocaleString()}개 지점`;
    $('[data-src]').textContent = spec.source || '';
    // 기간이 바뀔 때마다(초기 그리기 포함) 바깥 화면에 알린다 — 섹션 제목·요약이
    // 차트와 같은 기간을 가리키게 한다. 콜백이 없으면 아무 일도 일어나지 않는다.
    if (typeof spec.onRange === 'function') spec.onRange(state.range, { from: series[a].d, to: series[b].d, count: nPts });
    bindHover(a, b, ind, X, Y, lo, hi);
    drawLegendForRange();
  }

  function drawLegendForRange() { /* 범례는 draw에서 채운다 */ }

  // ---------- 호버·터치 ----------
  let hoverState = null;
  function bindHover(a, b, ind, X, Y, lo, hi) {
    const cxr = plot.querySelector('[data-cxr]');
    const cross = plot.querySelector('[data-cross]');
    const tip = plot.querySelector('[data-tip]');
    if (!cxr) return;
    const nPts = b - a + 1;
    hoverState = { a, b, ind, X, Y, lo, hi, nPts, cross, tip, cxr };
    const move = (ev) => {
      const rect = plot.getBoundingClientRect();
      const px = Math.max(0, Math.min(rect.width, (ev.clientX ?? ev.touches?.[0]?.clientX ?? 0) - rect.left));
      const idx = a + Math.round((px / rect.width) * (nPts - 1));
      showAt(idx, px, rect);
    };
    cxr.addEventListener('pointermove', move);
    cxr.addEventListener('pointerdown', move);
    cxr.addEventListener('pointerleave', () => {
      cross.hidden = true;
      tip.classList.remove('on');
      clearTimeout(tipHideT);
      tipHideT = setTimeout(() => { tip.hidden = true; }, 180);
      if (hoverDots) hoverDots.forEach((d) => d.remove());
    });
  }

  let hoverDots = [];
  let tipHideT = 0; // 툴팁 페이드아웃이 끝난 뒤 hidden 처리
  function showAt(idx, px, rect) {
    if (!hoverState) return;
    const { a, b, ind, X, Y, nPts, cross, tip } = hoverState;
    idx = Math.max(a, Math.min(b, idx));
    const xPct = (X(idx) / 1000) * 100;
    cross.style.left = xPct + '%'; cross.hidden = false;
    const s = series[idx];
    const rows = [['가격', `${fmtV(s.v)}${unit}`]];
    for (const p of [20, 40, 60, 120, 200]) {
      if (!state.ma[p]) continue;
      const v = ind.mas[p]?.[idx];
      rows.push([`${p}일선`, v === null || v === undefined ? '—' : fmtV(v) + unit]);
    }
    if (state.boll) {
      const u = ind.boll.up[idx], l = ind.boll.lo[idx];
      if (u !== null && u !== undefined) rows.push(['볼린저 상·하', `${fmtV(u)} / ${fmtV(l)}`]);
    }
    if (state.rsi) rows.push(['RSI', ind.rsi[idx] === null ? '—' : ind.rsi[idx].toFixed(1)]);
    if (state.vol && Number.isFinite(s.n)) rows.push(['거래량', n(s.n, 0)]);

    // 점 표시
    hoverDots.forEach((d) => d.remove());
    hoverDots = [];
    const dots = [[s.v, 'var(--ink)']];
    for (const p of [20, 40, 60, 120, 200]) {
      if (state.ma[p] && ind.mas[p]?.[idx] !== null && ind.mas[p]?.[idx] !== undefined) dots.push([ind.mas[p][idx], MA_COLORS[p]]);
    }
    for (const [v, c] of dots) {
      const el = document.createElement('div');
      el.className = 'cdot';
      el.style.left = xPct + '%';
      el.style.top = (Y(v) / 400) * 100 + '%';
      el.style.background = c;
      plot.appendChild(el);
      hoverDots.push(el);
    }

    tip.innerHTML = `<b>${s.d.replace(/-/g, '.')}${idx === series.length - 1 ? ' · 최근' : ''}</b>` +
      rows.map(([k, v]) => `<div class="tr"><span>${k}</span><span>${v}</span></div>`).join('');
    clearTimeout(tipHideT);
    tip.hidden = false;
    const tw = tip.offsetWidth || 150;
    const left = xPct / 100 * rect.width;
    tip.style.left = Math.min(Math.max(4, left + 14), rect.width - tw - 4) + 'px';
    tip.style.top = '8px';
    tip.classList.add('on'); // offsetWidth를 읽은 뒤라 전이가 적용된다
  }

  // ---------- 설정 패널 ----------
  function renderPop() {
    const has = (p) => series.length > p * 0.8;
    pop.innerHTML = `
      <div class="r"><span class="lb">기간</span><div class="tg">
        ${RANGES.map(([k, l]) => `<button type="button" data-set="range" data-v="${k}" class="${state.range === k ? 'on' : ''}">${l}</button>`).join('')}
      </div></div>
      <div class="r"><span class="lb">이동평균선</span><div class="tg">
        ${[20, 40, 60, 120, 200].map((p) => `<button type="button" data-set="ma" data-v="${p}" class="${state.ma[p] ? 'on' : ''}" ${has(p) ? '' : 'disabled title="자료가 짧습니다"'}>${p}일</button>`).join('')}
      </div></div>
      <div class="r"><span class="lb">보조지표</span><div class="tg">
        <button type="button" data-set="boll" class="${state.boll ? 'on' : ''}" ${has(20) ? '' : 'disabled'}>볼린저밴드</button>
        <button type="button" data-set="rsi" class="${state.rsi ? 'on' : ''}" ${has(15) ? '' : 'disabled'}>RSI</button>
        <button type="button" data-set="vol" class="${state.vol ? 'on' : ''}">거래량</button>
      </div></div>
      <div class="r"><span class="lb"></span><div class="tg"><button type="button" data-set="reset">기본값(40일선)으로</button></div></div>
      <p class="tip">${tip('40일 이동평균선은 기본으로 켜 둡니다. 설정은 이 브라우저에 저장됩니다.', 'tip-d', '차트 설정')}</p>`;
    pop.hidden = !open;
    cfgBtn.classList.toggle('open', open);
    cfgBtn.setAttribute('aria-expanded', String(open));
  }

  host.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t === cfgBtn) { open = !open; renderPop(); return; }
    if (t.dataset.range) {
      state.range = t.dataset.range; persist(); renderPop(); draw(); return;
    }
    const set = t.dataset.set;
    if (!set) return;
    if (set === 'reset') {
      Object.assign(state, { range: '1Y', ma: { ...DEFAULTS.ma }, boll: false, rsi: false, vol: true });
    } else if (set === 'range') {
      state.range = t.dataset.v;
    } else if (set === 'ma') {
      const p = t.dataset.v;
      state.ma[p] = !state.ma[p];
    } else if (set === 'boll') state.boll = !state.boll;
    else if (set === 'rsi') state.rsi = !state.rsi;
    else if (set === 'vol') state.vol = !state.vol;
    persist(); renderPop(); draw();
  });

  function persist() {
    chartStore(key, { range: state.range, ma: state.ma, boll: state.boll, rsi: state.rsi, vol: state.vol });
  }

  document.addEventListener('pointerdown', (e) => {
    if (!open) return;
    if (!host.contains(e.target)) { open = false; renderPop(); }
  });

  renderPop();
  draw();
  window.addEventListener('resize', debounce(draw, 220));
  return { redraw: draw };
}

function debounce(fn, ms) {
  let t;
  return () => { clearTimeout(t); t = setTimeout(fn, ms); };
}
