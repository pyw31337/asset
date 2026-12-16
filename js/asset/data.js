// 데이터 접근 — 저장소의 수집 산출물(JSON)을 그대로 읽는다. 가공은 화면에서만.
const ROOT = new URL('../../', import.meta.url).href;

const cache = new Map();

export function json(path) {
  if (cache.has(path)) return cache.get(path);
  // 12초 안에 응답이 없으면 끊는다 — 끝나지 않는 '불러오는 중…' 대신 오류 화면(다시 시도)으로 넘어간다.
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), 12000) : 0;
  const p = fetch(ROOT + path, { cache: 'no-cache', signal: ac ? ac.signal : undefined }).then(async (r) => {
    if (!r.ok) throw Object.assign(new Error(`${path} ${r.status}`), { status: r.status });
    const j = await r.json();
    if (path === 'data/market/snapshot.json' && j && j.updated_at) { try { localStorage.setItem('asset.lastData', j.updated_at); } catch (_) { /* ignore */ } }
    return j;
  }).catch((e) => { cache.delete(path); if (e && e.name === 'AbortError') e.timeout = true; throw e; }).finally(() => clearTimeout(timer));
  cache.set(path, p);
  return p;
}

export async function optional(path) {
  try { return await json(path); } catch (e) { if (e.status === 404) return null; throw e; }
}

// 미국 상장사 개요(SEC 공식 자료: 업종·거래소·결산월·본사·홈페이지). 아직 받지 못한 회사는 없다.
export async function secProfiles() {
  try { return (await optional('data/intel/sec_profiles.json'))?.items || null; } catch (_) { return null; }
}

// ---------- 시세 ----------
export async function snapshot() {
  const s = await json('data/market/snapshot.json');
  if (!s._idx) {
    s._idx = new Map(s.items.map((i) => [i.y, i]));
    s._byCode = new Map();
    for (const i of s.items) s._byCode.set(String(i.y).replace(/\.(KS|KQ)$/, ''), i);
  }
  return s;
}

export async function universe() {
  const u = await json('data/market/universe.json');
  if (!u._rows) {
    u._rows = u.items.map((r) => ({
      k: r[0], n: r[1], m: r[2], t: r[3], p: r[4], c: r[5], cap: r[6], tv: r[7], nav: r[9],
    }));
    u._byBase = new Map(u._rows.map((r) => [uniBase(r.k), r]));
  }
  return u;
}

const histCache = new Map();
export function histKey(sym) { return String(sym).replace(/[^A-Za-z0-9._-]/g, '_'); }

export function hist(sym) {
  const key = histKey(sym);
  if (histCache.has(key)) return histCache.get(key);
  const p = optional(`data/market/hist/${key}.json`).then((d) => {
    if (!d) return null;
    const rows = d.d.map((r) => ({ d: r[0], v: +r[1], n: r[2] == null ? null : +r[2] }));
    return { sym: d.s, rows };
  });
  histCache.set(key, p);
  return p;
}

// ---------- 장중 시세 (2단계) ----------
// 수집기: scripts/market/collect_intraday.py — 스냅샷 종목만, 15분 간격, 장 시간대만.
// 파일이 없으면(첫 수집 전·장 마감) null — 화면은 전일 종가로 돌아간다.
const intraCache = new Map();
export function intraday(sym) {
  const key = histKey(sym);
  if (intraCache.has(key)) return intraCache.get(key);
  const p = optional(`data/market/intraday/${key}.json`);
  intraCache.set(key, p);
  return p;
}

export async function intradaySnapshot() {
  const d = await optional('data/market/intraday.json');
  if (!d) return null;
  if (!d._idx) d._idx = new Map((d.items || []).map((i) => [i.y, i]));
  return d;
}

/* 지금 한국장·미국장이 열려 있는가 (KST 기준, 수집기와 같은 규칙).
   한국장 월–금 09:00–15:30, 미국장 저녁 월–금 21:30–24:00·새벽 화–토 00:00–06:00.
   공휴일은 거르지 못하므로, 표시 여부는 intraFresh(신선도)와 함께 판단한다. */
export function kstMarketOpen(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600000);
  const wd = (kst.getUTCDay() + 6) % 7; // 월=0
  const mins = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  const kr = wd < 5 && mins >= 540 && mins <= 930;
  const us = (wd < 5 && mins >= 1290) || (wd >= 1 && wd <= 5 && mins <= 360);
  return { kr, us, any: kr || us };
}

/* 장중 파일이 지금 보여줄 만큼 새로운가.
   수집 15분 + 배포 수 분 + cron 지연을 감안해 45분까지 허용한다.
   이보다 오래됐으면 수집 실패·장 마감으로 보고 전일 종가를 보여준다. */
export function intraFresh(updatedAt, now = new Date()) {
  if (!updatedAt) return false;
  const t = Date.parse(updatedAt);
  if (Number.isNaN(t)) return false;
  const ageMin = (now.getTime() - t) / 60000;
  return ageMin >= -5 && ageMin <= 45;
}

// ---------- 인텔 ----------
export const disclosures = () => json('data/intel/disclosures.json');
export const insiders = () => json('data/intel/insider_trades.json');
export const richList = () => json('data/intel/rich_list.json');
export const fundamentals = () => json('data/intel/fundamentals.json');
export const lawyers = () => json('data/intel/lawyers.json');
export const primeLand = () => json('data/intel/prime_land.json');
export const rentSummary = () => json('data/intel/rent_summary.json');
export const stories = () => json('data/intel/stories/index.json');
// 인물·관계 — 매일 1편 (렛츠피플 관계 × DART 지분·공시)
export const interestsIndex = () => json('data/intel/interests/index.json');
export const interestBrief = (date) => json(`data/intel/interests/${date}.json`);
// 기록 — data/intel 에서 자동으로 쌓은 사건 원장
export const recordEvents = () => json('data/intel/events/index.json');

// ---------- 부동산 ----------
export const reSummary = () => json('data/realestate/summary.json');
let aptIndexP = null;
export function aptIndex() {
  if (!aptIndexP) {
    aptIndexP = json('data/realestate/apt_index.json').then((rows) => rows.map(
      (r) => ({ code: r[0], apt: r[1], umd: r[2], n: r[3], last: r[4] }),
    ));
  }
  return aptIndexP;
}
export const reApt = (code) => optional(`data/realestate/apt/${code}.json`);
export const usEtfList = () => optional('data/market/us_etf_list.json');
export const secFilings = () => optional('data/market/sec_filings.json');
export const reRentApt = (code) => optional(`data/realestate/rent_apt/${code}.json`);
export const reRecent = (code) => optional(`data/realestate/recent/${code}.json`);
// 단지 기본정보 — K-apt 세대수·사용승인일·주소 + OpenStreetMap 좌표
export const aptBldg = () => optional('data/realestate/apt_bldg.json');
export const aptInfo = () => optional('data/realestate/apt_info.json');

// ---------- 지도·보조지표·이미지 ----------
export const geoBounds = () => optional('data/geo/bounds.json');
export const population = () => optional('data/geo/population.json');
export const devProjects = () => optional('data/dev/projects.json');
export const metroStations = () => optional('data/geo/metro_stations.json');
export const imageIndex = () => optional('data/img/index.json');

// 이미지 경로 — 매니페스트에 없으면 null(화면은 SVG 폴백을 쓴다)
export const IMG_ROOT = 'data/img/';
export function logoOf(index, sym) {
  const it = index?.items?.[sym];
  return it?.f ? IMG_ROOT + 'logo/' + it.f : null;
}
export function aptPhotoOf(index, code, apt) {
  const it = index?.apt?.[`${code}|${apt}`];
  return it?.f ? IMG_ROOT + 'apt/' + it.f : null;
}

// ---------- 계산 도우미 ----------
export function lastAt(rows, d) {
  // rows: [{d, v}] 오름차순 — d 이하 마지막 값
  let lo = 0, hi = rows.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].d <= d) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return best >= 0 ? rows[best] : null;
}

export function valueAt(rows, d) { return lastAt(rows, d)?.v ?? null; }

export function shiftDays(dateStr, days) {
  const t = new Date(dateStr + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

export function shiftMonths(dateStr, months) {
  const t = new Date(dateStr + 'T00:00:00Z');
  const day = t.getUTCDate();
  t.setUTCDate(1);
  t.setUTCMonth(t.getUTCMonth() + months);
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.toISOString().slice(0, 10);
}

export function median(xs) {
  const a = xs.filter((x) => x !== null && x !== undefined && !Number.isNaN(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function sum(xs) { return xs.reduce((a, b) => a + (b || 0), 0); }

export function fxSeries() {
  return hist('KRW=X');
}

// 자산 통화: KRW | USD | null(지수·금리·비율 등 통화 단위 없음)
export function itemCur(item) {
  if (!item) return 'KRW';
  const unit = item.unit || '';
  if (unit === '원') return 'KRW';
  if (unit === 'pt' || unit === '%' || unit === '배' || unit.startsWith('pt') || unit.startsWith('×')) return null;
  const g = item.group;
  if (g === 'kr_index' || g === 'kr_stock') return 'KRW';
  if (g === 'fx') return item.y === 'KRW=X' ? 'KRW' : (item.unit === '원' ? 'KRW' : null);
  if (g === 'us_index' || g === 'rate' || g === 'ratio' || g === 'world_index') return null;
  if (g === 'commodity') return 'USD';
  if (g === 'crypto') return 'USD';
  if (g === 'us_stock' || g === 'etf') return 'USD';
  return 'KRW';
}

export function marketTemp(snap) {
  const rows = snap.items.filter((i) => i.dma20 !== null && i.dma20 !== undefined);
  const up = rows.filter((i) => i.dma20 > 0).length;
  return { n: rows.length, up, temp: rows.length ? Math.round((up / rows.length) * 100) : null };
}

export function uniBase(k) { return String(k).replace(/\.(KS|KQ|O|N|A|K)$/i, ''); }

// 종목 상세용 — 스냅샷·유니버스에서 심볼 찾기
export function findSymbol(snap, uni, key) {
  let item = snap._idx.get(key);
  if (item) return { item, key, uni: uni?._rows.find((r) => r.k === key) || uni?._byBase?.get(uniBase(key)) || null };
  const code = String(key).replace(/\.(KS|KQ)$/, '');
  const u = uni?._rows.find((r) => r.k === key) || uni?._byBase?.get(uniBase(key)) || uni?._rows.find((r) => r.k === code);
  if (u) {
    const snapKey = u.m === 'KOSPI' || u.m === 'KOSDAQ' ? (snap._byCode.get(u.k)?.y || `${u.k}.${u.m === 'KOSDAQ' ? 'KQ' : 'KS'}`) : u.k;
    item = snap._idx.get(snapKey) || snap._idx.get(uniBase(u.k)) || null;
    return { item, key: item ? item.y : snapKey, uni: u };
  }
  return { item: null, key, uni: null };
}

// 통합 검색 색인
export async function searchIndex() {
  const [uni, apts, sum, discl] = await Promise.all([universe(), aptIndex(), reSummary(), disclosures()]);
  const regs = new Map();
  for (const r of sum.regions) regs.set(r.code, { code: r.code, name: r.name, group: r.group_label });
  const dongs = new Map();
  for (const a of apts) {
    const k = a.code + '|' + a.umd;
    if (!dongs.has(k)) dongs.set(k, { code: a.code, umd: a.umd, region: regs.get(a.code)?.name || '' });
  }
  const corps = new Map();
  for (const it of discl.items) {
    if (it.code && !corps.has(it.code)) corps.set(it.code, { code: it.code, name: it.corp, market: it.market });
  }
  return {
    stocks: uni._rows,
    apts: apts,
    regions: [...regs.values()],
    dongs: [...dongs.values()],
    corps: [...corps.values()],
  };
}

// 기간 수익률 — 원래 통화와 원화 환산을 함께 계산한다.
// rows: hist rows, fxRows: 원/달러 hist rows, months: 되돌아볼 개월
// fromKRW: 자산 통화가 KRW 인지(=환산 불필요)
export function returns(rows, fxRows, months, fromKRW = false) {
  if (!rows || rows.length < 2) return null;
  const last = rows[rows.length - 1];
  const then = shiftMonths(last.d, -months);
  const p0 = valueAt(rows, then);
  if (!p0) return null;
  const native = (last.v / p0 - 1) * 100;
  let krw = native;
  if (!fromKRW) {
    const f0 = valueAt(fxRows, then), f1 = valueAt(fxRows, last.d);
    if (f0 && f1) krw = ((last.v * f1) / (p0 * f0) - 1) * 100;
  }
  return { native, krw, p0, p1: last.v, d0: then, d1: last.d };
}

// 동 단위 최근 실거래 요약 — apt/<시군구>.json 사전에서 84㎡(80~95) 중위와 최근 거래일
export function dongStats(aptData, umd) {
  if (!aptData) return { med84: null, last: null, n: 0 };
  const prices = [];
  let last = null, n = 0;
  for (const rows of Object.values(aptData)) {
    for (const r of rows) {
      const [d, area, , price, cancel, , u] = r;
      if (u !== umd || cancel) continue;
      n++;
      if (!last || d > last) last = d;
      if (area >= 80 && area <= 95 && price) prices.push(price);
    }
  }
  return { med84: prices.length >= 5 ? Math.round(median(prices)) : null, last, n };
}

// 좋아요 지역·단지의 최신 실거래 요약 (좋아요 화면에서 소량 사용)
export async function regionBrief(code) {
  const [sum, rent] = await Promise.all([reSummary(), rentSummary()]);
  const r = sum.regions.find((x) => x.code === code) || null;
  const rr = rent.regions.find((x) => x.code === code) || null;
  return { region: r, rent: rr };
}
