// 화면과 따로 검증할 수 있는 순수 계산 — 임원 매매 집계, 급변 판정.

// 10% 이상·사실상 지배주주 보고는 시장 매매가 아닐 수 있어 임원 본인의 매매와 따로 센다.
export const isHolderReport = (t) => Boolean(t.major_holder) && t.major_holder !== '-';

export function splitInsiders(list) {
  const traded = (list || []).filter((t) => Number.isFinite(t.value_krw) && t.value_krw);
  const exec = traded.filter((t) => !isHolderReport(t));
  const holders = traded.filter(isHolderReport);
  const buys = exec.filter((t) => t.change > 0);
  const sells = exec.filter((t) => t.change < 0);
  const sum = (a) => a.reduce((s, t) => s + t.value_krw, 0);
  const buySum = sum(buys);
  const sellSum = Math.abs(sum(sells));
  return { buys, sells, holders, buySum, sellSum, net: buySum - sellSum, holderNet: sum(holders) };
}

// 좋아요 종목 중 하루 변동이 기준 이상인 것
export function bigMovers(items, limit = 5) {
  return (items || []).filter((i) => i && Number.isFinite(i.chg1d) && Math.abs(i.chg1d) >= limit);
}

// 외부 링크는 http(s)만 통과시킨다
export function safeUrl(u) {
  try {
    const x = new URL(String(u), 'https://example.invalid/');
    return x.protocol === 'https:' || x.protocol === 'http:' ? String(u) : '#';
  } catch { return '#'; }
}
