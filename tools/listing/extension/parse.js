// 네이버 부동산 응답 → 우리 형식. 순수 함수(테스트 가능).
// ⚠️ 응답 구조는 네이버가 바꿀 수 있어, 알려진 두 모양(구 new.land · 신 fin.land)을 느슨하게 읽는다.
// 실제 모양은 확장 프로그램의 '진단 로그'로 확인해 맞춘다.

export const kstDay = (d = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(d); // YYYY-MM-DD

const TRADE = { 매매: 'A1', 전세: 'B1', 월세: 'B2', 단기임대: 'B3', A1: 'A1', B1: 'B1', B2: 'B2' };
const tradeOf = (v) => TRADE[String(v || '').trim()] || null;
const num = (v) => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const first = (o, paths) => { for (const p of paths) { const v = get(o, p); if (v != null && v !== '') return v; } return null; };

function floorOf(v) {
  const m = String(v ?? '').match(/(\d+|저|중|고)\s*\/\s*(\d+)/);
  return m ? { floor: /^\d+$/.test(m[1]) ? +m[1] : null, total: +m[2] } : { floor: null, total: null };
}
const ymd = (s) => { const t = String(s || ''); return /^\d{8}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6)}` : t || null; };

// 가격 문자열 "10억 5,000" → 만원
export function parsePrice(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null;
  const s = String(v).replace(/[,\s원]/g, '');
  const m = s.match(/^(?:(\d+(?:\.\d+)?)억)?(\d+)?(?:만)?$/);
  if (!m || (m[1] == null && m[2] == null)) return null;
  return Math.round((m[1] ? parseFloat(m[1]) * 10000 : 0) + (m[2] ? parseInt(m[2], 10) : 0));
}

function listIn(body) {
  if (!body || typeof body !== 'object') return [];
  const cands = [body.articleList, body.result?.list, body.result?.articleList, body.data?.list, body.list, Array.isArray(body) ? body : null];
  return cands.find((x) => Array.isArray(x) && x.length) || [];
}

export function normalizeArticle(raw, complexNoHint = null) {
  const a = raw?.representativeArticleInfo || raw?.articleInfo || raw; // fin.land 는 한 겹 감싼다
  const no = first(a, ['articleNo', 'articleNumber', 'atclNo']);
  if (no == null) return null;
  const trade = tradeOf(first(a, ['tradeTypeCode', 'tradeType', 'tradeTypeName']));
  const price = parsePrice(first(a, ['dealOrWarrantPrc', 'priceInfo.dealPrice', 'priceInfo.warrantyPrice', 'prc', 'price', 'dealPrice']));
  if (!trade || !price) return null;
  let fl = floorOf(first(a, ['floorInfo', 'articleDetail.floorInfo.floor']));
  const tf = get(a, 'articleDetail.floorInfo');
  if (tf && typeof tf === 'object') fl = { floor: num(tf.targetFloor), total: num(tf.totalFloor) };
  return {
    no: String(no), complexNo: String(first(a, ['complexNo', 'complexNumber']) ?? raw?.complexNo ?? complexNoHint ?? ''),
    trade, price, rent: trade === 'B2' ? parsePrice(first(a, ['rentPrc', 'priceInfo.rentPrice', 'rentPrice'])) : null,
    area: num(first(a, ['area2', 'spaceInfo.exclusiveSpace', 'exclusiveArea'])),
    area_sup: num(first(a, ['area1', 'spaceInfo.supplySpace', 'supplyArea'])),
    area_name: first(a, ['areaName', 'spaceInfo.nameType']),
    dong: first(a, ['buildingName', 'dongName']),
    floor: fl.floor, floor_total: fl.total,
    dir: first(a, ['direction', 'articleDetail.direction']),
    desc: first(a, ['articleFeatureDesc', 'articleDetail.articleFeatureDescription', 'articleDetail.articleFeatureDesc']),
    realtor: first(a, ['realtorName', 'brokerInfo.brokerageName']),
    confirm_ymd: ymd(first(a, ['articleConfirmYmd', 'articleDetail.articleConfirmDate'])),
  };
}

export function normalizeArticles(body, complexNoHint = null) {
  const out = [];
  for (const r of listIn(body)) { const x = normalizeArticle(r, complexNoHint); if (x) out.push(x); }
  return out;
}

// URL 에서 단지 번호·거래유형 범위를 읽는다
export function complexNoFromUrl(url) {
  const u = String(url);
  return (u.match(/\/(?:articles\/)?complex(?:es)?\/(\d{3,12})/) || u.match(/[?&](?:complexNumber|complexNo)=(\d{3,12})/) || [])[1] || null;
}
export function coveredFromUrl(url) {
  let t = '';
  try { t = new URL(url, 'https://x.invalid').searchParams.get('tradeType') ?? ''; } catch { /* 빈 값 */ }
  const set = t ? t.split(/[:,]/).filter((x) => ['A1', 'B1', 'B2'].includes(x)) : ['A1', 'B1', 'B2'];
  return set;
}
export const isMore = (body) => (typeof body?.isMoreData === 'boolean' ? body.isMoreData : typeof body?.result?.hasNextPage === 'boolean' ? body.result.hasNextPage : null);

// 관심목록 응답에서 단지 목록을 뽑는다
export function extractComplexes(body) {
  const out = [];
  const seen = new Set();
  const walk = (x, depth = 0) => {
    if (!x || typeof x !== 'object' || depth > 4) return;
    if (Array.isArray(x)) { x.forEach((y) => walk(y, depth + 1)); return; }
    const no = x.complexNo ?? x.complexNumber;
    const name = x.complexName ?? x.name ?? x.complexNm;
    if (no != null && name && /^\d{3,12}$/.test(String(no)) && !seen.has(String(no))) { seen.add(String(no)); out.push({ no: String(no), name: String(name) }); }
    for (const v of Object.values(x)) walk(v, depth + 1);
  };
  walk(body);
  return out;
}

// 진단 로그용: 응답의 모양만 남긴다(값·토큰은 남기지 않는다)
const SENSITIVE = /user|member|token|email|phone|mobile|cookie|auth|nick|id$/i;
export function shape(body, depth = 0) {
  if (Array.isArray(body)) return { t: 'array', n: body.length, item: body.length ? shape(body[0], depth + 1) : null };
  if (body && typeof body === 'object') {
    if (depth > 3) return { t: 'object' };
    const o = {};
    for (const [k, v] of Object.entries(body).slice(0, 60)) o[k] = SENSITIVE.test(k) ? '(생략)' : shape(v, depth + 1);
    return o;
  }
  return typeof body === 'string' ? `str:${body.slice(0, 24)}` : typeof body === 'number' ? `num:${body}` : typeof body;
}
