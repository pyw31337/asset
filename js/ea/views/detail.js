// 종목·ETF·지표 상세 — 차트(이동평균·기간·내 거래 표식) · 기간 수익률 · 분석 · 보유 현황 · 연관 지표.
import { esc, n, pct, tone, won, wonFull, price, snapshot, findSym, hist, histIndex, yahooSym, curOf, isKR, baseCode, signedIn, lsGet, lsSet, optional, dDot } from '../core.js';
import { line, sma, sliceRange, RANGES, periodReturns } from '../chart.js';
import { readout, correlation } from '../stats.js';
import { px, symStar as star, empty, icon, openFilterSheet } from '../ui.js';
import { portfolio } from '../mine.js';
import { replay, tradesOf } from '../ledger.js';
import { openTrade } from '../tradeform.js';
import { quoteBasis } from '../quote.js';

const REFS = [['KRW=X', '원/달러'], ['^KS11', '코스피'], ['^GSPC', 'S&P 500'], ['^IXIC', '나스닥'], ['GC=F', '금'], ['CL=F', 'WTI 원유'], ['^TNX', '미 10년 금리'], ['DX-Y.NYB', '달러 인덱스'], ['BTC-USD', '비트코인']];
const CK = 'ea.chart.v1';

export async function render(root, params, app) {
  const key = params.m[0];
  const { item, uni } = await findSym(key); await snapshot();
  if (!item && !uni) { root.innerHTML = `<div class="page">${empty('찾을 수 없는 종목입니다', `<p>${esc(key)}</p><p style="margin-top:12px"><a class="btn pri" href="#/market">종목 둘러보기</a></p>`)}</div>`; return; }
  const isIdx = !!item && !['kr_stock', 'us_stock', 'etf', 'kr_etf'].includes(item.group) && !(uni && (uni.t === 'stock' || uni.t === 'etf'));
  const name = (item && item.name) || uni.n; const code = item ? item.y : uni.k;
  const cur = curOf(item, uni);
  app.setTitle(name);
  let h = null;
  if (item) h = await hist(item.y);
  else { const sym = yahooSym(uni); const ix = await histIndex(); if (!ix || ix[sym]) h = await hist(sym); } // 없는 파일은 부르지 않는다
  const last = item ? item.last : uni.p; const chg = item ? item.chg1d : uni.c;
  const kr = uni && isKR(uni.m);
  const back = isIdx ? ['#/indicators', '투자지표'] : ['#/market', '시장'];
  const pfP = signedIn() && !isIdx ? portfolio().catch(() => null) : Promise.resolve(null);
  const pf = await pfP;
  const mineAsset = pf && pf.assets.find((a) => (a.category === 'stock' || a.category === 'etf') && baseCode(a.symbol_or_code).toUpperCase() === baseCode(code).toUpperCase());
  const mineRow = mineAsset && pf.rows.find((r) => r.id === mineAsset.id);
  const CS = Object.assign({ range: 12, ma: [20, 60] }, lsGet(CK, {}));
  const unit = item && item.unit && cur === null ? ' ' + item.unit : '';
  const ext = kr ? [['네이버 증권', `https://m.stock.naver.com/domestic/stock/${baseCode(code)}`]] : (!isIdx && uni ? [['Yahoo Finance', `https://finance.yahoo.com/quote/${encodeURIComponent(baseCode(code))}`]] : []);
  // 국내 종목 ↔ 렛츠피플 기업·단체(org.html) — 종목코드가 같을 때만 잇는다 (data/intel/people_orgs.json)
  const orgMap = kr ? await optional('data/intel/people_orgs.json').catch(() => null) : null;
  const peopleOrg = orgMap && orgMap.items ? orgMap.items[baseCode(code)] : null;

  root.innerHTML = `<div class="page">
    <p class="crumbs"><a href="${back[0]}">${back[1]}</a> ›</p>
    <div class="page-hd" style="margin-top:6px"><div><h1>${esc(name)} <span class="sub" style="font-size:15px;font-weight:600">${esc(baseCode(code))}${uni ? ' · ' + esc(uni.m) : ''}${uni && uni.t === 'etf' ? ' · ETF' : ''}</span></h1>
      <p style="margin-top:8px"><span class="big">${cur ? px(last, cur) : n(last, 2) + esc(unit)}</span> <span class="${tone(chg)}" style="font-size:17px;font-weight:700;margin-left:6px">${pct(chg)}</span></p>
      <p class="note">${quoteBasis(item)}${cur === 'USD' ? ' · 달러 표시' : ''}</p></div>
      <div style="display:flex;gap:8px;align-items:center">${isIdx ? star(code).replace('<button', `<button data-name="${esc(name)}" data-sub="지표"`) : star(code).replace('<button', `<button data-name="${esc(name)}" data-sub="${esc(uni ? uni.m : '')}"`)}${!isIdx ? '<button class="btn pri" type="button" id="addtr">+ 거래 기록</button>' : ''}</div></div>
    ${mineRow && !mineRow.closed ? `<div class="card" style="margin-bottom:14px"><div class="sec-hd" style="margin-bottom:6px"><h2>내 보유</h2><a href="#/me/trades">거래 이력 →</a></div><dl class="kpis"><div><dt>수량</dt><dd>${n(mineRow.qty, 4).replace(/\.?0+$/, '')}</dd></div><div><dt>평단 (원화)</dt><dd>${wonFull(mineRow.avgKrw)}</dd></div><div><dt>평가금액</dt><dd>${won(mineRow.evalKrw)}</dd></div><div><dt>평가손익</dt><dd class="${tone(mineRow.pnl)}">${mineRow.pnl === null ? '—' : (mineRow.pnl >= 0 ? '+' : '−') + won(Math.abs(mineRow.pnl))} <small>${pct(mineRow.pnlPct, 1)}</small></dd></div></dl></div>` : ''}
    <div class="card"><div class="chart-bar"><div class="seg" id="rg" role="group" aria-label="기간">${RANGES.map(([l, m]) => `<button type="button" data-m="${m}" class="${CS.range === m ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="chips desk-only" id="mas">${[20, 60, 120, 200].map((w) => `<button type="button" class="chip ${CS.ma.includes(w) ? 'on' : ''}" data-w="${w}">${w}일선</button>`).join('')}</div>
      <button type="button" class="mob-pick-btn mob-only" id="ma-mob-pick" aria-haspopup="dialog"><span class="mob-pick-val" id="ma-mob-val">이동평균선</span>${icon('down', 'mob-pick-ic')}</button></div>
      <div class="chart-box" id="cb"></div><div class="legend" id="lg" style="margin-top:6px"></div></div>
    <div class="grid g-main" style="margin-top:14px"><div class="grid" style="align-content:start">
      <div class="card"><div class="sec-hd"><h2>기간별 수익률</h2></div><div class="grid g4 keep" id="pr"></div></div>
      ${item ? `<div class="card"><div class="sec-hd"><h2>지금 위치와 흐름</h2></div><div class="read">${readout(item).map((r) => `<div><b>${esc(r.k)}</b><span class="${r.tone === 'flat' ? '' : r.tone}">${esc(r.t)}</span></div>`).join('') || '<p class="sub">계산할 시세가 부족합니다.</p>'}</div><p class="note" style="margin-top:8px">수집된 일봉으로 계산한 사실 요약이며 매수·매도 의견이 아닙니다.</p></div>` : ''}
      ${isIdx ? '<div class="card" id="corr"><div class="sec-hd"><h2>함께 움직이는 지표</h2></div><p class="sub">계산 중…</p></div>' : '<div id="fund"></div>'}
    </div><div class="grid" style="align-content:start">
      <div class="card"><div class="sec-hd"><h2>핵심 정보</h2></div><dl class="spec" style="grid-template-columns:1fr">${[
        item && item.hi52 != null ? ['52주 최고', (cur ? px(item.hi52, cur) : n(item.hi52, 2))] : null,
        item && item.lo52 != null ? ['52주 최저', (cur ? px(item.lo52, cur) : n(item.lo52, 2))] : null,
        uni && uni.cap != null ? ['시가총액', kr ? won(uni.cap * 1e8) : '$' + won(uni.cap * 1e6, 1).replace('원', '')] : null,
        uni && uni.tv != null ? ['거래대금', kr ? won(uni.tv * 1e6) : '$' + won(uni.tv * 1e3, 1)] : null,
        uni && uni.nav ? ['순자산가치(NAV)', px(uni.nav, cur)] : null, uni && uni.nav ? ['NAV 괴리', pct((uni.p / uni.nav - 1) * 100, 2)] : null,
        uni && uni.x ? ['업종', esc(String(uni.x).split('|').slice(-1)[0])] : null,
        peopleOrg && /^org-[0-9a-f]{12}$/.test(peopleOrg.id) ? ['렛츠피플', `<a class="link" href="https://pyw31337.github.io/people/org.html?id=${encodeURIComponent(peopleOrg.id)}" target="_blank" rel="noopener">${esc(peopleOrg.name || name)} 기업 정보 ↗</a>`] : null,
        h ? ['시세 기록', `${esc(h.rows[0].d)} ~ ${esc(h.rows[h.rows.length - 1].d)}`] : null,
      ].filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        ${ext.length ? `<p class="note" style="margin-top:10px">${ext.map(([l, u]) => `<a class="link" href="${u}" target="_blank" rel="noopener">${l} ↗</a>`).join(' · ')}</p>` : ''}</div>
      <div id="disc"></div></div></div></div>`;

  const cb = root.querySelector('#cb'); let ctl = null;
  const raw = mineAsset ? tradesOf(mineAsset) : []; const adj = mineAsset ? pf.trades(mineAsset) : []; const qt = (q) => n(q, 4).replace(/\.?0+$/, '');
  const markers = replay(adj).fills.map((f) => ({ d: f.d, side: f.side, label: `${qt(raw[f.i][2])}주 @ ${price(raw[f.i][3], cur)}${adj[f.i] !== raw[f.i] ? ` · 분할 반영 ${qt(adj[f.i][2])}주` : ''}` }));
  if (adj.some((t, i) => t !== raw[i])) { const dl = root.querySelector('.kpis'); if (dl && mineRow && !mineRow.closed) dl.insertAdjacentHTML('afterend', '<p class="note" style="margin-top:8px">액면분할·병합 전에 적은 거래는 지금 주식 수 기준으로 환산했습니다.</p>'); }
  function draw() {
    if (ctl) ctl.destroy();
    if (!h || h.rows.length < 2) {
      cb.innerHTML = `<div class="chart-empty">${esc(name)}의 일봉 기록은 아직 수집하지 않습니다.<br><span class="sub">국내·미국 시가총액 상위 종목과 ETF부터 일봉을 받고 있습니다.${ext.length ? ` 차트는 ${ext.map(([l, u]) => `<a class="link" href="${u}" target="_blank" rel="noopener">${l} ↗</a>`).join(' ')}에서 볼 수 있어요.` : ''}</span></div>`;
      root.querySelector('#lg').innerHTML = ''; return;
    }
    const all = h.rows; const rows = sliceRange(all, CS.range);
    const series = [{ name, rows, color: 'var(--ink)', area: true, w: 2 }];
    const colors = { 20: 'var(--c3)', 60: 'var(--c1)', 120: 'var(--c4)', 200: 'var(--c5)' };
    for (const w of CS.ma) {
      const m = sma(all, w); const start = all.indexOf(rows[0]);
      const mr = rows.map((r, i) => ({ d: r.d, v: m[start + i] })).filter((r) => r.v !== null);
      if (mr.length > 1) series.push({ name: `${w}일선`, rows: mr, color: colors[w], w: 1.3 });
    }
    root.querySelector('#lg').innerHTML = series.slice(1).map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('') + (markers.length ? '<span>● 매수(빨강)·매도(파랑) 표식 = 내 거래</span>' : '');
    ctl = line(cb, { series, markers: markers.filter((m) => m.d >= rows[0].d), height: window.innerWidth < 760 ? 240 : 320, fmt: (v) => (cur === 'KRW' ? n(v, v < 100 ? 2 : 0) : n(v, Math.abs(v) >= 100 ? 0 : 2)), label: `${name} 일봉 차트` });
  }
  draw();
  const pr = root.querySelector('#pr');
  pr.innerHTML = h ? periodReturns(h.rows).map(([l, v]) => `<div><p class="sub" style="font-size:12.5px">${l}</p><p class="${tone(v)}" style="font-weight:800;font-size:17px">${v === null ? '—' : pct(v, 1)}</p></div>`).join('') : '<p class="sub">일봉 기록이 없어 계산할 수 없습니다.</p>';
  root.querySelector('#rg').addEventListener('click', (e) => { const b = e.target.closest('button[data-m]'); if (!b) return; CS.range = +b.dataset.m; lsSet(CK, CS); root.querySelectorAll('#rg button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
  const maMobBtn = root.querySelector('#ma-mob-pick');
  const maMobVal = root.querySelector('#ma-mob-val');
  const syncMaUi = () => {
    const sorted = [...CS.ma].sort((a, b) => a - b);
    root.querySelectorAll('#mas button[data-w]').forEach((b) => b.classList.toggle('on', CS.ma.includes(+b.dataset.w)));
    if (maMobVal) {
      maMobVal.textContent = sorted.length ? `이동평균선 · ${sorted.join('·')}일` : '이동평균선 · 표시 안 함';
      maMobBtn.classList.toggle('active', sorted.length > 0);
    }
  };
  syncMaUi();
  const toggleMa = (w) => { CS.ma = CS.ma.includes(w) ? CS.ma.filter((x) => x !== w) : [...CS.ma, w]; lsSet(CK, CS); syncMaUi(); draw(); };
  root.querySelector('#mas').addEventListener('click', (e) => { const b = e.target.closest('button[data-w]'); if (!b) return; toggleMa(+b.dataset.w); });
  if (maMobBtn) maMobBtn.addEventListener('click', () => {
    openFilterSheet({
      title: '이동평균선',
      items: [20, 60, 120, 200].map((w) => ({ value: String(w), label: `${w}일 이동평균선`, active: CS.ma.includes(w) })),
      onSelect: (v) => toggleMa(+v),
    });
  });
  const add = root.querySelector('#addtr'); if (add) add.addEventListener('click', () => openTrade({ sym: code, name, asset: mineAsset || null, onSaved: () => render(root, params, app) }));

  // 연관 지표(지표 화면에서만): 최근 1년 일간 수익률 상관
  if (isIdx && h) {
    (async () => {
      const out = [];
      for (const [k, label] of REFS) { if (k === code) continue; const o = await hist(k); if (!o) continue; const c = correlation(h.rows, o.rows, 250); if (c) out.push({ label, r: c.r, k }); }
      const box = root.querySelector('#corr'); if (!box) return;
      out.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
      box.innerHTML = `<div class="sec-hd"><h2>함께 움직이는 지표</h2></div>${out.length ? `<div class="rows">${out.map((o) => `<a class="rowlink" href="#/i/${encodeURIComponent(o.k)}"><div class="grow"><span class="nm">${esc(o.label)}</span></div><div style="width:46%"><div class="prog" title="상관계수 ${o.r.toFixed(2)}"><i style="width:${Math.abs(o.r * 100).toFixed(0)}%;background:${o.r >= 0 ? 'var(--up)' : 'var(--down)'}"></i></div></div><div class="r"><b class="${tone(o.r)}">${o.r >= 0 ? '+' : '−'}${Math.abs(o.r).toFixed(2)}</b></div></a>`).join('')}</div><p class="note" style="margin-top:8px">최근 1년 일간 수익률의 상관계수. +1에 가까우면 같은 방향, −1에 가까우면 반대 방향으로 움직였다는 뜻이며 원인을 뜻하지는 않습니다.</p>` : '<p class="sub">비교할 만큼 겹치는 기간이 없습니다.</p>'}`;
    })();
  }
  // 국내 종목: 재무 요약 + 최근 공시
  if (kr && uni) {
    (async () => {
      const [fu, di] = await Promise.all([optional('data/intel/fundamentals.json').catch(() => null), optional('data/intel/disclosures.json').catch(() => null)]);
      const f = fu && (fu.items || []).find((x) => x.code === uni.k);
      const fb = root.querySelector('#fund');
      if (f && fb) fb.innerHTML = `<div class="card"><div class="sec-hd"><h2>재무 요약</h2><span class="note">${esc(String(f.annual || '').slice(0, 4))}년 연간 · ${esc(String(f.quarter || '').replace('_11014', '').replace('_', ' '))} 분기</span></div><dl class="kpis"><div><dt>PER</dt><dd>${f.per == null ? '—' : n(f.per, 1) + '배'}</dd></div><div><dt>PBR</dt><dd>${f.pbr == null ? '—' : n(f.pbr, 2) + '배'}</dd></div><div><dt>ROE</dt><dd>${f.roe == null ? '—' : pct(f.roe, 1, false)}</dd></div><div><dt>영업이익률</dt><dd>${f.op_margin == null ? '—' : pct(f.op_margin, 1, false)}</dd></div><div><dt>부채비율</dt><dd>${f.debt_ratio == null ? '—' : pct(f.debt_ratio, 0, false)}</dd></div><div><dt>영업이익 YoY(분기)</dt><dd class="${tone(f.op_yoy_q)}">${f.op_yoy_q == null ? '—' : pct(f.op_yoy_q, 0)}</dd></div></dl><p class="note" style="margin-top:8px">출처: 금융감독원 OpenDART 재무제표. 매출 ${won(f.revenue)} · 영업이익 ${won(f.op)} · 순이익 ${won(f.net)}</p></div>`;
      const rows = di ? (di.items || []).filter((x) => x.code === uni.k).slice(0, 6) : [];
      const dd = root.querySelector('#disc');
      if (rows.length && dd) dd.innerHTML = `<div class="card"><div class="sec-hd"><h2>최근 공시</h2></div><div class="rows">${rows.map((x) => `<a class="rowlink" href="${esc(x.url)}" target="_blank" rel="noopener"><div class="grow"><span class="nm" style="white-space:normal">${esc(x.report)}</span><span class="meta">${esc(x.tag || '')} · ${esc(x.filer || '')}</span></div><div class="r meta">${dDot(x.date)}</div></a>`).join('')}</div><p class="note" style="margin-top:6px">출처: 금융감독원 전자공시(DART)</p></div>`;
    })();
  }
  return () => { if (ctl) ctl.destroy(); };
}
