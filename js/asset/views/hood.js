// 내 동네 — 구·동·단지의 실거래. 주식과 같은 차트 엔진(40일선 기본)을 쓴다.
import { reSummary, rentSummary, reApt, reRecent, aptIndex, median, shiftMonths } from '../data.js';
import { sec, star, empty, srcLink } from '../ui.js';
import { chart } from '../chart.js';
import { n, pct, pctS, eok, dDot, esc, icon, wonShort } from '../fmt.js';
import { prefs, watch, toggleHood, toggleApt, sameHood, sameApt } from '../store.js';

const BANDS = [['84', '84㎡', 80, 95], ['59', '59㎡', 55, 65], ['all', '전체', 0, 999]];

export async function render(root, route) {
  const [sum, rent] = await Promise.all([reSummary(), rentSummary().catch(() => null)]);
  const regions = sum.regions.filter((r) => r.months && r.n3);
  let code = route.code || prefs.hood.code;
  let region = regions.find((r) => r.code === code) || regions.find((r) => r.code === '11530') || regions[0];
  code = region.code;

  const aptData = await reApt(code).catch(() => null);
  const recentData = await reRecent(code).catch(() => null);
  const rentR = rent?.regions.find((r) => r.code === code) || null;
  const trades = flatten(aptData, recentData);
  const dongs = [...new Set(trades.map((t) => t.umd).filter(Boolean))].sort();

  if (route.apt) return renderApt(root, route, { region, rent: rentR, aptData, trades });
  if (route.umd) return renderScope(root, { region, rent: rentR, trades, scope: { type: 'dong', umd: route.umd }, regions, aptData });

  root.innerHTML = regionShell(region, rentR, regions);
  const body = root.querySelector('#hood-body');
  body.innerHTML = regionBody(region, rentR, trades, dongs);
  mountRegion(body, region, trades, dongs, regions);
}

// ---------- 지역 화면 ----------
function regionShell(region, rentR, regions) {
  const ratio = rentR?.ratio84;
  return `
  <section class="hero">
    <div class="kick"><span>내 동네 · 부동산</span><span class="now">실거래 ${dDot(region.last_trade)} · 국토교통부</span></div>
    <div class="dtitle" style="margin-top:14px">
      <h1>${esc(region.group_label)} ${esc(region.name)}</h1>
      <button class="cfgbtn" type="button" id="region-btn" aria-expanded="false">지역 바꾸기 ${icon.chev}</button>
      <div class="cfgpop" id="region-pop" hidden></div>
    </div>
    <p class="lede">${esc(region.name)} 아파트 84㎡ 중위 <b>${eok(region.p84_3)}</b>, 전세 <b>${rentR ? eok(rentR.jeonse84) : '—'}</b>.
      전세가율 ${ratio === null || ratio === undefined ? '—' : pct(ratio, 1, false)} (전세 ÷ 매매, 구 단위).
      최근 3개월 거래 ${n(region.n3)}건, 평당가 1년 ${pctS(region.ppy3_yoy, 1)}.</p>
    <div class="sig q4">
      <div><span class="k">84㎡ 중위</span><span class="v">${eok(region.p84_3)}</span><span class="d">최근 3개월 · ${n(region.n3)}건</span></div>
      <div><span class="k">59㎡ 중위</span><span class="v">${eok(region.p59_3)}</span><span class="d">평당 ${n(region.ppy3)}만</span></div>
      <div><span class="k">전세 84㎡</span><span class="v">${rentR ? eok(rentR.jeonse84) : '—'}</span><span class="d">${rentR ? "최근 6개월 전월세" : "자료 없음"}</span></div>
      <div><span class="k">전세가율</span><span class="v">${ratio === null || ratio === undefined ? '—' : pct(ratio, 1, false)}</span><span class="d">전세 ÷ 매매 · 구 단위</span></div>
    </div>
  </section>
  <div id="hood-body"></div>`;
}

function regionBody(region, rentR, trades, dongs) {
  const dongRows = dongTable(trades, dongs);
  return `
  ${sec('01', '동네 시세변동', `${esc(region.name)} · 최근 실거래`,
    `<div class="chips" id="band-chips">${BANDS.map(([k, l], i) => `<button type="button" data-band="${k}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
     <div id="hood-chart"></div>
     <p class="note cnote">하루 거래가 적어 <b>최근 30일 거래의 중위가</b>를 이어 그리고(거래 없는 날은 직전 값), 막대는 그날 거래 건수입니다. <b>40일 이동평균선</b>이 기본이고, <b>지표 · 기간</b>에서 20·60·120·200일선, 볼린저밴드, RSI, 거래량(거래 건수)을 켤 수 있습니다.
       단지·동 단위는 거래가 드물어 하루 값이 크게 튀고, 이동평균선이 그 흔들림을 눌러 줍니다.</p>`)}

  ${sec('02', `${esc(region.name)}의 동`, `${dongRows.length}개 동 · 84㎡ 최근 6개월 중위`,
    dongRows.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th class="s"></th><th>동</th><th class="r">84㎡ 중위</th><th class="r">거래</th><th class="r hide-m">최근</th></tr></thead>
      <tbody>${dongRows.map((d) => `<tr>
        <td class="s">${star(watch.hoods.some((h) => sameHood(h, { code: region.code, umd: d.umd })), `data-star="hood" data-code="${region.code}" data-name="${esc(region.name)}" data-group="${esc(region.group_label)}" data-umd="${esc(d.umd)}"`, d.umd)}</td>
        <td><a href="#/hood/r/${region.code}/${encodeURIComponent(d.umd)}"><span class="nm">${esc(d.umd)}</span></a><div class="sub">${d.n}건</div></td>
        <td class="n r">${d.p84 ? eok(d.p84) : '—'}</td>
        <td class="dim r">${n(d.n)}</td>
        <td class="dim r hide-m">${dShort(d.last)}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="note" style="margin-top:12px">같은 구 안에서도 동마다 다릅니다. 표본이 5건 미만인 동은 중위값을 비웁니다.</p>`
      : empty('이 지역의 동별 실거래가 아직 없습니다.'))}

  ${sec('03', '단지로 보기', '별표로 관심 단지에 담습니다',
    `<div class="toolbar" style="margin-bottom:12px">
      <label class="search" style="width:240px"><svg class="ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
      <input id="apt-q" type="search" placeholder="단지 이름 찾기" aria-label="단지 찾기"></label></div>
    <div id="apt-list"></div>`)}

  ${sec('04', '내 관심', '동네와 단지',
    watchSummary(region))}`;
}

function dongTable(trades, dongs) {
  const cut = sixMonthsAgo(trades);
  return dongs.map((umd) => {
    const rows = trades.filter((t) => t.umd === umd && !t.cancel && t.area >= 80 && t.area <= 95 && t.date >= cut);
    const prices = rows.map((t) => t.price);
    const last = rows.length ? rows[rows.length - 1].date : null;
    return { umd, n: rows.length, p84: prices.length >= 5 ? Math.round(median(prices)) : null, last };
  }).sort((a, b) => (b.p84 || 0) - (a.p84 || 0));
}

function aptTable(trades, region) {
  const cut = sixMonthsAgo(trades);
  const map = new Map();
  for (const t of trades) {
    if (t.cancel) continue;
    const k = t.apt + '|' + t.umd;
    if (!map.has(k)) map.set(k, { apt: t.apt, umd: t.umd, n: 0, last: t.date, p84: [] });
    const m = map.get(k);
    m.n++;
    if (t.date > m.last) m.last = t.date;
    if (t.date >= cut && t.area >= 80 && t.area <= 95) m.p84.push(t.price);
  }
  return [...map.values()].map((m) => ({ ...m, p84: m.p84.length >= 2 ? Math.round(median(m.p84)) : null }))
    .sort((a, b) => (b.p84 ? 1 : 0) - (a.p84 ? 1 : 0) || b.n - a.n);
}

function mountRegion(body, region, trades, dongs, regions) {
  let band = '84';
  const drawChart = () => {
    const box = body.querySelector('#hood-chart');
    if (!box) return;
    const series = dailySeries(trades, band, 30);
    if (series.length < 3) { box.innerHTML = '<div class="empty">이 범위의 실거래가 아직 없습니다.</div>'; return; }
    chart(box, {
      key: 'hood:region',
      series,
      height: 320,
      fmtV: (v) => eok(v, true),
      source: `${region.group_label} ${region.name} 아파트 매매 실거래 · 국토교통부`,
    });
  };
  body.querySelector('#band-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-band]');
    if (!b) return;
    band = b.dataset.band;
    body.querySelectorAll('#band-chips button').forEach((x) => x.classList.toggle('on', x === b));
    drawChart();
  });
  drawChart();

  // 단지 목록
  const all = aptTable(trades, region);
  const paint = (q = '') => {
    const norm = q.trim().toLowerCase();
    const rows = all.filter((a) => !norm || a.apt.toLowerCase().includes(norm) || a.umd.includes(norm)).slice(0, 24);
    const el = body.querySelector('#apt-list');
    el.innerHTML = rows.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th class="s"></th><th>단지</th><th class="r">84㎡ 중위</th><th class="r">거래</th><th class="r hide-m">최근</th></tr></thead>
      <tbody>${rows.map((a) => `<tr>
        <td class="s">${star(watch.apts.some((x) => sameApt(x, { code: region.code, apt: a.apt, umd: a.umd })), `data-star="apt" data-code="${region.code}" data-region="${esc(region.name)}" data-apt="${esc(a.apt)}" data-umd="${esc(a.umd)}"`, a.apt)}</td>
        <td><a href="#/hood/a/${region.code}/${encodeURIComponent(a.apt)}"><span class="nm">${esc(a.apt)}</span></a><div class="sub">${esc(a.umd)} · ${a.n}건 전체</div></td>
        <td class="n r">${a.p84 ? eok(a.p84) : '—'}</td>
        <td class="dim r">${n(a.n)}</td>
        <td class="dim r hide-m">${dShort(a.last)}</td></tr>`).join('')}</tbody></table></div>`
      : empty(`<b>${esc(q)}</b>와 맞는 단지가 없습니다.`);
  };
  paint();
  body.querySelector('#apt-q').addEventListener('input', (e) => paint(e.target.value));

  // 지역 선택 패널
  const btn = document.querySelector('#region-btn');
  const pop = document.querySelector('#region-pop');
  pop.innerHTML = `<div style="padding:4px 0 8px"><label class="search" style="width:100%">
      <input id="region-q" placeholder="시·군·구 찾기" aria-label="지역 찾기"></label></div>
    <div id="region-list" style="max-height:300px;overflow:auto"></div>`;
  const paintRegions = (q = '') => {
    const norm = q.trim();
    const list = regions.filter((r) => !norm || r.name.includes(norm) || r.group_label.includes(norm));
    pop.querySelector('#region-list').innerHTML = list.slice(0, 80).map((r) => `<button class="opt ${r.code === region.code ? 'on' : ''}" type="button" data-code="${r.code}">
      <span>${esc(r.name)}</span><small>${esc(r.group_label)}</small></button>`).join('') || '<div class="empty" style="padding:12px">없습니다</div>';
  };
  paintRegions();
  btn.addEventListener('click', () => {
    pop.hidden = !pop.hidden;
    btn.setAttribute('aria-expanded', String(!pop.hidden));
    if (!pop.hidden) pop.querySelector('#region-q').focus();
  });
  pop.querySelector('#region-q').addEventListener('input', (e) => paintRegions(e.target.value));
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-code]');
    if (!b) return;
    location.hash = `#/hood/r/${b.dataset.code}`;
  });
  document.addEventListener('pointerdown', function close(ev) {
    if (pop.hidden) return;
    if (!pop.contains(ev.target) && !btn.contains(ev.target)) {
      pop.hidden = true; btn.setAttribute('aria-expanded', 'false');
    }
  });
}

// ---------- 동·단지 화면 ----------
async function renderScope(root, { region, rent, trades, scope }) {
  const rows = trades.filter((t) => t.umd === scope.umd && !t.cancel);
  const prices84 = rows.filter((t) => t.area >= 80 && t.area <= 95 && t.date >= sixMonthsAgo(trades)).map((t) => t.price);
  const med = prices84.length >= 5 ? Math.round(median(prices84)) : null;
  const watched = watch.hoods.some((h) => sameHood(h, { code: region.code, umd: scope.umd }));
  root.innerHTML = `
  <div class="crumb" style="margin-top:12px"><a href="#/hood">${esc(region.group_label)} ${esc(region.name)}</a><span class="csep">›</span><span>${esc(scope.umd)}</span></div>
  <section class="hero" style="padding-top:22px">
    <div class="kick"><span>내 동네 · 동</span><span class="now">실거래 ${rows.length ? dDot(rows[rows.length - 1].date) : '—'}</span></div>
    <div class="dtitle" style="margin-top:12px"><h1>${esc(scope.umd)}</h1>
      ${star(watched, `data-star="hood" data-code="${region.code}" data-name="${esc(region.name)}" data-group="${esc(region.group_label)}" data-umd="${esc(scope.umd)}"`, '이 동')}
    </div>
    <div class="sig q4">
      <div><span class="k">84㎡ 중위</span><span class="v">${med ? eok(med) : '—'}</span><span class="d">최근 6개월 · ${prices84.length}건</span></div>
      <div><span class="k">전체 거래</span><span class="v">${n(rows.length)}<small>건</small></span><span class="d">자료 전체 기간</span></div>
      <div><span class="k">단지</span><span class="v">${n(new Set(rows.map((t) => t.apt)).size)}<small>곳</small></span><span class="d">${dShort(rows[0]?.date || '')} ~ ${dShort(rows[rows.length - 1]?.date || '')}</span></div>
      <div><span class="k">전세가율</span><span class="v">${rent?.ratio84 ? pct(rent.ratio84, 1, false) : '—'}</span><span class="d">구 단위 값</span></div>
    </div>
  </section>
  ${sec('01', `${esc(scope.umd)} 시세변동`, '실거래 84㎡',
    `<div class="chips" id="band-chips">${BANDS.map(([k, l], i) => `<button type="button" data-band="${k}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
     <div id="hood-chart"></div>
     <p class="note cnote">최근 30일 거래의 중위가를 이어 그리고, 막대는 그날 거래 건수입니다. 40일선이 기본이고 지표 · 기간에서 다른 평균선과 보조지표를 켤 수 있습니다.</p>`)}
  ${sec('02', '최근 거래', `최근 ${Math.min(15, rows.length)}건`,
    rows.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th>날짜</th><th>단지</th><th class="r">전용</th><th class="r">층</th><th class="r">거래가</th></tr></thead>
      <tbody>${[...rows].reverse().slice(0, 15).map((t) => `<tr>
        <td class="dim">${dDot(t.date)}</td>
        <td><a href="#/hood/a/${region.code}/${encodeURIComponent(t.apt)}"><span class="nm">${esc(t.apt)}</span></a></td>
        <td class="dim r">${n(t.area, 1)}㎡</td><td class="dim r">${t.floor || '—'}</td>
        <td class="n r">${eok(t.price)}</td></tr>`).join('')}</tbody></table></div>`
      : empty('이 동의 실거래가 아직 없습니다.'))}
  ${sec('03', '이 동의 단지', '별표로 관심에 담기', aptListFor(rows, region, scope.umd))}`;

  mountScope(root, trades, scope, region);
}

function aptListFor(rows, region, umd) {
  const map = new Map();
  for (const t of rows) {
    if (!map.has(t.apt)) map.set(t.apt, { apt: t.apt, n: 0, last: t.date, p: [] });
    const m = map.get(t.apt); m.n++; if (t.date > m.last) m.last = t.date;
    if (t.area >= 80 && t.area <= 95) m.p.push(t.price);
  }
  const list = [...map.values()].map((m) => ({ ...m, p84: m.p.length >= 2 ? Math.round(median(m.p)) : null }))
    .sort((a, b) => b.n - a.n).slice(0, 30);
  if (!list.length) return empty('단지 자료가 없습니다.');
  return `<div class="tw"><table class="tbl">
    <thead><tr><th class="s"></th><th>단지</th><th class="r">84㎡ 중위</th><th class="r">거래</th><th class="r hide-m">최근</th></tr></thead>
    <tbody>${list.map((a) => `<tr>
      <td class="s">${star(watch.apts.some((x) => sameApt(x, { code: region.code, apt: a.apt, umd })), `data-star="apt" data-code="${region.code}" data-region="${esc(region.name)}" data-apt="${esc(a.apt)}" data-umd="${esc(umd)}"`, a.apt)}</td>
      <td><a href="#/hood/a/${region.code}/${encodeURIComponent(a.apt)}"><span class="nm">${esc(a.apt)}</span></a><div class="sub">${a.n}건</div></td>
      <td class="n r">${a.p84 ? eok(a.p84) : '—'}</td><td class="dim r">${n(a.n)}</td>
      <td class="dim r hide-m">${dShort(a.last)}</td></tr>`).join('')}</tbody></table></div>`;
}

function mountScope(root, trades, scope, region) {
  let band = '84';
  const draw = () => {
    const box = root.querySelector('#hood-chart');
    const series = dailySeries(trades.filter((t) => t.umd === scope.umd), band, 30);
    if (series.length < 3) { box.innerHTML = '<div class="empty">이 범위의 실거래가 아직 없습니다.</div>'; return; }
    chart(box, { key: 'hood:dong', series, height: 320, fmtV: (v) => eok(v, true), source: `${scope.umd} 아파트 매매 실거래 · 국토교통부` });
  };
  root.querySelector('#band-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-band]');
    if (!b) return;
    band = b.dataset.band;
    root.querySelectorAll('#band-chips button').forEach((x) => x.classList.toggle('on', x === b));
    draw();
  });
  draw();
}

// ---------- 단지 화면 ----------
function renderApt(root, route, { region, rent, aptData, trades }) {
  const name = route.apt;
  const rows = trades.filter((t) => t.apt === name && !t.cancel);
  if (!rows.length) {
    root.innerHTML = `<div class="crumb" style="margin-top:12px"><a href="#/hood">${esc(region.group_label)} ${esc(region.name)}</a></div>
      <div class="hero"><h1 class="big">${esc(name)}</h1>
      <p class="lede">이 단지의 실거래 자료가 아직 없습니다.</p></div>`;
    return;
  }
  const umd = rows[0].umd;
  const areas = [...new Set(rows.map((t) => Math.round(t.area)))].sort((a, b) => a - b);
  const p84 = rows.filter((t) => t.area >= 80 && t.area <= 95).map((t) => t.price);
  const last = rows[rows.length - 1];
  const watched = watch.apts.some((x) => sameApt(x, { code: region.code, apt: name, umd }));
  const bandDefault = p84.length >= 3 ? '84' : String(areas[0]);
  const recent = [...rows].reverse().slice(0, 8);
  const high = rows.reduce((a, b) => (b.price > a.price ? b : a), rows[0]);

  root.innerHTML = `
  <div class="crumb" style="margin-top:12px"><a href="#/hood">${esc(region.group_label)} ${esc(region.name)}</a><span class="csep">›</span><a href="#/hood/r/${region.code}/${encodeURIComponent(umd)}">${esc(umd)}</a><span class="csep">›</span><span>${esc(name)}</span></div>
  <section class="hero" style="padding-top:22px">
    <div class="kick"><span>내 동네 · 단지</span><span class="now">실거래 ${dDot(last.date)}</span></div>
    <div class="dtitle" style="margin-top:12px"><h1>${esc(name)}</h1>
      ${star(watched, `data-star="apt" data-code="${region.code}" data-region="${esc(region.name)}" data-apt="${esc(name)}" data-umd="${esc(umd)}"`, '이 단지')}
      <span class="tick">${esc(umd)} · ${n(rows.length)}건</span></div>
    <div class="sig q4">
      <div><span class="k">최근 거래</span><span class="v">${eok(last.price)}</span><span class="d">${dDot(last.date)} · ${n(last.area, 1)}㎡ ${last.floor ? last.floor + '층' : ''}</span></div>
      <div><span class="k">84㎡ 중위</span><span class="v">${p84.length >= 2 ? eok(Math.round(median(p84))) : '—'}</span><span class="d">${p84.length}건</span></div>
      <div><span class="k">최고가</span><span class="v">${eok(high.price)}</span><span class="d">${dDot(high.date)} · ${n(high.area, 1)}㎡</span></div>
      <div><span class="k">면적</span><span class="v">${areas.slice(0, 2).map((a) => a + '㎡').join(' · ')}${areas.length > 2 ? ` 외 ${areas.length - 2}` : ''}</span><span class="d">전용면적 종류 ${areas.length}</span></div>
    </div>
  </section>
  ${sec('01', `${esc(name)} 시세변동`, `실거래 · ${dShort(rows[0].date)} – ${dShort(last.date)}`,
    `<div class="chips" id="band-chips">${BANDS.map(([k, l]) => `<button type="button" data-band="${k}" class="${k === bandDefault ? 'on' : ''}">${l}</button>`).join('')}</div>
     <div id="hood-chart"></div>
     <p class="note cnote">같은 단지·같은 면적대의 실거래만 씁니다. 거래가 드물어 <b>최근 45일 거래의 중위가</b>를 이어 그리고, <b>40일 이동평균선</b>이 기본입니다. 지표 · 기간에서 보조지표를 켜고 기간을 바꿀 수 있습니다.</p>`)}
  ${sec('02', '최근 거래', `${recent.length}건`,
    `<div class="tw"><table class="tbl">
      <thead><tr><th>날짜</th><th class="r">전용</th><th class="r">층</th><th class="r">거래가</th><th class="r hide-m">평당</th></tr></thead>
      <tbody>${recent.map((t) => `<tr><td class="dim">${dDot(t.date)}</td><td class="dim r">${n(t.area, 1)}㎡</td>
        <td class="dim r">${t.floor || '—'}</td><td class="n r">${eok(t.price)}</td>
        <td class="dim r hide-m">${n(Math.round(t.price / (t.area / 3.305785)))}만</td></tr>`).join('')}</tbody></table></div>
     <p class="note" style="margin-top:10px">출처: 국토교통부 아파트 매매 실거래가. 해제 거래는 뺐습니다.</p>`)}
  ${sec('03', '같은 동의 다른 단지', esc(umd), aptListFor(trades.filter((t) => t.umd === umd && !t.cancel), region, umd))}`;

  let band = bandDefault;
  const draw = () => {
    const box = root.querySelector('#hood-chart');
    const series = dailySeries(trades.filter((t) => t.apt === name), band, 45);
    if (series.length < 3) { box.innerHTML = '<div class="empty">이 범위의 실거래가 아직 없습니다.</div>'; return; }
    chart(box, { key: 'hood:apt', series, height: 320, fmtV: (v) => eok(v, true), source: `${name} 실거래 · 국토교통부` });
  };
  root.querySelector('#band-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-band]');
    if (!b) return;
    band = b.dataset.band;
    root.querySelectorAll('#band-chips button').forEach((x) => x.classList.toggle('on', x === b));
    draw();
  });
  draw();
}

// ---------- 도우미 ----------
function flatten(aptData, recent) {
  const out = [];
  if (aptData && typeof aptData === 'object') {
    for (const [apt, rows] of Object.entries(aptData)) {
      for (const r of rows) {
        const [date, area, floor, price, cancel, , umd] = r;
        if (!date || !price) continue;
        out.push({ date, apt, umd, area: +area, floor: +floor || null, price: +price, cancel: +cancel || 0 });
      }
    }
  } else if (Array.isArray(recent)) {
    for (const r of recent) {
      const [date, apt, umd, area, floor, price, , cancel] = r;
      if (!date || !price) continue;
      out.push({ date, apt, umd, area: +area, floor: +floor || null, price: +price, cancel: +cancel || 0 });
    }
  }
  out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return out;
}

function inBand(area, band) {
  if (band === '84') return area >= 80 && area <= 95;
  if (band === '59') return area >= 55 && area <= 65;
  return true;
}

// 실거래는 하루 몇 건뿐이라 하루 중위가는 크게 튄다 → 최근 W일 거래의 중위가를 매일 이어 그린다.
// 거래가 없는 날은 직전 값을 유지하고, 거래 건수는 그날 실제 건수(막대)로 남긴다.
function dailySeries(trades, band, win = 30) {
  const rows = trades.filter((t) => !t.cancel && t.price && inBand(t.area, band));
  if (!rows.length) return [];
  rows.sort((a, b) => (a.date < b.date ? -1 : 1));
  const byDate = new Map();
  for (const t of rows) {
    if (!byDate.has(t.date)) byDate.set(t.date, 0);
    byDate.set(t.date, byDate.get(t.date) + 1);
  }
  const first = new Date(rows[0].date + 'T00:00:00Z');
  const last = new Date(rows[rows.length - 1].date + 'T00:00:00Z');
  const out = [];
  let lo = 0, hi = 0;
  let cur = null;
  const dayMs = 86400000;
  for (let d = new Date(first); d <= last; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    while (hi < rows.length && rows[hi].date <= key) hi++;
    const edge = new Date(d.getTime() - (win - 1) * dayMs).toISOString().slice(0, 10);
    while (lo < hi && rows[lo].date < edge) lo++;
    if (hi > lo) cur = Math.round(median(rows.slice(lo, hi).map((t) => t.price)));
    if (cur !== null) out.push({ d: key, v: cur, n: byDate.get(key) || 0 });
  }
  return out;
}

function sixMonthsAgo(trades) {
  if (!trades.length) return '0000-00-00';
  return shiftMonths(trades[trades.length - 1].date, -6);
}

function dShort(d) { return d ? d.slice(2).replace(/-/g, '.') : '—'; }

function watchSummary(region) {
  const h = watch.hoods.length, a = watch.apts.length, s = watch.symbols.length;
  return `<p class="lead">${h || a || s ? `관심에 동네·단지 <b>${h + a}곳</b>, 종목 <b>${s}개</b>가 담겨 있습니다.` : '아직 담은 것이 없습니다. 표의 별표를 누르면 이 브라우저에 저장됩니다.'}
    <br><a href="#/watch" style="border-bottom:1px solid #C9C9C2">내 관심 전체 보기 ${icon.arrow}</a></p>`;
}
