// 순수 함수 — Worker 와 테스트가 함께 쓴다.

// "10억 5,000" · "9억" · "5,000" · 12000 → 만원 정수
export function parsePrice(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null;
  const s = String(v).replace(/[,\s원]/g, '');
  const m = s.match(/^(?:(\d+(?:\.\d+)?)억)?(\d+)?(?:만)?$/);
  if (!m || (m[1] == null && m[2] == null)) return null;
  return Math.round((m[1] ? parseFloat(m[1]) * 10000 : 0) + (m[2] ? parseInt(m[2], 10) : 0));
}

export function median(arr) {
  if (!arr.length) return null;
  const a = [...arr].sort((x, y) => x - y);
  const h = a.length >> 1;
  return a.length % 2 ? a[h] : Math.round((a[h - 1] + a[h]) / 2);
}

// 매물 배열 → 단지·거래유형·전용면적(반올림)별 요약
export function summarize(articles) {
  const g = new Map();
  for (const a of articles) {
    if (!a.price || !a.area) continue;
    const k = `${a.trade}|${Math.round(a.area)}`;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(a.price);
  }
  return [...g].map(([k, ps]) => {
    const [trade, area] = k.split('|');
    return { trade, area_key: +area, n: ps.length, min: Math.min(...ps), median: median(ps), max: Math.max(...ps) };
  });
}

const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

// 들어온 본문을 검증·정리한다. 이상하면 null.
export function cleanMeta(m) {
  if (!m || typeof m !== 'object') return null;
  const urls = (a) => (Array.isArray(a) ? a : []).map(String).filter((u) => /^https:\/\/[a-z0-9.-]*pstatic\.net\//i.test(u) && u.length <= 400).slice(0, 8);
  const photos = urls(m.photos), plans = urls(m.plans);
  const facts = {};
  for (const [k, v] of Object.entries(m.facts && typeof m.facts === 'object' ? m.facts : {}).slice(0, 14)) {
    if (/^[a-z_]{2,20}$/.test(k) && (typeof v === 'number' || typeof v === 'string')) facts[k] = typeof v === 'string' ? v.slice(0, 60) : v;
  }
  return photos.length || plans.length || Object.keys(facts).length ? { photos, plans, facts } : null;
}

export function cleanIngest(b) {
  if (!b || typeof b !== 'object') return null;
  const complexNo = String(b.complexNo || '').trim();
  if (!/^\d{1,12}$/.test(complexNo) || !isDay(b.day) || !Array.isArray(b.articles)) return null;
  if (b.articles.length > 1500) return null;
  const articles = [];
  for (const x of b.articles) {
    const no = String(x?.no || '').trim();
    if (!/^\d{4,16}$/.test(no)) continue;
    const price = parsePrice(x.price);
    if (!price || !['A1', 'B1', 'B2'].includes(x.trade)) continue;
    const num = (v) => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
    articles.push({
      no, trade: x.trade, price, rent: x.trade === 'B2' ? parsePrice(x.rent) : null,
      area: num(x.area), area_sup: num(x.area_sup), area_name: x.area_name ? String(x.area_name).slice(0, 20) : null,
      dong: x.dong ? String(x.dong).slice(0, 30) : null, floor: num(x.floor), floor_total: num(x.floor_total),
      dir: x.dir ? String(x.dir).slice(0, 10) : null, desc: x.desc ? String(x.desc).slice(0, 200) : null,
      realtor: x.realtor ? String(x.realtor).slice(0, 40) : null, confirm_ymd: x.confirm_ymd ? String(x.confirm_ymd).slice(0, 10) : null,
    });
  }
  const meta = cleanMeta(b.meta);
  return {
    meta, complexNo, day: b.day, name: String(b.name || '').slice(0, 60) || complexNo,
    addr: b.addr ? String(b.addr).slice(0, 80) : null, complete: !!b.complete,
    covered: Array.isArray(b.covered) ? b.covered.filter((t) => ['A1', 'B1', 'B2'].includes(t)) : [], articles,
  };
}

// ---- 세션 토큰 (HMAC-SHA256) ----
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function signToken(secret, ttlSec, now = Date.now()) {
  const body = b64u(enc.encode(JSON.stringify({ exp: Math.floor(now / 1000) + ttlSec })));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body));
  return `${body}.${b64u(sig)}`;
}
export async function verifyToken(secret, token, now = Date.now()) {
  if (!secret || typeof token !== 'string' || !token.includes('.')) return false;
  const [body, sig] = token.split('.');
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64u(sig), enc.encode(body));
    if (!ok) return false;
    return JSON.parse(new TextDecoder().decode(unb64u(body))).exp * 1000 > now;
  } catch { return false; }
}
// 길이·내용과 무관하게 같은 시간에 비교 (SHA-256 다이제스트끼리)
export async function safeEqual(a, b) {
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(s))))));
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}
