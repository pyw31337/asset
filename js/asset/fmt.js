// 표시 형식 — 숫자·퍼센트·금액·날짜. 음수 부호는 U+2212 로 통일한다.

export const MINUS = '\u2212';

export function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function n(v, dec = 0) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return v < 0 ? MINUS + s : s;
}

export function pct(v, dec = 2, sign = true) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const mark = v < 0 ? MINUS : (sign && v > 0 ? '+' : '');
  return mark + s + '%';
}

export function cls(v) {
  if (v === null || v === undefined || Number.isNaN(v) || v === 0) return 'flat';
  return v > 0 ? 'up' : 'down';
}

export function pctS(v, dec = 2) {
  return `<span class="${cls(v)}">${pct(v, dec)}</span>`;
}

// 만원 단위 부동산 금액 → 8억 3,500만
export function eok(man, short = false) {
  if (man === null || man === undefined || Number.isNaN(man)) return '—';
  man = Number(man);
  if (man < 0) return MINUS + eok(-man, short);
  if (man >= 10000) {
    const e = man / 10000;
    if (short) return `${e.toLocaleString('en-US', { maximumFractionDigits: 2 })}억`;
    const ei = Math.floor(e);
    const m = Math.round(man - ei * 10000);
    return m ? `${ei}억 ${m.toLocaleString('en-US')}만` : `${ei}억`;
  }
  return `${man.toLocaleString('en-US', { maximumFractionDigits: 0 })}만`;
}

export function wonShort(v, dec = 2) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const s = v < 0 ? MINUS : '';
  v = Math.abs(v);
  if (v >= 1e12) return `${s}${n(v / 1e12, dec)}조`;
  if (v >= 1e8) return `${s}${n(v / 1e8, v / 1e8 < 10 ? 1 : 0)}억`;
  if (v >= 1e4) return `${s}${n(v / 1e4, 0)}만`;
  return `${s}${n(v, 0)}`;
}

export function dShort(d) { return d ? d.slice(5).replace('-', '.') : '—'; }
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
/** LDS §27 — 2026.12.16 (수). 요일은 실제 날짜로 계산한다. 시각이 들어 있으면 뒤에 붙인다(2026.12.16 (수) 17:02:21). */
function ldsDate(v, short) {
  const m = String(v).match(/^(\d{4})[-.]?(\d{2})[-.]?(\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?))?/);
  if (!m) return String(v);
  const w = DOW[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  const t = m[4] ? ` ${m[4].length === 5 ? m[4] + ':00' : m[4]}` : '';
  return `${short ? m[1].slice(2) : m[1]}.${m[2]}.${m[3]} (${w})${t}`;
}
export function dDot(d) { return d ? ldsDate(d) : '—'; }
export function dd(s) { return s ? ldsDate(s) : '—'; }
export function ddShort(s) { return s ? ldsDate(s, true) : '—'; }

export function dKr(d) { return d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` : '—'; }
export function ymKr(ym) { return `${ym.slice(0, 4)}.${ym.slice(4, 6)}`; }

// ---------- 통화 표시 ----------
export const cur = { mode: 'KRW', fx: null };   // fx = 원/달러

export function setFx(rate) {
  if (rate && rate > 0) cur.fx = rate;
}

// native: 'KRW' | 'USD' | null(지수·pt 등 통화 없음)
export function money(v, native = 'KRW', dec) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  if (!native) return n(v, dec ?? (Math.abs(v) < 10 ? 2 : 2));
  if (native === 'KRW') {
    if (cur.mode === 'USD' && cur.fx) return '$' + n(v / cur.fx, dec ?? 2);
    return n(v, dec ?? 0) + '원';
  }
  // USD
  if (cur.mode === 'KRW' && cur.fx) return n(v * cur.fx, dec ?? 0) + '원';
  return '$' + n(v, dec ?? 2);
}

// 원화 금액(v원)을 현재 표시 통화로. 환율이 없으면 원화로 물러난다.
// (me.js의 합계·순자산처럼 fmt.money()를 거치지 않던 KRW 전용 표시용.)
export function moneyKr(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  if (cur.mode === 'USD' && cur.fx) return '$' + n(v / cur.fx, Math.abs(v / cur.fx) >= 10000 ? 0 : 2);
  return n(Math.round(v)) + '원';
}

// 만원 단위 부동산 금액을 현재 표시 통화로. 환율이 없으면 eok() 그대로.
export function eokKr(man) {
  if (man === null || man === undefined || Number.isNaN(man)) return '—';
  if (cur.mode === 'USD' && cur.fx) return '$' + n((Number(man) * 1e4) / cur.fx, 0);
  return eok(man);
}

export function big(v, native = 'KRW') {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  if (native === 'KRW') {
    if (cur.mode === 'USD' && cur.fx) return '$' + usdBig(v / cur.fx);
    return wonShort(v);
  }
  if (cur.mode === 'KRW' && cur.fx) return wonShort(v * cur.fx);
  return '$' + usdBig(v);
}

function usdBig(v) {
  const s = v < 0 ? MINUS : '';
  v = Math.abs(v);
  if (v >= 1e9) return `${s}${n(v / 1e9, 2)}B`;
  if (v >= 1e6) return `${s}${n(v / 1e6, 1)}M`;
  if (v >= 1e3) return `${s}${n(v / 1e3, 1)}K`;
  return `${s}${n(v, 2)}`;
}

export function compact(v, native = 'KRW') { return big(v, native); }

export const icon = {
  arrow: '<svg class="ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7"/><path d="M9 7h8v8"/></svg>',
  back: '<svg class="ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  chev: '<svg class="ic" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
  star: '<svg class="ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3.2l2.7 5.5 6 .9-4.35 4.25 1.03 6L12 17l-5.38 2.85 1.03-6L3.3 9.6l6-.9z"/></svg>',
  heart: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.2s-7.4-4.6-9.2-9.1C1.2 7.6 3.4 4.6 6.6 4.6c2 0 3.6 1.1 4.4 2.7.8-1.6 2.4-2.7 4.4-2.7 3.2 0 5.4 3 4.8 6.5-1.8 4.5-9.2 9.1-9.2 9.1z"/></svg>',
  heartFill: '<svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.2s-7.4-4.6-9.2-9.1C1.2 7.6 3.4 4.6 6.6 4.6c2 0 3.6 1.1 4.4 2.7.8-1.6 2.4-2.7 4.4-2.7 3.2 0 5.4 3 4.8 6.5-1.8 4.5-9.2 9.1-9.2 9.1z"/></svg>',
  starFill: '<svg class="ic" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3.2l2.7 5.5 6 .9-4.35 4.25 1.03 6L12 17l-5.38 2.85 1.03-6L3.3 9.6l6-.9z"/></svg>',
  ext: '<svg class="ic" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17L17 7"/><path d="M9 7h8v8"/></svg>',
  info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.7" r=".9" fill="currentColor" stroke="none"/></svg>',
};

/* ⓘ — 상시 출처·설명·수집일자 문구를 화면에서 걷어내고, 필요한 사람만 눌러 보게 한다.
   데스크톱 롤오버 · 키보드 포커스 · 손가락 탭 모두 동작한다(js/lds-tip.js).
   cls: '' | 'tip-r'(오른쪽 정렬) | 'tip-d'(아래로 열기) */
export function tip(text, cls = '', label = '자세히 보기') {
  return `<button class="lds-i${cls ? ' ' + cls : ''}" type="button" aria-label="${esc(label)}" aria-expanded="false" data-tip="${esc(text)}">${icon.info}</button>`;
}

// 시장 이름
export const MARKET_LABEL = {
  KOSPI: '코스피', KOSDAQ: '코스닥', NASDAQ: '나스닥', NYSE: '뉴욕',
  AMEX: '아멕스', US_ETF: '미국 ETF', US_LIST: '미국 ETF 목록', ETF: 'ETF', KR: '국내', US: '미국',
  kr_index: '국내 지수', us_index: '미국 지수', world_index: '해외 지수',
  kr_stock: '국내 종목', us_stock: '미국 종목', commodity: '원자재', crypto: '가상자산',
  fx: '환율', rate: '금리', ratio: '비율', etf: 'ETF',
};

/* CSS 토큰 값을 실제 색 문자열로 읽는다 — 캔버스·SVG 속성은 var() 를 못 쓰기 때문.
   다크 모드에서 선·면 색이 배경에 묻히지 않도록 그리는 시점에 읽는다. */
export function cssv(name, fb) {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fb;
  } catch (e) { return fb; }
}
