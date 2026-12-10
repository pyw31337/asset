// 내 동네 — 지도(구·동 경계, 인구·개발호재 레이어) + 구·동·단지 실거래.
// 주식과 같은 차트 엔진(40일선 기본)을 쓴다.
import {
  reSummary, rentSummary, reApt, reRecent, shiftMonths, median,
  geoBounds, population, devProjects, imageIndex, metroStations, aptInfo, aptBldg,
} from '../data.js';
import { sec, star, empty, setImgIndex, logo, aptThumb, naverRow, naverLandUrl } from '../ui.js';
import { chart } from '../chart.js';
import { mountMap, flowBars } from '../map.js';
import { ic } from '../icons.js';
import { spark } from '../lists.js';
import { n, pct, pctS, eok, dDot, esc, icon, cssv, tip } from '../fmt.js';
import { prefs, savePrefs, watch, toggleHood, toggleApt, sameHood, sameApt } from '../store.js';

const BANDS = [['84', '84㎡', 80, 95], ['59', '59㎡', 55, 65], ['all', '전체', 0, 999]];

// 행정동 → 법정동 (지도 경계는 행정동, 실거래는 법정동 기준)
const ADMIN_TO_LEGAL = {
  '개봉1동': '개봉동', '개봉2동': '개봉동', '개봉3동': '개봉동',
  '구로1동': '구로동', '구로2동': '구로동', '구로3동': '구로동', '구로4동': '구로동', '구로5동': '구로동',
  '고척1동': '고척동', '고척2동': '고척동', '오류1동': '오류동', '오류2동': '오류동',
  '수궁동': '궁동', '항동': '항동', '신도림동': '신도림동', '가리봉동': '가리봉동',
};
const legalOf = (umd) => ADMIN_TO_LEGAL[umd] || umd;

export async function render(root, route) {
  const [sum, rent, bounds, pop, dev, img, metro, info, bldg] = await Promise.all([
    reSummary(),
    rentSummary().catch(() => null),
    geoBounds().catch(() => null),
    population().catch(() => null),
    devProjects().catch(() => null),
    imageIndex().catch(() => null),
    metroStations().catch(() => null),
    aptInfo().catch(() => null),
    route.apt ? aptBldg().catch(() => null) : null,
  ]);
  setImgIndex(img);
  const regions = sum.regions.filter((r) => r.months && r.n3);
  let code = route.code || prefs.hood.code;
  let region = regions.find((r) => r.code === code) || regions.find((r) => r.code === '11530') || regions[0];
  code = region.code;

  const aptData = await reApt(code).catch(() => null);
  const recentData = await reRecent(code).catch(() => null);
  const rentR = rent?.regions.find((r) => r.code === code) || null;
  const trades = flatten(aptData, recentData);
  const dongs = [...new Set(trades.map((t) => t.umd).filter(Boolean))].sort();
  const ctx = { bounds, pop, dev, img, metro, info };
  const infoOf = (apt, umd) => info?.items?.[`${code}|${apt}|${umd}`] || null;
  // 단지 스펙(K-apt 상세)은 apt_info.json 의 spec 블록에 있다.
  const specOf = (apt, umd) => info?.spec?.items?.[`${code}|${apt}|${umd}`] || null;

  if (route.apt) return renderApt(root, route, { bldgOf: (apt, umd) => bldg?.items?.[`${code}|${apt}|${umd}`] || null, region, rent: rentR, aptData, trades, ctx, infoOf, specOf });
  if (route.umd) return renderScope(root, { region, rent: rentR, trades, scope: { type: 'dong', umd: route.umd }, regions, aptData, ctx, infoOf });

  root.innerHTML = regionShell(region, rentR, regions);
  const body = root.querySelector('#hood-body');
  body.innerHTML = regionBody(region, rentR, trades, dongs, ctx);
  mountRegion(body, region, trades, dongs, regions, ctx, infoOf);
}

// ---------- 지역 화면 ----------
function regionShell(region, rentR, regions) {
  const ratio = rentR?.ratio84;
  return `
  <section class="hero">
    <div class="kick"><span>내 동네 · 부동산</span>${tip(`국토교통부 아파트 매매 실거래가 · 기준 ${dDot(region.last_trade)}`, 'tip-r', '자료 기준일과 출처')}</div>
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
function regionBody(region, rentR, trades, dongs, ctx) {
  const dongRows = dongTable(trades, dongs);
  return `
  ${mapSection(region, ctx)}

  ${sec('01', '동네 시세변동', `${esc(region.name)} · 최근 실거래`,
    `<div class="chips" id="band-chips">${BANDS.map(([k, l], i) => `<button type="button" data-band="${k}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
     <div id="hood-chart"></div>
     <p class="note cnote">하루 거래가 적어 <b>최근 30일 거래의 중위가</b>를 이어 그리고(거래 없는 날은 직전 값), 막대는 그날 거래 건수입니다. <b>40일 이동평균선</b>이 기본이고, <b>지표 · 기간</b>에서 20·60·120·200일선, 볼린저밴드, RSI, 거래량(거래 건수)을 켤 수 있습니다.
       단지·동 단위는 거래가 드물어 하루 값이 크게 튀고, 이동평균선이 그 흔들림을 눌러 줍니다.</p>`)}

  ${sec('02', `${esc(region.name)}의 동`, `${dongRows.length}개 동 · 84㎡ 최근 6개월 중위`,
    dongRows.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th class="s"></th><th>동</th><th class="r">84㎡ 중위</th><th class="r hide-s">거래</th><th class="r hide-m">인구 12개월</th><th class="spkcell hide-m">6개월</th></tr></thead>
      <tbody>${dongRows.map((d) => `<tr>
        <td class="s">${star(watch.hoods.some((h) => sameHood(h, { code: region.code, umd: d.umd })), `data-star="hood" data-code="${region.code}" data-name="${esc(region.name)}" data-group="${esc(region.group_label)}" data-umd="${esc(d.umd)}"`, d.umd)}</td>
        <td><a href="#/hood/r/${region.code}/${encodeURIComponent(d.umd)}"><span class="nm">${esc(d.umd)}</span></a><div class="sub">${d.n}건</div></td>
        <td class="n r">${d.p84 ? eok(d.p84) : '—'}</td>
        <td class="dim r hide-s">${n(d.n)}</td>
        <td class="dim r hide-m">${popCell(ctx.pop, region.code, d.umd)}</td>
        <td class="spkcell hide-m">${spark(d.spark, { w: 84, h: 24 })}</td></tr>`).join('')}</tbody>
    </table></div>
    <div style="margin-top:10px">${tip('같은 구 안에서도 동마다 다릅니다. 표본이 5건 미만인 동은 중위값을 비웁니다. 인구는 행정동 기준(행안부 주민등록)으로, 실거래의 법정동과 이름이 다를 수 있습니다.', 'tip-d', '동별 비교 기준')}</div>`
      : empty('이 지역의 동별 실거래가 아직 없습니다.'))}

  ${sec('03', '단지로 보기', '♥로 좋아요 단지에 담습니다',
    `<div class="toolbar" style="margin-bottom:12px">
      <label class="search" style="width:240px"><svg class="ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
      <input id="apt-q" type="search" placeholder="단지 이름 찾기" aria-label="단지 찾기"></label></div>
    <div id="apt-list"></div>`)}

  ${sec('04', '♥ 내 좋아요', '동네와 단지',
    watchSummary(region))}`;
}

function dongTable(trades, dongs) {
  const cut = sixMonthsAgo(trades);
  return dongs.map((umd) => {
    const rows = trades.filter((t) => t.umd === umd && !t.cancel && t.area >= 80 && t.area <= 95 && t.date >= cut);
    const prices = rows.map((t) => t.price);
    const last = rows.length ? rows[rows.length - 1].date : null;
    const spark = dailySeries(trades, '84', 30, umd).slice(-18).map((x) => x.v);
    return { umd, n: rows.length, p84: prices.length >= 5 ? Math.round(median(prices)) : null, last, spark };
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

function popCell(pop, code, umd) {
  const admin = Object.keys(ADMIN_TO_LEGAL).find((a) => ADMIN_TO_LEGAL[a] === umd && pop?.dongs?.[code]?.dongs?.[a]);
  const d = pop?.dongs?.[code]?.dongs;
  if (!d) return '—';
  const entry = admin ? d[admin] : Object.values(d).find((x) => x.name === umd);
  if (!entry?.pop?.length || entry.pop.length < 2) return '—';
  const a = entry.pop[0], b = entry.pop[entry.pop.length - 1];
  const v = ((b / a - 1) * 100);
  return `<span class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${pct(v, 1)}</span>`;
}

// ---------- 지도 섹션 ----------
function mapSection(region, ctx) {
  const has = ctx.bounds && ctx.bounds.sgg.some((s) => s.legal === region.code);
  return `<section class="sec mapsec" id="mapsec">
    <div class="sh"><span class="no">00</span><h2>지도로 보는 ${esc(region.name)}</h2>
      <span class="meta">지도 OpenStreetMap · 경계 통계청 · 인구 행안부 · 호재 서울시 정비사업</span></div>
    ${has ? `
    <div class="mapbar">
      <div class="layers" role="group" aria-label="지도 레이어">
        <button type="button" data-layer="pop" aria-pressed="false">${ic.users()}인구 유입</button>
        <button type="button" data-layer="dev" aria-pressed="false">${ic.crane()}개발호재</button>
      </div>
      <div class="mapstat" id="mapstat"></div>
    </div>
    <div class="mapgrid">
      <div class="mapcol"><div id="hood-map"></div><div class="mapleg" id="mapleg"></div></div>
      <aside class="mapside" id="mapside"></aside>
    </div>`
    : `<div class="empty">이 지역의 경계 자료(서울·인천·경기)가 아직 없습니다. <b>서울</b> 안의 구를 고르면 지도가 나옵니다.</div>`}
  </section>`;
}

function mountMapSection(body, region, trades, ctx) {
  const box = body.querySelector('#hood-map');
  if (!box) return;
  const side = body.querySelector('#mapside');
  const stat = body.querySelector('#mapstat');
  const leg = body.querySelector('#mapleg');

  const aptsByDong = {};
  for (const t of trades) {
    if (t.cancel) continue;
    if (!aptsByDong[t.umd]) aptsByDong[t.umd] = new Map();
    const m = aptsByDong[t.umd];
    if (!m.has(t.apt)) {
      const info = ctx.info?.items?.[`${region.code}|${t.apt}|${t.umd}`] || null;
      m.set(t.apt, { apt: t.apt, umd: t.umd, code: region.code, n: 0, p: [],
        lat: info?.lat ?? null, lon: info?.lon ?? null, units: info?.units ?? null, year: info?.use_date ? +info.use_date.slice(0, 4) : (info?.build ?? null) });
    }
    const a = m.get(t.apt);
    a.n++;
    if (t.area >= 80 && t.area <= 95) a.p.push(t.price);
  }
  for (const k of Object.keys(aptsByDong)) {
    aptsByDong[k] = [...aptsByDong[k].values()]
      .map((a) => ({ ...a, p84: a.p.length >= 2 ? Math.round(median(a.p)) : null }))
      .sort((a, b) => (b.p84 ? 1 : 0) - (a.p84 ? 1 : 0) || b.n - a.n);
  }
  const aptPoints = Object.values(aptsByDong).flat().filter((a) => a.lat && a.lon);

  const state = {
    pop: !!prefs.map?.pop,
    dev: !!prefs.map?.dev,
    umd: (() => {
      if (prefs.hood.code !== region.code || !prefs.hood.umd) return ctx.bounds?.dong?.[region.code]?.[0]?.name || null;
      const admin = Object.keys(ADMIN_TO_LEGAL).find((a) => ADMIN_TO_LEGAL[a] === prefs.hood.umd && ctx.bounds?.dong?.[region.code]?.some((d) => d.name === a));
      const direct = ctx.bounds?.dong?.[region.code]?.some((d) => d.name === prefs.hood.umd) ? prefs.hood.umd : null;
      return direct || admin || ctx.bounds?.dong?.[region.code]?.[0]?.name || null;
    })(),
  };

  let mapApi = null;
  const paintLegend = () => {
    const items = [];
    items.push(`<span><i class="sw base"></i>동 배지 = 84㎡ 중위가</span>`);
    if (state.pop) items.push(`<span><i class="sw up"></i>인구 증가 <i class="sw down"></i>감소 (12개월)</span>`);
    if (state.dev) items.push(`<span><i class="dot dev"></i>정비구역 <i class="ring"></i>철도 반경</span>`);
    items.push(`<span><i class="pin"></i>단지 = 좌표 확보분(줌 15+) · 아래 알약 목록</span>`);
    items.push(`<span class="dim">지도·역명 © OpenStreetMap</span>`);
    leg.innerHTML = items.join('');
  };

  const paintSide = () => {
    const d = ctx.bounds?.dong?.[region.code];
    const p = ctx.pop;
    if (state.umd && d) {
      const dp = p?.dongs?.[region.code]?.dongs?.[state.umd] || null;
      const legal = legalOf(state.umd);
      const rows = trades.filter((t) => t.umd === legal && !t.cancel);
      const apts = aptsByDong[legal] || [];
      const devs = (ctx.dev?.projects || []).filter((x) => x.region === region.code && x.dong && legal.startsWith(x.dong.replace(/(동|가)$/, ''))).slice(0, 4);
      const m = dp?.pop?.length > 1 ? { delta: dp.pop[dp.pop.length - 1] - dp.pop[dp.pop.length - 2], pct: (dp.pop[dp.pop.length - 1] / dp.pop[dp.pop.length - 2] - 1) * 100 } : null;
      const r12 = dp?.pop?.length > 1 ? (dp.pop[dp.pop.length - 1] / dp.pop[0] - 1) * 100 : null;
      const p84 = rows.filter((t) => t.area >= 80 && t.area <= 95).map((t) => t.price);
      const dgeo = ctx.bounds?.dong?.[region.code]?.find((x) => x.name === state.umd);
      side.innerHTML = `
        <div class="ms-h"><div><span class="ms-k">선택한 동</span><b>${esc(state.umd)}</b></div>
          <a class="ms-go" href="#/hood/r/${region.code}/${encodeURIComponent(state.umd)}">동 화면 ${ic.arrowR()}</a></div>
        ${naverRow({ query: `${region.name} ${state.umd}`, lat: dgeo?.center?.[1] || null, lon: dgeo?.center?.[0] || null, small: true })}
        <div class="ms-kv">
          <div><span>인구</span><b>${dp?.pop ? n(dp.pop[dp.pop.length - 1]) : '—'}</b><i>${p?.months?.slice(-1)[0] || ''}</i></div>
          <div><span>전월</span><b class="${m && m.delta > 0 ? 'up' : m && m.delta < 0 ? 'down' : ''}">${m ? (m.delta > 0 ? '+' : '') + n(m.delta) : '—'}</b><i>${m ? pct(m.pct, 2) : ''}</i></div>
          <div><span>12개월</span><b class="${r12 > 0 ? 'up' : r12 < 0 ? 'down' : ''}">${r12 === null ? '—' : pct(r12, 1)}</b><i>세대 ${dp?.hh ? n(dp.hh[dp.hh.length - 1]) : '—'}</i></div>
          <div><span>84㎡ 중위</span><b>${p84.length >= 5 ? eok(Math.round(median(p84))) : '—'}</b><i>${p84.length}건</i></div>
        </div>
        ${dp?.pop?.length ? `<div class="ms-flow">${flowBars(p.months, dp.pop)}<span class="ms-cap">주민등록 인구 12개월</span></div>` : ''}
        <div class="ms-chart"><div class="ms-k">40일선 실거래</div><div id="ms-chartbox"></div></div>
        ${apts.length ? `<div class="ms-list"><div class="ms-k">단지 <span>${apts.length}곳</span></div>
          ${apts.slice(0, 4).map((a) => `<a href="#/hood/a/${region.code}/${encodeURIComponent(a.apt)}">${aptThumb(region.code, a.apt, 'xs')}
            <span class="nm">${esc(a.apt)}</span><span class="vv">${a.p84 ? eok(a.p84) : '—'}</span></a>`).join('')}</div>` : ''}
        ${devs.length ? `<div class="ms-dev"><div class="ms-k">개발호재 <span>${devs.length}</span></div>
          ${devs.map((x) => `<div class="row"><b>${esc(x.name)}</b><span>${esc(x.stage)}${x.units ? ` · ${n(x.units)}세대` : ''}</span></div>`).join('')}</div>` : ''}
        <p class="ms-fine">인구는 행정동 <b>${esc(state.umd)}</b>, 실거래는 법정동 <b>${esc(legal)}</b> 기준입니다.</p>`;

      const cbox = side.querySelector('#ms-chartbox');
      const series = dailySeries(rows, '84', 30);
      if (series.length >= 3) {
        chart(cbox, {
          key: 'map:dong', series, height: 170, compact: true,
          fmtV: (v) => eok(v, true), source: `${legal} 실거래 · 국토교통부`,
        });
      } else {
        cbox.innerHTML = '<div class="empty tiny">이 동의 84㎡ 실거래가 아직 없습니다.</div>';
      }
    } else {
      const rp = p?.regions?.[region.code];
      const r12 = rp?.pop?.length > 1 ? (rp.pop[rp.pop.length - 1] / rp.pop[0] - 1) * 100 : null;
      const devs = (ctx.dev?.projects || []).filter((x) => x.region === region.code);
      const t = trades.filter((x) => !x.cancel);
      side.innerHTML = `
        <div class="ms-h"><div><span class="ms-k">${esc(region.name)}</span><b>${n(t.length)}건 실거래</b></div></div>
        ${naverRow({ query: region.name, lat: region.center?.[1] || null, lon: region.center?.[0] || null, small: true })}
        ${rp?.pop?.length ? `<div class="ms-flow">${flowBars(p.months, rp.pop)}<span class="ms-cap">구 인구 12개월 · ${r12 === null ? '—' : pct(r12, 1)}</span></div>` : ''}
        <div class="ms-dev"><div class="ms-k">정비사업 <span>${devs.length}</span></div>
          ${devs.slice(0, 5).map((x) => `<div class="row"><b>${esc(x.name)}</b><span>${esc(x.stage)}</span></div>`).join('') || '<p class="note">자료 없음</p>'}</div>
        <p class="ms-fine">지도에서 동을 누르면 그 동의 인구·실거래가 여기에 나옵니다.</p>`;
    }
  };

  const paintStat = () => {
    const rp = ctx.pop?.regions?.[region.code];
    const r12 = rp?.pop?.length > 1 ? (rp.pop[rp.pop.length - 1] / rp.pop[0] - 1) * 100 : null;
    const devs = (ctx.dev?.projects || []).filter((x) => x.region === region.code);
    stat.innerHTML = `
      <span>${ic.users()}인구 <b>${rp?.pop ? n(rp.pop[rp.pop.length - 1]) : '—'}</b> <i class="${r12 > 0 ? 'up' : r12 < 0 ? 'down' : ''}">${r12 === null ? '' : pct(r12, 1)}</i></span>
      <span>${ic.crane()}정비구역 <b>${devs.length}</b>곳</span>`;
  };

  const mount = async () => {
    mapApi = await mountMap(box, {
      bounds: ctx.bounds, population: ctx.pop, dev: ctx.dev, metro: ctx.metro,
      regionCode: region.code, regionLabel: region.name, umd: state.umd,
      legalOf, initialView: 'region',
      layers: state, aptsByDong, aptPoints,
      onPick: (p) => {
        if (p.type === 'gu') { location.hash = `#/hood/r/${p.code}`; return; }
        if (p.type === 'apt') { location.hash = `#/hood/a/${region.code}/${encodeURIComponent(p.apt)}`; return; }
        if (p.type === 'dong') { state.umd = p.umd; paintSide(); paintLegend(); }
      },
    });
    paintSide(); paintLegend(); paintStat();
  };

  body.querySelectorAll('[data-layer]').forEach((b) => {
    const k = b.dataset.layer;
    b.setAttribute('aria-pressed', String(!!state[k]));
    b.classList.toggle('on', !!state[k]);
    b.addEventListener('click', () => {
      state[k] = !state[k];
      b.setAttribute('aria-pressed', String(state[k]));
      b.classList.toggle('on', state[k]);
      prefs.map = { pop: state.pop, dev: state.dev };
      savePrefs();
      if (mapApi?.setLayers) mapApi.setLayers(state); else mount();
      paintLegend(); paintStat();
    });
  });
  mount();
}

function mountRegion(body, region, trades, dongs, regions, ctx, infoOf) {
  mountMapSection(body, region, trades, ctx || {});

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
    if (!el) return;
    el.innerHTML = rows.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th class="s"></th><th>단지</th><th class="r">84㎡ 중위</th><th class="r hide-s">거래</th><th class="r hide-m">최근</th><th class="spkcell hide-m">6개월</th></tr></thead>
      <tbody>${rows.map((a) => `<tr>
        <td class="s">${star(watch.apts.some((x) => sameApt(x, { code: region.code, apt: a.apt, umd: a.umd })), `data-star="apt" data-code="${region.code}" data-region="${esc(region.name)}" data-apt="${esc(a.apt)}" data-umd="${esc(a.umd)}"`, a.apt)}</td>
        <td><div class="cellico">${aptThumb(region.code, a.apt, 'xs', infoOf ? infoOf(a.apt, a.umd) : null)}<div class="tx"><a href="#/hood/a/${region.code}/${encodeURIComponent(a.apt)}"><span class="nm">${esc(a.apt)}</span></a>
          <div class="sub">${esc(a.umd)} · ${a.n}건 전체</div></div></div></td>
        <td class="n r">${a.p84 ? eok(a.p84) : '—'}</td>
        <td class="dim r hide-s">${n(a.n)}</td>
        <td class="dim r hide-m">${dShort(a.last)}</td>
        <td class="spkcell hide-m">${spark(dailySeries(trades.filter((t) => t.apt === a.apt), '84', 30).slice(-18).map((x) => x.v), { w: 84, h: 24 })}</td></tr>`).join('')}</tbody></table></div>`
      : empty(`<b>${esc(q)}</b>와 맞는 단지가 없습니다.`);
  };
  paint();
  const q = body.querySelector('#apt-q');
  if (q) q.addEventListener('input', (e) => paint(e.target.value));

  // 지역 선택 패널
  const btn = document.querySelector('#region-btn');
  const pop = document.querySelector('#region-pop');
  if (!btn || !pop) return;
  pop.innerHTML = `<div style="padding:4px 0 8px"><label class="search" style="width:100%">
      <input id="region-q" placeholder="시·군·구 찾기" aria-label="지역 찾기"></label></div>
    <div id="region-list" style="max-height:300px;overflow:auto"></div>`;
  const paintRegions = (v = '') => {
    const norm = v.trim();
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
async function renderScope(root, { region, rent, trades, scope, ctx, infoOf }) {
  const rows = trades.filter((t) => t.umd === legalOf(scope.umd) && !t.cancel);
  const prices84 = rows.filter((t) => t.area >= 80 && t.area <= 95 && t.date >= sixMonthsAgo(trades)).map((t) => t.price);
  const med = prices84.length >= 5 ? Math.round(median(prices84)) : null;
  const watched = watch.hoods.some((h) => sameHood(h, { code: region.code, umd: scope.umd }));
  const dp = ctx?.pop?.dongs?.[region.code]?.dongs?.[scope.umd] || null;
  const r12 = dp?.pop?.length > 1 ? (dp.pop[dp.pop.length - 1] / dp.pop[0] - 1) * 100 : null;
  const dgeo = ctx?.bounds?.dong?.[region.code]?.find((x) => x.name === scope.umd);
  root.innerHTML = `
  <div class="crumb" style="margin-top:12px"><a href="#/hood">${esc(region.group_label)} ${esc(region.name)}</a><span class="csep">›</span><span>${esc(scope.umd)}</span></div>
  <section class="hero" style="padding-top:22px">
    <div class="kick"><span>내 동네 · 동</span><span class="now">실거래 ${rows.length ? dDot(rows[rows.length - 1].date) : '—'}</span></div>
    <div class="dtitle" style="margin-top:12px"><h1>${esc(scope.umd)}</h1>
      ${star(watched, `data-star="hood" data-code="${region.code}" data-name="${esc(region.name)}" data-group="${esc(region.group_label)}" data-umd="${esc(scope.umd)}"`, '이 동')}
    </div>
    ${naverRow({ query: `${region.name} ${scope.umd}`, lat: dgeo?.center?.[1] || null, lon: dgeo?.center?.[0] || null })}
    <div class="sig q4">
      <div><span class="k">84㎡ 중위</span><span class="v">${med ? eok(med) : '—'}</span><span class="d">최근 6개월 · ${prices84.length}건</span></div>
      <div><span class="k">인구</span><span class="v">${dp?.pop ? n(dp.pop[dp.pop.length - 1]) : '—'}</span><span class="d">행안부 주민등록 · 12개월 ${r12 === null ? '—' : pct(r12, 1)}</span></div>
      <div><span class="k">단지</span><span class="v">${n(new Set(rows.map((t) => t.apt)).size)}<small>곳</small></span><span class="d">${dShort(rows[0]?.date || '')} ~ ${dShort(rows[rows.length - 1]?.date || '')}</span></div>
      <div><span class="k">전세가율</span><span class="v">${rent?.ratio84 ? pct(rent.ratio84, 1, false) : '—'}</span><span class="d">구 단위 값</span></div>
    </div>
    ${dp?.pop?.length ? `<div class="ms-flow wide">${flowBars(ctx.pop.months, dp.pop, { height: 64 })}<span class="ms-cap">주민등록 인구 12개월 · 세대 ${dp.hh ? n(dp.hh[dp.hh.length - 1]) : '—'}</span></div>` : ''}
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
  ${sec('03', '이 동의 단지', '♥로 좋아요에 담기', aptListFor(rows, region, scope.umd, infoOf))}`;

  mountScope(root, trades, scope, region);
}

function aptListFor(rows, region, umd, infoOf) {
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
    <thead><tr><th class="s"></th><th>단지</th><th class="r">84㎡ 중위</th><th class="r hide-s">거래</th><th class="r hide-m">최근</th><th class="spkcell hide-m">6개월</th></tr></thead>
    <tbody>${list.map((a) => `<tr>
      <td class="s">${star(watch.apts.some((x) => sameApt(x, { code: region.code, apt: a.apt, umd })), `data-star="apt" data-code="${region.code}" data-region="${esc(region.name)}" data-apt="${esc(a.apt)}" data-umd="${esc(umd)}"`, a.apt)}</td>
      <td><div class="cellico">${aptThumb(region.code, a.apt, 'xs', infoOf ? infoOf(a.apt, umd) : null)}<div class="tx"><a href="#/hood/a/${region.code}/${encodeURIComponent(a.apt)}"><span class="nm">${esc(a.apt)}</span></a><div class="sub">${a.n}건${aptSpecLine(infoOf ? infoOf(a.apt, umd) : null)}</div></div></div></td>
      <td class="n r">${a.p84 ? eok(a.p84) : '—'}</td><td class="dim r">${n(a.n)}</td>
      <td class="dim r hide-m">${dShort(a.last)}</td>
      <td class="spkcell hide-m">${spark(dailySeries(rows.filter((t) => t.apt === a.apt), '84', 30).slice(-18).map((x) => x.v), { w: 84, h: 24 })}</td></tr>`).join('')}</tbody></table></div>`;
}

// 단지 기본정보(K-apt) — 세대수·사용승인일·동수·주소. 자료가 없으면 비워 두고 추정하지 않는다.
function aptFacts(info) {
  if (!info) return '';
  const road = info.road ? String(info.road).replace(/^서울특별시\s*/, '').replace(/^경기도\s*/, '') : null;
  const jibun = info.addr ? String(info.addr).replace(/^서울특별시\s*/, '').replace(/^경기도\s*/, '') : null;
  const parts = [];
  if (info.units) parts.push(`<span><b>${n(info.units)}</b>세대</span>`);
  if (info.dongs) parts.push(`<span><b>${n(info.dongs)}</b>개 동</span>`);
  if (info.use_date) parts.push(`<span><b>${info.use_date.slice(0, 4)}.${info.use_date.slice(5, 7)}.${info.use_date.slice(8, 10)}</b> 준공</span>`);
  else if (info.build) parts.push(`<span><b>${info.build}</b>년 준공</span>`);
  const addr = road || jibun;
  return `<div class="aptfacts">
    ${parts.length ? `<div class="row">${parts.join('')}</div>` : ''}
    ${addr ? `<div class="ad">${esc(addr)}${info.code ? ` <span class="dim">K-apt ${esc(info.code)}</span>` : ''}</div>` : ''}
    ${!info.units ? `<p class="note">K-apt 기본정보에 이 단지가 없어 세대수는 비웁니다.</p>` : ''}
  </div>`;
}

function aptSpecLine(info) {
  if (!info) return '';
  const bits = [];
  if (info.units) bits.push(`${n(info.units)}세대`);
  if (info.use_date) bits.push(`${info.use_date.slice(0, 4)}년 준공`);
  else if (info.build) bits.push(`${info.build}년 준공`);
  return bits.length ? ` · ${bits.join(' · ')}` : '';
}

// ---------- 단지 스펙 (K-apt 기본·상세 정보) ----------
const SIZE_BUCKETS = [['size_le60', '60㎡ 이하'], ['size_60_85', '60~85㎡'], ['size_85_135', '85~135㎡'], ['size_gt135', '135㎡ 초과']];

function specGrid(info) {
  const items = [];
  const add = (k, v, d = '') => { if (v) items.push(`<div><span class="k">${k}</span><b>${v}${d ? `<small>${d}</small>` : ''}</b></div>`); };
  // 회사명은 '중앙건설,벽산건설'처럼 쉼표로 이어져 온다 — 읽기 좋게 띄어 쓴다
  const corp = (s) => esc(String(s).split(',').map((x) => x.trim()).filter(Boolean).join(', '));
  if (info.builder && info.developer && info.builder !== info.developer) {
    add('시공사', corp(info.builder));
    add('시행사', corp(info.developer));
  } else if (info.builder || info.developer) {
    add('시공·시행', corp(info.builder || info.developer));
  }
  add('분양형태', esc(info.sale_type));
  add('난방방식', esc(info.heat_type));
  add('복도유형', esc(info.hall_type));
  add('관리방식', esc(info.mgr_type));
  if (info.park_total) {
    const per = info.park_per_unit || (info.units ? Math.round(info.park_total / info.units * 100) / 100 : null);
    add('주차', `${n(info.park_total)}대`, per ? `세대당 ${per}대` : '');
  }
  if (info.elev_cnt) add('승강기', `${n(info.elev_cnt)}대`);
  if (info.top_floor) add('최고층', `${n(info.top_floor)}층`);
  add('건물구조', esc(info.structure));
  if (info.mgr_company) add('관리업체', esc(info.mgr_company), info.mgr_cnt ? `인원 ${n(info.mgr_cnt)}명` : '');
  if (info.cctv_cnt) add('CCTV', `${n(info.cctv_cnt)}대`);
  if (info.ev_charger) add('전기차 충전기', `${n(info.ev_charger)}기`);
  return items.length ? `<div class="aspec">${items.join('')}</div>` : '';
}

function sizeBlock(info, rows) {
  const buckets = SIZE_BUCKETS.map(([k, label]) => ({ label, n: Number(info?.[k]) || 0 }));
  const total = buckets.reduce((s, b) => s + b.n, 0);
  if (!total) return '';
  const segs = buckets.map((b) => `<i style="width:${(b.n / total * 100).toFixed(2)}%" title="${b.label} ${n(b.n)}세대"></i>`).join('');
  const leg = buckets.filter((b) => b.n > 0).map((b) => `<span><i class="sw b${buckets.indexOf(b) + 1}"></i>${b.label} <b>${n(b.n)}</b></span>`).join('');
  // 최근 거래의 전용면적 분포 — 같은 구간으로 나눈 막대
  const t = [0, 0, 0, 0];
  for (const r of rows) {
    const a = r.area;
    if (!a) continue;
    if (a <= 60) t[0]++; else if (a <= 85) t[1]++; else if (a <= 135) t[2]++; else t[3]++;
  }
  const tn = t.reduce((a, b) => a + b, 0);
  const tsegs = tn ? t.map((c, i) => `<i style="width:${(c / tn * 100).toFixed(2)}%" title="${buckets[i].label} ${n(c)}건"></i>`).join('') : '';
  return `<div class="asize">
    <div class="hrow"><span class="k">전용면적 분포<small>K-apt · ${n(total)}세대</small></span></div>
    <div class="abars" role="img" aria-label="전용면적별 세대수 분포">${segs}</div>
    <div class="aleg">${leg}</div>
    ${tn ? `<div class="hrow" style="margin-top:14px"><span class="k">최근 거래의 면적<small>실거래 ${n(tn)}건</small></span></div>
      <div class="abars thin" role="img" aria-label="최근 실거래의 전용면적 분포">${tsegs}</div>
      <div class="aleg tiny">${t.map((c, i) => (c ? `<span>${buckets[i].label} <b>${n(c)}</b></span>` : '')).join('')}</div>` : ''}
    <p class="sub2">막대 길이는 세대수·거래건수의 비율입니다. K-apt 전용면적 구간(60·85·135㎡)을 그대로 씁니다.</p>
  </div>`;
}

function facilityRows(info) {
  const rows = [];
  const subway = [info.subway_line, info.subway_station && `${info.subway_station}역`].filter(Boolean).join(' ');
  if (subway) rows.push(['교통', `${subway}${info.subway_time ? ` · 도보 ${info.subway_time}` : ''}${info.bus_time ? ` · 버스 ${info.bus_time}` : ''}`]);
  if (info.education) rows.push(['학군', info.education]);
  if (info.welfare) rows.push(['부대시설', info.welfare]);
  if (info.convenience) rows.push(['주변', info.convenience]);
  return rows.length ? `<div class="afac">${rows.map(([k, v]) => `<div class="r"><span class="k">${k}</span><span>${esc(v)}</span></div>`).join('')}</div>` : '';
}

function aptInfoSection(spec, info, rows, { aptQuery, lat, lon }) {
  if (!spec) return '';
  const body = `${specGrid(spec)}${sizeBlock(spec, rows)}${facilityRows(spec)}
    <div style="margin-top:12px">${tip(`출처: 국토교통부 K-apt 공동주택 기본·상세 정보${spec.code ? ` (${spec.code})` : ''}. K-apt에 값이 없는 항목은 비워 두고 추정하지 않습니다. 사진·평면도·실거주 후기는 저작권이 있어 복제하지 않고 네이버 부동산에서 원문으로 엽니다.`, 'tip-d', '단지 정보 출처')}</div>
    <p class="nvone"><a href="${esc(naverLandUrl(aptQuery, lat, lon))}" target="_blank" rel="noopener">네이버 부동산에서 사진·평면도·실거주 후기 보기 ${icon.ext}</a></p>`;
  return sec('01', '단지 정보', `${n(info?.units || spec.units || 0)}세대${info?.dongs ? ` · ${n(info.dongs)}개 동` : ''} · K-apt`, body);
}

function mountScope(root, trades, scope, region) {
  let band = '84';
  const draw = () => {
    const box = root.querySelector('#hood-chart');
    const series = dailySeries(trades.filter((t) => t.umd === legalOf(scope.umd)), band, 30);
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
function renderApt(root, route, { bldgOf, region, rent, aptData, trades, infoOf, specOf }) {
  const name = route.apt;
  const rows = trades.filter((t) => t.apt === name && !t.cancel);
  if (!rows.length) {
    root.innerHTML = `<div class="crumb" style="margin-top:12px"><a href="#/hood">${esc(region.group_label)} ${esc(region.name)}</a></div>
      <div class="hero"><h1 class="big">${esc(name)}</h1>
      <p class="lede">이 단지의 실거래 자료가 아직 없습니다.</p></div>`;
    return;
  }
  const umd = rows[0].umd;
  const info0 = infoOf ? infoOf(name, umd) : null;
  const spec = specOf ? specOf(name, umd) : null;
  // 기본정보에 세대수가 비어도 상세정보(spec)에 있으면 채운다.
  const info = info0 ? { ...info0, units: info0.units ?? spec?.units ?? null } : null;
  const areas = [...new Set(rows.map((t) => Math.round(t.area)))].sort((a, b) => a - b);
  const p84 = rows.filter((t) => t.area >= 80 && t.area <= 95).map((t) => t.price);
  const last = rows[rows.length - 1];
  const watched = watch.apts.some((x) => sameApt(x, { code: region.code, apt: name, umd }));
  const bandDefault = p84.length >= 3 ? '84' : String(areas[0]);
  const recent = [...rows].reverse().slice(0, 8);
  const high = rows.reduce((a, b) => (b.price > a.price ? b : a), rows[0]);
  const navQuery = `${region.name} ${umd} ${info?.kapt || name}`.trim();
  const infoSec = aptInfoSection(spec, info, rows, { aptQuery: navQuery, lat: info?.lat || null, lon: info?.lon || null });
  const bl = bldgOf ? bldgOf(name, umd) : null;
  const bldgSec = bl ? `<p class="note" style="margin:10px 0 0">건축물대장 · ${[bl.far && `용적률 ${n(bl.far, 1)}%`, bl.bcr && `건폐율 ${n(bl.bcr, 1)}%`, bl.floor_up && `지상 ${bl.floor_up}층`, bl.floor_down && `지하 ${bl.floor_down}층`, bl.parking && `주차 ${n(bl.parking)}대`, bl.elevators && `승강기 ${n(bl.elevators)}대`].filter(Boolean).join(' · ')} <span class="dim">(국토교통부 건축HUB)</span></p>` : '';
  const no1 = infoSec ? '02' : '01';

  root.innerHTML = `
  <div class="crumb" style="margin-top:12px"><a href="#/hood">${esc(region.group_label)} ${esc(region.name)}</a><span class="csep">›</span><a href="#/hood/r/${region.code}/${encodeURIComponent(umd)}">${esc(umd)}</a><span class="csep">›</span><span>${esc(name)}</span></div>
  <section class="hero" style="padding-top:22px">
    <div class="kick"><span>내 동네 · 단지</span><span class="now">실거래 ${dDot(last.date)}</span></div>
    <div class="apthero">
      ${aptThumb(region.code, name, 'lead', info)}
      <div>
        <div class="dtitle" style="margin-top:0"><h1>${esc(name)}</h1>
          ${star(watched, `data-star="apt" data-code="${region.code}" data-region="${esc(region.name)}" data-apt="${esc(name)}" data-umd="${esc(umd)}"`, '이 단지')}
          <span class="tick">${esc(umd)} · ${n(rows.length)}건</span></div>
        ${aptFacts(info)}
        ${naverRow({ query: navQuery, lat: info?.lat || null, lon: info?.lon || null })}
        <div class="sig q4" style="margin-top:20px">
          <div><span class="k">최근 거래</span><span class="v">${eok(last.price)}</span><span class="d">${dDot(last.date)} · ${n(last.area, 1)}㎡ ${last.floor ? last.floor + '층' : ''}</span></div>
          <div><span class="k">84㎡ 중위</span><span class="v">${p84.length >= 2 ? eok(Math.round(median(p84))) : '—'}</span><span class="d">${p84.length}건</span></div>
          <div><span class="k">최고가</span><span class="v">${eok(high.price)}</span><span class="d">${dDot(high.date)} · ${n(high.area, 1)}㎡</span></div>
          <div><span class="k">면적</span><span class="v">${areas.slice(0, 2).map((a) => a + '㎡').join(' · ')}${areas.length > 2 ? ` 외 ${areas.length - 2}` : ''}</span><span class="d">전용면적 종류 ${areas.length}</span></div>
        </div>
      </div>
    </div>
  </section>
  ${infoSec}${bldgSec}
  ${sec(no1, `${esc(name)} 시세변동`, `실거래 · ${dShort(rows[0].date)} – ${dShort(last.date)}`,
    `<div class="chips" id="band-chips">${BANDS.map(([k, l]) => `<button type="button" data-band="${k}" class="${k === bandDefault ? 'on' : ''}">${l}</button>`).join('')}</div>
     <div id="hood-chart"></div>
     <p class="note cnote">같은 단지·같은 면적대의 실거래만 씁니다. 거래가 드물어 <b>최근 45일 거래의 중위가</b>를 이어 그리고, <b>40일 이동평균선</b>이 기본입니다. 지표 · 기간에서 보조지표를 켜고 기간을 바꿀 수 있습니다.</p>`)}
  ${sec(no1 === '02' ? '03' : '02', '최근 거래', `${recent.length}건`,
    `<div class="tw"><table class="tbl">
      <thead><tr><th>날짜</th><th class="r">전용</th><th class="r">층</th><th class="r">거래가</th><th class="r hide-m">평당</th></tr></thead>
      <tbody>${recent.map((t) => `<tr><td class="dim">${dDot(t.date)}</td><td class="dim r">${n(t.area, 1)}㎡</td>
        <td class="dim r">${t.floor || '—'}</td><td class="n r">${eok(t.price)}</td>
        <td class="dim r hide-m">${n(Math.round(t.price / (t.area / 3.305785)))}만</td></tr>`).join('')}</tbody></table></div>
     <div style="margin-top:10px">${tip('출처: 국토교통부 아파트 매매 실거래가. 해제 거래는 뺐습니다. 단지 사진이 없으면 이름으로 그린 단지 도식을 씁니다(자유 라이선스 사진만 수집).', 'tip-d', '실거래 출처')}</div>`)}
  ${sec(no1 === '02' ? '04' : '03', '같은 동의 다른 단지', esc(umd), aptListFor(trades.filter((t) => t.umd === umd && !t.cancel), region, umd, infoOf))}`;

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

function dailySeries(trades, band, win = 30, umd = null) {
  const rows = trades.filter((t) => !t.cancel && t.price && inBand(t.area, band) && (!umd || t.umd === umd));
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
  return `<p class="lead">${h || a || s ? `좋아요에 동네·단지 <b>${h + a}곳</b>, 종목 <b>${s}개</b>가 담겨 있습니다.` : '아직 담은 것이 없습니다. 표의 ♥를 누르면 이 브라우저에 저장됩니다.'}
    <br><a href="#/watch" style="border-bottom:1px solid var(--line-2)">좋아요 전체 보기 ${icon.arrow}</a></p>`;
}
