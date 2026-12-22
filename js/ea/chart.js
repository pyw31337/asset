// 차트 엔진 하나 — 주식·ETF·지표·내 자산 추이·부동산 시세가 모두 이 함수로 그린다.
// SVG(선명한 선, 호버 십자선, 매수·매도 표식, 이동평균선). 외부 라이브러리 없음.
import { esc, n, pct, MINUS, tone } from './core.js';

export const RANGES = [['1M', 1], ['3M', 3], ['6M', 6], ['1Y', 12], ['3Y', 36], ['5Y', 60], ['전체', 0]];

export function sliceRange(rows, months) {
  if (!months || rows.length < 2) return rows;
  const last = rows[rows.length - 1].d;
  const t = new Date(last + 'T00:00:00Z'); t.setUTCMonth(t.getUTCMonth() - months);
  const from = t.toISOString().slice(0, 10);
  const i = rows.findIndex((r) => r.d >= from);
  return i <= 0 ? rows : rows.slice(i - 1 >= 0 ? i - 1 : 0);
}

export function sma(rows, w) {
  const out = new Array(rows.length).fill(null); let s = 0;
  for (let i = 0; i < rows.length; i += 1) {
    s += rows[i].v; if (i >= w) s -= rows[i - w].v;
    if (i >= w - 1) out[i] = s / w;
  }
  return out;
}

function niceTicks(lo, hi, count = 4) {
  if (!(hi > lo)) return [lo];
  const step0 = (hi - lo) / count; const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || step0;
  const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(v);
  return out;
}

/**
 * line(box, opts)
 *  series: [{ name, rows:[{d,v}], color, dash?, area?, w? }]  — 첫 시리즈가 주선
 *  fmt: 값 → 문자열, markers: [{d, side:'B'|'S', label}], height
 * 반환: { destroy }
 */
export function line(box, opts) {
  const series = (opts.series || []).filter((s) => s.rows && s.rows.length > 1);
  if (!series.length) { box.innerHTML = '<div class="chart-empty">표시할 시세 기록이 없습니다.</div>'; return { destroy() {} }; }
  const H = opts.height || 280; const fmt = opts.fmt || ((v) => n(v, 2));
  let W = box.clientWidth || 640;
  const padL = 8; const padR = 58; const padT = 10; const padB = 22;
  const all = series.flatMap((s) => s.rows);
  const dates = [...new Set(all.map((r) => r.d))].sort();
  // 가로축은 자료 순번이 아니라 실제 날짜 간격 — 거래가 뜸한 단지의 공백이 그대로 보인다
  const ms = dates.map((d) => Date.parse(d)); const t0 = ms[0]; const tSpan = ms[ms.length - 1] - t0;
  const longSpan = tSpan > 550 * 86400000;
  const nearest = (t) => { let a = 0; let b = ms.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (ms[m] <= t) a = m; else b = m; } return t - ms[a] <= ms[b] - t ? a : b; };
  let lo = Infinity; let hi = -Infinity;
  for (const s of series) for (const r of s.rows) { if (r.v < lo) lo = r.v; if (r.v > hi) hi = r.v; }
  if (opts.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const span = hi - lo || Math.abs(hi) || 1; lo -= span * 0.06; hi += span * 0.06;
  const ticks = niceTicks(lo, hi, 4);

  function render() {
    W = box.clientWidth || W;
    const iw = W - padL - padR; const ih = H - padT - padB;
    const X = (d) => padL + (tSpan > 0 ? ((Date.parse(d) - t0) / tSpan) * iw : 0);
    const Y = (v) => padT + (1 - (v - lo) / (hi - lo)) * ih;
    const grid = ticks.map((t) => `<line class="gl" x1="${padL}" x2="${W - padR}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}"/><text class="ax" x="${W - padR + 6}" y="${(Y(t) + 3.5).toFixed(1)}">${esc(fmt(t, true))}</text>`).join('');
    const xl = []; const nx = W < 520 ? 3 : 5;
    for (let i = 0; i < nx; i += 1) { const d = new Date(t0 + (tSpan * i) / (nx - 1)).toISOString().slice(0, 10); xl.push(`<text class="ax" x="${X(d).toFixed(1)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === nx - 1 ? 'end' : 'middle'}">${esc((longSpan ? d.slice(0, 7) : d.slice(2)).replace(/-/g, '.'))}</text>`); }
    const paths = series.map((s, si) => {
      const pts = s.rows.map((r) => `${X(r.d).toFixed(1)},${Y(r.v).toFixed(1)}`);
      const dstr = 'M' + pts.join('L');
      const area = s.area && si === 0 ? `<path class="ar" d="${dstr}L${X(s.rows[s.rows.length - 1].d).toFixed(1)},${(padT + ih).toFixed(1)}L${X(s.rows[0].d).toFixed(1)},${(padT + ih).toFixed(1)}Z" fill="${s.color}"/>` : '';
      return `${area}<path d="${dstr}" fill="none" stroke="${s.color}" stroke-width="${s.w || (si === 0 ? 2 : 1.4)}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ''} stroke-linejoin="round" stroke-linecap="round"/>`;
    }).join('');
    const last = series[0].rows[series[0].rows.length - 1];
    const lastTag = `<g class="lt"><rect x="${W - padR + 2}" y="${(Y(last.v) - 9).toFixed(1)}" width="${padR - 4}" height="18" rx="4" fill="${series[0].color}"/><text x="${W - padR + 6}" y="${(Y(last.v) + 4).toFixed(1)}" fill="#fff">${esc(fmt(last.v, true))}</text></g>`;
    const marks = (opts.markers || []).map((m) => {
      const base = series[0].rows; let r = null;
      for (let i = base.length - 1; i >= 0; i -= 1) if (base[i].d <= m.d) { r = base[i]; break; }
      if (!r || m.d < base[0].d) return '';
      const x = X(r.d); const y = Y(r.v); const b = m.side === 'B';
      return `<g class="mk ${b ? 'mk-b' : 'mk-s'}"><title>${esc((b ? '매수 ' : '매도 ') + m.d + (m.label ? ' · ' + m.label : ''))}</title><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6"/><text x="${x.toFixed(1)}" y="${(y + 3.4).toFixed(1)}" text-anchor="middle">${b ? '매' : '도'}</text></g>`;
    }).join('');
    box.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(opts.label || '가격 추이 차트')}">${grid}${xl.join('')}${paths}${marks}${lastTag}<g class="hv" style="display:none"><line y1="${padT}" y2="${padT + ih}"/><g class="dots"></g></g></svg><div class="tip" hidden></div>`;
    const svg = box.querySelector('svg'); const hv = svg.querySelector('.hv'); const dots = hv.querySelector('.dots'); const tip = box.querySelector('.tip');
    const bys = series.map((s) => new Map(s.rows.map((r) => [r.d, r.v])));
    function at(clientX) {
      const rect = svg.getBoundingClientRect();
      const x = ((clientX - rect.left) / rect.width) * W;
      const d = dates[nearest(t0 + ((x - padL) / iw) * tSpan)]; const px = X(d);
      hv.style.display = ''; hv.querySelector('line').setAttribute('x1', px); hv.querySelector('line').setAttribute('x2', px);
      let dh = ''; let th = `<b>${esc(d)}</b>`;
      series.forEach((s, si) => {
        let v = bys[si].get(d);
        if (v === undefined) { const r = s.rows; let k = -1; for (let j = r.length - 1; j >= 0; j -= 1) if (r[j].d <= d) { k = j; break; } v = k >= 0 ? r[k].v : undefined; }
        if (v === undefined) return;
        dh += `<circle cx="${px.toFixed(1)}" cy="${Y(v).toFixed(1)}" r="3.6" fill="${s.color}" stroke="#fff" stroke-width="1.5"/>`;
        th += `<div><i style="background:${s.color}"></i>${esc(s.name)} <b>${esc(fmt(v))}</b></div>`;
      });
      dots.innerHTML = dh; tip.innerHTML = th; tip.hidden = false;
      const tw = tip.offsetWidth; const left = Math.min(Math.max(px - tw / 2, 0), W - tw);
      tip.style.left = left + 'px';
    }
    const off = () => { hv.style.display = 'none'; tip.hidden = true; };
    svg.addEventListener('pointermove', (e) => at(e.clientX));
    svg.addEventListener('pointerdown', (e) => at(e.clientX));
    svg.addEventListener('pointerleave', off);
  }
  render();
  let w0 = W; const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { const w = box.clientWidth; if (w && Math.abs(w - w0) > 4) { w0 = w; render(); } }) : null;
  if (ro) ro.observe(box);
  return { destroy() { if (ro) ro.disconnect(); } };
}

/** 작은 추세선(카드용). rows 는 숫자 배열. */
export function spark(vals, { w = 96, h = 28, up = null } = {}) {
  const v = (vals || []).filter((x) => Number.isFinite(x));
  if (v.length < 2) return '';
  const lo = Math.min(...v); const hi = Math.max(...v); const sp = hi - lo || 1;
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(h - 2 - ((x - lo) / sp) * (h - 4)).toFixed(1)}`).join(' ');
  const dir = up === null ? v[v.length - 1] - v[0] : up;
  return `<svg class="spark ${tone(dir)}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

/** 도넛 — 자산 배분. items: [{label, value, color}] */
export function donut(items, { size = 168, hole = 0.62, center = '' } = {}) {
  const tot = items.reduce((a, b) => a + b.value, 0);
  if (!(tot > 0)) return '';
  const r = size / 2; let a0 = -Math.PI / 2; const parts = [];
  for (const it of items) {
    const a1 = a0 + (it.value / tot) * Math.PI * 2; const big = a1 - a0 > Math.PI ? 1 : 0;
    const p = (a, rr) => `${(r + Math.cos(a) * rr).toFixed(2)},${(r + Math.sin(a) * rr).toFixed(2)}`;
    const R = r - 2; const rh = R * hole;
    if (items.length === 1) parts.push(`<circle cx="${r}" cy="${r}" r="${((R + rh) / 2).toFixed(1)}" fill="none" stroke="${it.color}" stroke-width="${(R - rh).toFixed(1)}"/>`);
    else parts.push(`<path d="M${p(a0, R)}A${R},${R} 0 ${big} 1 ${p(a1, R)}L${p(a1, rh)}A${rh},${rh} 0 ${big} 0 ${p(a0, rh)}Z" fill="${it.color}"><title>${esc(it.label)} ${(it.value / tot * 100).toFixed(1)}%</title></path>`);
    a0 = a1;
  }
  return `<div class="donut" style="width:${size}px;height:${size}px"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="자산 배분">${parts.join('')}</svg>${center ? `<div class="donut-c">${center}</div>` : ''}</div>`;
}

/** 막대(월별 거래량 등). rows: [{label, value}] */
export function bars(rows, { h = 70, fmt = (v) => n(v), color = 'var(--bar)' } = {}) {
  const mx = Math.max(...rows.map((r) => r.value), 0);
  if (!(mx > 0)) return '';
  return `<div class="bars" style="height:${h}px">${rows.map((r) => `<div class="bar" title="${esc(r.label)} ${esc(fmt(r.value))}"><i style="height:${Math.max(2, (r.value / mx) * 100).toFixed(0)}%;background:${color}"></i></div>`).join('')}</div>`;
}

/** 기간 수익률 표 한 줄을 만든다(rows: {d,v}). */
export function periodReturns(rows) {
  if (!rows || rows.length < 2) return [];
  const last = rows[rows.length - 1];
  const at = (months) => {
    const t = new Date(last.d + 'T00:00:00Z'); t.setUTCMonth(t.getUTCMonth() - months);
    const from = t.toISOString().slice(0, 10);
    if (from < rows[0].d) return null;
    let b = null; for (let i = rows.length - 1; i >= 0; i -= 1) if (rows[i].d <= from) { b = rows[i]; break; }
    return b ? (last.v / b.v - 1) * 100 : null;
  };
  // 올해 수익률은 지난해 마지막 종가가 기준이다(없으면 표시하지 않는다)
  const y0 = rows.findIndex((r) => r.d >= last.d.slice(0, 4) + '-01-01'); const ytdBase = y0 > 0 ? rows[y0 - 1] : null;
  return [['1주', null], ['1개월', 1], ['3개월', 3], ['6개월', 6], ['올해', 'ytd'], ['1년', 12], ['3년', 36], ['5년', 60]].map(([label, m]) => {
    if (label === '1주') { const t = new Date(last.d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - 7); const f = t.toISOString().slice(0, 10); let b = null; for (let i = rows.length - 1; i >= 0; i -= 1) if (rows[i].d <= f) { b = rows[i]; break; } return [label, b ? (last.v / b.v - 1) * 100 : null]; }
    if (m === 'ytd') return [label, ytdBase ? (last.v / ytdBase.v - 1) * 100 : null];
    return [label, at(m)];
  });
}

export { pct, MINUS };
