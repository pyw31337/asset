// 지표 분석 — 수집된 시세로만 계산한다. 매수·매도 판단을 내지 않고, 지금 위치와 흐름만 말한다.
import { pct, n } from './core.js';

const ok = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));

/** 일간 수익률 [{d, r}] */
export function dailyReturns(rows) {
  const out = [];
  for (let i = 1; i < rows.length; i += 1) if (rows[i - 1].v > 0) out.push({ d: rows[i].d, r: rows[i].v / rows[i - 1].v - 1 });
  return out;
}

/** 두 일봉의 상관계수(같은 날짜끼리, 최근 days 거래일). 표본이 40개 미만이면 null. */
export function correlation(a, b, days = 250) {
  const mb = new Map(dailyReturns(b).map((x) => [x.d, x.r]));
  const pairs = dailyReturns(a).filter((x) => mb.has(x.d)).slice(-days).map((x) => [x.r, mb.get(x.d)]);
  if (pairs.length < 40) return null;
  const mx = pairs.reduce((s, p) => s + p[0], 0) / pairs.length; const my = pairs.reduce((s, p) => s + p[1], 0) / pairs.length;
  let sxy = 0; let sxx = 0; let syy = 0;
  for (const [x, y] of pairs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  if (!(sxx > 0) || !(syy > 0)) return null;
  return { r: sxy / Math.sqrt(sxx * syy), n: pairs.length };
}

/** 기준일=100 으로 맞춘 여러 시리즈(같은 구간 공통 시작일). */
export function rebase(list) {
  const start = list.reduce((m, rows) => (rows.length && (!m || rows[0].d > m) ? rows[0].d : m), null);
  return list.map((rows) => {
    const r = rows.filter((x) => x.d >= start);
    if (!r.length) return [];
    return r.map((x) => ({ d: x.d, v: (x.v / r[0].v) * 100 }));
  });
}

/** 최대낙폭(%)과 현재 낙폭(%). */
export function drawdown(rows) {
  let peak = -Infinity; let mdd = 0;
  for (const r of rows) { if (r.v > peak) peak = r.v; const dd = r.v / peak - 1; if (dd < mdd) mdd = dd; }
  const cur = rows.length ? rows[rows.length - 1].v / peak - 1 : 0;
  return { mdd: mdd * 100, cur: cur * 100 };
}

/** 연환산 변동성(%) */
export function volatility(rows, days = 60) {
  const r = dailyReturns(rows).slice(-days).map((x) => x.r);
  if (r.length < 20) return null;
  const m = r.reduce((a, b) => a + b, 0) / r.length;
  return Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / (r.length - 1)) * Math.sqrt(252) * 100;
}

/**
 * 스냅샷 한 항목 → 읽기 쉬운 분석 문장. 값이 없으면 그 문장은 만들지 않는다.
 * 각 줄: { k: 라벨, t: 문장, tone: 'up'|'down'|'flat' }
 */
export function readout(it) {
  const out = [];
  const push = (k, t, tn = 'flat') => out.push({ k, t, tone: tn });
  if (ok(it.chgytd) || ok(it.chg1y)) {
    const parts = [];
    if (ok(it.chg1m)) parts.push(`1개월 ${pct(it.chg1m, 1)}`);
    if (ok(it.chg3m)) parts.push(`3개월 ${pct(it.chg3m, 1)}`);
    if (ok(it.chgytd)) parts.push(`올해 ${pct(it.chgytd, 1)}`);
    if (ok(it.chg1y)) parts.push(`1년 ${pct(it.chg1y, 1)}`);
    push('흐름', parts.join(' · '), (it.chg1y ?? it.chgytd) > 0 ? 'up' : 'down');
  }
  if (ok(it.hi52) && ok(it.lo52) && it.hi52 > it.lo52 && ok(it.last)) {
    const pos = ((it.last - it.lo52) / (it.hi52 - it.lo52)) * 100;
    const word = pos >= 90 ? '52주 고점권' : pos >= 66 ? '52주 범위 위쪽' : pos >= 33 ? '52주 범위 중간' : pos >= 10 ? '52주 범위 아래쪽' : '52주 저점권';
    push('위치', `${word} — 고점 대비 ${pct(it.offhi52, 1)}, 저점 대비 ${pct(it.offlo52, 1)} (범위의 ${n(pos, 0)}%)`);
  }
  const mas = [['20일', it.dma20], ['60일', it.dma60], ['120일', it.dma120], ['200일', it.dma200]].filter(([, v]) => ok(v));
  if (mas.length) {
    const above = mas.filter(([, v]) => v > 0).length;
    const stance = above === mas.length ? '모든 이동평균선 위' : above === 0 ? '모든 이동평균선 아래' : `이동평균선 ${mas.length}개 중 ${above}개 위`;
    push('추세', `${stance} (${mas.map(([l, v]) => `${l} ${pct(v, 1)}`).join(' · ')})`, above === mas.length ? 'up' : above === 0 ? 'down' : 'flat');
  }
  if (ok(it.rsi14)) {
    const w = it.rsi14 >= 70 ? '과열 구간(70↑)' : it.rsi14 <= 30 ? '침체 구간(30↓)' : '중립 구간';
    push('RSI(14)', `${n(it.rsi14, 1)} — ${w}`);
  }
  if (ok(it.vol20) || ok(it.mdd1y)) {
    const p = [];
    if (ok(it.vol20)) p.push(`변동성(20일, 연환산) ${n(it.vol20, 1)}%`);
    if (ok(it.mdd1y)) p.push(`1년 최대낙폭 ${pct(it.mdd1y, 1)}`);
    push('위험', p.join(' · '));
  }
  if (ok(it.streak) && Math.abs(it.streak) >= 3) push('연속', `${Math.abs(it.streak)}거래일 연속 ${it.streak > 0 ? '상승' : '하락'}`, it.streak > 0 ? 'up' : 'down');
  if (ok(it.vratio) && (it.vratio >= 1.8 || it.vratio <= 0.5)) push('거래량', `최근 평균의 ${n(it.vratio, 1)}배`);
  return out;
}
