// 종목·ETF 상세 — 한 줄 요약, 통합 차트, 데이터 있는 항목만 아코디언.
import { snapshot, universe, hist, fxSeries, disclosures, insiders, richList, fundamentals, secProfiles, returns, findSymbol, itemCur, intraday, intraFresh } from '../data.js';
import { star, srcLink, tag, logo, avatar } from '../ui.js?v=20261220a';
import { spark } from '../lists.js';
import { chart } from '../chart.js?v=20261219b';
import { n, pct, pctS, cls, money, big, wonShort, dDot, dd, esc, icon, MARKET_LABEL, cur as curState } from '../fmt.js';
import { watch, sameSymbol } from '../store.js';

const PERIODS = [[1, '1개월'], [3, '3개월'], [6, '6개월'], [12, '1년'], [36, '3년']];

function acc(title, meta, body) {
  if (!body) return '';
  return `<details class="dacc"><summary><span>${title}</span>${meta ? `<span class="meta">${meta}</span>` : ''}</summary><div class="dacc-body">${body}</div></details>`;
}

function notFound(root, raw, snap) {
  const q = String(raw || '').trim();
  const near = (snap?.items || []).filter((i) => q && (String(i.name).includes(q) || String(i.y).toUpperCase().startsWith(q.toUpperCase()))).slice(0, 6);
  const picks = (near.length ? near : (snap?.items || []).filter((i) => ['kr_index', 'kr_stock', 'kr_etf'].includes(i.group)).sort((a, b) => (b.cap || 0) - (a.cap || 0)).slice(0, 6));
  root.innerHTML = `
  <div class="crumb" style="margin-top:12px"><a href="#/today">오늘</a><span class="csep">›</span><span>${esc(q || '종목')}</span></div>
  <section class="dhead nf">
    <div class="kick"><span>찾지 못함</span><span class="now">${esc(q || '')}</span></div>
    <h1 class="big" style="margin-top:14px">${esc(q || '이 종목')}</h1>
    <p class="toollinks"><a href="#/today">오늘 ${icon.arrow}</a> · <a href="#/search?q=${encodeURIComponent(q)}">검색 ${icon.arrow}</a></p>
  </section>
  ${acc('자산', '', picks.length ? `<div class="tw"><table class="tbl assets">
    <thead><tr><th class="rankcell"></th><th>자산</th><th class="r">현재</th><th class="r">1일</th><th class="r hide-m">1년</th></tr></thead>
    <tbody>${picks.map((i) => `<tr class="arow">
      <td class="rankcell">${logo(i.y, i.name)}</td>
      <td><a href="#/s/${encodeURIComponent(i.y)}"><span class="nm">${esc(i.name)}</span></a><div class="sub">${esc(MARKET_LABEL[i.group] || '')}</div></td>
      <td class="n r">${i.last === null || i.last === undefined ? '—' : money(i.last, itemCur(i))}</td>
      <td class="n r">${pctS(i.chg1d)}</td><td class="n r hide-m">${pctS(i.chg1y, 1)}</td></tr>`).join('')}</tbody></table></div>` : '')}`;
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
  if (!item && !u) { notFound(root, route.symbol, snap); return; }
  const h = await hist(key);
  const intra = item && !item.derived ? await intraday(item.y).catch(() => null) : null;
  const intraOk = !!(intra && intraFresh(intra.updated_at) && (intra.points || []).length >= 2);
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

  let sec = null;
  if (!isKR && !isEtf) { const all = await secProfiles(); sec = all?.[String(code).toUpperCase()] || all?.[String(key).toUpperCase()] || null; }

  const pRev = priceParts(price, cur);
  const priceTxt = pRev.num + (pRev.unit ? `<span class="u">${pRev.unit}</span>` : '');
  const capTxt = u?.cap ? big(u.cap * (u.m === 'KOSPI' || u.m === 'KOSDAQ' ? 1e8 : 1e6), cur === 'KRW' ? 'KRW' : 'USD') : '—';
  const rsi = item?.rsi14;

  const retRows = [];
  if (h) {
    for (const [m, label] of PERIODS) {
      const r = returns(h.rows, fx.rows, m, cur === 'KRW');
      if (r) retRows.push({ label, ...r });
    }
  }
  const oneY = retRows.find((r) => r.label === '1년');
  const myDisc = disc?.items.filter((d) => d.code === code) || [];
  const myM5 = ins?.major_5pct.filter((d) => d.code === code) || [];
  const myIns = ins?.insider.filter((d) => d.code === code) || [];
  const f = fun?.items.find((x) => x.code === code) || null;
  const holders = (rich?.people || []).filter((p) => p.holdings.some((x) => x.code === code)).slice(0, 6);
  const peers = isEtf ? snap.items.filter((x) => x.group === g && x.y !== key).sort((a, b) => (b.chg1y || 0) - (a.chg1y || 0)).slice(0, 8) : [];
  const issuer = isKrEtf ? (name.startsWith('KODEX') ? { n: '삼성자산운용', u: 'https://www.kodex.com/' }
    : name.startsWith('TIGER') ? { n: '미래에셋자산운용', u: 'https://www.tigeretf.com/' } : null) : null;

  const summary = [
    price === null ? '' : `<b data-roll="${esc(pRev.num + pRev.unit)}">0</b> <span class="${cls(chg)}">${pct(chg)}</span>`,
    item?.chg1w === null || item?.chg1w === undefined ? '' : `1주 <span class="${cls(item.chg1w)}">${pct(item.chg1w)}</span>`,
    item?.chg1y === null || item?.chg1y === undefined ? '' : `1년 <span class="${cls(item.chg1y)}">${pct(item.chg1y)}</span>`,
    u?.cap ? `시가총액 ${capTxt}` : '',
    rsi === null || rsi === undefined ? '' : `RSI ${n(rsi, 1)}`,
  ].filter(Boolean).join(' · ');

  const intraP = intraOk ? priceParts(intra.last, cur) : null;
  const chartBody = (h || intraOk) ? `<section class="sec dchart">
    <div class="sh"><h2>차트</h2><span class="meta">${[h ? `${dDot(h.rows[0].d)} – ${dDot(h.rows[h.rows.length - 1].d)}` : '', intraOk ? `장중 ${(intra.updated_at || '').slice(11, 16)}` : ''].filter(Boolean).join(' · ')}</span></div>
    ${intraOk ? `<div class="dintra"><span class="tag live">장중</span><b>${intraP.num}${intraP.unit ? `<span class="u">${intraP.unit}</span>` : ''}</b><span class="${cls(intra.chg)}">${pct(intra.chg)}</span></div>
    <div>${spark(intra.points.map((pt) => pt[1]), { w: 640, h: 96, cls: 'intra-spk' })}</div>` : ''}
    ${h ? '<div id="detail-chart"></div>' : ''}
  </section>` : '';

  const kvCells = [
    item?.hi52 ? `<div><span class="k">52주 최고</span><div class="v" data-roll="${cur ? money(item.hi52, cur) : n(item.hi52, 2)}">0</div><div class="d">${item.offhi52 === null || item.offhi52 === undefined ? '' : pct(item.offhi52)}</div></div>` : '',
    item?.lo52 ? `<div><span class="k">52주 최저</span><div class="v" data-roll="${cur ? money(item.lo52, cur) : n(item.lo52, 2)}">0</div><div class="d">${item.offlo52 === null || item.offlo52 === undefined ? '' : pct(item.offlo52)}</div></div>` : '',
    u?.cap ? `<div><span class="k">시가총액</span><div class="v" data-roll="${capTxt}">0</div><div class="d"></div></div>` : '',
    rsi === null || rsi === undefined ? '' : `<div><span class="k">RSI(14일)</span><div class="v" data-roll="${n(rsi, 1)}">0</div><div class="d">${rsi >= 70 ? '과열' : rsi <= 30 ? '침체' : '중립'}${item?.dma20 === null || item?.dma20 === undefined ? '' : ` · 20일선 ${pct(item.dma20)}`}</div></div>`,
  ].filter(Boolean);

  const retBody = retRows.length ? `<div class="tw"><table class="tbl">
    <thead><tr><th>기간</th><th class="r">${cur === 'USD' ? '달러' : '원화'}</th>${cur === 'USD' ? '<th class="r">원화 환산</th><th class="r hide-m">환율 효과</th>' : ''}<th class="r hide-m">시작일</th></tr></thead>
    <tbody>${retRows.map((r) => `<tr><td>${r.label}</td><td class="n r">${pctS(r.native)}</td>
      ${cur === 'USD' ? `<td class="n r">${pctS(r.krw)}</td><td class="dim r hide-m">${pctS(r.krw - r.native)}</td>` : ''}
      <td class="dim r hide-m">${dDot(r.d0)}</td></tr>`).join('')}</tbody></table></div>
    <div class="quad" style="margin-top:22px">
      <div><span class="k">오늘 가격</span><div class="v" style="font-size:22px">${priceTxt}</div><div class="d">${cur === 'USD' && fx.rows?.length ? `원/달러 ${n(fx.rows[fx.rows.length - 1].v, 2)}` : ''}</div></div>
      <div><span class="k">1년 전</span><div class="v" style="font-size:22px">${oneY ? (cur ? money(oneY.p0, cur) : n(oneY.p0, 2)) : '—'}</div><div class="d">${oneY ? dDot(oneY.d0) : ''}</div></div>
      <div><span class="k">1년 수익률</span><div class="v" style="font-size:22px">${oneY ? pct(oneY.native) : '—'}</div><div class="d">${cur === 'USD' && oneY ? `원화 ${pct(oneY.krw)}` : ''}</div></div>
      <div><span class="k">거래대금</span><div class="v" style="font-size:22px">${u?.tv ? big(u.tv * (u.m === 'KOSPI' || u.m === 'KOSDAQ' ? 1e6 : 1e3), cur === 'KRW' ? 'KRW' : 'USD') : (() => { const vv = h?.rows?.[h.rows.length - 1]; return vv?.n ? n(vv.n) + '주' : '—'; })()}</div><div class="d"></div></div>
    </div>` : '';

  const peerBody = peers.length ? `<div class="tw"><table class="tbl assets">
    <thead><tr><th class="rankcell"></th><th>ETF</th><th class="r">현재</th><th class="r">1일</th><th class="r">1년</th><th class="spkcell">3개월</th></tr></thead>
    <tbody>${[{ ...(item || {}), y: key, name, group: g }].concat(peers).map((x, idx) => `<tr class="${idx === 0 ? 'me' : ''}">
      <td class="rankcell">${logo(x.y, x.name)}</td>
      <td><a href="#/s/${encodeURIComponent(x.y)}"><span class="nm">${esc(x.name)}</span></a>${idx === 0 ? '<span class="tag" style="margin-left:6px">지금</span>' : ''}
        <div class="sub">${esc(String(x.y).replace(/\.(KS|KQ)$/, ''))}</div></td>
      <td class="n r">${x.last === null || x.last === undefined ? '—' : money(x.last, itemCur(x))}</td>
      <td class="n r">${pctS(x.chg1d)}</td><td class="n r">${pctS(x.chg1y, 1)}</td>
      <td class="spkcell">${spark(x.spark, { w: 84, h: 24 })}</td></tr>`).join('')}</tbody></table></div>` : '';

  const discBody = myDisc.length ? myDisc.slice(0, 12).map((d) => `<div class="disc">
    <span class="dt">${dd(d.date)}</span>
    <span class="tt">${tag(d.tag)}${esc(d.report)}<small>${d.filer ? esc(d.filer) + ' · ' : ''}접수 ${esc(d.rcept_no)}</small></span>
    <span class="lnk">${srcLink(d.url, 'DART 원문')}</span></div>`).join('') : '';

  const m5Body = myM5.length ? `<div class="tw"><table class="tbl">
    <thead><tr><th>보고자</th><th class="r">지분</th><th class="r">변동</th><th class="r hide-m">사유</th><th class="r"></th></tr></thead>
    <tbody>${myM5.map((x) => `<tr><td><span class="nm">${esc(x.reporter)}</span><div class="sub">${dDot(x.date)} · ${esc(x.type || '')}</div></td>
      <td class="n r">${n(x.pct, 2)}%</td><td class="n r">${pct(x.pct_change, 2)}p</td>
      <td class="dim r hide-m" style="max-width:220px;white-space:normal">${esc((x.reason || '').slice(0, 46))}</td>
      <td class="r">${srcLink(x.url, '원문')}</td></tr>`).join('')}</tbody></table></div>` : '';

  const insBody = myIns.length ? `<div class="tw"><table class="tbl">
    <thead><tr><th>보고자</th><th class="r">증감</th><th class="r">지분</th><th class="r">추정 금액</th><th class="r"></th></tr></thead>
    <tbody>${[...myIns].sort((a, b) => Math.abs(b.value_krw || 0) - Math.abs(a.value_krw || 0)).slice(0, 12).map((t) => `<tr><td><span class="nm">${esc(t.reporter)}</span><div class="sub">${dDot(t.date)} · ${esc(t.major_holder || '')} ${esc(t.position || '')}</div></td>
      <td class="n r ${cls(t.change)}">${t.change > 0 ? '+' : ''}${n(t.change)}주</td>
      <td class="n r">${n(t.pct_after, 2)}%</td><td class="n r">${t.value_krw ? wonShort(t.value_krw) : '—'}</td>
      <td class="r">${srcLink(t.url, '원문')}</td></tr>`).join('')}</tbody></table></div>` : '';

  const finBody = (f || holders.length) ? `${f ? `<div class="grid2">
    <div><h3 class="h3">손익·재무</h3><table class="tbl mini">
      <tr><td>매출</td><td class="n r">${wonShort(f.revenue)}</td><td class="dim r">${f.rev_yoy_q === null ? '' : '전년동기 ' + pct(f.rev_yoy_q, 1)}</td></tr>
      <tr><td>영업이익</td><td class="n r">${wonShort(f.op)}</td><td class="dim r">${f.op_yoy_q === null ? '' : '전년동기 ' + pct(f.op_yoy_q, 1)}</td></tr>
      <tr><td>순이익</td><td class="n r">${wonShort(f.net)}</td><td class="dim r"></td></tr>
      <tr><td>자본</td><td class="n r">${wonShort(f.equity)}</td><td class="dim r"></td></tr>
      <tr><td>부채</td><td class="n r">${wonShort(f.liabilities)}</td><td class="dim r">부채비율 ${f.debt_ratio === null ? '—' : n(f.debt_ratio, 1) + '%'}</td></tr>
    </table></div>
    <div><h3 class="h3">지표</h3><table class="tbl mini">
      <tr><td>PER</td><td class="n r">${f.per === null ? '—' : n(f.per, 1)}</td><td class="dim r">${f.fs === 'CFS' ? '연결' : '별도'}</td></tr>
      <tr><td>PBR</td><td class="n r">${n(f.pbr, 2)}</td><td class="dim r"></td></tr>
      <tr><td>ROE</td><td class="n r">${f.roe === null ? '—' : n(f.roe, 1) + '%'}</td><td class="dim r"></td></tr>
      <tr><td>영업이익률</td><td class="n r">${f.op_margin === null ? '—' : n(f.op_margin, 1) + '%'}</td><td class="dim r"></td></tr>
      <tr><td>시가총액</td><td class="n r">${wonShort(f.cap_krw)}</td><td class="dim r"></td></tr>
    </table></div></div>` : ''}
    ${holders.length ? `<h3 class="h3" style="margin-top:26px">주요주주</h3>
    <table class="tbl mini"><thead><tr><th>이름</th><th class="r">지분</th><th class="r">평가액</th></tr></thead><tbody>${holders.map((p) => {
      const hd = p.holdings.find((x) => x.code === code);
      return `<tr><td><div class="nmrow">${avatar(p.name, 'xs')}<div><span class="nm">${esc(p.name)}</span><div class="sub">${esc(hd.relation || '')}</div></div></div></td>
        <td class="dim r">${n(hd.pct, 2)}%</td><td class="n r">${wonShort(hd.value_krw)}</td></tr>`;
    }).join('')}</tbody></table>` : ''}` : '';

  const FY = (v) => (/^\d{4}$/.test(v || '') ? `${+v.slice(0, 2)}월 ${+v.slice(2)}일` : '');
  const secBody = sec ? `<table class="tbl mini">
      ${sec.sd ? `<tr><td>업종 (SEC SIC ${esc(sec.s || '')})</td><td class="r">${esc(sec.sd)}</td></tr>` : ''}
      ${sec.x ? `<tr><td>거래소</td><td class="r">${esc(sec.x)}</td></tr>` : ''}
      ${sec.fy ? `<tr><td>결산 월일</td><td class="r">${FY(sec.fy)}</td></tr>` : ''}
      ${sec.ci || sec.st ? `<tr><td>본사</td><td class="r">${esc([sec.ci, sec.st].filter(Boolean).join(', '))}</td></tr>` : ''}
      ${/^https?:\/\//.test(sec.w || '') ? `<tr><td>홈페이지</td><td class="r">${srcLink(sec.w, sec.w.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</td></tr>` : ''}
    </table><p class="dim" style="margin-top:10px">${srcLink('https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=' + encodeURIComponent(sec.c) + '&type=10-K', 'SEC 공시 목록')} · 출처 SEC EDGAR</p>` : '';

  root.innerHTML = `
  <div class="crumb" style="margin-top:12px"><a href="#/today">오늘</a><span class="csep">›</span><span>${esc(market)}</span><span class="csep">›</span><span>${esc(name)}</span></div>
  <section class="dhead">
    <div class="kick"><span>${isEtf ? 'ETF' : (isKR ? '국내 종목' : '해외 종목')}</span><span class="now">${esc(market)} · ${dDot(item?.asof || '')} ${item?.quote_status === 'intraday' ? '장중' : '종가'}</span></div>
    <div class="dtitle" style="margin-top:12px">
      ${logo(key, name, 'lg-xl')}<h1>${esc(name)}</h1><span class="tick">${esc(code || key)}</span>
      ${star(watched, `data-star="symbol" data-k="${esc(key)}" data-n="${esc(name)}" data-m="${esc(market)}"`, name)}
    </div>
    ${summary ? `<p class="dsummary">${summary}</p>` : ''}
    <p class="toollinks"><a href="compare.html?assets=${encodeURIComponent(key)}&period=1y">비교 ${icon.arrow}</a>${!isKR && !isEtf ? ` · ${srcLink('https://www.sec.gov/edgar/search/', 'SEC EDGAR')}` : ''}</p>
  </section>
  ${chartBody}
  ${acc('지표', '', kvCells.length ? `<div class="kv" style="margin-top:0">${kvCells.join('')}</div>` : '')}
  ${acc('수익률', cur === 'USD' ? '달러 · 원화' : '원화', retBody)}
  ${acc('같은 ETF', '1년 수익률', peerBody)}
  ${acc('DART 공시', myDisc.length ? `${myDisc.length}건` : '', discBody)}
  ${acc('5% 대량보유', myM5.length ? `${myM5.length}건` : '', m5Body)}
  ${acc('임원·주요주주 매매', myIns.length ? `${myIns.length}건` : '', insBody)}
  ${acc('재무·지분', f ? `${f.annual || ''} ${f.quarter || ''}`.trim() : '', finBody)}
  ${acc('회사 개요', sec ? esc(sec.n || '') : '', secBody)}
  ${acc('운용사', '', issuer ? `<p class="lead"><b>${esc(issuer.n)}</b></p><p style="margin-top:10px">${srcLink(issuer.u, issuer.n + ' ETF')}</p>` : '')}`;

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
