// 내 자산관리 계산 — 화면과 따로 검증한다(입력: lets-account /me/assets, 시세: data/market).
// 통화는 모두 원화(KRW)로 맞춘다. 달러 자산은 원/달러 환율로 환산한다.
import { itemCur, findSymbol, median } from './data.js';

export const CAT = {
  stock: '주식', etf: 'ETF', realestate: '부동산', cash: '현금·예적금',
  debt: '부채', pension: '퇴직연금', other: '기타',
};
export const CAT_ORDER = ['realestate', 'stock', 'etf', 'cash', 'other', 'pension', 'debt'];

const num = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));

/** 통화 판정 — 스냅샷 항목이 있으면 그 group, 없으면 유니버스 시장으로 본다. */
function nativeCur(item, u) {
  if (item) return itemCur(item);
  if (!u) return 'KRW';
  return u.m === 'KOSPI' || u.m === 'KOSDAQ' ? 'KRW' : 'USD';
}

/**
 * 보유 주식·ETF 한 행. 값을 모르면 억지로 0을 만들지 않고 null 로 둔다.
 *   price     현재가(그 종목의 통화)
 *   priceKrw  현재가 원화 환산
 *   evalKrw   평가금액(원)
 *   costKrw   매입원금(원) — meta.cost_krw(증권사 실측) 우선, 없으면 수량×평단
 */
export function holdingRow(a, snap, uni, fx) {
  const key = a.symbol_or_code || '';
  const base = String(key).replace(/\.(KS|KQ)$/i, '');
  // 스냅샷이 있으면 그것으로(코드에 .KS 가 붙어 있어도 찾는다), 없으면 유니버스까지 본다.
  const direct = snap && snap._idx ? (snap._idx.get(key) || (snap._byCode && snap._byCode.get(base)) || null) : null;
  const found = direct ? { item: direct, uni: uni ? (uni._byBase && uni._byBase.get(base)) || null : null } : findSymbol(snap, uni, key);
  const item = found.item;
  const u = found.uni;
  const cur = nativeCur(item, u);
  const price = num(item && item.last) ?? num(u && u.p);
  const rate = cur === 'USD' ? (num(fx) || 1) : 1;
  const priceKrw = price === null ? null : price * rate;
  const qty = num(a.quantity);
  const avg = num(a.avg_price);
  let evalKrw = qty !== null && priceKrw !== null ? qty * priceKrw : null;
  if (evalKrw === null) evalKrw = num(a.manual_value_krw);
  let costKrw = num(a.meta && a.meta.cost_krw);
  if (costKrw === null && qty !== null && avg !== null) costKrw = qty * avg;
  const pnl = evalKrw !== null && costKrw !== null ? evalKrw - costKrw : null;
  const pnlPct = pnl !== null && costKrw ? (pnl / costKrw) * 100 : null;
  return {
    id: a.id, category: a.category, symbol: a.symbol_or_code || '', name: a.name,
    qty, avg, cur, price, priceKrw, fxRate: rate,
    evalKrw, costKrw, pnl, pnlPct,
    chg1d: item ? num(item.chg1d) : null,
    asof: (item && item.asof) || (a.meta && a.meta.as_of) || null,
    market: (u && u.m) || (item && item.group) || '',
    live: !!(item && price !== null),
  };
}

export function holdingRows(assets, snap, uni, fx) {
  return (assets || []).filter((a) => a.category === 'stock' || a.category === 'etf')
    .map((a) => holdingRow(a, snap, uni, fx));
}

/**
 * 전체 요약. 퇴직연금은 '퇴직할 때 받는 돈'이라 순자산 주 수치에서 빼고 따로 센다
 * (2026-11-21 영우님 확정 — 라임리와 같은 기준).
 */
export const isHistoryHome = (a) => a && a.category === 'realestate' && !!a.meta && (a.meta.role === 'past' || a.meta.role === 'candidate');

export function summarize(assets, rows) {
  const s = {
    realestate: 0, cash: 0, other: 0, pension: 0, debt: 0, mortgage: 0, card: 0,
    stocks: 0, stockCost: 0,
  };
  for (const a of assets || []) {
    const v = num(a.manual_value_krw) || 0;
    // 이전 거주지·이사 후보지는 주거 이력용이다 — 지금 가진 자산이 아니므로 합계에서 뺀다.
    if (a.category === 'realestate') { if (!isHistoryHome(a)) s.realestate += v; }
    else if (a.category === 'cash') s.cash += v;
    else if (a.category === 'other') s.other += v;
    else if (a.category === 'pension') s.pension += v;
    else if (a.category === 'debt') {
      s.debt += v;
      if ((a.meta && a.meta.kind) === 'mortgage') s.mortgage += v; else s.card += v;
    }
  }
  for (const r of rows || []) {
    if (r.evalKrw !== null) s.stocks += r.evalKrw;
    if (r.costKrw !== null) s.stockCost += r.costKrw;
  }
  s.totalAssets = s.realestate + s.stocks + s.cash + s.other;
  s.net = s.totalAssets - s.debt;
  s.netWithPension = s.net + s.pension;
  s.pnl = s.stockCost ? s.stocks - s.stockCost : null;
  s.pnlPct = s.pnl !== null && s.stockCost ? (s.pnl / s.stockCost) * 100 : null;
  s.count = (assets || []).length;
  return s;
}

/** 자산 비중 — 퇴직연금은 별도, 부채는 따로 표시한다. share 는 총자산 대비 %. */
export function allocation(s) {
  const parts = [
    { key: 'realestate', label: '부동산', value: s.realestate },
    { key: 'stocks', label: '주식·ETF', value: s.stocks },
    { key: 'cash', label: '현금·예적금', value: s.cash },
    { key: 'other', label: '기타', value: s.other },
  ].filter((p) => p.value > 0);
  const total = s.totalAssets || 0;
  for (const p of parts) p.share = total ? (p.value / total) * 100 : 0;
  return parts.sort((a, b) => b.value - a.value);
}

/** 주택담보 비율(LTV) — 부채 중 kind=mortgage 만 쓴다. */
export function ltv(mortgage, homeValue) {
  if (!homeValue || mortgage === null || mortgage === undefined) return null;
  return (mortgage / homeValue) * 100;
}

/** 현금으로 버틸 수 있는 개월 — 지출이 0이면 null(계산 불가). */
export function runway(cash, monthlyOut) {
  if (!monthlyOut || monthlyOut <= 0) return null;
  return cash / monthlyOut;
}

/** 총부채상환비율(DSR 근사) — 연 원리금 / 연 소득 */
export function dsr(monthlyDebt, monthlyIncome) {
  if (!monthlyIncome || monthlyIncome <= 0) return null;
  return (monthlyDebt / monthlyIncome) * 100;
}

/** 원화·달러 노출 — 주식·ETF 평가금액 기준 */
export function fxMix(rows) {
  let krw = 0, usd = 0;
  for (const r of rows || []) {
    if (r.evalKrw === null) continue;
    if (r.cur === 'USD') usd += r.evalKrw; else krw += r.evalKrw;
  }
  const total = krw + usd;
  return { krw, usd, total, usdShare: total ? (usd / total) * 100 : 0 };
}

/** 퇴직연금 위험자산 비중 — DC·IRP 위험자산 투자한도 70% */
export const PENSION_RISK_LIMIT = 70;
export function pensionRisk(pensionAssets) {
  let risk = 0, safe = 0, total = 0;
  for (const a of pensionAssets || []) {
    const v = num(a.manual_value_krw) || 0;
    total += v;
    const kind = String((a.meta && a.meta.risk) || '');
    if (kind.indexOf('주식') === 0 || kind.indexOf('주식') >= 0) risk += v; else safe += v;
  }
  return { risk, safe, total, riskShare: total ? (risk / total) * 100 : 0, limit: PENSION_RISK_LIMIT };
}

/** 단지 실거래 — 같은 면적대(기본 80~95㎡)만. 해제 거래 제외. */
export function aptTrades(list, lo = 80, hi = 95) {
  const rows = (list || [])
    .filter((r) => r && r[0] && r[3] && !r[4])
    .map((r) => ({ date: r[0], area: Number(r[1]), floor: Number(r[2]) || null, price: Number(r[3]), dong: r[5] || '', umd: r[6] || '' }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const band = rows.filter((r) => r.area >= lo && r.area <= hi);
  return {
    all: rows,
    band,
    latest: band[0] || rows[0] || null,
    median: band.length ? Math.round(median(band.map((r) => r.price))) : null,
    count: band.length,
    perPyeong: (r) => Math.round(r.price / (r.area / 3.305785)),
  };
}

/** 기준일이 오래된 항목 — 갱신이 필요한 것만 골라낸다(일 단위). */
export function stale(assets, nowYmd, days = 20) {
  const t = new Date(nowYmd + 'T00:00:00Z').getTime();
  return (assets || []).map((a) => {
    const asof = (a.meta && a.meta.as_of) || null;
    if (!asof) return null;
    const d = Math.round((t - new Date(asof + 'T00:00:00Z').getTime()) / 864e5);
    return d >= days ? { id: a.id, name: a.name, asof, days: d } : null;
  }).filter(Boolean).sort((a, b) => b.days - a.days);
}
