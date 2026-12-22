// 액면분할·병합 반영 — 공개 시세는 분할 후 기준으로 소급돼 있으므로, 분할 전에 적은 거래도 같은 기준으로 맞춘다.
// 원장에 적힌 거래(meta.tr)는 바꾸지 않고 계산할 때만 환산한다.
// splits: [[날짜, 비율]] — 10대 1 분할이면 10, 5주를 1주로 병합하면 0.2

/** 그 날짜 뒤에 있었던 분할 비율의 곱 */
export const factorAfter = (splits, d) => (splits || []).reduce((f, [sd, r]) => (sd > d && Number(r) > 0 ? f * Number(r) : f), 1);

/**
 * 거래 목록을 지금 주식 수 기준으로 환산한다(길이·순서 유지).
 *  closeAt(d): 그날의 소급 종가. 적은 가격이 이미 소급 가격에 가까우면(증권사 앱의 수정 수량을 옮겨 적은 경우) 그대로 둔다.
 *  comparable(t): 적은 가격을 closeAt 과 바로 견줄 수 있는 거래인지(통화가 같은지)
 */
export function adjustTrades(trades, splits, { closeAt = () => null, comparable = () => true } = {}) {
  return (trades || []).map((t) => {
    const f = factorAfter(splits, t[0]);
    if (f === 1 || t[0] === '2000-01-01') return t; // 2000-01-01 은 날짜를 모르는 옛 기록 — 적힌 수량이 현재 수량이다
    const p = Number(t[3]); const c = comparable(t) ? Number(closeAt(t[0])) || null : null;
    if (c && p > 0 && Math.abs(Math.log(f)) > Math.log(1.5) && Math.abs(Math.log(p / c)) < Math.abs(Math.log(p / (c * f)))) return t;
    return [t[0], t[1], Number(t[2]) * f, p / f, t[4], t[5]];
  });
}
