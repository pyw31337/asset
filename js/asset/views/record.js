// 기록 — 가격과 사건을 같은 시간 위에. 사건은 수집된 자료에서 자동으로 뽑는다.
import { snapshot, hist, disclosures, insiders, primeLand, stories, reSummary, recordEvents, valueAt, shiftMonths } from '../data.js';
import { sec, srcLink, empty } from '../ui.js';
import { chart } from '../chart.js';
import { n, pct, pctS, wonShort, dDot, dKr, esc, icon } from '../fmt.js';
import { prefs } from '../store.js';

export async function render(root) {
  const [snap, disc, ins, land, st, re, ledger] = await Promise.all([
    snapshot(), disclosures().catch(() => null), insiders().catch(() => null),
    primeLand().catch(() => null), stories().catch(() => null), reSummary().catch(() => null),
    recordEvents().catch(() => null),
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
  // 자동 사건 원장(data/intel/events) — 자료가 갱신되면 새 사건이 계속 쌓인다
  const ledgerEvents = (ledger?.events || []).map((e) => ({
    d: e.date, kind: e.kind, title: e.title, sub: e.sub, src: e.url, cat: e.category,
    value: e.value, close: valueAt(rows, e.date), id: e.id,
  }));
  if (!ledgerEvents.some((e) => e.cat === '시장')) {
    push({ d: hi.d, kind: '고점', title: `코스피 ${n(hi.v, 2)}`, sub: '1년 최고 · 이후 하락의 기준점', src: 'https://m.stock.naver.com/domestic/index/KOSPI', close: hi.v });
    push({ d: lo.d, kind: '저점', title: `코스피 ${n(lo.v, 2)}`, sub: '1년 최저 · 반등의 시작', src: 'https://m.stock.naver.com/domestic/index/KOSPI', close: lo.v });
  }

  if (!ledgerEvents.length && ins) {
    const m5 = [...ins.major_5pct].filter((x) => Math.abs(x.pct_change || 0) >= 3).sort((a, b) => Math.abs(b.pct_change) - Math.abs(a.pct_change)).slice(0, 3);
    m5.forEach((x) => push({ d: x.date, kind: '수급', title: `${x.reporter} → ${x.corp} ${n(x.pct, 2)}%`, sub: `5% 대량보유 ${pct(x.pct_change, 2)}p`, src: x.url, close: valueAt(rows, x.date) }));
    const buy = [...ins.insider].filter((t) => t.change > 0 && t.value_krw).sort((a, b) => b.value_krw - a.value_krw)[0];
    const sell = [...ins.insider].filter((t) => t.change < 0 && t.value_krw).sort((a, b) => a.value_krw - b.value_krw)[0];
    if (buy) push({ d: buy.date, kind: '매수', title: `${esc(buy.corp)} · ${esc(buy.reporter)}`, sub: `${wonShort(buy.value_krw)} · 임원·주주 매수`, src: buy.url, close: valueAt(rows, buy.date) });
    if (sell) push({ d: sell.date, kind: '매도', title: `${esc(sell.corp)} · ${esc(sell.reporter)}`, sub: `${wonShort(Math.abs(sell.value_krw))} · 임원·주주 매도`, src: sell.url, close: valueAt(rows, sell.date) });
  }
  if (!ledgerEvents.length && land && region) {
    const recs = (land.record_highs_30d || []).filter((r) => r.code === region.code).slice(0, 2);
    recs.forEach((r) => push({ d: r.date, kind: '신고가', title: `${r.apt} ${r.price_man / 10000 >= 1 ? (r.price_man / 10000).toFixed(1) + '억' : r.price_man + '만'}`, sub: `${r.umd} ${n(r.area, 1)}㎡ · 같은 단지·면적 최고`, src: r.naver_land, close: valueAt(rows, r.date) }));
  }
  // 자동 원장의 사건을 1년 창에 얹는다 (최근 240건)
  let ledgerUsed = 0;
  ledgerEvents.filter((e) => e.d >= from).slice(0, 240).forEach((e) => { events.push(e); ledgerUsed += 1; });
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
      ${pct((lo.v / hi.v - 1) * 100)}. 그 사이 5% 대량보유 ${ins ? ins.major_5pct.length : '—'}건, 임원·주주 매매 ${ins ? ins.insider.length : '—'}건이 기록됐습니다.
      수집 자료에서 자동으로 뽑은 사건 <b>${ledger ? n(ledger.count) : '—'}건</b>이 이 화면에 계속 쌓입니다.</p>
    <div class="sig">
      <div><span class="k">고점 대비 저점</span><span class="v">${pct((lo.v / hi.v - 1) * 100, 1)}</span><span class="d">${dDot(hi.d)} 고점 · ${dDot(lo.d)} 저점</span></div>
      <div><span class="k">공시</span><span class="v">${disc ? n(disc.items.length) : '—'}<small>건</small></span><span class="d">DART ${disc ? dDot(disc.updated_at.slice(0, 10)) : ''}</span></div>
      <div><span class="k">실거래</span><span class="v">${n(tradeTotal)}<small>건</small></span><span class="d">수집 지역 전체 누적</span></div>
    </div>
  </section>

  ${sec('01', '같은 시간 위의 사건', `${events.length}건 · 카테고리로 골라 보기`,
    `<div id="rec-chart"></div>
     <div class="chips" id="rec-chips" role="group" aria-label="사건 분류">
       ${[['전체', events.length], ['시장', events.filter((e) => e.cat === '시장').length], ['자본', events.filter((e) => e.cat === '자본').length], ['부동산', events.filter((e) => e.cat === '부동산').length]]
         .map(([k, c], i) => `<button type="button" data-cat="${k}" class="${i === 0 ? 'on' : ''}" aria-pressed="${i === 0}">${k}<span class="count">${n(c)}</span></button>`).join('')}
     </div>
     <div class="list" id="rec-list">${events.slice(-140).reverse().map((e) => `<div class="row" data-cat="${esc(e.cat || (['고점', '저점', '오늘'].includes(e.kind) ? '시장' : '자본'))}">
       <span class="dt">${dDot(e.d)}</span>
       <span class="tt"><span class="kind ${e.kind === '고점' || e.kind === '매수' || e.kind === '신고가' || e.kind === '최고가 거래' ? 'up' : (e.kind === '저점' || e.kind === '매도' ? 'down' : '')}">${esc(e.cat || '')} ${esc(e.kind)}</span>${esc(e.title)}<small>${esc(e.sub)}${e.close ? ` · 그날 코스피 ${n(e.close, 2)}` : ''}</small></span>
       <span class="vv">${e.src ? srcLink(e.src, '원문') : ''}</span></div>`).join('')}</div>
     <div class="morewrap"><button type="button" class="morebtn" id="rec-more" hidden></button></div>
     <p class="note" style="margin-top:14px">사건은 수집 자료에서 자동으로 뽑습니다 — 임원 매매 5억 이상, 5% 보고 0.5%p 이상 변동, 최대주주 변경·합병·공개매수 같은 주요 공시, 아파트 신고가·최고가 거래, 코스피·코스닥 52주 고점·저점. 하루 상한을 두어 눈에 띄는 것만 남기고, 같은 사건은 한 번만 쌓습니다.</p>`)}

  ${sec('02', '이 기록이 쌓이는 곳', '수집된 자료의 크기',
    `<div class="quad">
      <div><span class="k">DART 공시</span><div class="v">${disc ? n(disc.items.length) : '—'}<small>건</small></div><div class="d">5%·임원·계약·자사주</div></div>
      <div><span class="k">상장 종목</span><div class="v">${n(11550)}<small>개</small></div><div class="d">코스피·코스닥·나스닥·뉴욕·아멕스·ETF</div></div>
      <div><span class="k">아파트 실거래</span><div class="v">${n(tradeTotal)}<small>건</small></div><div class="d">${re ? re.regions.length + '개 시군구' : ''}</div></div>
      <div><span class="k">자동 사건</span><div class="v">${ledger ? n(ledger.count) : '—'}<small>건</small></div><div class="d">시장 ${ledger?.categories?.시장 ?? 0} · 자본 ${ledger?.categories?.자본 ?? 0} · 부동산 ${ledger?.categories?.부동산 ?? 0}</div></div>
    </div>`)}

  ${sec('03', '기록의 규칙', '',
    `<div class="cols3">
      <div><h3 class="h3">① 원문으로 돌아간다</h3><p class="note">모든 사건에는 DART 접수번호나 국토부 실거래, 시세 출처가 붙습니다. 요약이 아니라 원문을 열 수 있어야 기록입니다.</p></div>
      <div><h3 class="h3">② 판단하지 않는다</h3><p class="note">‘좋은 매수’인지 ‘나쁜 매도’인지는 적지 않습니다. 누가 얼마를 움직였는지만 남깁니다.</p></div>
      <div><h3 class="h3">③ 시점을 밝힌다</h3><p class="note">시세·공시·실거래의 기준일이 다릅니다. 화면마다 기준일을 적고, 사건의 날짜는 원문 신고일을 씁니다.</p></div>
    </div>
    <p class="note" style="margin-top:22px">사건은 수집 자료(data/intel)에서 자동으로 뽑아 원장에 쌓습니다 — ${ledger ? `${dDot(ledger.range.from)} ~ ${dDot(ledger.range.to)} · ${n(ledger.count)}건` : '자료 준비 중'}.
      자료가 갱신될 때마다 새 사건이 자동으로 더해지고, 목록에 사람이 손으로 넣은 항목은 없습니다.</p>`)}

  <p class="note" style="padding:20px 0 30px">기록은 IT다. 렛츠에셋은 시세·공시·실거래를 읽고, 판단하지 않습니다.</p>`;

  // 분류 칩 + 더 보기 — 목록만 거른다(차트는 1년 전체를 유지). 처음에는 24건만, 모바일 스크롤이 길어지지 않게
  const chipBox = root.querySelector('#rec-chips');
  const listBox = root.querySelector('#rec-list');
  const moreBtn = root.querySelector('#rec-more');
  const STEP = 24;
  let cat = '전체';
  let limit = STEP;
  const apply = () => {
    let shown = 0, total = 0;
    listBox.querySelectorAll('.row').forEach((r) => {
      const match = cat === '전체' || r.dataset.cat === cat;
      if (match) total += 1;
      const vis = match && shown < limit;
      if (vis) shown += 1;
      r.hidden = !vis;
    });
    if (total > shown) { moreBtn.hidden = false; moreBtn.textContent = `더 보기 · ${n(total - shown)}건 남음`; }
    else moreBtn.hidden = true;
  };
  chipBox?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cat]');
    if (!b) return;
    chipBox.querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    cat = b.dataset.cat; limit = STEP; apply();
  });
  moreBtn?.addEventListener('click', () => { limit += STEP; apply(); });
  apply();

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
