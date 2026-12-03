// 기록 — 가격과 사건을 같은 시간 위에. 사건은 수집된 자료에서 자동으로 뽑는다.
import { snapshot, hist, disclosures, insiders, primeLand, stories, reSummary, valueAt, shiftMonths } from '../data.js';
import { sec, srcLink, empty } from '../ui.js';
import { chart } from '../chart.js';
import { n, pct, pctS, wonShort, dDot, dKr, esc, icon } from '../fmt.js';
import { prefs } from '../store.js';

export async function render(root) {
  const [snap, disc, ins, land, st, re] = await Promise.all([
    snapshot(), disclosures().catch(() => null), insiders().catch(() => null),
    primeLand().catch(() => null), stories().catch(() => null), reSummary().catch(() => null),
  ]);
  const ks = snap._idx.get('^KS11');
  const h = await hist('^KS11');
  const rows = h?.rows || [];
  const lastD = rows.length ? rows[rows.length - 1].d : ks.asof;
  const from = shiftMonths(lastD, -12);
  const year = rows.filter((r) => r.d >= from);
  const hi = year.reduce((a, b) => (b.v > a.v ? b : a), year[0]);
  const lo = year.reduce((a, b) => (b.v < a.v ? b : a), year[0]);
  const region = re?.regions.find((r) => r.code === prefs.hood.code);

  const events = [];
  const push = (e) => { if (e.d >= from) events.push(e); };
  push({ d: hi.d, kind: '고점', title: `코스피 ${n(hi.v, 2)}`, sub: '1년 최고 · 이후 하락의 기준점', src: 'https://m.stock.naver.com/domestic/index/KOSPI', close: hi.v });
  push({ d: lo.d, kind: '저점', title: `코스피 ${n(lo.v, 2)}`, sub: '1년 최저 · 반등의 시작', src: 'https://m.stock.naver.com/domestic/index/KOSPI', close: lo.v });

  if (ins) {
    const m5 = [...ins.major_5pct].filter((x) => Math.abs(x.pct_change || 0) >= 3).sort((a, b) => Math.abs(b.pct_change) - Math.abs(a.pct_change)).slice(0, 3);
    m5.forEach((x) => push({ d: x.date, kind: '수급', title: `${x.reporter} → ${x.corp} ${n(x.pct, 2)}%`, sub: `5% 대량보유 ${pct(x.pct_change, 2)}p`, src: x.url, close: valueAt(rows, x.date) }));
    const buy = [...ins.insider].filter((t) => t.change > 0 && t.value_krw).sort((a, b) => b.value_krw - a.value_krw)[0];
    const sell = [...ins.insider].filter((t) => t.change < 0 && t.value_krw).sort((a, b) => a.value_krw - b.value_krw)[0];
    if (buy) push({ d: buy.date, kind: '매수', title: `${esc(buy.corp)} · ${esc(buy.reporter)}`, sub: `${wonShort(buy.value_krw)} · 임원·주주 매수`, src: buy.url, close: valueAt(rows, buy.date) });
    if (sell) push({ d: sell.date, kind: '매도', title: `${esc(sell.corp)} · ${esc(sell.reporter)}`, sub: `${wonShort(Math.abs(sell.value_krw))} · 임원·주주 매도`, src: sell.url, close: valueAt(rows, sell.date) });
  }
  if (land && region) {
    const recs = (land.record_highs_30d || []).filter((r) => r.code === region.code).slice(0, 2);
    recs.forEach((r) => push({ d: r.date, kind: '신고가', title: `${r.apt} ${r.price_man / 10000 >= 1 ? (r.price_man / 10000).toFixed(1) + '억' : r.price_man + '만'}`, sub: `${r.umd} ${n(r.area, 1)}㎡ · 같은 단지·면적 최고`, src: r.naver_land, close: valueAt(rows, r.date) }));
  }
  events.push({ d: lastD, kind: '오늘', title: `코스피 ${n(ks.last, 2)}`, sub: `${pct(ks.chg1d)} · ${ks.streak >= 2 ? ks.streak + '거래일 연속 상승' : '최근 종가'}`, src: 'https://m.stock.naver.com/domestic/index/KOSPI', close: ks.last });
  events.sort((a, b) => (a.d < b.d ? -1 : 1));

  // 차트 마커 — 15일 안에 몰린 사건은 뒤엣것을 접고, 마지막(오늘)은 남긴다
  const marks = [];
  events.forEach((e, i) => {
    const prev = marks[marks.length - 1];
    if (e.kind === '오늘' && prev) {
      while (marks.length && (days(marks[marks.length - 1].e.d, e.d) < 10)) marks.pop();
      marks.push({ e, n: i + 1 }); return;
    }
    if (prev && (days(prev.e.d, e.d) < 15 || prev.e.d === e.d)) return;
    marks.push({ e, n: i + 1 });
  });
  const tradeTotal = re?.regions.reduce((a, r) => a + (r.total || 0), 0) || 0;

  root.innerHTML = `
  <section class="hero">
    <div class="kick"><span>기록 · 블랙박스</span><span class="now">${dDot(from)} – ${dDot(lastD)} · DART·국토부·시세</span></div>
    <h1 class="big">가격은 사건을<br>기억한다.</h1>
    <p class="lede">같은 1년 위에 코스피 종가와 <b>공시·실거래</b>를 겹쳤습니다. ${dDot(hi.d)} 고점 ${n(hi.v, 2)}에서 ${dDot(lo.d)} 저점 ${n(lo.v, 2)}까지
      ${pct((lo.v / hi.v - 1) * 100)}. 그 사이 5% 대량보유 ${ins ? ins.major_5pct.length : '—'}건, 임원·주주 매매 ${ins ? ins.insider.length : '—'}건이 기록됐습니다.</p>
    <div class="sig">
      <div><span class="k">고점 대비 저점</span><span class="v">${pct((lo.v / hi.v - 1) * 100, 1)}</span><span class="d">${dDot(hi.d)} 고점 · ${dDot(lo.d)} 저점</span></div>
      <div><span class="k">공시</span><span class="v">${disc ? n(disc.items.length) : '—'}<small>건</small></span><span class="d">DART ${disc ? dDot(disc.updated_at.slice(0, 10)) : ''}</span></div>
      <div><span class="k">실거래</span><span class="v">${n(tradeTotal)}<small>건</small></span><span class="d">수집 지역 전체 누적</span></div>
    </div>
  </section>

  ${sec('01', '같은 시간 위의 사건', `${events.length}건 · 점선이 사건 날`,
    `<div id="rec-chart"></div>
     <div class="list" style="margin-top:22px">${events.map((e, i) => `<div class="row">
       <span class="dt">${dDot(e.d)}</span>
       <span class="tt"><span class="kind ${e.kind === '고점' || e.kind === '매수' || e.kind === '신고가' ? 'up' : (e.kind === '저점' || e.kind === '매도' ? 'down' : '')}">${i + 1} ${esc(e.kind)}</span>${esc(e.title)}<small>${esc(e.sub)}${e.close ? ` · 그날 코스피 ${n(e.close, 2)}` : ''}</small></span>
       <span class="vv">${e.src ? srcLink(e.src, '원문') : ''}</span></div>`).join('')}</div>`)}

  ${sec('02', '이 기록이 쌓이는 곳', '수집된 자료의 크기',
    `<div class="quad">
      <div><span class="k">DART 공시</span><div class="v">${disc ? n(disc.items.length) : '—'}<small>건</small></div><div class="d">5%·임원·계약·자사주</div></div>
      <div><span class="k">상장 종목</span><div class="v">${n(11550)}<small>개</small></div><div class="d">코스피·코스닥·나스닥·뉴욕·아멕스·ETF</div></div>
      <div><span class="k">아파트 실거래</span><div class="v">${n(tradeTotal)}<small>건</small></div><div class="d">${re ? re.regions.length + '개 시군구' : ''}</div></div>
      <div><span class="k">오늘의 이야기</span><div class="v">${st ? n(st.count ?? st.stories.length) : '—'}<small>편</small></div><div class="d">DART·실거래에서 자동</div></div>
    </div>`)}

  ${sec('03', '기록의 규칙', '',
    `<div class="cols3">
      <div><h3 class="h3">① 원문으로 돌아간다</h3><p class="note">모든 사건에는 DART 접수번호나 국토부 실거래, 시세 출처가 붙습니다. 요약이 아니라 원문을 열 수 있어야 기록입니다.</p></div>
      <div><h3 class="h3">② 판단하지 않는다</h3><p class="note">‘좋은 매수’인지 ‘나쁜 매도’인지는 적지 않습니다. 누가 얼마를 움직였는지만 남깁니다.</p></div>
      <div><h3 class="h3">③ 시점을 밝힌다</h3><p class="note">시세·공시·실거래의 기준일이 다릅니다. 화면마다 기준일을 적고, 사건의 날짜는 원문 신고일을 씁니다.</p></div>
    </div>
    <p class="note" style="margin-top:22px">사건은 수집 자료에서 자동으로 뽑습니다: 1년 고점·저점, 5% 대량보유 변동 3%p 이상, 최대 임원 매수·매도, ${region ? esc(region.name) + ' 신고가' : '내 동네 신고가'}, 최근 종가.
      자료가 갱신되면 사건 목록도 다음 배포에서 바뀝니다.</p>`)}

  <p class="note" style="padding:20px 0 30px">기록은 IT다. 렛츠에셋은 시세·공시·실거래를 읽고, 판단하지 않습니다.</p>`;

  const box = root.querySelector('#rec-chart');
  chart(box, {
    key: 'record:kospi',
    series: rows,
    height: 320,
    fmtV: (v) => n(v, 2),
    source: '코스피 일봉 · 네이버 증권·야후 파이낸스',
    marks: marks.map(({ e, n: no }) => ({
      d: e.d, n: no,
      label: ['고점', '저점'].includes(e.kind) ? e.title.replace('코스피 ', '') : '',
      sub: ['고점', '저점'].includes(e.kind) ? e.kind : '',
    })),
  });
}

function days(a, b) { return Math.abs((new Date(b) - new Date(a)) / 86400000); }

function pickSpread(list, k) {
  const out = [];
  const step = Math.max(1, Math.floor(list.length / k));
  for (let i = 0; i < list.length && out.length < k - 1; i += step) out.push(list[i]);
  out.push(list[list.length - 1]);
  return out;
}
