// 단지 실거래 계산 — 화면과 따로 검증한다(tests/ea.test.mjs).
// 거래 행: [계약일, 전용㎡, 층, 거래가(만원), 해제, 동, 법정동]
// 자료 파일은 단지 이름으로만 묶여 있어, 같은 시군구 안의 이름이 같은 다른 단지는 법정동으로 나눠 읽는다.
import { median } from './core.js';

export const BANDS = { all: ['전체', 0, 999], s: ['~65㎡', 0, 66], m: ['66~79㎡', 66, 80], l: ['84㎡대', 80, 96], xl: ['96㎡~', 96, 999] };
export const norm = (s) => String(s || '').replace(/아파트|\s|[()[\]·.,-]/g, '').toLowerCase();
const DAY = 86400000;
const UMD = 6;

/** 한 이름의 거래 → 법정동별 묶음. 거래 많은 순. */
export function byUmd(rows, at = UMD) {
  const m = new Map();
  for (const r of rows || []) { const u = r[at] || ''; if (!m.has(u)) m.set(u, []); m.get(u).push(r); }
  return [...m.entries()].map(([umd, list]) => ({ umd, rows: list })).sort((a, b) => b.rows.length - a.rows.length);
}

/** 시군구 자료 전체 → 단지 목록 [{name, umd, rows}] */
export function aptGroups(data) {
  const out = [];
  for (const [name, rows] of Object.entries(data || {})) for (const g of byUmd(rows)) out.push({ name, ...g });
  return out;
}

/**
 * 이름·법정동으로 단지 하나를 고른다. 법정동을 모르거나 맞는 것이 없으면 거래가 가장 많은 곳.
 * others: 같은 이름의 다른 단지(다른 법정동), matched: 요청한 법정동과 맞았는지.
 */
export function pickApt(data, name, umd = '') {
  const keys = Object.keys(data || {});
  const key = keys.find((k) => k === name) || keys.find((k) => norm(k) === norm(name));
  if (!key) return null;
  const gs = byUmd(data[key]); const hit = umd ? gs.find((g) => g.umd === umd) : null; const g = hit || gs[0];
  if (!g) return null;
  return { name: key, umd: g.umd, rows: g.rows, others: gs.filter((x) => x !== g).map((x) => x.umd), matched: !umd || !!hit };
}

/** 면적 탭: 거래가 많은 전용면적(반올림) 6개, 작은 것부터 */
export function areasOf(rows) {
  const cnt = new Map();
  for (const r of rows) if (!r[4]) { const a = Math.round(r[1]); cnt.set(a, (cnt.get(a) || 0) + 1); }
  return [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]).sort((a, b) => a - b);
}
/** 단지를 대표하는 면적: 84㎡가 있으면 84, 없으면 가운데 */
export function mainArea(rows) { const a = areasOf(rows); return a.includes(84) ? 84 : a[Math.floor(a.length / 2)] || 0; }
export const ofArea = (rows, area) => (area ? rows.filter((r) => Math.round(r[1]) === area) : rows);

export const MIN_SIDE = 2; // 등락률을 내려면 비교하는 두 기간에 각각 필요한 최소 거래 수

/**
 * 단지 거래 → 요약.
 *  med  최근 120일 중위가(거래가 없으면 마지막 3건 — nRecent 가 0)
 *  chg  최근 120일 vs 그 앞 180일. 같은 전용면적끼리만 비교해 거래 수로 가중 평균한다
 *       (면적이 다른 거래가 섞여 생기는 가짜 등락 방지). 어느 한쪽이라도 표본이 모자라면 null.
 */
export function aptStats(rows, band = 'all', now = Date.now()) {
  const [, lo, hi] = BANDS[band];
  const ok = rows.filter((r) => !r[4] && r[1] >= lo && r[1] < hi).sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
  if (!ok.length) return null;
  const age = (r) => now - Date.parse(r[0]);
  const recent = ok.filter((r) => age(r) <= 120 * DAY); const prev = ok.filter((r) => age(r) > 120 * DAY && age(r) <= 300 * DAY);
  const med = median((recent.length ? recent : ok.slice(0, 3)).map((r) => r[3]));
  const split = (list) => { const m = new Map(); for (const r of list) { const a = Math.round(r[1]); if (!m.has(a)) m.set(a, []); m.get(a).push(r[3]); } return m; };
  const A = split(recent); const B = split(prev); let sw = 0; let sum = 0; let na = 0; let nb = 0;
  for (const [a, xs] of A) {
    const ys = B.get(a); if (!ys) continue;
    const w = Math.min(xs.length, ys.length); sum += (median(xs) / median(ys) - 1) * w; sw += w; na += xs.length; nb += ys.length;
  }
  const chg = na >= MIN_SIDE && nb >= MIN_SIDE ? (sum / sw) * 100 : null;
  return { last: ok[0], med, chg, n: ok.length, nRecent: recent.length, hi: Math.max(...ok.map((r) => r[3])) };
}
export const THIN = '<span class="sub2" title="비교할 두 기간에 같은 면적 거래가 각각 2건 이상 있어야 등락률을 냅니다">표본 부족</span>';
