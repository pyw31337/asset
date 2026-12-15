// 좋아요(♥)·환경설정·차트 설정을 브라우저에 저장한다.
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
  syncAccountLike('symbol', s, i < 0);
  return i < 0;
}
export function toggleHood(h) {
  const i = watch.hoods.findIndex((x) => sameHood(x, h));
  if (i >= 0) watch.hoods.splice(i, 1); else watch.hoods.unshift(h);
  saveWatch();
  syncAccountLike('hood', h, i < 0);
  return i < 0;
}
export function toggleApt(a) {
  const i = watch.apts.findIndex((x) => sameApt(x, a));
  if (i >= 0) watch.apts.splice(i, 1); else watch.apts.unshift(a);
  saveWatch();
  syncAccountLike('apt', a, i < 0);
  return i < 0;
}

/* ------------------------------------------------------------------ 통합 계정
   좋아요(♥)는 이 기기에 그대로 저장하고, 로그인 상태면 lets-account 좋아요(app:asset, /me/likes)에도
   남겨 마이페이지·다른 기기가 이어받는다. id: s:<키> · h:<지역코드>:<동> · a:<지역코드>:<단지>
   취향(👍/👎)은 따로 표시하며 좋아요와 섞지 않는다. */
function syncAccountLike(kind, obj, on) {
  const A = window.LetsAuth;
  if (!A || !A.token) return;
  let id = ''; let meta = null;
  if (kind === 'symbol') {
    id = 's:' + obj.k;
    meta = { title: obj.n || obj.k, subtitle: '종목 · ' + (obj.m || ''), target_url: 'https://pyw31337.github.io/asset/#/s/' + encodeURIComponent(obj.k || '') };
  } else if (kind === 'hood') {
    id = 'h:' + obj.code + ':' + (obj.umd || '');
    meta = { title: [obj.name, obj.umd].filter(Boolean).join(' '), subtitle: '동네 · ' + (obj.group || ''), target_url: 'https://pyw31337.github.io/asset/#/hood/r/' + obj.code + (obj.umd ? '/' + encodeURIComponent(obj.umd) : '') };
  } else if (kind === 'apt') {
    id = 'a:' + obj.code + ':' + obj.apt;
    meta = { title: obj.apt, subtitle: '단지 · ' + (obj.region || ''), target_url: 'https://pyw31337.github.io/asset/#/hood/a/' + obj.code + '/' + encodeURIComponent(obj.apt) };
  }
  if (!id) return;
  try { A.setLike(id, on ? 1 : 0, meta); } catch { /* 오프라인 */ }
}

// 다른 기기·마이페이지에서 누른 좋아요를 이 기기 목록에 합침(사용자가 누를 때만 위로 보낸다)
export function mergeAccountWatch() {
  const A = window.LetsAuth;
  if (!A || !A.token || !A.likes) return false;
  let changed = false;
  const rows = Object.keys(A.likes).filter((k) => k.indexOf('asset:') === 0).slice(0, 300);
  for (const k of rows) {
    const id = k.slice(6);
    const meta = A.likes[k] || {};
    if (id.indexOf('s:') === 0) {
      const key = id.slice(2);
      if (!watch.symbols.some((x) => x.k === key)) {
        watch.symbols.push({ k: key, n: meta.title || key, m: String(meta.subtitle || '').replace(/^종목 · /, '') });
        changed = true;
      }
    } else if (id.indexOf('h:') === 0) {
      const [code, umd] = id.slice(2).split(':');
      if (code && !watch.hoods.some((x) => x.code === code && (x.umd || '') === (umd || ''))) {
        watch.hoods.push({ code, name: meta.title || umd || code, group: String(meta.subtitle || '').replace(/^동네 · /, ''), umd: umd || null });
        changed = true;
      }
    } else if (id.indexOf('a:') === 0) {
      const [code, apt] = id.slice(2).split(':');
      if (code && apt && !watch.apts.some((x) => x.code === code && x.apt === apt)) {
        watch.apts.push({ code, region: String(meta.subtitle || '').replace(/^단지 · /, ''), apt, umd: '' });
        changed = true;
      }
    }
  }
  if (changed) saveWatch();
  return changed;
}

export const prefs = (() => {
  const p = read(P_KEY, {});
  return {
    mode: p.mode === 'USD' ? 'USD' : 'KRW',
    /* 지역 기본값 없음: 고른 동네가 없으면 set:false이고 헤더에는 '내 동네'만 보인다.
       code는 동네 화면 내부 폴백용일 뿐 사용자 지역으로 표시하지 않는다.
       예전 기본값이 그대로 저장된 경우도 고른 것으로 보지 않는다. */
    hood: p.hood && p.hood.code && p.hood.set !== false && !(p.hood.code === '11530' && p.hood.umd === '오류동' && !p.hood.set)
      ? { ...p.hood, set: true }
      : { code: '11530', name: '구로구', group: '서울', umd: null, set: false },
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
