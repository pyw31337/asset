// 렛츠에셋 v3-C — 공통 유틸리티(표시 형식 · SVG 차트 · 탭 · 토스트 · 통합 검색 모달)
// 시안(asset-redesign-v3)의 v3-core.js를 라이브 서비스용 ES 모듈로 옮기고,
// 검색 모달은 라이브 자료로 만든 색인(V3DATA.search)을 읽는다.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export const comma = (v, d = 0) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const pct = (v, d = 2, sign = true) => (v == null || !Number.isFinite(Number(v)) ? '—' : (Number(v) > 0 && sign ? '+' : Number(v) < 0 ? '−' : '') + Math.abs(Number(v)).toFixed(d) + '%');
export const cls = (v) => (v == null || !Number.isFinite(Number(v)) ? 'flat' : v > 0 ? 'up' : v < 0 ? 'down' : 'flat');
/** 만원 단위 → '12.0억' / '5,250만' (exact면 소수 둘째 자리) */
export function eok(man, exact) {
  if (man == null || !Number.isFinite(Number(man))) return '—';
  man = Number(man);
  if (Math.abs(man) >= 10000) return (man / 10000).toFixed(exact ? 2 : 1) + '억';
  return comma(Math.round(man)) + '만';
}
/** 억원 → 조 단위 */
export function jo(eokVal) {
  if (eokVal == null) return '—';
  if (Math.abs(eokVal) >= 10000) return (eokVal / 10000).toFixed(2) + '조';
  return comma(Math.round(eokVal)) + '억';
}
export function won(krw) {
  if (krw == null || !Number.isFinite(Number(krw))) return '—';
  krw = Number(krw);
  const neg = krw < 0 ? '−' : '';
  const a = Math.abs(krw);
  if (a >= 1e12) return neg + (a / 1e12).toFixed(2) + '조';
  if (a >= 1e8) return neg + (a / 1e8).toFixed(1) + '억';
  if (a >= 1e4) return neg + comma(Math.round(a / 1e4)) + '만';
  return neg + comma(Math.round(a));
}
export const int = (v) => comma(Math.round(Number(v) || 0));
export const num = (v, d = 0) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* 날짜 표기 — LDS §27 · docs/DATE_FORMAT.md
 *   dDot   → 2026.12.30 (수)   (긴 날짜, 화면에 날짜를 그대로 보일 때)
 *   dShort → 12.30            (차트 축·좁은 자리만)
 * 값은 YYYY-MM-DD · YYYYMMDD · ISO 일시. 해석 못 하면 빈 문자열. */
const V3C_DOW = ['일', '월', '화', '수', '목', '금', '토'];
function v3cDate(v) {
  const m = String(v || '').match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  return m ? { y: m[1], m: m[2], d: m[3], dow: V3C_DOW[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()] } : null;
}
export const dDot = (v) => { const t = v3cDate(v); return t ? `${t.y}.${t.m}.${t.d} (${t.dow})` : ''; };
export const dShort = (v) => { const t = v3cDate(v); return t ? `${t.m}.${t.d}` : ''; };
export const dShort4 = (v) => dShort(v);

/* ---------- SVG path helpers ---------- */
export function linePath(pts) {
  if (!pts.length) return '';
  let d = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i]; const q = pts[i - 1];
    if (p[1] == null || q[1] == null) { d += ' M' + p[0].toFixed(1) + ' ' + p[1].toFixed(1); continue; }
    const cx = (q[0] + p[0]) / 2;
    d += ' C' + cx.toFixed(1) + ' ' + q[1].toFixed(1) + ' ' + cx.toFixed(1) + ' ' + p[1].toFixed(1) + ' ' + p[0].toFixed(1) + ' ' + p[1].toFixed(1);
  }
  return d;
}
export function smoothPath(pts) {
  let out = ''; let seg = [];
  const flush = () => { if (!seg.length) return; out += ' ' + linePath(seg); seg = []; };
  pts.forEach((p) => { if (p[1] == null || Number.isNaN(p[1])) { flush(); return; } seg.push(p); });
  flush();
  return out.trim();
}

/** 40일선 면적 차트 — cfg: {dates, close, ma, w, h, id, pad, stroke, fillA, fillB, fillOpacity, maColor, fmtY, xTickCount, strokeWidth, axis} */
export function areaChart(cfg) {
  const w = cfg.w || 900; const h = cfg.h || 360;
  const pad = Object.assign({ t: 16, r: 16, b: 26, l: 12 }, cfg.pad || {});
  const cw = w - pad.l - pad.r; const ch = h - pad.t - pad.b;
  const vals = [].concat(cfg.close || [], (cfg.ma || []).filter((v) => v != null));
  if (!vals.length) return '';
  let lo = Math.min(...vals); let hi = Math.max(...vals);
  const span = (hi - lo) || 1;
  lo -= span * (cfg.padY == null ? 0.06 : cfg.padY); hi += span * (cfg.padY == null ? 0.06 : cfg.padY);
  const n = (cfg.close || []).length;
  const X = (i) => pad.l + (n <= 1 ? cw / 2 : (i / (n - 1)) * cw);
  const Y = (v) => pad.t + ch - ((v - lo) / (hi - lo)) * ch;
  const cPts = (cfg.close || []).map((v, i) => [X(i), v == null ? null : Y(v)]);
  const mPts = (cfg.ma || []).map((v, i) => [X(i), v == null ? null : Y(v)]);
  const id = (cfg.id || 'ch') + '-' + Math.random().toString(36).slice(2, 7);
  let grid = '';
  if (cfg.grid !== false) {
    const yt = cfg.yTicks || 4;
    for (let i = 0; i <= yt; i++) {
      const y = pad.t + (i / yt) * ch;
      const v = hi - (i / yt) * (hi - lo);
      grid += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(120,130,150,.18)" stroke-width="1" ${i === yt ? '' : 'stroke-dasharray="2 5"'}/>`;
      if (cfg.axis !== false) grid += `<text x="${w - pad.r}" y="${(y - 5).toFixed(1)}" text-anchor="end" font-size="11" fill="rgba(120,130,150,.75)" font-weight="600">${cfg.fmtY ? cfg.fmtY(v) : comma(Math.round(v))}</text>`;
    }
  }
  let xl = '';
  if (cfg.axis !== false && cfg.dates && cfg.dates.length === n && n > 2) {
    const k = cfg.xTickCount || 4;
    for (let j = 0; j < k; j++) {
      const i = Math.round(j * (n - 1) / (k - 1));
      xl += `<text x="${X(i).toFixed(1)}" y="${h - 7}" text-anchor="${j === 0 ? 'start' : j === k - 1 ? 'end' : 'middle'}" font-size="11" fill="rgba(120,130,150,.75)" font-weight="600">${esc(String(cfg.dates[i]).slice(2).replace('-', '.'))}</text>`;
    }
  }
  const lineD = smoothPath(cPts);
  const maD = cfg.ma && cfg.ma.some((v) => v != null) ? smoothPath(mPts) : '';
  const areaD = lineD + ` L${X(n - 1).toFixed(1)} ${(pad.t + ch).toFixed(1)} L${X(0).toFixed(1)} ${(pad.t + ch).toFixed(1)} Z`;
  const last = cPts.filter((p) => p[1] != null).slice(-1)[0];
  const sw = cfg.strokeWidth || 2.4;
  return `<svg class="v2-chart" viewBox="0 0 ${w} ${h}" width="100%" preserveAspectRatio="none" role="img" aria-label="${esc(cfg.label || '가격 추이 차트')}">
    <defs><linearGradient id="${id}-fill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${cfg.fillA || cfg.stroke || '#2563EB'}" stop-opacity="${cfg.fillOpacity == null ? 0.3 : cfg.fillOpacity}"/>
      <stop offset="1" stop-color="${cfg.fillB || cfg.stroke || '#2563EB'}" stop-opacity="0"/>
    </linearGradient></defs>
    ${grid}${xl}
    <path d="${areaD}" fill="url(#${id}-fill)"/>
    ${maD ? `<path d="${maD}" fill="none" stroke="${cfg.maColor || '#F59E0B'}" stroke-width="${cfg.maWidth || 1.8}" stroke-dasharray="6 5" stroke-linecap="round" opacity=".95"/>` : ''}
    <path d="${lineD}" fill="none" stroke="${cfg.stroke || '#2563EB'}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
    ${last ? `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="${cfg.dotR || 4.2}" fill="${cfg.stroke || '#2563EB'}" stroke="#fff" stroke-width="2"/>` : ''}
  </svg>`;
}

export function sparkArea(data, opt = {}) {
  const w = opt.w || 120; const h = opt.h || 34;
  const k = opt.cls || 'flat';
  const d = (data || []).filter((v) => v != null);
  if (d.length < 2) return '';
  const lo = Math.min(...d); const hi = Math.max(...d); const sp = (hi - lo) || 1;
  const pts = data.map((v, i) => [i / (data.length - 1) * w, h - 2 - ((v - lo) / sp) * (h - 4)]);
  const line = smoothPath(pts);
  const area = line + ' L' + w.toFixed(1) + ' ' + h.toFixed(1) + ' L0 ' + h.toFixed(1) + ' Z';
  const gid = 'sa' + Math.random().toString(36).slice(2, 8);
  return '<svg class="sparkv ' + k + '" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" preserveAspectRatio="none" aria-hidden="true">'
    + '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".22"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>'
    + '<path d="' + area + '" fill="url(#' + gid + ')"/><path d="' + line + '" fill="none" stroke="currentColor" stroke-width="' + (opt.sw || 2) + '" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

export function tablist(box, attr, cb) {
  if (!box) return;
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button[' + attr + ']');
    if (!b) return;
    [...box.querySelectorAll('button[' + attr + ']')].forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b ? 'true' : 'false'); });
    cb(b.getAttribute(attr), b);
  });
}

export function toast(msg) {
  let t = document.getElementById('axToast');
  if (!t) { t = document.createElement('div'); t.id = 'axToast'; t.className = 'ax-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2400);
}

export function countUp(el, to, dur = 900, fmt = (v) => comma(Math.round(v))) {
  const t0 = performance.now();
  function step(t) {
    const k = Math.min(1, (t - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(lerp(0, to, e));
    if (k < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

/** 스크롤 등장(.rv) — 관찰만 하고 실패해도 콘텐츠는 그대로 보인다. */
export function reveal(root = document) {
  const els = $$('.rv', root);
  if (!('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return () => {}; }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
  }, { rootMargin: '0px 0px -8% 0px' });
  els.forEach((e) => io.observe(e));
  return () => io.disconnect();
}

/* ---------- 통합 검색 모달 ---------- */
let searchIndex = null;
export function setSearchIndex(items) { searchIndex = items || []; }
export function getSearchIndex() { return searchIndex || []; }

function injectModal() {
  if ($('#searchModal')) return;
  const el = document.createElement('div');
  el.id = 'searchModal';
  el.className = 'ax-modal';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', '통합 검색');
  el.innerHTML = `<div class="ax-modal-veil" data-search-close></div>
    <div class="ax-modal-panel">
      <div class="ax-modal-bar">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
        <input id="searchInput" type="search" autocomplete="off" placeholder="종목 · 단지 · 구 · 인물 · 공시 검색" aria-label="검색어">
        <kbd>ESC</kbd>
      </div>
      <div class="ax-res" id="searchResults" role="listbox"></div>
    </div>`;
  document.body.appendChild(el);
  const input = $('#searchInput', el);
  input.addEventListener('input', () => renderResults(input.value));
  el.addEventListener('click', (e) => { if (e.target.closest('[data-search-close]')) closeSearch(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSearch();
    if (e.key === 'Enter') { const first = $('#searchResults .ax-res-row'); if (first) first.click(); }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); }
    if (e.key === 'Escape' && !el.hidden) closeSearch();
  });
}

function renderResults(q) {
  const box = $('#searchResults');
  if (!box) return;
  const all = getSearchIndex();
  q = (q || '').trim().toLowerCase();
  const list = (q ? all.filter((it) => (it.n + ' ' + it.t + ' ' + (it.s || '') + ' ' + (it.u || '')).toLowerCase().includes(q)) : all).slice(0, 14);
  if (!list.length) { box.innerHTML = '<div class="ax-res-empty">결과 없음</div>'; return; }
  box.innerHTML = list.map((it) => {
    const val = it.v != null ? (it.t === '지역' || it.t === '단지' ? eok(it.v, it.t === '지역' ? true : false) : (it.t === '지표' || it.t === '종목' ? num(it.v, it.v >= 1000 ? 0 : 2) + (it.u && it.u !== 'pt' ? (it.u === '$' ? '$' : ' ' + it.u) : '') : num(it.v, it.v >= 1000 ? 0 : 1) + (it.u ? ' ' + it.u : ''))) : '';
    const chg = it.c != null ? `<i class="${cls(it.c)}">${pct(it.c)}</i>` : '';
    return `<button class="ax-res-row" type="button" data-href="${esc(it.href || '#')}"><span class="ax-res-t">${esc(it.t)}</span><b class="ax-res-n">${esc(it.n)} <small>${esc(it.s || '')}</small></b><span class="ax-res-v">${val} ${chg}</span></button>`;
  }).join('');
  $$('.ax-res-row', box).forEach((b) => b.addEventListener('click', () => {
    closeSearch();
    const h = b.getAttribute('data-href');
    if (h && h !== '#') location.hash = h.replace(/^#/, '#');
  }));
}

export function openSearch(initial = '') {
  injectModal();
  const el = $('#searchModal');
  el.hidden = false;
  requestAnimationFrame(() => el.classList.add('open'));
  const input = $('#searchInput');
  input.value = initial || '';
  renderResults(initial || '');
  setTimeout(() => input.focus(), 40);
}
export function closeSearch() {
  const el = $('#searchModal');
  if (!el) return;
  el.classList.remove('open');
  el.hidden = true;
}
