// 교차 환산 — 같은 집값을 다른 자산으로 나눠 본다. 모든 계산의 기준가와 가정을 화면에 적는다.
import { snapshot, hist, fxSeries, reSummary, rentSummary, reApt, returns, valueAt, shiftMonths, median, itemCur } from '../data.js';
import { sec, dbar, empty } from '../ui.js';
import { n, pct, pctS, eok, money, wonShort, dDot, esc, icon } from '../fmt.js';
import { prefs } from '../store.js';

const SALARY = 300;               // 만원 — 사용자가 밝힌 월급(가정)
const MORTGAGE = { principal: 60000, rate: 4.05 };  // 만원, % — 사용자가 밝힌 주담대 조건(가정)

export async function render(root) {
  const [snap, fx, re, rent] = await Promise.all([snapshot(), fxSeries(), reSummary(), rentSummary().catch(() => null)]);
  const S = snap._idx;
  const code = prefs.hood.code;
  const region = re.regions.find((r) => r.code === code) || re.regions.find((r) => r.code === '11530');
  const rr = rent?.regions.find((r) => r.code === region.code) || null;
  const aptNow = region.p84_3;                       // 만원
  const yoy = region.ppy3_yoy ?? 0;
  const aptThen = aptNow / (1 + yoy / 100);

  // 오류동 실거래 중위(있으면) — 내 동네 기준
  const dong = prefs.hood.umd;
  const apt = await reApt(region.code).catch(() => null);
  const dongMedian = apt && dong ? dongMedianOf(apt, dong) : null;

  const assets = [
    { key: 'ss', sym: '005930.KS', name: '삼성전자', unit: '주', cur: 'KRW' },
    { key: 'spy', sym: 'SPY', name: 'S&P 500 (SPY)', unit: '주', cur: 'USD' },
    { key: 'gold', sym: 'GOLD_KRW_DON', name: '금', unit: '돈', cur: 'KRW' },
  ];
  const rows = [];
  for (const a of assets) {
    const h = await hist(a.sym);
    const item = S.get(a.sym);
    if (!h) continue;
    const then = valueAt(h.rows, shiftMonths(h.rows[h.rows.length - 1].d, -12));
    const now = h.rows[h.rows.length - 1].v;
    if (!then || !now) continue;
    // 달러 자산은 원화로 바꿔서 센다
    const fxThen = valueAt(fx.rows, shiftMonths(h.rows[h.rows.length - 1].d, -12)) || fx.rows[fx.rows.length - 1].v;
    const fxNow = fx.rows[fx.rows.length - 1].v;
    const p0 = a.cur === 'USD' ? then * fxThen : then;
    const p1 = a.cur === 'USD' ? now * fxNow : now;
    rows.push({
      ...a, p0, p1, then: aptThen * 1e4 / p0, now: aptNow * 1e4 / p1,
      ret: (p1 / p0 - 1) * 100, rel: (p1 / p0 - 1) * 100 - yoy,
      note: a.cur === 'USD' ? `1주 $${n(now, 2)} · ${n(fxNow, 0)}원` : `1${a.unit} ${n(now, 0)}원`,
    });
  }
  // 월급 — 단가 고정
  rows.push({
    key: 'salary', sym: null, name: '월급 300만', unit: '개월', cur: 'KRW',
    then: aptThen / SALARY, now: aptNow / SALARY, ret: 0, rel: -yoy, note: '월 300만원(가정)', p0: SALARY * 1e4, p1: SALARY * 1e4,
  });

  const maxAbs = Math.max(...rows.map((r) => Math.abs(r.rel)), 1);
  const monthly = (MORTGAGE.principal * 1e4) * (MORTGAGE.rate / 100) / 12;
  const i = MORTGAGE.rate / 100 / 12;
  const equal = (MORTGAGE.principal * 1e4) * i / (1 - Math.pow(1 + i, -360));

  const quad = rows.slice(0, 3);
  const salaryRow = rows[3];

  root.innerHTML = `
  <section class="hero">
    <div class="kick"><span>교차 환산</span><span class="now">${dDot(region.last_trade || '')} 기준 · ${esc(region.group_label)} ${esc(region.name)}</span></div>
    <h1 class="big">${esc(region.name)} 84㎡ 한 채로,<br>오늘 무엇을 살 수 있나.</h1>
    <p class="lede">${esc(region.name)} 84㎡ 중위 매매가 <b>${eok(aptNow)}</b>. 같은 돈을 다른 자산으로 바꾸면 몇 개가 되는지,
      1년 전과 비교하면 얼마나 달라졌는지 셉니다. 집값이 오른 게 아니라 <b>다른 자산이 더 크게 움직인 해</b>인지가 이 화면의 질문입니다.</p>
    <div class="quad">
      ${quad.map((r) => `<div><span class="k">${esc(r.name)}</span>
        <div class="v">${n(r.now, 0)}<small>${r.unit}</small></div>
        <div class="d">1년 전 ${n(r.then, 0)}${r.unit} · <b>${pct((r.now / r.then - 1) * 100, 1)}</b></div></div>`).join('')}
      <div><span class="k">월급 300만</span><div class="v">${n(salaryRow.now, 0)}<small>개월</small></div>
        <div class="d">${Math.floor(salaryRow.now / 12)}년 ${Math.round(salaryRow.now % 12)}개월 · 1년 전 ${n(salaryRow.then, 0)}개월</div></div>
    </div>
  </section>

  ${sec('01', '같은 집, 다른 자산', `${esc(region.name)} 84㎡ 중위 ${eok(aptNow)} → 자산 수량`,
    `<div class="tw"><table class="tbl flow">
      <thead><tr><th>자산</th><th class="r">1년 전</th><th class="r">오늘</th><th class="r">수량 변화</th><th class="r">자산 1년</th><th class="r">집값 대비</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td><span class="nm">${esc(r.name)}</span><div class="sub">${r.note}</div></td>
        <td class="n r" data-l="1년 전">${n(r.then, 0)}${r.unit}</td>
        <td class="n r" data-l="오늘">${n(r.now, 0)}${r.unit}</td>
        <td class="n r" data-l="수량 변화">${pctS((r.now / r.then - 1) * 100, 1)}</td>
        <td class="n r" data-l="자산 1년">${r.key === 'salary' ? '—' : pctS(r.ret, 1)}</td>
        <td class="n r" data-l="집값 대비">${r.key === 'salary' ? '—' : pctS(r.rel, 1) + 'p'}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="note" style="margin-top:12px">‘집값 대비’는 자산의 1년 수익률에서 ${esc(region.name)} 84㎡ 평당가 상승률 ${pct(yoy, 1)}를 뺀 값입니다. 같은 돈으로 살 수 있는 수량이 늘었으면 +, 줄었으면 −입니다.</p>`)}

  ${sec('02', '집보다 빨리 오른 것은', `1년 수익률 − 집값 상승률 · %p`,
    `<div class="tw"><table class="tbl">
      ${rows.filter((r) => r.key !== 'salary').map((r) => `<tr>
        <td style="width:150px"><span class="nm">${esc(r.name)}</span></td>
        <td style="width:56%">${dbar(r.rel, maxAbs)}</td>
        <td class="n r">${pct(r.rel, 1)}p</td></tr>`).join('')}
      <tr><td><span class="nm">${esc(region.name)} 84㎡</span></td><td>${dbar(0, maxAbs)}</td><td class="n r">기준</td></tr>
    </table></div>
    <p class="lead" style="margin-top:18px">${interpret(rows, yoy)}</p>`)}

  ${sec('03', '내 동네 기준', dongMedian ? `${esc(dong)} 84㎡ 실거래 중위 ${eok(dongMedian)}` : '실거래 자료 없음',
    dongMedian ? `<div class="quad">
      ${['005930.KS', 'SPY', 'GOLD_KRW_DON'].map((sym) => ({ sym })).map(({ sym }) => {
      const r = rows.find((x) => x.sym === sym);
      if (!r) return '';
      return `<div><span class="k">${esc(r.name)}</span><div class="v">${n(dongMedian * 1e4 / r.p1, 0)}<small>${r.unit}</small></div>
        <div class="d">${r.note}</div></div>`;
    }).join('')}
      <div><span class="k">월급 300만</span><div class="v">${n(dongMedian / SALARY, 0)}<small>개월</small></div>
        <div class="d">${Math.floor(dongMedian / SALARY / 12)}년 ${Math.round(dongMedian / SALARY % 12)}개월</div></div>
    </div><p class="note" style="margin-top:12px">${esc(dong)} 최근 실거래 84㎡(전용 80~95㎡) 중위값. 표본이 적은 동은 하루 이틀 거래에 흔들립니다.</p>`
      : `<div class="empty">${esc(dong)}의 단지별 실거래 자료가 아직 없습니다. <b>내 동네</b>에서 다른 지역을 골라 보세요.</div>`)}

  ${sec('04', '무엇으로 계산했나', '기준가와 가정',
    `<div class="tw"><table class="tbl mini">
      <thead><tr><th>항목</th><th class="r">1년 전</th><th class="r">오늘</th><th class="r hide-m">출처</th></tr></thead>
      <tbody>
        ${rows.filter((r) => r.sym).map((r) => `<tr><td>${esc(r.name)}</td><td class="n r">${r.cur === 'KRW' ? money(r.p0, 'KRW') : n(r.p0, 0) + '원'}</td><td class="n r">${r.cur === 'KRW' ? money(r.p1, 'KRW') : n(r.p1, 0) + '원'}</td><td class="dim r hide-m">시세</td></tr>`).join('')}
        <tr><td>${esc(region.name)} 84㎡ 중위</td><td class="n r">${eok(aptThen)}</td><td class="n r">${eok(aptNow)}</td><td class="dim r hide-m">국토부 실거래</td></tr>
        <tr><td>월급</td><td class="n r">300만</td><td class="n r">300만</td><td class="dim r hide-m">가정</td></tr>
        <tr><td>전세 84㎡</td><td class="n r">—</td><td class="n r">${rr ? eok(rr.jeonse84) : '—'}</td><td class="dim r hide-m">국토부 전월세</td></tr>
      </tbody>
    </table></div>
    <div class="cols3" style="margin-top:24px">
      <div><h3 class="h3">집값 1년 전</h3><p class="note">오늘 중위가에서 평당가 상승률 ${pct(yoy, 1)}를 역산했습니다. 표본 시점 차이로 ±1% 안팎 오차가 있을 수 있고, 수량 변화는 이 값에 민감합니다.</p></div>
      <div><h3 class="h3">월급 300만원</h3><p class="note">세후 실수령 기준으로 단가를 고정한 <b>가정</b>입니다. 소득이 바뀌면 ‘몇 개월’도 바뀝니다.</p></div>
      <div><h3 class="h3">주담대 조건 <span class="tag">가정</span></h3><p class="note">6억 · 4.05% (6개월 변동·1년 거치)로 계산하면 거치 기간 이자 <b>월 ${n(monthly / 1e4, 1)}만원</b>(월급의 ${pct(monthly / 1e4 / SALARY * 100, 1, false)}), 30년 원리금 균등 <b>월 ${n(equal / 1e4, 1)}만원</b>입니다. 실제 금리·상환 방식에 따라 달라지는 가정입니다.</p></div>
    </div>`)}

  <p class="note" style="padding:20px 0 30px">시세 ${dDot(snap.updated_at.slice(0, 10))} · 실거래 ${dDot(region.last_trade || '')} · 전월세 ${rent ? dDot(rent.updated_at.slice(0, 10)) : '—'}. 배당·세금·수수료 제외.</p>`;
}

function interpret(rows, yoy) {
  const best = [...rows].filter((r) => r.key !== 'salary').sort((a, b) => b.rel - a.rel)[0];
  if (!best) return '';
  if (best.rel > 0) {
    return `1년 동안 ${esc(best.name)}가 집값보다 <b>${pct(best.rel, 1)}p</b> 더 올랐습니다. 같은 돈으로 살 수 있는 수량이 그만큼 줄었다는 뜻입니다. 반대로 집값은 ${pct(yoy, 1)} 올라 다른 자산의 움직임에 비하면 작은 편입니다.`;
  }
  return `1년 동안 집값이 ${pct(yoy, 1)} 움직이는 사이, ${esc(best.name)}는 집값보다도 ${pct(-best.rel, 1)}p 더 내렸습니다. 현금을 들고 있었다면 살 수 있는 것이 늘었지만, 그만큼 다른 자산의 손실도 컸다는 뜻입니다.`;
}

function dongMedianOf(apt, dong) {
  const prices = [];
  for (const [name, rows] of Object.entries(apt)) {
    for (const r of rows) {
      const [d, area, , price, cancel, , umd] = r;
      if (umd !== dong || cancel) continue;
      if (area >= 80 && area <= 95 && price) prices.push(price);
    }
  }
  return prices.length >= 5 ? Math.round(median(prices)) : null;
}
