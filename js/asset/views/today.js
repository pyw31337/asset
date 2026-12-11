// 오늘 — 시장의 결론부터. 코스피 1년 위치·달러/원화 수익률·오늘의 시그널·자산 온도.
import { snapshot, hist, fxSeries, returns, marketTemp, lastAt, shiftMonths, valueAt, insiders, disclosures, itemCur } from '../data.js';
import { sec, posBar, srcLink, empty, logo, liveTag } from '../ui.js';
import { isHolderReport } from '../calc.js';
import { spark, assetTable } from '../lists.js';
import { ic } from '../icons.js';
import { chart } from '../chart.js';
import { n, pct, pctS, cls, dKr, dDot, dd, money, big, icon, MARKET_LABEL, wonShort, esc, tip } from '../fmt.js';

const CURATED = [
  ['^KS11', '코스피'], ['^KQ11', '코스닥'], ['^GSPC', 'S&P 500'], ['^IXIC', '나스닥 종합'],
  ['005930.KS', '삼성전자'], ['000660.KS', 'SK하이닉스'], ['NVDA', '엔비디아'], ['GOLD_KRW_DON', '금 1돈'],
  ['BTC-USD', '비트코인'], ['KRW=X', '원/달러'], ['^TNX', '미 국채 10년'],
];

const KRW_TABLE = [
  ['^GSPC', 'S&P 500 (달러)'], ['^IXIC', '나스닥 (달러)'], ['AAPL', '애플 (달러)'], ['NVDA', '엔비디아 (달러)'],
  ['SPY', 'SPY (달러)'], ['GC=F', '금 (달러/oz)'], ['BTC-USD', '비트코인 (달러)'], ['005930.KS', '삼성전자 (원)'],
];

// 차트 기간 코드 → 섹션 제목에 쓰는 기간 말. chart.js의 RANGES와 같은 순서·값이다.
const RANGE_LABEL = { '1M': '1개월', '3M': '3개월', '6M': '6개월', '1Y': '1년', '3Y': '3년', 'ALL': '전체' };

export async function render(root) {
  const [snap, fx, ins, disc] = await Promise.all([snapshot(), fxSeries(), insiders().catch(() => null), disclosures().catch(() => null)]);
  const S = snap._idx;
  const ks = S.get('^KS11');
  const kq = S.get('^KQ11');
  const kHist = await hist('^KS11');
  const rows = kHist?.rows || [];
  const lastD = rows.length ? rows[rows.length - 1].d : ks?.asof;
  const temp = marketTemp(snap);
  const usd = S.get('KRW=X');
  // 아직 열려 있는 시장(미국·유럽·원자재·환율·가상자산)은 수집 시점의 '장중' 값이다 — 종가처럼 보이지 않게 표시한다.
  const intradayN = snap.items.filter((i) => i.quote_status === 'intraday').length;
  const snapAt = `${dDot(snap.updated_at.slice(0, 10))} ${snap.updated_at.slice(11, 16)}`;
  // 기준 시각은 한 곳(js/quote-state.js)에서 판단한다 — 수집 시각만 보면 장 마감 후에도 '장중'이 남는다
  const Q = window.LetsQuote;
  const hd = Q ? Q.headline(ks, snap) : { phase: ks.quote_status === 'intraday' ? 'open' : 'closed', at: snap.updated_at.slice(11, 16), stale: false };
  const krWord = hd.phase === 'closed' ? '종가' : hd.phase === 'open' ? '장중' : hd.phase === 'stale' ? `장중 ${hd.at}` : '이전 거래일';
  // 값 옆 상태 태그 — 장 마감 후에도 장중 값이면 '종가 전'으로 정확히 말한다
  const quoteTag = (i) => {
    if (Q && Q.phase(i, snap) === 'stale') {
      return `<span class="tag live" title="장은 15:30에 마감했지만 마감 뒤 시세가 아직 수집되지 않았습니다. ${esc(snapAt)} 값이며 종가가 아닙니다">종가 전</span>`;
    }
    return liveTag(i.quote_status, snapAt);
  };
  const ledeHead = hd.phase === 'stale'
    ? `<b>${n(ks.last, 2)}</b>입니다. 장은 15:30에 마감했지만 마감 뒤 시세가 아직 수집되지 않아 ${esc(hd.at)} 값이며 확정 종가가 아닙니다.`
    : hd.phase === 'open'
      ? `<b>${n(ks.last, 2)}</b>입니다. 장 마감(15:30) 전 값입니다.`
      : `<b>${n(ks.last, 2)}</b>으로 마감했습니다.`;
  const liveBit = intradayN ? ` · 해외 ${intradayN}개 장중` : '';

  const year = rows.filter((r) => r.d >= shiftMonths(lastD, -12));
  const hi = year.reduce((a, b) => (b.v > a.v ? b : a), year[0] || { v: 0, d: lastD });
  const lo = year.reduce((a, b) => (b.v < a.v ? b : a), year[0] || { v: 0, d: lastD });
  const offHi = (ks.last / hi.v - 1) * 100;
  const gainers = snap.items.filter((i) => Number.isFinite(i.chg1d)).sort((a, b) => b.chg1d - a.chg1d);
  const upCount = snap.items.filter((i) => i.chg1d > 0).length;

  const streak = ks.streak || 0;
  const head1 = streak >= 2 && ks.chg1d > 0 ? `${ks.name}는 ${streak}일째 올랐다.` : `${ks.name}는 ${ks.chg1d >= 0 ? '올랐다' : '내렸다'}.`;
  const head2 = offHi < -0.05 ? `고점에서는 아직 ${pct(offHi, 1)}.` : `고점을 ${pct(-offHi, 1)} 넘어섰다.`;

  const usdY1 = usd?.chg1y;
  const usdTxt = usdY1 === null || usdY1 === undefined ? '' : (usdY1 < 0 ? '원화 강세' : '원화 약세');

  // 1,000만원의 1년
  const K_LIST = [['005930.KS', '삼성전자'], ['000660.KS', 'SK하이닉스'], ['SPY', 'S&P 500 (SPY)'], ['GOLD_KRW_DON', '금 1돈'], ['BTC-USD', '비트코인'], ['^KS11', '코스피']];
  // 일봉은 한꺼번에 받는다(순서대로 기다리면 첫 화면이 느려진다)
  const histMap = new Map(await Promise.all([...new Set([...K_LIST.map((x) => x[0]), ...KRW_TABLE.map((x) => x[0])])].map(async (sym) => [sym, await hist(sym).catch(() => null)])));
  const k1000 = [];
  for (const [sym, name] of K_LIST) {
    const h = histMap.get(sym);
    if (!h) continue;
    const item = S.get(sym);
    const r = returns(h.rows, rows0(fx), 12, itemCur(item) === 'KRW');
    if (!r) continue;
    k1000.push({ name, sym, value: 10000000 * (1 + r.krw / 100), ret: r.krw, krw: itemCur(item) === 'KRW' });
  }
  k1000.sort((a, b) => b.value - a.value);

  // 달러 자산 — 원화 환산 수익률
  const krwRows = [];
  for (const [sym, name] of KRW_TABLE) {
    const h = histMap.get(sym);
    const item = S.get(sym);
    if (!h || !item) continue;
    const r = returns(h.rows, rows0(fx), 12, itemCur(item) === 'KRW');
    if (!r) continue;
    krwRows.push({ name, sym, r });
  }

  // 오늘의 시그널
  const signals = [];
  if (gainers[0]) signals.push(['상승', `${gainers[0].name} ${pct(gainers[0].chg1d)}`, `${MARKET_LABEL[gainers[0].group] || gainers[0].group} · 오늘 가장 많이 올랐습니다`, `#/s/${encodeURIComponent(gainers[0].y)}`, gainers[0].asof || lastD]);
  if (gainers[gainers.length - 1]) signals.push(['하락', `${gainers[gainers.length - 1].name} ${pct(gainers[gainers.length - 1].chg1d)}`, `${MARKET_LABEL[gainers[gainers.length - 1].group] || ''} · 오늘 가장 많이 내렸습니다`, `#/s/${encodeURIComponent(gainers[gainers.length - 1].y)}`, gainers[gainers.length - 1].asof || lastD]);
  if (streak >= 2) signals.push(['추세', `${ks.name} ${streak}일 연속 ${ks.chg1d >= 0 ? '상승' : '하락'}`, `${n(ks.chg1w, 2)}% (1주) · 20일선 ${ks.dma20 === null ? '—' : pct(ks.dma20)}`, '#/s/^KS11', lastD]);
  if (ins) {
    const recent = ins.insider.filter((t) => t.date >= shiftMonths(lastD, -1) && t.change > 0 && t.value_krw && !isHolderReport(t))
      .sort((a, b) => b.value_krw - a.value_krw)[0];
    if (recent) signals.push(['매수', `${recent.corp} · ${recent.reporter}`, `임원 매수 ${wonShort(recent.value_krw)} · 신고일 ${dDot(recent.date)} · DART`, recent.url, recent.date]);
  }
  if (disc) {
    const today = disc.items[0]?.date;
    const cnt = disc.items.filter((x) => x.date === today).length;
    signals.push(['공시', `오늘 공시 ${cnt}건`, `${disc.items[0]?.corp || ''} 외 · DART`, '#/capital', today]);
  }

  root.innerHTML = `
  <section class="hero">
    <div class="kick"><span>오늘 · 시장</span>${tip(`시세 ${dDot(ks.asof)} ${krWord} · 공시 ${disc ? dDot(disc.updated_at.slice(0, 10)) : '—'}${liveBit}`, 'tip-r', '자료 기준일')}</div>
    <h1 class="big">${esc(head1)} ${esc(head2)}</h1>
    <p class="lede">${dKr(ks.asof)} ${esc(ks.name)}는 ${ledeHead}
      ${streak >= 2 ? `${streak}거래일 연속 ${ks.chg1d >= 0 ? '상승' : '하락'}, ` : ''}오늘 ${snap.items.length}개 자산 가운데 ${upCount}개가 올랐습니다.
      다만 ${dKr(hi.d)} 고점 <b>${n(hi.v, 2)}</b>와 비교하면 아직 ${pct(offHi, 1)} 떨어진 자리입니다.</p>
    <div class="sig">
      <div><span class="k">${esc(ks.name)}</span><span class="v">${n(ks.last, 2)}</span>
        <span class="d">${pctS(ks.chg1d)} · ${streak >= 2 ? `${streak}거래일 연속 · ` : ''}20일선 ${pct(ks.dma20)}</span></div>
      <div><span class="k">시장 온도</span><span class="v">${temp.temp}<small>°</small></span>
        <span class="d">${temp.n}개 중 ${temp.up}개가 20일선 위 · ${upCount}개 상승</span></div>
      <div><span class="k">원/달러</span><span class="v">${n(usd.last, 2)}</span>
        <span class="d">1년 전 ${n(valueAt(rows0(fx), shiftMonths(lastD, -12)), 2)} → ${pctS(usdY1)}${usdTxt ? ` (${usdTxt})` : ''}</span></div>
    </div>
    <div class="hero-cta">
      <a class="cta-primary" href="#/hood">내 동네 부동산 보기 ${icon.arrow}</a>
      <a class="cta-ghost" href="#/watch">관심 종목 보기</a>
    </div>
  </section>

  ${sec('01', '1년의 위치', `코스피 · ${dDot(year[0]?.d || lastD)} – ${dDot(lastD)} · ${year.length}거래일`,
    `<div class="grid2">
      <div><div id="ch-kospi"></div></div>
      <div>
        <h3 class="h3">지금 어디쯤인가</h3>
        <div class="tw"><table class="tbl mini">
          <tr><td>1년 최고</td><td class="n r">${n(hi.v, 2)}</td><td class="dim r">${dShort(hi.d)}</td></tr>
          <tr><td>1년 최저</td><td class="n r">${n(lo.v, 2)}</td><td class="dim r">${dShort(lo.d)}</td></tr>
          <tr><td>20일선</td><td class="n r">${n(ks.ma20, 2)}</td><td class="dim r">${pct(ks.dma20)}</td></tr>
          <tr><td>60일선</td><td class="n r">${n(ks.ma60, 2)}</td><td class="dim r">${pct(ks.dma60)}</td></tr>
          <tr><td>200일선</td><td class="n r">${n(ks.ma200, 2)}</td><td class="dim r">${pct(ks.dma200)}</td></tr>
          <tr><td><abbr title="RSI(상대강도지수)는 최근 14거래일의 상승폭과 하락폭을 비교한 0~100 지표입니다. 70 이상은 과열, 30 이하는 침체로 봅니다.">RSI(14일)</abbr></td><td class="n r">${n(ks.rsi14, 1)}</td><td class="dim r">${ks.rsi14 >= 70 ? '과열' : ks.rsi14 <= 30 ? '침체' : '중립'}</td></tr>
          <tr><td>1년 최대 낙폭</td><td class="n r">${pct(ks.mdd1y)}</td><td class="dim r">고점→저점</td></tr>
          <tr><td>코스닥</td><td class="n r">${n(kq.last, 2)}</td><td class="dim r">${pctS(kq.chg1d)}</td></tr>
        </table></div>
        <div style="margin-top:12px">${tip(`시세 출처: 네이버 증권·야후 파이낸스 일봉. 기준 ${dDot(lastD)}${hd.phase === 'closed' || hd.phase === 'prev' ? ' 마감' : ' · 수집 ' + snapAt}`, 'tip-d', '시세 기준과 출처')}</div>
      </div>
    </div>`, 'kospi-sec')}

  ${sec('02', '달러로 번 돈, 원화로 남은 돈', `1년 수익률 · 환율 반영`,
    `<div class="grid2">
      <div class="tw"><table class="tbl">
        <thead><tr><th>자산</th><th class="r">현지 통화</th><th class="r">원화 환산</th><th class="r hide-m">환율 효과</th></tr></thead>
        <tbody>${krwRows.map(({ name, sym, r }) => `<tr>
          <td><a href="#/s/${encodeURIComponent(sym)}"><span class="nm">${esc(name)}</span></a></td>
          <td class="n r">${pctS(r.native)}</td>
          <td class="n r">${pctS(r.krw)}</td>
          <td class="dim r hide-m">${pctS(r.krw - r.native)}</td></tr>`).join('')}</tbody>
      </table>
      <p class="note" style="margin-top:12px">${tip('같은 자산도 어느 통화로 보느냐에 따라 수익률이 달라집니다. 원화 환산은 같은 날짜의 원/달러를 적용했습니다.', 'tip-d', '환율 반영 방법')}</p>
      <p class="toollinks"><a href="compare.html?assets=%5EGSPC,NVDA,005930.KS&period=1y">직접 골라 비교 · 백테스트 · CSV ${icon.arrow}</a></p>
      </div>
      <div>
        <h3 class="h3">1,000만원의 1년</h3>
        <p class="note" style="margin-bottom:10px">${tip('1년 전에 넣었다면 오늘 얼마인가 · 환율 반영.', 'tip-d', '1,000만원의 1년')}</p>
        <div class="tw"><table class="tbl mini">
          ${k1000.map((x) => `<tr><td><a href="#/s/${encodeURIComponent(x.sym)}">${esc(x.name)}</a></td>
            <td class="n r">${n(x.value / 10000, 0)}만</td><td class="dim r">${pct(x.ret, 1)}</td></tr>`).join('')}
        </table></div>
        <p class="note" style="margin-top:10px">배당·분배금·세금·수수료 제외.</p>
      </div>
    </div>`)}

  ${sec('03', '오늘의 시그널', `매수·공시는 각자의 신고일`,
    `<div class="list">${signals.map(([kind, title, sub, href, sd]) => {
      const k = ['상승', '매수'].includes(kind) ? 'up' : (['하락', '매도'].includes(kind) ? 'down' : '');
      return `<a class="row" href="${esc(href)}"><span class="dt">${dd(sd || lastD).slice(5)}</span>
        <span class="tt"><span class="kind ${k}">${kind}</span>${esc(title)}<small>${esc(sub)}</small></span>
        <span class="vv">${icon.chev}</span></a>`;
    }).join('')}</div>`)}

  ${sec('04', 'ETF와 종목', '국내 ETF · 미국 ETF · 국내 주식 · 미국 주식',
    `<div class="chips" id="asset-tabs" role="tablist">
      ${[['kr_etf', '국내 ETF'], ['etf', '미국 ETF'], ['kr_stock', '국내 주식'], ['us_stock', '미국 주식']]
        .map(([k, l], i) => `<button type="button" role="tab" data-tab="${k}" class="${i === 0 ? 'on' : ''}">${l}<span class="count">${snap.items.filter((x) => x.group === k).length}</span></button>`).join('')}
    </div>
    <div id="asset-board"></div>`)}

  ${sec('05', '주요 자산 온도표', `52주 위치 · 3개월 흐름`,
    `<div class="tw"><table class="tbl assets">
      <thead><tr><th class="rankcell"></th><th>자산</th><th class="r">현재</th><th class="r">1일</th><th class="r hide-s">1주</th><th class="r">1년</th><th class="hide-m posc">52주 위치</th><th class="spkcell">3개월</th></tr></thead>
      <tbody>${CURATED.map(([sym, label]) => {
        const i = S.get(sym);
        if (!i) return '';
        const pos = i.hi52 && i.lo52 && i.hi52 > i.lo52 ? Math.max(0, Math.min(100, (i.last - i.lo52) / (i.hi52 - i.lo52) * 100)) : null;
        return `<tr>
          <td class="rankcell">${logo(sym, label)}</td>
          <td><a href="#/s/${encodeURIComponent(sym)}"><span class="nm">${esc(label)}</span></a><div class="sub">${MARKET_LABEL[i.group] || ''}</div></td>
          <td class="n r">${i.group === 'kr_index' || i.group === 'world_index' || i.group === 'us_index' || i.group === 'rate' ? n(i.last, 2) : money(i.last, itemCur(i))}${quoteTag(i)}</td>
          <td class="n r">${i.chg1d === 0 && i.group === 'rate' ? '<span class="dim" title="전일과 같은 값입니다. 갱신 대기일 수 있어 원문 확인이 필요합니다">변동 없음</span>' : pctS(i.chg1d)}</td><td class="n r hide-s">${pctS(i.chg1w)}</td><td class="n r">${pctS(i.chg1y, 1)}</td>
          <td class="hide-m posc"><div class="pos ${cls(i.chg1y)}" title="52주 위치 ${pos === null ? '—' : Math.round(pos) + '%'}"><b style="left:${pos === null ? 50 : pos}%"></b></div></td>
          <td class="spkcell">${spark(i.spark, { w: 92, h: 26 })}</td></tr>`;
      }).join('')}</tbody>
    </table></div>
    <p class="note" style="margin-top:12px">${tip(`시장 온도 ${temp.temp}°는 ${temp.n}개 자산 중 ${temp.up}개가 20일선 위에 있다는 비율입니다(지수 하나가 아님). 52주 위치는 1년 최저~최고 사이에서 오늘 가격의 자리이고, 오른쪽 선은 최근 3개월 종가 흐름입니다.`, 'tip-d', '온도표 읽는 법')}</p>`)}
`;

  mountToday(root, snap);
}

function rows0(fx) { return fx?.rows || []; }
function fx_last(fx) { return fx?.rows?.[fx.rows.length - 1]?.v || 1; }

function mountToday(root, snap) {
  mountAssetBoard(root, snap);
  const box = root.querySelector('#ch-kospi');
  if (!box) return;
  hist('^KS11').then((h) => {
    if (!h) return;
    const rows = h.rows;
    const lastD = rows[rows.length - 1].d;
    const year = rows.filter((r) => r.d >= shiftMonths(lastD, -12));
    const hi = year.reduce((a, b) => (b.v > a.v ? b : a), year[0]);
    const lo = year.reduce((a, b) => (b.v < a.v ? b : a), year[0]);
    chart(box, {
      key: 'today:kospi',
      series: rows,
      height: 330,
      fmtV: (v) => n(v, 2),
      source: '코스피 일봉 · 네이버 증권·야후 파이낸스',
      marks: [
        { d: hi.d, label: n(hi.v, 2), sub: `${dDot(hi.d)} 고점` },
        { d: lo.d, label: n(lo.v, 2), sub: `${dDot(lo.d)} 저점` },
      ],
      // 차트 기간이 바뀌면 섹션 제목·상단 요약도 같은 기간으로 맞춘다.
      // 차트가 그려질 때마다(초기 그리기·기간 변경·리사이즈) 불린다.
      onRange(range, w) {
        const s = root.querySelector('.kospi-sec');
        if (!s) return;
        const h = s.querySelector('.sh h2');
        const m = s.querySelector('.sh .meta');
        if (h) h.textContent = `${RANGE_LABEL[range] || '1년'}의 위치`;
        if (m) m.textContent = `코스피 · ${dDot(w.from)} – ${dDot(w.to)} · ${w.count}거래일`;
      },
    });
  });
}

function mountAssetBoard(root, snap) {
  const tabs = root.querySelector('#asset-tabs');
  const board = root.querySelector('#asset-board');
  if (!tabs || !board) return;
  const groups = snap.items;
  const paint = (g) => {
    const items = groups.filter((i) => i.group === g)
      .sort((a, b) => (b.cap || 0) - (a.cap || 0) || (b.tv || 0) - (a.tv || 0));
    const list = items.length ? items : groups.filter((i) => i.group === g);
    const up = list.filter((i) => i.chg1d > 0).length;
    board.innerHTML = `<div class="boardhead">
        <span>${list.length}개</span><span>오늘 상승 <b>${up}</b> · 하락 <b>${list.length - up}</b></span>
        </div>
      ${assetTable(list)}`;
  };
  // 처음에는 국내 ETF가 비어 있으면 미국 ETF를 보여준다 — 그때는
  // 미국 ETF 탭에 'on'을 붙인다. 그려진 내용과 다른 탭이 켜져 있으면 안 된다.
  const first = groups.some((i) => i.group === 'kr_etf') ? 'kr_etf' : 'etf';
  tabs.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.tab === first));
  paint(first);
  tabs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    tabs.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    paint(b.dataset.tab);
  });
}

function dShort(d) { return d ? d.slice(5).replace('-', '.') : ''; }
