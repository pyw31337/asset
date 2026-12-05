// 사라진 매물 ↔ 국토부 실거래 연결 (순수 함수). 확실한 연결이 아니라 '추정'이며 점수와 함께 보여준다.
const DAY = 86400000;
const t = (d) => Date.parse(String(d).length === 10 ? d + 'T00:00:00Z' : d);
export const days = (a, b) => Math.round((t(a) - t(b)) / DAY);

// listing: {no, area, floor, first_day, gone_day, last_price, min_price, max_price, dong}
// trades: [{date, area, floor, price, cancel}]  (price 만원)
export function linkTrades(listings, trades) {
  const cand = [];
  const ts = trades.filter((x) => !x.cancel && x.price && x.date);
  listings.forEach((l, li) => {
    if (l.status !== 'gone' || !l.gone_day || !l.last_price) return;
    ts.forEach((x, ti) => {
      if (l.area != null && Math.abs(x.area - l.area) > 0.6) return;
      if (l.floor != null && x.floor != null && l.floor !== x.floor) return;
      if (days(x.date, l.first_day) < -14) return;
      const gap = days(x.date, l.gone_day);
      if (gap > 90 || gap < -60) return;
      const ratio = x.price / l.last_price;
      if (ratio < 0.8 || ratio > 1.03) return;
      cand.push({ li, ti, score: Math.abs(1 - ratio) * 4 + Math.abs(gap) / 60 });
    });
  });
  cand.sort((a, b) => a.score - b.score);
  const usedL = new Set(), usedT = new Set(), out = new Map();
  for (const c of cand) {
    if (c.score > 1.2 || usedL.has(c.li) || usedT.has(c.ti)) continue;
    usedL.add(c.li); usedT.add(c.ti);
    const x = ts[c.ti], l = listings[c.li];
    out.set(l.no, { trade: x, score: +c.score.toFixed(2), conf: c.score < 0.35 ? 'high' : c.score < 0.8 ? 'mid' : 'low',
      gapPct: +((x.price / l.last_price - 1) * 100).toFixed(1), gapDays: days(x.date, l.gone_day) });
  }
  return out;
}

// 같은 호수를 여러 부동산이 올린 중복 매물(동·층·면적 같음) 표시
export function dupGroups(listings) {
  const g = new Map();
  for (const l of listings) {
    if (!l.dong || l.floor == null) continue;
    const k = `${l.trade}|${l.dong}|${l.floor}|${Math.round(l.area || 0)}`;
    (g.get(k) || g.set(k, []).get(k)).push(l.no);
  }
  const dup = new Map();
  for (const ns of g.values()) if (ns.length > 1) ns.forEach((n) => dup.set(n, ns.length));
  return dup;
}
