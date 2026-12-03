// 관심(★)·환경설정·차트 설정을 브라우저에 저장한다.
const W_KEY = 'letsasset.watch.v1';
const P_KEY = 'letsasset.prefs.v1';
const C_KEY = 'letsasset.chart.v1';

function read(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v && typeof v === 'object' ? v : fallback;
  } catch { return fallback; }
}
function write(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* 저장 공간 부족·사생활 모드 */ }
}

export const watch = (() => {
  const w = read(W_KEY, {});
  return {
    symbols: Array.isArray(w.symbols) ? w.symbols : [],
    hoods: Array.isArray(w.hoods) ? w.hoods : [],
    apts: Array.isArray(w.apts) ? w.apts : [],
  };
})();

export function saveWatch() {
  write(W_KEY, watch);
  window.dispatchEvent(new CustomEvent('watch-change'));
}

export const sameSymbol = (a, b) => a && b && a.k === b.k;
export const sameHood = (a, b) => a && b && a.code === b.code && (a.umd || '') === (b.umd || '');
export const sameApt = (a, b) => a && b && a.code === b.code && a.apt === b.apt && a.umd === b.umd;

export function toggleSymbol(s) {
  const i = watch.symbols.findIndex((x) => sameSymbol(x, s));
  if (i >= 0) watch.symbols.splice(i, 1); else watch.symbols.unshift(s);
  saveWatch();
  return i < 0;
}
export function toggleHood(h) {
  const i = watch.hoods.findIndex((x) => sameHood(x, h));
  if (i >= 0) watch.hoods.splice(i, 1); else watch.hoods.unshift(h);
  saveWatch();
  return i < 0;
}
export function toggleApt(a) {
  const i = watch.apts.findIndex((x) => sameApt(x, a));
  if (i >= 0) watch.apts.splice(i, 1); else watch.apts.unshift(a);
  saveWatch();
  return i < 0;
}

export const prefs = (() => {
  const p = read(P_KEY, {});
  return {
    mode: p.mode === 'USD' ? 'USD' : 'KRW',
    hood: p.hood && p.hood.code ? p.hood : { code: '11530', name: '구로구', group: '서울', umd: '오류동' },
    map: p.map && typeof p.map === 'object' ? p.map : {},
    cross: p.cross && typeof p.cross === 'object' ? p.cross : null,
  };
})();

export function savePrefs() { write(P_KEY, prefs); }

export function chartSaved(key, fallback) {
  const all = read(C_KEY, {});
  return { ...fallback, ...(all[key] || {}) };
}
export function chartStore(key, settings) {
  const all = read(C_KEY, {});
  all[key] = settings;
  write(C_KEY, all);
}
