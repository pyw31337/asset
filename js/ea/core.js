// 렛츠에셋 코어 — 자료 읽기 · 표시 형식 · 이 기기 저장소 · 계정(비공개 원장) 연결.
// 화면(views)은 여기만 거쳐 자료를 읽는다. 수집 산출물은 그대로 읽고, 가공은 화면 쪽에서만 한다.

const ROOT = new URL('../../', import.meta.url).href;

/* ------------------------------------------------------------------ 표시 형식 */
export const MINUS = '\u2212';
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const isNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

export function n(v, dec = 0) {
  if (!isNum(v)) return '—';
  v = Number(v);
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return v < 0 ? MINUS + s : s;
}
export function pct(v, dec = 2, sign = true) {
  if (!isNum(v)) return '—';
  v = Number(v);
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  return (v < 0 ? MINUS : sign && v > 0 ? '+' : '') + s + '%';
}
/** 상승=빨강, 하락=파랑(한국 시장 관례). */
export const tone = (v) => (!isNum(v) || Number(v) === 0 ? 'flat' : Number(v) > 0 ? 'up' : 'down');
export const pctS = (v, dec = 2) => `<span class="${tone(v)}">${pct(v, dec)}</span>`;

/** 원 → 1.2조 · 3,456억 · 7,800만 · 1,234원 */
export function won(v, dec = 1) {
  if (!isNum(v)) return '—';
  v = Number(v);
  const neg = v < 0 ? MINUS : '';
  v = Math.abs(v);
  if (v >= 1e12) return `${neg}${n(v / 1e12, dec)}조`;
  if (v >= 1e8) return `${neg}${n(v / 1e8, v >= 1e10 ? 0 : dec)}억`;
  if (v >= 1e4) return `${neg}${n(Math.round(v / 1e4), 0)}만`;
  return `${neg}${n(v, 0)}원`;
}
/** 원 단위 전체 표기: 1,234,567원 */
export const wonFull = (v) => (isNum(v) ? `${n(Math.round(Number(v)))}원` : '—');
/** 만원 단위 부동산 금액 → 8억 3,500만 */
export function eok(man, short = false) {
  if (!isNum(man)) return '—';
  man = Number(man);
  if (man < 0) return MINUS + eok(-man, short);
  if (man >= 10000) {
    if (short) return `${(man / 10000).toLocaleString('en-US', { maximumFractionDigits: 2 })}억`;
    const e = Math.floor(man / 10000);
    const m = Math.round(man - e * 10000);
    return m ? `${e}억 ${m.toLocaleString('en-US')}만` : `${e}억`;
  }
  return `${man.toLocaleString('en-US', { maximumFractionDigits: 0 })}만`;
}
export const usd = (v, dec = 2) => (isNum(v) ? `$${n(v, dec)}` : '—');
/** 가격: 값 크기에 맞춰 소수 자릿수를 정한다. */
export function price(v, cur) {
  if (!isNum(v)) return '—';
  v = Number(v);
  if (cur === 'KRW') return n(v, v < 100 ? 2 : 0);
  return n(v, Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 10 ? 2 : 4);
}
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
/** 2026.12.20 (일) — LDS §27. */
export function dDot(v) {
  const m = String(v || '').match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  if (!m) return '—';
  const dow = DOW[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  return `${m[1]}.${m[2]}.${m[3]} (${dow})`;
}
export const dShort = (v) => (v ? String(v).slice(5, 10).replace('-', '.') : '—');
export const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
export function shiftDays(d, days) {
  const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + days); return t.toISOString().slice(0, 10);
}
export function shiftMonths(d, months) {
  const t = new Date(d + 'T00:00:00Z');
  const day = t.getUTCDate(); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() + months);
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last)); return t.toISOString().slice(0, 10);
}
export function median(xs) {
  const a = xs.filter((x) => isNum(x)).map(Number).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
/** 마지막 갱신 후 경과 시간 → '3시간 전' */
export function ago(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 60) return `${m}분 전`;
  if (m < 1440) return `${Math.round(m / 60)}시간 전`;
  return `${Math.round(m / 1440)}일 전`;
}

/* ------------------------------------------------------------------ 자료 읽기 */
const cache = new Map();
export function json(path) {
  if (cache.has(path)) return cache.get(path);
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), 15000) : 0;
  const p = fetch(ROOT + path, { signal: ac ? ac.signal : undefined })
    .then(async (r) => {
      if (!r.ok) throw Object.assign(new Error(`${path} ${r.status}`), { status: r.status });
      return r.json();
    })
    .catch((e) => { cache.delete(path); throw e; })
    .finally(() => clearTimeout(timer));
  cache.set(path, p);
  return p;
}
export async function optional(path) {
  try { return await json(path); } catch (e) { if (e && e.status === 404) return null; throw e; }
}

/** 지수·원자재·환율·금리·대표 종목 요약(약 160개). */
export async function snapshot() {
  const s = await json('data/market/snapshot.json');
  if (!s._idx) {
    s._idx = new Map(s.items.map((i) => [i.y, i]));
    s._code = new Map(s.items.map((i) => [String(i.y).replace(/\.(KS|KQ)$/, ''), i]));
  }
  return s;
}
/** 국내·미국 상장 종목 전체(약 1.1만). 행: {k,n,m,t,p,c,cap,tv,x,nav,c3} */
export async function universe() {
  const u = await json('data/market/universe.json');
  if (!u._rows) {
    u._rows = u.items.map((r) => ({ k: r[0], n: r[1], m: r[2], t: r[3], p: r[4], c: r[5], cap: r[6], tv: r[7], x: r[8], nav: r[9], c3: r[10] }));
    u._by = new Map(u._rows.map((r) => [r.k, r]));
    u._base = new Map(u._rows.map((r) => [baseCode(r.k), r]));
  }
  return u;
}
export const baseCode = (k) => String(k).replace(/\.(KS|KQ|O|N|A|K)$/i, '');
export const isKR = (m) => m === 'KOSPI' || m === 'KOSDAQ';
/** 유니버스 행의 일봉 파일 이름(야후 심볼): 005930.KS · BRK-B */
export const yahooSym = (uni) => (isKR(uni.m) ? baseCode(uni.k) + (uni.m === 'KOSDAQ' ? '.KQ' : '.KS') : (String(uni.x || '').split('|')[0] || baseCode(uni.k)).trim().replace(/[ .]/g, '-'));

const histCache = new Map();
/** 요약(snapshot)에 없는 종목 중 차트용 일봉이 있는 것: 심볼 → [마지막 날짜, 분할 기록]. 목록이 아직 없으면 null */
export const histIndex = () => optional('data/market/hist_index.json').then((d) => (d ? d.items : null)).catch(() => null);
export const histKey = (sym) => String(sym).replace(/[^A-Za-z0-9._-]/g, '_');
/** 일봉. 없으면 null. rows: [{d,v,n}] 오름차순 */
export function hist(sym) {
  const key = histKey(sym);
  if (histCache.has(key)) return histCache.get(key);
  const p = optional(`data/market/hist/${key}.json`).then((d) => {
    if (!d) return null;
    return { sym: d.s, rows: d.d.map((r) => ({ d: r[0], v: +r[1], n: r[2] == null ? null : +r[2] })), currency: d.currency, fetched_at: d.fetched_at };
  }).catch(() => null);
  histCache.set(key, p);
  return p;
}
export function lastAt(rows, d) {
  let lo = 0; let hi = rows.length - 1; let best = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (rows[mid].d <= d) { best = mid; lo = mid + 1; } else hi = mid - 1; }
  return best >= 0 ? rows[best] : null;
}
let fxP = null;
/** 원/달러 일봉 */
export const fxRows = () => (fxP || (fxP = hist('KRW=X').then((h) => (h ? h.rows : []))));
export async function fxNow() {
  const s = await snapshot();
  const it = s._idx.get('KRW=X');
  return it ? it.last : null;
}
export async function fxOn(date) {
  const rows = await fxRows();
  const hit = lastAt(rows, date);
  return hit ? hit.v : null;
}

/** 스냅샷·유니버스에서 한 종목을 찾는다. key 는 '005930.KS' · '005930' · 'AAPL' · 'AAPL.O' 모두 가능. */
export async function findSym(key) {
  const [s, u] = await Promise.all([snapshot(), universe()]);
  const k = String(key || '').trim();
  const item = s._idx.get(k) || s._code.get(k) || s._code.get(baseCode(k)) || null;
  const uni = u._by.get(k) || u._base.get(baseCode(k)) || (item ? u._base.get(baseCode(item.y)) : null) || null;
  return { item, uni, key: item ? item.y : k };
}
/** 종목의 통화. 지수·금리 등 단위 없는 것은 null */
export function curOf(item, uni) {
  if (item) {
    const unit = item.unit || '';
    if (unit === '원') return 'KRW';
    if (unit === 'pt' || unit === '%' || unit === '배' || unit.startsWith('pt') || unit.startsWith('×')) return null;
    const g = item.group;
    if (g === 'kr_index' || g === 'kr_stock' || g === 'kr_etf') return 'KRW';
    if (g === 'fx') return item.y === 'KRW=X' || unit === '원' ? 'KRW' : null;
    if (g === 'us_index' || g === 'rate' || g === 'ratio' || g === 'world_index') return null;
    return 'USD';
  }
  if (uni) return isKR(uni.m) ? 'KRW' : 'USD';
  return 'KRW';
}

/* ------------------------------------------------------------------ 부동산 자료 */
export const reSummary = () => json('data/realestate/summary.json');
export const reApt = (code) => optional(`data/realestate/apt/${code}.json`);
export const reRent = (code) => optional(`data/realestate/rent_apt/${code}.json`).then(guardJeonse);
export const reRecent = (code) => optional(`data/realestate/recent/${code}.json`);
export const aptInfo = () => optional('data/realestate/apt_info.json');
/* 전세가율 가드: 100% 초과는 데이터 오류·특수 사례로 보고 정상 수치로 표시하지 않는다.    원본 데이터는 그대로 두고 표시·집계 단계에서만 제외하고 '확인 필요'로 표시한다. */ export const JEONSE_RATIO_MAX = 100; export const jeonseRatioLabel = (v) => (typeof v === 'number' && v > JEONSE_RATIO_MAX ? '확인 필요' : v == null ? '—' : `${v}%`); const guardJeonse = (d, seen = new Set()) => {   if (!d || typeof d !== 'object' || seen.has(d)) return d;   seen.add(d);   if (Array.isArray(d.high_ratio_complexes)) d.high_ratio_complexes = d.high_ratio_complexes.filter((c) => !(typeof c?.ratio === 'number' && c.ratio > JEONSE_RATIO_MAX));   for (const [k, v] of Object.entries(d)) {     if (/ratio/.test(k) && typeof v === 'number' && v > JEONSE_RATIO_MAX) { d[k] = null; d.guard = '확인 필요'; }     else guardJeonse(v, seen);   }   if (Array.isArray(d.over_100)) d.over_100 = d.over_100.map((c) => ({ ...c, guard: '확인 필요' }));   return d; }; export const rentSummary = () => optional('data/intel/rent_summary.json').then(guardJeonse);
export const geoBounds = () => optional('data/geo/bounds.json');
export const geoDong = (code) => optional(`data/geo/dong/${code}.json`);
export const population = () => optional('data/geo/population.json');
export const metroStations = () => optional('data/geo/metro_stations.json');
export const devProjects = () => optional('data/dev/projects.json');
export const askIndex = () => optional('data/realestate/ls/index.json');
export const askDetail = (z) => optional(`data/realestate/ls/${z}.json`);
let aptIdxP = null;
/** 단지 색인 행: {c: 구코드, n: 단지명, u: 동, t: 거래건수, d: 마지막 거래일} */
export function aptIndex() {
  if (!aptIdxP) aptIdxP = json('data/realestate/apt_index.json').then((rows) => rows.map((r) => ({ c: r[0], n: r[1], u: r[2], t: r[3], d: r[4] })));
  return aptIdxP;
}
export const aptKey = (code, name, umd) => `${code}|${name}|${umd || ''}`;

/* ------------------------------------------------------------------ 이 기기 저장소 */
const lsGet = (k, fb) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 용량·사생활 모드 */ } };
export { lsGet, lsSet };

// 관심 목록은 로그인한 계정별로 나눠 저장한다(ea.watch.v2:<계정>). 로그아웃 상태에서는 비어 있고 보이지 않는다.
const W_PREFIX = 'ea.watch.v2:';
const OLD_W_KEYS = ['ea.watch.v1', 'letsasset.watch.v1'];
export const watch = { s: [], a: [] };
const A = () => window.LetsAuth || null;
export const signedIn = () => !!(A() && A().token);
const uid = () => { const u = A() && A().user; return u ? String(u.id || u.user_id || u.sub || u.email || '') : ''; };
let wKey = null;
function legacyWatch() {
  const w = lsGet(OLD_W_KEYS[0], null);
  if (w && Array.isArray(w.s)) return { s: w.s, a: w.a || [] };
  const o = lsGet(OLD_W_KEYS[1], null);
  if (o) return { s: (o.symbols || []).map((x) => x.k).filter(Boolean), a: (o.apts || []).map((x) => ({ code: x.code, apt: x.apt, umd: x.umd || '', region: x.region || '' })) };
  return null;
}
/** 지금 로그인한 계정의 관심 목록으로 바꿔 끼운다(로그아웃이면 비운다). */
export function syncWatchUser() {
  const id = signedIn() ? uid() : '';
  const key = id ? W_PREFIX + id : null;
  if (key === wKey && (key || (!watch.s.length && !watch.a.length))) return false;
  wKey = key;
  let w = key ? lsGet(key, null) : null;
  if (key && !w) { w = legacyWatch() || { s: [], a: [] }; lsSet(key, w); OLD_W_KEYS.forEach((k) => { try { localStorage.removeItem(k); } catch { /* 무시 */ } }); }
  watch.s = (w && w.s) || []; watch.a = (w && w.a) || [];
  listeners.forEach((f) => { try { f(); } catch { /* 구독자 오류 */ } });
  return true;
}
const listeners = new Set();
export const onWatch = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
function saveWatch() { if (wKey) lsSet(wKey, watch); listeners.forEach((f) => { try { f(); } catch { /* 구독자 오류가 저장을 막지 않는다 */ } }); }

export const api = (path, opts) => { const a = A(); if (!a || !a.api) return Promise.reject(new Error('로그인이 필요합니다.')); return a.api(path, opts); };

function pushLike(id, on, meta) {
  const a = A();
  if (!a || !a.token || !a.setLike) return;
  try { a.setLike(id, on ? 1 : 0, meta); } catch { /* 오프라인 */ }
}
export const hasSym = (k) => watch.s.includes(k);
export function toggleSym(k, name = '', sub = '') {
  if (!signedIn()) { window.dispatchEvent(new CustomEvent('ea:needlogin')); return false; }
  const on = !hasSym(k);
  watch.s = on ? [...watch.s, k] : watch.s.filter((x) => x !== k);
  saveWatch();
  pushLike('s:' + k, on, { title: name || k, subtitle: '종목 · ' + sub, target_url: 'https://pyw31337.github.io/asset/#/s/' + encodeURIComponent(k) });
  return on;
}
// 단지는 구코드·이름·법정동으로 구분한다. 법정동을 모르는 옛 기록은 이름만 맞아도 같은 단지로 본다.
const sameApt = (x, code, apt, umd) => x.code === code && x.apt === apt && (!umd || !x.umd || x.umd === umd);
export const hasApt = (code, apt, umd = '') => watch.a.some((x) => sameApt(x, code, apt, umd));
const umdOfUrl = (u) => { const m = String(u || '').match(/#\/apt\/[^/]+\/[^/]+\/([^/?]+)/); try { return m ? decodeURIComponent(m[1]) : ''; } catch { return ''; } };
export function toggleApt(code, apt, umd = '', region = '') {
  if (!signedIn()) { window.dispatchEvent(new CustomEvent('ea:needlogin')); return false; }
  const on = !hasApt(code, apt, umd);
  watch.a = on ? [...watch.a, { code, apt, umd, region }] : watch.a.filter((x) => !sameApt(x, code, apt, umd));
  saveWatch();
  const old = 'a:' + code + ':' + apt; const likes = (A() && A().likes) || {};
  // 예전에는 법정동 없이 저장했다 — 같은 단지의 옛 기록이 있으면 함께 지운다(남으면 다시 합쳐져 되살아난다)
  if (!on && umd && likes['asset:' + old]) { const u = umdOfUrl(likes['asset:' + old].target_url); if (!u || u === umd) pushLike(old, false); }
  pushLike(old + (umd ? '|' + umd : ''), on, { title: apt, subtitle: '단지 · ' + region, target_url: 'https://pyw31337.github.io/asset/#/apt/' + code + '/' + encodeURIComponent(apt) + (umd ? '/' + encodeURIComponent(umd) : '') });
  return on;
}
/** 다른 기기에서 누른 ♥ 를 이 기기 목록에 합친다(위로 올리지는 않는다). */
export function mergeAccountWatch() {
  syncWatchUser();
  const a = A();
  if (!a || !a.token || !a.likes) return false;
  let changed = false;
  for (const k of Object.keys(a.likes).filter((x) => x.indexOf('asset:') === 0).slice(0, 300)) {
    const id = k.slice(6); const meta = a.likes[k] || {};
    if (id.indexOf('s:') === 0) {
      const key = id.slice(2);
      if (key && !watch.s.includes(key)) { watch.s.push(key); changed = true; }
    } else if (id.indexOf('a:') === 0) {
      const rest = id.slice(2); const i = rest.indexOf(':');
      const code = rest.slice(0, i);
      const [apt, u = ''] = rest.slice(i + 1).split('|'); const umd = u || umdOfUrl(meta.target_url);
      if (code && apt && !hasApt(code, apt, umd)) { watch.a.push({ code, apt, umd, region: String(meta.subtitle || '').replace(/^단지 · /, '') }); changed = true; }
    }
  }
  if (changed) saveWatch();
  return changed;
}

const P_KEY = 'ea.prefs.v1';
export const prefs = Object.assign({ cur: 'KRW', hood: null, home: null }, lsGet(P_KEY, {}));
export const savePrefs = () => lsSet(P_KEY, prefs);

/* ------------------------------------------------------------------ DOM 도우미 */
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function toast(msg) {
  let t = document.getElementById('ea-toast');
  if (!t) { t = document.createElement('div'); t.id = 'ea-toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2400);
}
export const cssVar = (name, fb) => (getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fb);
