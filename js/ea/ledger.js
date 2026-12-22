// 내 자산 원장 계산 — 화면과 따로 검증한다(tests/ea.test.mjs).
// 입력은 계정 서버의 비공개 원장(/me/assets) 행과 공개 시세. 값을 모르면 0을 만들지 않고 null 로 둔다.
//
// 거래 한 건: [날짜, 'B'|'S', 수량, 가격(그 종목의 통화), 환율(원/달러·USD 종목만), 수수료(원)]
// 평단은 이동평균법. 팔면 그 시점의 평단 대비 실현손익이 생기고 남은 수량의 평단은 그대로다.

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export const CATS = { stock: '주식', etf: 'ETF', realestate: '부동산', cash: '현금·예금', pension: '연금', debt: '부채', other: '기타' };
export const CAT_ORDER = ['realestate', 'stock', 'etf', 'cash', 'pension', 'other', 'debt'];
export const META_LIMIT = 8192;

export const trade = (d, s, q, p, fx = null, fee = 0) => [d, s === 'S' ? 'S' : 'B', Number(q), Number(p), fx == null ? null : Number(fx), Number(fee) || 0];

/** 거래를 시간 순(같은 날은 매수 먼저)으로 세운다. i 는 원래 목록의 위치. */
export function ordered(trades) {
  return (trades || []).map((t, i) => ({ t, i })).filter(({ t }) => t && t[0] && Number(t[2]) > 0 && Number(t[3]) >= 0)
    .sort((a, b) => (a.t[0] < b.t[0] ? -1 : a.t[0] > b.t[0] ? 1 : a.t[1] === b.t[1] ? a.i - b.i : a.t[1] === 'B' ? -1 : 1));
}

/** 거래 목록 → 현재 보유와 실현손익. 보유보다 많이 판 거래는 issues 에 남기고 보유 수량만큼만 반영한다. */
export function replay(trades) {
  const seq = ordered(trades);
  const rows = seq.map((x) => x.t);
  let qty = 0; let costKrw = 0; let costNative = 0; let realized = 0; let fees = 0; let bought = 0; let sold = 0;
  const issues = []; const fills = [];
  let first = null; let last = null;
  for (let ix = 0; ix < rows.length; ix += 1) {
    const [d, side, q0, p, fx0, fee0] = rows[ix]; const oi = seq[ix].i;
    const fx = num(fx0) || 1; const fee = Number(fee0) || 0; const q = Number(q0);
    first = first || d; last = d;
    if (side === 'B') {
      const c = q * Number(p) * fx + fee;
      qty += q; costKrw += c; costNative += q * Number(p); fees += fee; bought += c;
      fills.push({ i: oi, d, side, q, p: Number(p), fx, qtyAfter: qty, avgAfter: qty ? costKrw / qty : null });
    } else {
      let sq = q;
      if (sq > qty + 1e-9) { issues.push({ d, msg: `${d} 매도 ${q}주가 보유 ${qty}주보다 많습니다` }); sq = qty; }
      if (sq <= 0) continue;
      const avg = qty ? costKrw / qty : 0; const avgN = qty ? costNative / qty : 0;
      const proceeds = sq * Number(p) * fx - fee;
      realized += proceeds - avg * sq; fees += fee; sold += proceeds;
      costKrw -= avg * sq; costNative -= avgN * sq; qty -= sq;
      if (qty < 1e-9) { qty = 0; costKrw = 0; costNative = 0; }
      fills.push({ i: oi, d, side, q: sq, p: Number(p), fx, qtyAfter: qty, avgAfter: qty ? costKrw / qty : null, realized: proceeds - avg * sq });
    }
  }
  return {
    qty, costKrw, avgKrw: qty ? costKrw / qty : null, avgNative: qty ? costNative / qty : null,
    realized, fees, bought, sold, first, last, issues, fills, count: rows.length,
  };
}

/** 원장 행에서 거래 목록을 꺼낸다(없으면 수량·평단으로 만든 1건짜리 기본 거래). */
export function tradesOf(a) {
  const m = a.meta || {};
  if (Array.isArray(m.tr) && m.tr.length) return m.tr;
  const q = num(a.quantity); const avg = num(a.avg_price);
  if (q && avg !== null) {
    // 이전 버전에서 수량·평단만 적어 둔 행 — 원화 환산 평단이라 환율은 1로 본다.
    return [[m.as_of || a.created_at?.slice(0, 10) || '2000-01-01', 'B', q, avg, 1, 0]];
  }
  return [];
}

/** 거래를 바꾼 뒤 서버에 보낼 본문. 거래는 적은 그대로, 수량·평단·손익은 분할을 반영한(adjusted) 값으로 저장한다. 용량이 넘으면 오류를 던진다. */
export function rowPayload(a, trades, adjusted = trades) {
  const p = replay(adjusted);
  const meta = { ...(a.meta || {}), tr: trades.map((t) => trade(...t)) };
  meta.realized = Math.round(p.realized);
  meta.first = p.first || undefined; meta.last = p.last || undefined;
  if (JSON.stringify(meta).length > META_LIMIT - 200) throw new Error('거래 기록이 저장 한도에 가깝습니다. 오래된 거래를 정리해 주세요.');
  return {
    category: a.category, symbol_or_code: a.symbol_or_code, name: a.name, currency: a.currency || 'KRW',
    quantity: Math.round(p.qty * 1e4) / 1e4, avg_price: p.avgKrw === null ? null : Math.round(p.avgKrw * 100) / 100, meta,
  };
}

/**
 * 보유 한 줄의 평가. ctx = { find(symbol) → {item, uni}, fx }.
 * trades 는 분할을 반영한 거래(생략하면 적힌 그대로).
 *   price/priceKrw 현재가, evalKrw 평가금액, costKrw 원금, pnl/pnlPct 평가손익, realized 실현손익
 */
export function valueRow(a, ctx, trades = tradesOf(a)) {
  const pos = replay(trades);
  const { item, uni } = ctx.find(a.symbol_or_code) || {};
  const isUS = a.currency === 'USD' || (!item && uni && !(uni.m === 'KOSPI' || uni.m === 'KOSDAQ'));
  const px = num(item && item.last) ?? num(uni && uni.p);
  const rate = isUS ? (num(ctx.fx) || null) : 1;
  const priceKrw = px !== null && rate ? px * rate : null;
  const qty = pos.qty;
  let evalKrw = priceKrw !== null ? qty * priceKrw : null;
  if (evalKrw === null && (a.category === 'stock' || a.category === 'etf') && num(a.manual_value_krw) !== null) evalKrw = num(a.manual_value_krw);
  const costKrw = pos.count ? pos.costKrw : null;
  const pnl = evalKrw !== null && costKrw !== null ? evalKrw - costKrw : null;
  return {
    id: a.id, category: a.category, symbol: a.symbol_or_code, name: a.name, cur: isUS ? 'USD' : 'KRW',
    qty, avgKrw: pos.avgKrw, avgNative: pos.avgNative, price: px, priceKrw, evalKrw, costKrw,
    pnl, pnlPct: pnl !== null && costKrw ? (pnl / costKrw) * 100 : null,
    realized: pos.realized, chg1d: num(item && item.chg1d), asof: (item && item.asof) || null, live: !!(item || uni) && px !== null,
    first: pos.first, trades: pos.count, issues: pos.issues, closed: qty === 0 && pos.count > 0,
  };
}

/**
 * 비중·합계. 부채는 음수로 더해 순자산을 낸다.
 * 연금은 '퇴직할 때 받는 돈'이라 총자산·순자산에서 빼고 pension 으로 따로 센다(2026-11-21 영우님 확정 — 라임리와 같은 기준).
 */
export function summarize(assets, rows) {
  const by = {};
  let gross = 0; let debt = 0; let cost = 0; let pnl = 0; let realized = 0; let pnlBase = 0; let unknown = 0; let pension = 0;
  for (const r of rows) {
    realized += r.realized || 0;
    if (r.closed) continue;
    if (r.evalKrw === null) { unknown += 1; continue; }
    by[r.category] = (by[r.category] || 0) + r.evalKrw; gross += r.evalKrw;
    if (r.pnl !== null) { pnl += r.pnl; pnlBase += r.costKrw; }
    if (r.costKrw !== null) cost += r.costKrw;
  }
  for (const a of assets) {
    if (a.category === 'stock' || a.category === 'etf') continue;
    const v = num(a.manual_value_krw);
    if (v === null) { unknown += 1; continue; }
    if (a.category === 'debt') { debt += v; continue; }
    if (a.category === 'pension') { pension += v; continue; }
    const role = (a.meta || {}).role;
    if (a.category === 'realestate' && (role === 'past' || role === 'candidate')) continue; // 이력·후보는 자산이 아니다
    by[a.category] = (by[a.category] || 0) + v; gross += v;
  }
  return { by, gross, debt, net: gross - debt, pension, cost, pnl, pnlPct: pnlBase ? (pnl / pnlBase) * 100 : null, realized, unknown };
}

/** 부동산 줄의 역할: 보유(own) · 살았던 집(past) · 관심(candidate) */
export const homeRole = (a) => { const r = (a.meta || {}).role; return r === 'past' || r === 'candidate' ? r : 'own'; };
export const ROLE_LABEL = { own: '보유', past: '살았던 집', candidate: '관심' };

/**
 * 거래 이력으로 하루 단위 평가금액·투입원금 곡선을 만든다.
 * rowsBy: [{ trades, hist: rows|null, usd: bool }] · fx: 원/달러 일봉 rows.
 * 시세 기록이 없는 종목은 건너뛰고 covered/total 로 알려 준다.
 */
export function equityCurve(items, fx) {
  const usable = items.filter((x) => x.hist && x.hist.length && x.trades.length);
  if (!usable.length) return { points: [], covered: 0, total: items.length };
  const first = usable.reduce((m, x) => { const d = replay(x.trades).first; return d && (!m || d < m) ? d : m; }, null);
  if (!first) return { points: [], covered: 0, total: items.length };
  const dates = new Set();
  for (const x of usable) for (const r of x.hist) if (r.d >= first) dates.add(r.d);
  const days = [...dates].sort();
  const fxAt = (d) => { let lo = 0; let hi = fx.length - 1; let b = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (fx[m].d <= d) { b = m; lo = m + 1; } else hi = m - 1; } return b >= 0 ? fx[b].v : null; };
  const state = usable.map((x) => ({ x, ts: ordered(x.trades).map((o) => o.t), i: 0, qty: 0, cost: 0, hi: 0 }));
  const points = [];
  for (const d of days) {
    let value = 0; let invested = 0; let ok = false;
    for (const s of state) {
      while (s.i < s.ts.length && s.ts[s.i][0] <= d) {
        const [, side, q, p, f, fee] = s.ts[s.i]; const rate = Number(f) || 1;
        if (side === 'B') { s.qty += q; s.cost += q * p * rate + (fee || 0); } else { const avg = s.qty ? s.cost / s.qty : 0; const sq = Math.min(q, s.qty); s.qty -= sq; s.cost -= avg * sq; }
        s.i += 1;
      }
      while (s.hi + 1 < s.x.hist.length && s.x.hist[s.hi + 1].d <= d) s.hi += 1;
      const h = s.x.hist[s.hi];
      const rate = s.x.usd ? fxAt(d) : 1;
      if (!h || h.d > d || !rate) continue; // 그날 시세를 모르면 평가액·원금 모두 뺀다(원금만 더하면 가짜 손실로 보인다)
      if (s.qty > 0) { value += s.qty * h.v * rate; ok = true; }
      invested += s.cost;
    }
    if (ok) points.push({ d, v: value, c: invested });
  }
  return { points, covered: usable.length, total: items.length };
}
