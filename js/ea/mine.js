// 내 자산 원장 접근 — 계정 서버(/me/assets, 비공개)와 이 기기 캐시 사이의 얇은 층.
// 공개 저장소·정적 파일에는 개인 값이 없다. 로그인한 본인만 서버에서 읽는다.
import { api, signedIn, snapshot, universe, findSym, fxNow, baseCode } from './core.js';
import { valueRow, summarize, tradesOf, replay, rowPayload } from './ledger.js';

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

/** 한 번에: 원장 + 평가 + 합계 */
export async function portfolio() {
  const assets = await loadAssets();
  if (assets === null) return null;
  const ctx = await valuationCtx();
  const rows = assets.filter((a) => a.category === 'stock' || a.category === 'etf').map((a) => valueRow(a, ctx));
  return { assets, rows, sum: summarize(assets, rows), fx: ctx.fx, ctx };
}

/** 거래 1건 추가/삭제 후 서버에 반영. a: 기존 행(없으면 신규 생성용 틀) */
export async function writeTrades(a, trades) {
  const body = rowPayload(a, trades);
  if (a.id) return saveAsset(a.id, body);
  return addAsset(body);
}
export { tradesOf, replay, findSym };
