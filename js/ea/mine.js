// 내 자산 원장 접근 — 계정 서버(/me/assets, 비공개)와 이 기기 캐시 사이의 얇은 층.
// 공개 저장소·정적 파일에는 개인 값이 없다. 로그인한 본인만 서버에서 읽는다.
import { api, signedIn, snapshot, universe, findSym, fxNow, baseCode, hist, histIndex, yahooSym, lastAt } from './core.js';
import { valueRow, summarize, tradesOf, replay, rowPayload } from './ledger.js';
import { adjustTrades, factorAfter } from './splits.js';

let cache = null;
export const invalidate = () => { cache = null; };

export async function loadAssets() {
  if (!signedIn()) return null;
  if (cache) return cache;
  const p = api('/me/assets').then((r) => (Array.isArray(r) ? r : (r && (r.assets || r.items)) || []));
  cache = p.catch((e) => { cache = null; throw e; });
  return cache;
}

export const addAsset = async (body) => { const r = await api('/me/assets', { method: 'POST', body }); invalidate(); return r; };
export const saveAsset = async (id, body) => { const r = await api('/me/assets/' + encodeURIComponent(id), { method: 'PUT', body }); invalidate(); return r; };
export const removeAsset = async (id) => { const r = await api('/me/assets/' + encodeURIComponent(id), { method: 'DELETE' }); invalidate(); return r; };

/** 평가 문맥: 종목 찾기 + 환율 */
export async function valuationCtx() {
  const [s, u, fx] = await Promise.all([snapshot(), universe(), fxNow()]);
  const index = new Map();
  const find = (sym) => {
    const k = String(sym || '');
    if (index.has(k)) return index.get(k);
    const item = s._idx.get(k) || s._code.get(k) || s._code.get(baseCode(k)) || null;
    const uni = u._by.get(k) || u._base.get(baseCode(k)) || (item ? u._base.get(baseCode(item.y)) : null) || null;
    const hit = { item, uni }; index.set(k, hit); return hit;
  };
  return { find, fx };
}

/** 분할을 반영한 거래 목록. 분할이 없던 종목은 적힌 그대로 돌려준다. */
export async function adjusted(a, ctx, trades = tradesOf(a)) {
  const { item, uni } = ctx.find(a.symbol_or_code) || {};
  const sym = item ? item.y : uni ? yahooSym(uni) : null;
  const splits = item ? item.splits : sym && ((await histIndex()) || {})[sym]?.[1];
  if (!splits || !trades.some((t) => factorAfter(splits, t[0]) !== 1)) return trades;
  const h = await hist(sym); const usd = a.currency === 'USD';
  return adjustTrades(trades, splits, {
    closeAt: (d) => { const r = h && lastAt(h.rows, d); return r ? r.v : null; },
    // 달러 종목인데 환율이 1이면 원화 평단으로 옮겨 온 옛 기록이라 달러 종가와 견줄 수 없다
    comparable: (t) => !usd || (Number(t[4]) || 1) !== 1,
  });
}

/** 한 번에: 원장 + 평가 + 합계 */
export async function portfolio() {
  const assets = await loadAssets();
  if (assets === null) return null;
  const ctx = await valuationCtx();
  const held = assets.filter((a) => a.category === 'stock' || a.category === 'etf');
  const adj = new Map(await Promise.all(held.map(async (a) => [a.id, await adjusted(a, ctx)])));
  const rows = held.map((a) => valueRow(a, ctx, adj.get(a.id)));
  return { assets, rows, sum: summarize(assets, rows), fx: ctx.fx, ctx, trades: (a) => adj.get(a.id) || tradesOf(a) };
}

/** 거래 1건 추가/삭제 후 서버에 반영. a: 기존 행(없으면 신규 생성용 틀) */
export async function writeTrades(a, trades) {
  const adj = await valuationCtx().then((ctx) => adjusted(a, ctx, trades)).catch(() => trades); // 시세를 못 읽어도 기록은 저장한다
  const body = rowPayload(a, trades, adj);
  if (a.id) return saveAsset(a.id, body);
  return addAsset(body);
}
export { tradesOf, replay, findSym };
