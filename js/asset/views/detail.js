// 종목·ETF 상세 — 차트(40일선 기본) + 원화/달러 수익률 + DART 공시·5%·임원·재무·지분.
import { snapshot, universe, hist, fxSeries, disclosures, insiders, richList, fundamentals, returns, findSymbol, itemCur, valueAt, shiftMonths, intraday, kstMarketOpen, intraFresh } from '../data.js';
import { sec, star, srcLink, empty, tag, logo, avatar } from '../ui.js';
import { spark } from '../lists.js';
import { ic } from '../icons.js';
import { chart } from '../chart.js';
import { n, pct, pctS, cls, money, big, wonShort, dDot, dd, esc, icon, MARKET_LABEL, eok, cur as curState, tip } from '../fmt.js';
import { watch, toggleSymbol, sameSymbol } from '../store.js';

const PERIODS = [[1, '1개월'], [3, '3개월'], [6, '6개월'], [12, '1년'], [36, '3년']];

/* 없는 종목 — 주소창에 남은 코드를 살리되, 무엇을 찾았는지·어디로 가면 되는지 한 화면에서 알려준다. */
function notFound(root, raw, snap) {
  const q = String(raw || '').trim();
  const codeLike = /^\d{4,6}$/.test(q) || /^[A-Z]{1,5}$/i.test(q);
  const near = (snap?.items || []).filter((i) => q && (String(i.name).includes(q) || String(i.y).toUpperCase().startsWith(q.toUpperCase()))).slice(0, 6);
  const picks = (near.length ? near : (snap?.items || []).filter((i) => ['kr_index', 'kr_stock', 'kr_etf'].includes(i.group)).sort((a, b) => (b.cap || 0) - (a.cap || 0)).slice(0, 6));
  root.innerHTML = `
  <div class="crumb" style="margin-top:12px"><a href="#/today">오늘</a><span class="csep">›</span><span>${esc(q || '종목')}</span></div>
  <section class="dhead nf">
    <div class="kick"><span>찾지 못함</span><span class="now">${esc(q || '')}</span></div>
    <h1 class="big" style="margin-top:14px">${esc(q || '이 종목')} 종목을 찾지 못했습니다.</h1>
    <p class="lede">종목 코드나 이름을 다시 확인해 주세요. 국내 주식은 6자리 코드(예: <b>005930</b>), 해외 주식은 티커(예: <b>NVDA</b>)로 찾습니다.<br>
      렛츠에셋이 수집하는 범위는 지수·ETF·주요 종목·부동산 단지·공시입니다.</p>
    <p class="toollinks"><a href="#/today">오늘 시장으로 돌아가기 ${icon.arrow}</a> · <a href="#/search?q=${encodeURIComponent(q)}">‘${esc(q)}’ 검색하기 ${icon.arrow}</a></p>
  </section>
  <section class="sec">
    <div class="sh"><span class="no">01</span><h2>이런 자산은 어떠신가요</h2><span class="meta">${near.length ? '이름이 비슷한 자산' : '규모가 큰 국내 자산'}</span></div>
    ${picks.length ? `<div class="tw"><table class="tbl assets">
      <thead><tr><th class="rankcell"></th><th>자산</th><th class="r">현재</th><th class="r">1일</th><th class="r hide-m">1년</th></tr></thead>
      <tbody>${picks.map((i) => `<tr class="arow">
        <td class="rankcell">${logo(i.y, i.name)}</td>
        <td><a href="#/s/${encodeURIComponent(i.y)}"><span class="nm">${esc(i.name)}</span></a><div class="sub">${esc(MARKET_LABEL[i.group] || '')}</div></td>
        <td class="n r">${i.last === null || i.last === undefined ? '—' : money(i.last, itemCur(i))}</td>
        <td class="n r">${pctS(i.chg1d)}</td><td class="n r hide-m">${pctS(i.chg1y, 1)}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="note">시세 자료를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</p>'}
    ${codeLike && !near.length ? '<p class="note" style="margin-top:12px">입력한 코드가 상장 폐지·변경되었을 수 있습니다. 검색에서 회사 이름으로 찾아보세요.</p>' : ''}
  </section>`;
}


function priceParts(v, native) {
  if (v === null || v === undefined || Number.isNaN(v)) return { num: '—', unit: '' };
  if (!native) return { num: n(v, 2), unit: '' };
  if (native === 'KRW') {
    if (curState.mode === 'USD' && curState.fx) return { num: '$' + n(v / curState.fx, 2), unit: '' };
    return { num: n(v), unit: '원' };
  }
  if (curState.mode === 'KRW' && curState.fx) return { num: n(v * curState.fx), unit: '원' };
  return { num: '$' + n(v, 2), unit: '' };
}

export async function render(root, route) {
  const [snap, uni, fx] = await Promise.all([snapshot(), universe(), fxSeries()]);
  const found = findSymbol(snap, uni, route.symbol);
  const { item, key, uni: u } = found;
  // 없는 종목 코드로 들어오면 빈 표 대신 안내와 대체 경로를 보여준다(차트 JSON 404도 부르지 않는다).
  if (!item && !u) { notFound(root, route.symbol, snap); return; }
  const h = await hist(key);
  // 장중 1분봉 — 스냅샷 수집 대상(파생 항목 제외)만 파일이 있다. 없으면 null.
  const intra = item && !item.derived ? await intraday(item.y).catch(() => null) : null;
  const intraOk = !!(intra && intraFresh(intra.updated_at) && (intra.points || []).length >= 2);
  const mktNow = kstMarketOpen();
  const myMktOpen = !item ? false
    : String(item.group || '').startsWith('kr_') ? mktNow.kr
      : ['us_stock', 'etf'].includes(item.group) ? mktNow.us : mktNow.any;
  const intraStale = !!(item && !item.derived && !intraOk && myMktOpen);
  const name = item?.name || u?.n || route.symbol;
  const g = item?.group || '';
  const isEtf = g === 'etf' || g === 'kr_etf' || u?.t === 'etf';
  const isKrEtf = g === 'kr_etf';
  const market = g === 'kr_stock' ? (u?.m || 'KOSPI')
    : g === 'us_stock' ? (u?.m || 'NASDAQ')
      : isEtf ? (g === 'kr_etf' || (u?.m === 'KOSPI' || u?.m === 'KOSDAQ') ? '국내 ETF' : '미국 ETF')
        : (MARKET_LABEL[g] || g || u?.m || '');
  const cur = item ? itemCur(item) : (u && (u.m === 'KOSPI' || u.m === 'KOSDAQ') ? 'KRW' : 'USD');
  const code = String(key).replace(/\.(KS|KQ)$/, '');
  const isKR = (u?.m === 'KOSPI' || u?.m === 'KOSDAQ') || g === 'kr_stock' || g === 'kr_etf';
  const price = item?.last ?? u?.p ?? null;
  const chg = item?.chg1d ?? u?.c ?? null;
  const watched = watch.symbols.some((s) => sameSymbol(s, { k: key }));

  let disc = null, ins = null, fun = null, rich = null;
  if (isKR) {
    [disc, ins, fun, rich] = await Promise.all([
      disclosures().catch(() => null), insiders().catch(() => null),
      fundamentals().catch(() => null), richList().catch(() => null),
    ]);
  }

  const pRev = priceParts(price, cur);
  const priceTxt = pRev.num + (pRev.unit ? `<span class="u">${pRev.unit}</span>` : '');
  const capTxt = u?.cap ? big(u.cap * (u.m === 'KOSPI' || u.m === 'KOSDAQ' ? 1e8 : 1e6), cur === 'KRW' ? 'KRW' : 'USD') : '—';
  const rsi = item?.rsi14;

  // 수익률 표
  const retRows = [];
  if (h) {
    for (const [m, label] of PERIODS) {
      const r = returns(h.rows, fx.rows, m, cur === 'KRW');
      if (!r) continue;
      retRows.push({ label, ...r });
    }
  }
  const oneY = retRows.find((r) => r.label === '1년');

  const myDisc = disc?.items.filter((d) => d.code === code) || [];
  const myM5 = ins?.major_5pct.filter((d) => d.code === code) || [];
  const myIns = ins?.insider.filter((d) => d.code === code) || [];
  const f = fun?.items.find((x) => x.code === code) || null;
  const holders = (rich?.people || []).filter((p) => p.holdings.some((x) => x.code === code)).slice(0, 6);

  root.innerHTML = `
  <div class="crumb" style="margin-top:12px"><a href="#/today">오늘</a><span class="csep">›</span><span>${esc(market)}</span><span class="csep">›</span><span>${esc(name)}</span></div>
  <section class="dhead">
    <div class="kick"><span>${isEtf ? 'ETF' : (isKR ? '국내 종목' : '해외 종목')}</span>${tip(`${esc(market)} · ${dDot(item?.asof || '')} ${item?.quote_status === 'intraday' ? '장중' : '종가'}`, 'tip-r', '자료 기준일')}</div>
    <div class="dtitle" style="margin-top:12px">
      ${logo(key, name, 'lg-xl')}<h1>${esc(name)}</h1><span class="tick">${esc(code || key)}</span>
      ${star(watched, `data-star="symbol" data-k="${esc(key)}" data-n="${esc(name)}" data-m="${esc(market)}"`, name)}
    </div>
    <div class="dprice"><span class="p">${priceTxt}</span><span class="c ${cls(chg)}">${pct(chg)}</span>
      <span class="when">${item ? `${n(item.chg1w, 2)}% (1주) · ${n(item.chg1y, 2)}% (1년)` : '일봉 미수집'}</span></div>
    <p class="toollinks"><a href="compare.html?assets=${encodeURIComponent(key)}&period=1y">다른 자산과 비교 · 원화/달러 · CSV 내려받기 ${icon.arrow}</a></p>
    <div class="kv">
      <div><span class="k">52주 최고</span><div class="v">${item?.hi52 ? (cur ? money(item.hi52, cur) : n(item.hi52, 2)) : '—'}</div><div class="d">${item?.offhi52 === null || item?.offhi52 === undefined ? '' : pct(item.offhi52)}</div></div>
      <div><span class="k">52주 최저</span><div class="v">${item?.lo52 ? (cur ? money(item.lo52, cur) : n(item.lo52, 2)) : '—'}</div><div class="d">${item?.offlo52 === null || item?.offlo52 === undefined ? '' : pct(item.offlo52)}</div></div>
      <div><span class="k">시가총액</span><div class="v">${capTxt}</div><div class="d">${u ? (u.m === 'KOSPI' || u.m === 'KOSDAQ' ? '억원 기준' : '백만 달러 기준') : '—'}</div></div>
      <div><span class="k"><abbr title="RSI(상대강도지수)는 최근 14거래일의 상승폭과 하락폭을 비교한 0~100 지표입니다. 70 이상은 과열, 30 이하는 침체로 봅니다.">RSI(14일)</abbr></span><div class="v">${rsi === null || rsi === undefined ? '—' : n(rsi, 1)}</div><div class="d">${rsi >= 70 ? '과열' : rsi <= 30 ? '침체' : '중립'} · 20일선 ${pct(item?.dma20)}</div></div>
    </div>
  </section>

  ${sec('01', '시세 차트', h ? `일봉 ${h.rows.length}개 · ${dDot(h.rows[0].d)} – ${dDot(h.rows[h.rows.length - 1].d)}` : '일봉 자료 없음',
    h ? `<div id="detail-chart"></div>
      <p class="note cnote">기본 40일 이동평균선. <b>지표 · 기간</b>에서 20·60·120·200일선, 볼린저밴드, RSI, 거래량을 켜고 기간을 바꿉니다. RSI(상대강도지수)는 최근 14거래일의 상승폭과 하락폭을 비교한 0~100 지표입니다. 70 이상은 과열, 30 이하는 침체로 봅니다.
        ${cur === 'USD' ? '달러 자산이라 차트는 달러 기준입니다. 원화 환산 수익률은 아래 표에 있습니다.' : ''}</p>`
      : `<div class="empty"><b>${esc(name)}</b>의 일봉이 아직 수집되지 않았습니다. 검색·시세는 되지만 차트는 일봉 수집 대상 종목만 그립니다.
         <br>시세·차트는 네이버 증권에서도 볼 수 있습니다. ${srcLink(u ? `https://m.stock.naver.com/domestic/stock/${u.k}` : 'https://finance.naver.com', '네이버 증권')}</div>`)}

  ${intraOk ? sec('01a', '장중 흐름', `장중 · 15분 지연 · ${(intra.updated_at || '').slice(11, 16)} 수집`,
    `<div class="dprice" style="margin-top:0"><span class="p">${priceParts(intra.last, cur).num}${priceParts(intra.last, cur).unit ? `<span class="u">${priceParts(intra.last, cur).unit}</span>` : ''}</span><span class="c ${cls(intra.chg)}">${pct(intra.chg)}</span>
      <span class="tag live">장중 · 15분 지연</span>
      <span class="when">전일 종가 ${intra.prev_close === null || intra.prev_close === undefined ? '—' : (cur ? money(intra.prev_close, cur) : n(intra.prev_close, 2))} 기준</span></div>
    <div style="margin-top:10px">${spark(intra.points.map((pt) => pt[1]), { w: 640, h: 96, cls: 'intra-spk' })}</div>
    <p class="note">오늘 정규장 1분봉 ${n(intra.points.length)}개입니다. 시세는 15분 지연되며, 수집이 늦어지면 이 칸은 사라지고 전일 종가만 보여줍니다.</p>`)
    : intraStale ? sec('01a', '장중 흐름', '장중 시세 갱신 지연',
      `<p class="note">장중 시세 수집이 늦어지고 있어 전일 종가를 보여줍니다. 잠시 뒤 다시 열어 주세요.</p>`)
      : ''}

  ${isEtf ? sec('01b', '같은 ETF와 비교', g === 'kr_etf' ? '국내 ETF · 1년 수익률' : '미국 ETF · 1년 수익률',
    (() => {
      const peers = snap.items.filter((x) => x.group === g && x.y !== key).sort((a, b) => (b.chg1y || 0) - (a.chg1y || 0)).slice(0, 8);
      if (!peers.length) return `<p class="note">같은 그룹의 다른 ETF 자료가 아직 없습니다.</p>`;
      return `<div class="tw"><table class="tbl assets">
        <thead><tr><th class="rankcell"></th><th>ETF</th><th class="r">현재</th><th class="r">1일</th><th class="r">1년</th><th class="spkcell">3개월</th></tr></thead>
        <tbody>${[{ ...(item || {}), y: key, name, group: g }].concat(peers).map((x, idx) => `<tr class="${idx === 0 ? 'me' : ''}">
          <td class="rankcell">${logo(x.y, x.name)}</td>
          <td><a href="#/s/${encodeURIComponent(x.y)}"><span class="nm">${esc(x.name)}</span></a>${idx === 0 ? '<span class="tag" style="margin-left:6px">지금</span>' : ''}
            <div class="sub">${esc(String(x.y).replace(/\.(KS|KQ)$/, ''))}</div></td>
          <td class="n r">${x.last === null || x.last === undefined ? '—' : money(x.last, itemCur(x))}</td>
          <td class="n r">${pctS(x.chg1d)}</td><td class="n r">${pctS(x.chg1y, 1)}</td>
          <td class="spkcell">${spark(x.spark, { w: 84, h: 24 })}</td></tr>`).join('')}</tbody></table></div>
        <p class="note" style="margin-top:10px">${g === 'kr_etf'
          ? '국내 ETF는 운용사(KODEX·TIGER 등)와 추적 지수가 다릅니다. 같은 지수를 따르더라도 총보수·분배 방식이 달라 수익률이 갈립니다.'
          : '미국 ETF는 추적 지수와 비용이 다릅니다. 환율 효과는 원화 화면에서 따로 계산합니다.'} 배당·분배금은 세전 기준입니다.</p>`;
    })()) : ''}

  ${sec('02', '원화·달러 수익률', cur === 'USD' ? '같은 기간, 다른 통화' : '원화 자산',
    retRows.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th>기간</th><th class="r">${cur === 'USD' ? '달러' : '원화'}</th>${cur === 'USD' ? '<th class="r">원화 환산</th><th class="r hide-m">환율 효과</th>' : ''}<th class="r hide-m">시작일</th></tr></thead>
      <tbody>${retRows.map((r) => `<tr><td>${r.label}</td><td class="n r">${pctS(r.native)}</td>
        ${cur === 'USD' ? `<td class="n r">${pctS(r.krw)}</td><td class="dim r hide-m">${pctS(r.krw - r.native)}</td>` : ''}
        <td class="dim r hide-m">${dDot(r.d0)}</td></tr>`).join('')}</tbody></table></div>
      <div class="quad" style="margin-top:22px">
        <div><span class="k">오늘 가격</span><div class="v" style="font-size:22px">${priceTxt}</div><div class="d">${cur === 'USD' ? `원/달러 ${n(fx.rows[fx.rows.length - 1].v, 2)} 기준` : '원화 자산'}</div></div>
        <div><span class="k">1년 전</span><div class="v" style="font-size:22px">${oneY ? (cur ? money(oneY.p0, cur) : n(oneY.p0, 2)) : '—'}</div><div class="d">${oneY ? dDot(oneY.d0) : ''}</div></div>
        <div><span class="k">1년 수익률</span><div class="v" style="font-size:22px">${oneY ? pct(oneY.native) : '—'}</div><div class="d">${cur === 'USD' && oneY ? `원화 ${pct(oneY.krw)}` : '배당·세금 제외'}</div></div>
        <div><span class="k">거래대금</span><div class="v" style="font-size:22px">${u?.tv ? big(u.tv * (u.m === 'KOSPI' || u.m === 'KOSDAQ' ? 1e6 : 1e3), cur === 'KRW' ? 'KRW' : 'USD') : (() => { const vv = h?.rows?.[h.rows.length - 1]; return vv?.n ? n(vv.n) + '주' : '—'; })()}</div><div class="d">${u?.tv ? '최근 거래일' : (h?.rows?.[h.rows.length - 1]?.n ? '최근 거래량 · 거래대금 자료 없음' : '자료 없음')}</div></div>
      </div>`
      : empty('수익률을 계산할 일봉이 없습니다.'))}

  ${isKR ? sec('03', 'DART 공시', myDisc.length ? `${myDisc.length}건 중 ${Math.min(12, myDisc.length)}건 · 원문 링크` : '최근 500건 안에 없음',
    myDisc.length ? `${myDisc.slice(0, 12).map((d) => `<div class="disc">
        <span class="dt">${dd(d.date)}</span>
        <span class="tt">${tag(d.tag)}${esc(d.report)}<small>${d.filer ? esc(d.filer) + ' · ' : ''}접수 ${esc(d.rcept_no)}</small></span>
        <span class="lnk">${srcLink(d.url, 'DART 원문')}</span></div>`).join('')}
      <p class="note" style="margin-top:12px">최근 공시 500건 중 이 회사 것만 골랐습니다. 전체는 자본·공시 화면에서 볼 수 있습니다.</p>`
      : empty(`최근 공시 500건 안에 ${esc(name)}의 공시가 없습니다. DART에서 직접 찾을 수 있습니다. ${srcLink(`https://dart.fss.or.kr/dsab007/main.do?option=corp&textCrpNm=${encodeURIComponent(name)}`, 'DART 검색')}`))
    : ''}

  ${isKR && !isKrEtf ? sec('04', '5% 대량보유', myM5.length ? `${myM5.length}건` : '기록 없음',
    myM5.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th>보고자</th><th class="r">지분</th><th class="r">변동</th><th class="r hide-m">사유</th><th class="r"></th></tr></thead>
      <tbody>${myM5.map((x) => `<tr><td><span class="nm">${esc(x.reporter)}</span><div class="sub">${dDot(x.date)} · ${esc(x.type || '')}</div></td>
        <td class="n r">${n(x.pct, 2)}%</td><td class="n r">${pct(x.pct_change, 2)}p</td>
        <td class="dim r hide-m" style="max-width:220px;white-space:normal">${esc((x.reason || '').slice(0, 46))}</td>
        <td class="r">${srcLink(x.url, '원문')}</td></tr>`).join('')}</tbody></table></div>`
      : empty('최근 45일 안에 5% 대량보유 보고가 없습니다.')) : ''}

  ${isKR && !isKrEtf ? sec('05', '임원·주요주주 매매', myIns.length ? `${myIns.length}건 · 최근 45일 · 금액 큰 순` : '기록 없음',
    myIns.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th>보고자</th><th class="r">증감</th><th class="r">지분</th><th class="r">추정 금액</th><th class="r"></th></tr></thead>
      <tbody>${[...myIns].sort((a, b) => Math.abs(b.value_krw || 0) - Math.abs(a.value_krw || 0)).slice(0, 12).map((t) => `<tr><td><span class="nm">${esc(t.reporter)}</span><div class="sub">${dDot(t.date)} · ${esc(t.major_holder || '')} ${esc(t.position || '')}</div></td>
        <td class="n r ${cls(t.change)}">${t.change > 0 ? '+' : ''}${n(t.change)}주</td>
        <td class="n r">${n(t.pct_after, 2)}%</td><td class="n r">${t.value_krw ? wonShort(t.value_krw) : '—'}</td>
        <td class="r">${srcLink(t.url, '원문')}</td></tr>`).join('')}</tbody></table></div>
      <p class="note" style="margin-top:10px">${myIns.length > 12 ? `금액 큰 12건만 보여줍니다. 전체 ${myIns.length}건은 자본·공시 화면에서 볼 수 있습니다.` : ''}</p>`
      : empty('최근 45일 안에 임원·주요주주 매매 보고가 없습니다.')) : ''}

  ${isKR && !isKrEtf ? sec('06', '재무·지분', f ? `${f.annual || ''} 연간 · ${f.quarter || ''} 분기` : '자료 없음',
    f ? `<div class="grid2">
      <div><h3 class="h3">손익·재무</h3>
        <table class="tbl mini">
          <tr><td>매출</td><td class="n r">${wonShort(f.revenue)}</td><td class="dim r">${f.rev_yoy_q === null ? '' : '전년동기 ' + pct(f.rev_yoy_q, 1)}</td></tr>
          <tr><td>영업이익</td><td class="n r">${wonShort(f.op)}</td><td class="dim r">${f.op_yoy_q === null ? '' : '전년동기 ' + pct(f.op_yoy_q, 1)}</td></tr>
          <tr><td>순이익</td><td class="n r">${wonShort(f.net)}</td><td class="dim r"></td></tr>
          <tr><td>자본</td><td class="n r">${wonShort(f.equity)}</td><td class="dim r"></td></tr>
          <tr><td>부채</td><td class="n r">${wonShort(f.liabilities)}</td><td class="dim r">부채비율 ${f.debt_ratio === null ? '—' : n(f.debt_ratio, 1) + '%'}</td></tr>
        </table></div>
      <div><h3 class="h3">지표</h3>
        <table class="tbl mini">
          <tr><td>PER</td><td class="n r">${f.per === null ? '적자·산출불가' : n(f.per, 1)}</td><td class="dim r">${f.fs === 'CFS' ? '연결' : '별도'}</td></tr>
          <tr><td>PBR</td><td class="n r">${n(f.pbr, 2)}</td><td class="dim r"></td></tr>
          <tr><td>ROE</td><td class="n r">${f.roe === null ? '—' : n(f.roe, 1) + '%'}</td><td class="dim r"></td></tr>
          <tr><td>영업이익률</td><td class="n r">${f.op_margin === null ? '—' : n(f.op_margin, 1) + '%'}</td><td class="dim r"></td></tr>
          <tr><td>시가총액</td><td class="n r">${wonShort(f.cap_krw)}</td><td class="dim r"></td></tr>
        </table></div>
    </div>
    <h3 class="h3" style="margin-top:26px">주요주주 — 상장주식 평가</h3>
    ${holders.length ? `<table class="tbl mini"><thead><tr><th>이름</th><th class="r">지분</th><th class="r">평가액</th></tr></thead><tbody>${holders.map((p) => {
      const hd = p.holdings.find((x) => x.code === code);
      return `<tr><td><div class="nmrow">${avatar(p.name, 'xs')}<div><span class="nm">${esc(p.name)}</span><div class="sub">${esc(hd.relation || '')}</div></div></div></td>
        <td class="dim r">${n(hd.pct, 2)}%</td><td class="n r">${wonShort(hd.value_krw)}</td></tr>`;
    }).join('')}</tbody></table>` : '<p class="note">DART 정기보고서의 최대주주·특수관계인 명단에서 확인된 인물이 없습니다.</p>'}
    <div style="margin-top:10px">${tip(`출처: ${fun?.source || ''} · ${fun?.note || ''}. 재무 값은 연결 우선이며 적자면 PER을 비웁니다.`, 'tip-d', '재무 출처와 기준')}</div>`
      : empty('재무 자료가 아직 없습니다.')) : ''}

  ${isKrEtf ? sec('07', 'ETF 안내', '운용사 · 원문', (() => {
    const issuer = name.startsWith('KODEX') ? { n: '삼성자산운용', u: 'https://www.kodex.com/' }
      : name.startsWith('TIGER') ? { n: '미래에셋자산운용', u: 'https://www.tigeretf.com/' } : null;
    return `<div class="grid2 even">
      <div><h3 class="h3">운용사</h3>
        <p class="lead">${issuer ? `<b>${esc(issuer.n)}</b> ${tip('ETF의 구성 종목·총보수·분배 일정은 운용사 페이지가 원문입니다. 이 화면은 시세와 수익률만 옮깁니다.', 'tip-d', 'ETF 안내')}` : 'ETF 운용사 정보를 이름에서 확인하지 못했습니다. 상장 보고서를 참고하세요.'}</p>
        ${issuer ? `<p style="margin-top:10px">${srcLink(issuer.u, issuer.n + ' ETF 페이지')}</p>` : ''}</div>
      <div><h3 class="h3">읽는 법</h3>
        <p class="note">${tip('ETF는 개별 기업이 아니라 지수(바스켓)입니다. 그래서 5% 대량보유·임원 매매·재무제표 항목을 이 화면에서 채우지 않습니다. 분배금은 DART 공시로, 추적 지수와 총보수는 운용사 페이지로 확인합니다. 같은 지수를 따르는 ETF끼리는 위 ‘같은 ETF와 비교’에서 나란히 봅니다.', 'tip-d', 'ETF 읽는 법')}</p></div>
    </div>`;
  })()) : ''}

  ${!isKR && !isEtf ? sec('03', '공시·지분', '해외 종목',
    `<p class="note">${tip('DART 공시·5% 대량보유·임원 매매는 국내 상장사만 대상입니다. 해외 종목은 이 화면에서 차트와 원화 환산 수익률만 보여줍니다.', 'tip-d', '해외 종목 범위')} ${srcLink('https://www.sec.gov/edgar/search/', 'SEC EDGAR')}에서 미국 공시를 직접 볼 수 있습니다.</p>`) : ''}

  <p class="note" style="padding:20px 0 30px">판단하지 않습니다. ${tip(`시세 ${dDot(item?.asof || '')} · ${item ? '네이버 증권·야후 파이낸스' : '네이버 증권'}`, 'tip-d', '시세 기준과 출처')}</p>`;

  if (h) {
    chart(root.querySelector('#detail-chart'), {
      key: `stock:${key}`,
      series: h.rows,
      height: 340,
      fmtV: (v) => (cur ? money(v, cur) : n(v, 2)),
      source: `${name} 일봉 · ${cur === 'USD' ? '달러' : '원'}`,
    });
  }
}
