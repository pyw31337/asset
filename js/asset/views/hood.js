// 내 동네 — 부동산 탐색(지도·단지 카드·호가) + 단지별 실거래·매물 호가 추적.
// 실거래는 국토교통부(공개), 호가는 직방에서 매일 모은 원장(data/realestate/ls)을 쓴다.
import {
  reSummary, rentSummary, reApt, reRecent, reRentApt, shiftMonths, median,
  geoBounds, population, devProjects, imageIndex, metroStations, aptInfo, aptBldg,
} from '../data.js';
import { sec, star, empty, setImgIndex, logo, aptThumb, naverRow, naverLandUrl } from '../ui.js?v=20261220a';
import { chart } from '../chart.js?v=20261219b';
import { mountMap, flowBars, METRICS } from '../map.js';
import { ic } from '../icons.js';
import { spark } from '../lists.js';
import { n, pct, pctS, eok, dDot, esc, icon, cssv, tip } from '../fmt.js?v=20261219b';
import { prefs, savePrefs, watch, toggleHood, toggleApt, sameHood, sameApt } from '../store.js';
import * as RT from '../realty.js?v=20261216b';
import * as CMP from './aptcmp.js?v=20261216b';

const BANDS = [['84', '84㎡', 80, 95], ['59', '59㎡', 55, 65], ['all', '전체', 0, 999]];
const PRICE = [['all', '가격 전체'], ['low', '3억 이하'], ['mid', '3~6억'], ['hi', '6~9억'], ['top', '9억 이상']];

// 행정동 → 법정동 (지도 경계는 행정동, 실거래는 법정동 기준)
const ADMIN_TO_LEGAL = {
  '개봉1동': '개봉동', '개봉2동': '개봉동', '개봉3동': '개봉동',
  '구로1동': '구로동', '구로2동': '구로동', '구로3동': '구로동', '구로4동': '구로동', '구로5동': '구로동',
  '고척1동': '고척동', '고척2동': '고척동', '오류1동': '오류동', '오류2동': '오류동',
    '반포본동': '반포동', '반포1동': '반포동', '반포2동': '반포동', '반포3동': '반포동', '반포4동': '반포동',
    '방배본동': '방배동', '방배1동': '방배동', '방배2동': '방배동', '방배3동': '방배동', '방배4동': '방배동',
    '서초1동': '서초동', '서초2동': '서초동', '서초3동': '서초동', '서초4동': '서초동', '양재1동': '양재동', '양재2동': '양재동',
  '수궁동': '궁동', '항동': '항동', '신도림동': '신도림동', '가리봉동': '가리봉동',
};
const legalOf = (umd, known) => {
  if (!umd) return umd;
  if (ADMIN_TO_LEGAL[umd]) return ADMIN_TO_LEGAL[umd];
  if (known?.has(umd)) return umd;
  const cand = umd.replace(/(?:본|[0-9]+(?:·[0-9]+)*)(?=동$)/, '');
  if (cand !== umd && (!known || known.has(cand))) return cand;
  return umd;
};

// 헤더 '내 동네'와 prefs.hood 동기화 — 지역 선택기·지도 구 선택·직접 해시 이동 모두 여기서.
// paintLoc()(app.js)은 부팅 때만 돌기 때문에, 여기서 바꾸지 않으면 헤더는 예전 동
// (고른 동네)에 머문다. 바뀔 때만 저장하고 'lets:hood-change'를 쏘면 app.js가 헤더를 다시 그린다.
function syncHeaderHood(region, umd) {
  const next = { code: String(region.code), name: region.name, group: region.group_label || '', umd: umd || null, set: true };
  const cur = prefs.hood || {};
  if (cur.set && cur.code === next.code && (cur.umd || null) === next.umd && cur.name === next.name) return;
  prefs.hood = next;
  savePrefs();
  window.dispatchEvent(new CustomEvent('lets:hood-change'));
}

export async function render(root, route) {
  if (route.cmp) return CMP.render(root, route);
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
  // 이 화면이 보여주는 지역이 곧 '내 동네'다 — 헤더 표시도 같이 바꾼다.
  // 동 화면(#/hood/r/<code>/<umd>)이면 그 동까지, 단지 화면이면 ?u= 동까지 저장한다.
  syncHeaderHood(region, route.umd ? legalOf(route.umd) : (route.apt ? (route.u || null) : null));

  const [aptData, recentData, lsIdx, rentApt] = await Promise.all([
    reApt(code).catch(() => null),
    reRecent(code).catch(() => null),
    RT.listingIndex().catch(() => null),
    route.apt ? reRentApt(code).catch(() => null) : null,
  ]);
  const rentR = rent?.regions.find((r) => r.code === code) || null;
  const trades = flatten(aptData, recentData);
  const dongs = [...new Set(trades.map((t) => t.umd).filter(Boolean))].sort();
  const ctx = { bounds, pop, dev, img, metro, info, ls: lsIdx, regions, rent };
  const infoOf = (apt, umd) => info?.items?.[`${code}|${apt}|${umd}`] || null;
  const specOf = (apt, umd) => info?.spec?.items?.[`${code}|${apt}|${umd}`] || null;

  if (route.apt) return renderApt(root, route, { bldgOf: (apt, umd) => bldg?.items?.[`${code}|${apt}|${umd}`] || null, region, rent: rentR, aptData, rentApt, trades, ctx, infoOf, specOf });
  if (route.umd) return renderScope(root, { region, rent: rentR, trades, scope: { type: 'dong', umd: route.umd }, regions, aptData, ctx, infoOf });

  const rows = complexRows(region, trades, lsIdx, infoOf, specOf);
  // 동 탭은 실거래와 호가 양쪽에 나오는 동을 모두 담는다(신축만 있는 동도 빠지지 않게).
  const dongsAll = [...new Set([...dongs, ...rows.map((r) => r.umd).filter(Boolean)])].sort();
  root.innerHTML = regionShell(region, rentR, regions, trades, rows);
  const body = root.querySelector('#hood-body');
  const v = route.v === 'ask' ? 'complex' : (['map', 'complex', 'rent', 'dev'].includes(route.v) ? route.v : 'map');
  body.dataset.v = v;
  body.innerHTML = explorerBody(region, rows, dongsAll, trades, rentR, ctx);
  mountExplorer(body, { region, rows, dongs: dongsAll, trades, ctx, regions, infoOf, preset: route.v === 'ask' ? { cond: ['ask'], sort: 'ask' } : null });
}

// ---------- 홈 지도 — 한 지역 지도에 내 집·후보지 핀을 얹어 그린다 ----------
/** marks: [{apt, umd, tag:'home'|'past'|'candidate', tagLabel}] — 지도 핀에 강조 표시. 같은 지역(code)의 단지만 얹힌다. */
export async function mountMarkedMap(box, { code, marks = [], onPick } = {}) {
  const [sum, bounds, pop, dev, metro, info] = await Promise.all([
    reSummary(), geoBounds().catch(() => null), population().catch(() => null), devProjects().catch(() => null),
    metroStations().catch(() => null), aptInfo().catch(() => null),
  ]);
  const regions = sum.regions.filter((r) => r.months && r.n3);
  const region = regions.find((r) => String(r.code) === String(code)) || regions.find((r) => r.code === '11530') || regions[0];
  const rc = String(region.code);
  const [aptData, recentData, lsIdx] = await Promise.all([reApt(rc).catch(() => null), reRecent(rc).catch(() => null), RT.listingIndex().catch(() => null)]);
  const trades = flatten(aptData, recentData);
  const infoOf = (apt, umd) => info?.items?.[`${rc}|${apt}|${umd}`] || null;
  const specOf = (apt, umd) => info?.spec?.items?.[`${rc}|${apt}|${umd}`] || null;
  const rows = complexRows(region, trades, lsIdx, infoOf, specOf);
  const toPt = (r) => ({ apt: r.apt, umd: r.umd, code: r.code, lat: r.lat, lon: r.lon, n: r.n, units: r.units, year: r.year, p84: r.bands['84'] || r.bands.all || null, ask: ((r.ask && (r.ask.t84 || r.ask.tAll)) || {}).med || null });
  const pts = rows.filter((r) => r.lat && r.lon).map(toPt);
  const byDong = {};
  for (const r of rows) (byDong[legalOf(r.umd)] ||= []).push({ apt: r.apt, code: r.code, umd: r.umd, n: r.n, p84: r.bands['84'] || r.bands.all, lat: r.lat, lon: r.lon, units: r.units, year: r.year });
  const placed = [];
  for (const m of marks) {
    let pt = pts.find((p) => p.apt === m.apt && (!m.umd || p.umd === m.umd)) || pts.find((p) => p.apt === m.apt);
    if (!pt) {
      const r = rows.find((x) => x.apt === m.apt && (!m.umd || x.umd === m.umd));
      const inf = infoOf(m.apt, m.umd || r?.umd || '');
      if (inf?.lat && inf?.lon) { pt = r ? toPt(r) : { apt: m.apt, umd: m.umd || '', code: rc, n: 0 }; pt.lat = inf.lat; pt.lon = inf.lon; pts.push(pt); }
    }
    if (pt) { pt.tag = m.tag; pt.tagLabel = m.tagLabel; placed.push(pt); }
  }
  const mapApi = await mountMap(box, {
    bounds, population: pop, dev, metro, regionCode: rc, regionLabel: region.name, umd: null, legalOf, initialView: 'region',
    layers: { metric: 'price', dev: false }, metrics: dongMetrics(trades), aptsByDong: byDong, aptPoints: pts,
    onPick: (p) => {
      if (onPick) return onPick(p, rc);
      if (p.type === 'gu') { location.hash = `#/hood/r/${p.code}`; return; }
      if (p.type === 'apt') location.hash = `#/hood/a/${rc}/${encodeURIComponent(p.apt)}?u=${encodeURIComponent(p.umd || '')}`;
    },
  });
  return { mapApi, region, placed: placed.length, total: pts.length };
}

// ---------- 지역 화면 ----------
function regionShell(region, rentR, regions, trades, rows) {
  const ratio = rentR?.ratio84;
  const asks = rows.filter((r) => r.ask && (r.ask.t84 || r.ask.tAll));
  const askMed = asks.length ? median(asks.map((r) => (r.ask.t84 || r.ask.tAll).med)) : null;
  return `
  <section class="hero rt-hero">
    <div class="kick"><span>내 동네 · 부동산</span>${tip(`국토교통부 아파트 매매 실거래(기준 ${dDot(region.last_trade)}) · 직방 매물 호가(기록 ${dDot(asks[0]?.ask.u || '')})`, 'tip-r', '자료 기준일과 출처')}</div>
    <div class="dtitle" style="margin-top:12px">
      <h1>${esc(region.group_label)} ${esc(region.name)}</h1>
      <button class="cfgbtn" type="button" id="region-btn" aria-expanded="false">지역 바꾸기 ${icon.chev}</button>
      <div class="cfgpop" id="region-pop" hidden></div>
    </div>
    <div class="rt-sig">
      <div><span class="k">84㎡ 실거래</span><span class="v" data-roll="${eok(region.p84_3)}">0</span><span class="d">최근 3개월 ${n(region.n3)}건</span></div>
      ${askMed ? `<div><span class="k">84㎡ 호가</span><span class="v" data-roll="${eok(Math.round(askMed))}">0</span><span class="d">${asks.length}개 단지 · 매물 ${n(asks.reduce((s, r) => s + ((r.ask.t84 || r.ask.tAll).n || 0), 0))}건</span></div>` : `<div><span class="k">단지</span><span class="v" data-roll="${n(rows.length)}곳">0</span><span class="d">최근 3개월 ${n(region.n3)}건</span></div>`}
      <div><span class="k">전세 84㎡</span><span class="v" data-roll="${rentR ? eok(rentR.jeonse84) : '—'}">0</span><span class="d">전세가율 ${ratio === null || ratio === undefined ? '—' : pct(ratio, 1, false)}</span></div>
      <div><span class="k">평당가 1년</span><span class="v" data-roll="${pctS(region.ppy3_yoy, 1)}">0</span><span class="d">평당 ${n(region.ppy3)}만</span></div>
    </div>
  </section>
  <div id="hood-body"></div>`;
}

function explorerBody(region, rows, dongs, trades, rentR, ctx) {
  return `
  <section class="sec rt-sec" data-vs="map complex">
    <div class="rt-head">
      <div class="rt-hl"><span class="no">01</span><h2>단지 찾기</h2><span class="rt-cnt" id="rt-cnt"></span></div>
      <div class="rt-tools">
        <label class="search rt-search"><svg class="ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
          <input id="rt-q" type="search" placeholder="단지 이름·동" aria-label="단지 찾기"></label>
        <button class="rt-vsw" type="button" id="rt-vsw" aria-pressed="false">지도</button>
      </div>
    </div>
    <div class="rt-dongs" role="group" aria-label="동 선택" id="rt-dongs">
      <button class="on" type="button" data-umd="">전체</button>
      ${dongs.map((d) => {
        const c = rows.filter((r) => r.umd === d).length;
        return `<button type="button" data-umd="${esc(d)}">${esc(d)}<i>${c}</i></button>`;
      }).join('')}
    </div>
    <details class="rt-filterbox"><summary id="rt-filter-sum">필터</summary><div class="rt-filters">
      <div class="rt-fg" id="rt-band"><span class="rt-fl">평형</span>${BANDS.map(([k, l], i) => `<button type="button" class="${i === 0 ? 'on' : ''}" data-band="${k}">${l}</button>`).join('')}</div>
      <div class="rt-fg" id="rt-price"><span class="rt-fl">가격</span>${PRICE.map(([k, l], i) => `<button type="button" class="${i === 0 ? 'on' : ''}" data-price="${k}">${l}</button>`).join('')}</div>
      <div class="rt-fg" id="rt-cond"><span class="rt-fl">조건</span>
        <button type="button" data-cond="ask">호가 있음</button>
        <button type="button" data-cond="recent">3개월 거래</button>
        <button type="button" data-cond="new">10년 이내</button>
        <button type="button" data-cond="big">500세대↑</button>
        <button type="button" data-cond="star">♥만</button>
      </div>
      <label class="rt-sort"><span>정렬</span>
        <select id="rt-sort">
          <option value="count">거래 많은 순</option>
          <option value="recent">최근 거래순</option>
          <option value="ask">호가 낮은 순</option>
          <option value="pp">평당 낮은 순</option>
          <option value="name">이름순</option>
        </select></label>
    </div>
    </details><div class="rt-split">
      <div class="rt-list"><div id="rt-cards" class="rt-cards"></div><div id="rt-more" class="rt-more-wrap"></div></div>
      <aside class="rt-mapside">
        <div class="rt-layers" id="rt-layers" role="group" aria-label="지도 색 레이어"><span class="rt-fl">색</span>
          ${METRICS.map(([k, l]) => `<button type="button" data-metric="${k}">${l}</button>`).join('')}<button type="button" data-metric="">끄기</button>
          <span class="rt-sepv"></span><button type="button" data-dev>정비사업</button></div>
        <div class="rt-legend" id="rt-legend"></div>
        <div id="hood-map" class="rt-mapbox"></div><div id="rt-mapsum" class="rt-mapsum"></div></aside>
    </div>
    
  </section>
  <div data-vs="map">${sec('02', '동네 시세변동', `${esc(region.name)} · 실거래`,
    `<div class="chips" id="band-chips">${BANDS.map(([k, l], i) => `<button type="button" data-band="${k}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
     <div id="hood-chart"></div>
     `)}</div>
  <div data-vs="map">${sec('03', `${esc(region.name)}의 동`, `${dongs.length}개 동 · 84㎡ 최근 6개월 중위`, `<div id="rt-dongs-table"></div>`)}</div>
  <section class="sec rt-watchsec" data-vs="complex" hidden>
    <div class="sh"><span class="no">04</span><h2>♥ 내 좋아요</h2><span class="meta"><a href="#/me" style="border-bottom:1px solid var(--line-2)">마이페이지에서 매물 추적</a></span></div>
    <div id="rt-watch"></div>
  </section>
  ${rentSection(region, rentR, ctx.rent)}
  ${devSection(region, ctx)}`;
}

// ---------- 단지 목록 만들기 ----------
function complexRows(region, trades, lsIdx, infoOf, specOf) {
  const map = new Map();
  for (const t of trades) {
    if (t.cancel) continue;
    const k = `${t.apt}|${t.umd}`;
    if (!map.has(k)) map.set(k, { apt: t.apt, umd: t.umd, rows: [] });
    map.get(k).rows.push(t);
  }
  // 호가만 있고 실거래 파일이 없는 단지도 보여 준다(신축·거래 없는 단지).
  for (const [key, item] of Object.entries((lsIdx && lsIdx.items) || {})) {
    const [code, apt, umd] = key.split('|');
    if (code !== String(region.code)) continue;
    const k = `${apt}|${umd}`;
    if (!map.has(k)) map.set(k, { apt, umd, rows: [] });
  }
  const cut6 = trades.length ? shiftMonths(trades[trades.length - 1].date, -6) : '';
  const out = [];
  for (const [k, m] of map) {
    const info = infoOf ? infoOf(m.apt, m.umd) : null;
    const spec = specOf ? specOf(m.apt, m.umd) : null;
    const ask = findAsk(lsIdx, region.code, m.apt, m.umd, info?.lat, info?.lon);
    const valid = m.rows.filter((t) => !t.cancel);
    const l6 = valid.filter((t) => t.date >= cut6);
    const bands = {};
    const bandN = {};
    for (const [bk, , lo, hi] of [['59', '', 55, 65], ['84', '', 80, 95], ['100', '', 95, 115], ['all', '', 0, 999]]) {
      const p = l6.filter((t) => t.area > lo && t.area <= hi).map((t) => t.price);
      bandN[bk] = p.length;
      bands[bk] = p.length >= 2 ? Math.round(median(p)) : null;
    }
    // 3개월 변동 — 직전 3개월 중위 대비
    const last = valid.length ? valid[valid.length - 1].date : null;
    const c3 = last ? shiftMonths(last, -3) : null;
    const c6 = last ? shiftMonths(last, -6) : null;
    const cur = valid.filter((t) => c3 && t.date > c3 && t.area > 80 && t.area <= 95).map((t) => t.price);
    const prev = valid.filter((t) => c3 && c6 && t.date > c6 && t.date <= c3 && t.area > 80 && t.area <= 95).map((t) => t.price);
    const chg = cur.length >= 2 && prev.length >= 2 ? (median(cur) / median(prev) - 1) * 100 : null;
    const units = info?.units ?? spec?.units ?? ask?.hh ?? null;
    const year = info?.use_date ? +String(info.use_date).slice(0, 4) : (ask?.bd ? +String(ask.bd).slice(0, 4) : (info?.build || null));
    out.push({
      code: String(region.code), apt: m.apt, umd: m.umd, z: ask?.z || null,
      n: valid.length, last, bands, bandN, chg,
      lat: info?.lat ?? ask?.lat ?? null, lon: info?.lon ?? ask?.lon ?? null,
      units, year, dongs: spec?.dongs ?? ask?.dn ?? info?.dongs ?? null,
      img: ask?.img || null,
      ask: ask ? { t84: ask.t && ask.t['84'], tAll: ask.t && (ask.t.all || null), j84: ask.j && ask.j['84'], jAll: ask.j && (ask.j.all || null), n84: ask.t && ask.t['84'] ? ask.t['84'].n : (ask.t && ask.t.all ? ask.t.all.n : 0), u: ask.u } : null,
      pp: bands['84'] ? Math.round(bands['84'] / (84 / 3.305785)) : null,
    });
  }
  return out;
}

const normName = (s) => String(s || '').replace(/아파트|\s|[()[\]·.,-]/g, '').toLowerCase();
const kmDist = (a, b, c, d) => {
  const p = Math.PI / 180;
  const x = Math.sin(((c - a) * p) / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin(((d - b) * p) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
};

/** 실거래 단지명으로 호가 단지를 찾는다.
 *  국토부 이름은 '현대'·'대우'처럼 짧고, 직방은 '고척대우'·'현대1단지'처럼 길다.
 *  이름이 서로를 포함하고 250m 안에 **한 곳만** 있으면 그 단지로 본다 — 둘 이상이면 붙이지 않는다(잘못 붙이면 값이 틀린다). */
function findAsk(lsIdx, code, apt, umd, lat, lon) {
  if (!lsIdx) return null;
  const n = normName(apt);
  const exact = lsIdx.byKey.get(`${code}|${apt}|${umd}`) || lsIdx.byName.get(`${code}|${n}|${umd}`);
  if (exact) return exact;
  if (!lat || !lon) return null;
  let hit = null;
  for (const [k, v] of lsIdx.byKey) {
    const [c, a, u] = k.split('|');
    if (c !== String(code) || (umd && u !== umd)) continue;
    const an = normName(a);
    if (!an || !(an.includes(n) || n.includes(an))) continue;
    if (!v.lat || !v.lon) continue;
    if (kmDist(lat, lon, v.lat, v.lon) > 0.25) continue;
    if (hit) return null;      // 둘 이상 — 어느 쪽인지 확정할 수 없다
    hit = v;
  }
  return hit;
}

// ---------- 탐색 동작 ----------
function mountExplorer(body, { region, rows, dongs, trades, ctx, regions, infoOf, preset }) {
  const state = { umd: '', q: '', band: '84', price: 'all', cond: new Set(preset?.cond || []), sort: preset?.sort || 'count', limit: 24 };
  if (preset) {
    (preset.cond || []).forEach((c) => body.querySelector(`#rt-cond [data-cond="${c}"]`)?.classList.add('on'));
    const sel = body.querySelector('#rt-sort'); if (sel) sel.value = state.sort;
  }
  const cards = body.querySelector('#rt-cards');
  const cnt = body.querySelector('#rt-cnt');
  const more = body.querySelector('#rt-more');
  let mapApi = null;
  let mapTimer = 0;

  // 화면에 보이는 값은 항상 '어떤 면적대의 값인지'를 함께 밝힌다(84㎡가 없으면 전체로 내려온다).
  const tradeSel = (r) => {
    const b = state.band;
    if (b !== 'all' && r.bands[b]) return { st: { med: r.bands[b], n: r.bandN[b] }, label: b + '㎡' };
    if (r.bands.all) return { st: { med: r.bands.all, n: r.bandN.all }, label: '전체' };
    return { st: null, label: b === 'all' ? '전체' : b + '㎡' };
  };
  const askSel = (r) => {
    if (!r.ask) return { st: null, label: '' };
    const b = state.band;
    if (b === '84' && r.ask.t84) return { st: r.ask.t84, label: '84㎡' };
    if (r.ask.tAll) return { st: r.ask.tAll, label: '전체' };
    return { st: null, label: '' };
  };
  const bandVal = (r) => tradeSel(r).st;
  const askVal = (r) => askSel(r).st;

  function filtered() {
    const q = state.q.trim().toLowerCase();
    let list = rows.filter((r) => {
      if (state.umd && r.umd !== state.umd) return false;
      if (q && !(`${r.apt} ${r.umd}`).toLowerCase().includes(q)) return false;
      const v = bandVal(r) ? bandVal(r).med : null;
      if (state.cond.has('ask') && !askVal(r)) return false;
      if (state.cond.has('recent') && (!r.last || r.last < shiftMonths(todayStr(), -3))) return false;
      if (state.cond.has('new') && (!r.year || r.year < new Date().getFullYear() - 10)) return false;
      if (state.cond.has('big') && (!r.units || r.units < 500)) return false;
      if (state.cond.has('star') && !watch.apts.some((x) => sameApt(x, { code: r.code, apt: r.apt, umd: r.umd }))) return false;
      if (state.price !== 'all') {
        const p = v;
        if (p == null) return false;
        if (state.price === 'low' && p > 30000) return false;
        if (state.price === 'mid' && (p <= 30000 || p > 60000)) return false;
        if (state.price === 'hi' && (p <= 60000 || p > 90000)) return false;
        if (state.price === 'top' && p <= 90000) return false;
      }
      return true;
    });
    const key = {
      ask: (r) => { const a = askVal(r); return a ? a.med : 1e9; },
      recent: (r) => (r.last ? -Date.parse(r.last) : 1e15),
      count: (r) => -r.n,
      pp: (r) => r.pp || 1e9,
      name: (r) => r.apt,
    }[state.sort];
    list = list.sort((a, b) => {
      const ka = key(a), kb = key(b);
      if (state.sort === 'name') return String(ka).localeCompare(String(kb), 'ko');
      return ka - kb;
    });
    return list;
  }

  function cardHtml(r) {
    const ts = tradeSel(r);
    const as = askSel(r);
    const v = ts.st ? ts.st.med : null;
    const a = as.st;
    const gap = a && v ? (a.med / v - 1) * 100 : null;
    const starred = watch.apts.some((x) => sameApt(x, { code: r.code, apt: r.apt, umd: r.umd }));
    const href = `#/hood/a/${r.code}/${encodeURIComponent(r.apt)}?u=${encodeURIComponent(r.umd || '')}${r.z ? '&z=' + r.z : ''}`;
    const facts = [r.year ? `${r.year}년` : '', r.units ? `${n(r.units)}세대` : '', r.dongs ? `${r.dongs}동` : ''].filter(Boolean).join(' · ');
    const thumb = aptThumb(r.code, r.apt, 'rt-ph', ctx.info?.items?.[`${r.code}|${r.apt}|${r.umd}`] || null);
    const img = `${thumb}${r.img ? `<img class="rt-zimg" src="${esc(r.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-lds-blur onerror="this.remove()">` : ''}`;
    return `<div class="rt-card" data-href="${esc(href)}" role="link" tabindex="0">
      <div class="rt-thumb">${img}</div>
      <div class="rt-info">
        <div class="rt-t"><b>${esc(r.apt)}</b><span>${esc(r.umd || '')}</span>
          <button class="rt-star${starred ? ' on' : ''}" type="button" data-star="apt" data-code="${r.code}" data-region="${esc(region.name)}" data-apt="${esc(r.apt)}" data-umd="${esc(r.umd || '')}" aria-pressed="${starred}" aria-label="${esc(r.apt)} ${starred ? '좋아요 해제' : '좋아요'}">${starred ? icon.heartFill : icon.heart}</button></div>
        <div class="rt-sub">${facts}</div>
        <div class="rt-nums">
          <div><span>실거래 ${ts.label}</span><b>${v ? eok(v) : '—'}</b><i class="${r.chg > 0 ? 'up' : r.chg < 0 ? 'down' : ''}">${ts.st && ts.st.n ? (ts.st.n >= 2 && state.band !== 'all' ? pctS(r.chg, 1) : ts.st.n + '건') : ''}</i></div>
          <div><span>호가 ${as.label || (state.band === 'all' ? '전체' : state.band + '㎡')}</span><b>${a ? eok(a.med) : '—'}</b><i>${a ? a.n + '건' : ''}</i></div>
        </div>
        <div class="rt-gap">${a && v ? `<span class="${gap > 0 ? 'up' : 'down'}">${gap > 0 ? '호가가 실거래보다 ' + gap.toFixed(1) + '% 높음' : '호가가 실거래보다 ' + Math.abs(gap).toFixed(1) + '% 낮음'}</span>` : ''}
          ${a && a.min ? `<span class="dim">최저 ${eok(a.min)}</span>` : ''}</div>
      </div>
    </div>`;
  }

  function paint(reset = false) {
    const list = filtered();
    if (reset) state.limit = 24;
    const shown = list.slice(0, state.limit);
    cards.innerHTML = shown.map(cardHtml).join('') || '<div class="rt-none">없음<button type="button" class="rt-reset" id="rt-reset">필터 초기화</button></div>';
    cnt.innerHTML = `단지 <b>${n(list.length)}</b>곳 · 매물 <b>${n(list.reduce((s, r) => s + ((askVal(r) || {}).n || 0), 0))}</b>건`;
    more.innerHTML = list.length > shown.length
      ? `<button type="button" class="rt-morebtn" id="rt-morebtn">${list.length - shown.length}곳 더 보기</button>` : '';
    const mb = more.querySelector('#rt-morebtn');
    if (mb) mb.onclick = () => { state.limit += 24; paint(); };
    const rb = cards.querySelector('#rt-reset');
    if (rb) rb.onclick = () => { state.umd = ''; state.q = ''; state.band = '84'; state.price = 'all'; state.cond.clear(); state.sort = 'count'; body.querySelector('#rt-q').value = ''; body.querySelector('#rt-sort').value = 'count'; body.querySelectorAll('#rt-dongs button').forEach((x) => x.classList.toggle('on', !x.dataset.umd)); body.querySelectorAll('#rt-band button').forEach((x) => x.classList.toggle('on', x.dataset.band === '84')); body.querySelectorAll('#rt-price button').forEach((x) => x.classList.toggle('on', x.dataset.price === 'all')); body.querySelectorAll('#rt-cond button').forEach((x) => x.classList.remove('on')); paint(true); };
    const fa = (state.band !== '84') + (state.price !== 'all') + state.cond.size + (state.sort !== 'count');
    const fs = body.querySelector('#rt-filter-sum'); if (fs) fs.textContent = fa ? `필터 ${fa}` : '필터';
    paintMap(list);
  }

  function paintMap(list) {
    clearTimeout(mapTimer);
    // 지도를 다시 그리기 전 120ms + SDK 로딩 동안 빈 박스 대신 스켈레톤을 먼저 보여준다.
    const box0 = body.querySelector('#hood-map');
    if (box0 && !box0.querySelector('.mapskeleton')) {
      box0.innerHTML = '<div class="mapwrap tilemap mapskeleton" role="status" aria-label="지도를 불러오는 중"><div class="mapskel-bar"></div><span class="mapskel-note">지도를 불러오는 중…</span></div>';
    }
    mapTimer = setTimeout(async () => {
      const box = body.querySelector('#hood-map');
      const sum = body.querySelector('#rt-mapsum');
      if (!box) return;
      if (mapApi?.destroy) { try { mapApi.destroy(); } catch (e) { /* 이미 사라짐 */ } mapApi = null; }
      box.innerHTML = '';
      const pts = list.filter((r) => r.lat && r.lon).map((r) => ({
        apt: r.apt, umd: r.umd, code: r.code, lat: r.lat, lon: r.lon, n: r.n,
        units: r.units, year: r.year, p84: r.bands['84'] || r.bands.all || null,
        ask: (askVal(r) || {}).med || null,
      }));
      const byDong = {};
      for (const r of list) {
        const umd = legalOf(r.umd);
        (byDong[umd] ||= []).push({ apt: r.apt, code: r.code, umd: r.umd, n: r.n, p84: r.bands['84'] || r.bands.all, lat: r.lat, lon: r.lon, units: r.units, year: r.year });
      }
      sum.innerHTML = `지도 <b>${pts.length}</b>곳`;
      try {
        mapApi = await mountMap(box, {
          bounds: ctx.bounds, population: ctx.pop, dev: ctx.dev, metro: ctx.metro,
          regionCode: region.code, regionLabel: region.name, umd: null, legalOf, initialView: 'region',
          layers: { metric: prefs.map?.metric === undefined ? 'price' : (prefs.map.metric || null), dev: !!prefs.map?.dev },
          metrics: dongMetrics(trades),
          aptsByDong: byDong, aptPoints: pts,
          onPick: (p) => {
            if (p.type === 'gu') { location.hash = `#/hood/r/${p.code}`; return; }
            // 지도에서 동을 누르면 목록도 그 동으로 좁힌다 — 동 탭 버튼과 같은 동작.
            // 좁은 화면에서는 동 알약(chips)이 안 보여 탭만으로는 동 선택이 끝났는지 알 수 없다.
            if (p.type === 'dong') {
              // 지도 동 이름은 행정동, 목록의 동은 법정동 — legalOf로 맞춘다.
              state.umd = legalOf(p.umd, new Set(dongs)) || '';
              body.querySelectorAll('#rt-dongs button').forEach((x) => x.classList.toggle('on', (x.dataset.umd || '') === state.umd));
              paint(true);
              return;
            }
            if (p.type === 'apt') {
              const hit = list.find((r) => r.apt === p.apt && r.umd === p.umd);
              location.hash = `#/hood/a/${region.code}/${encodeURIComponent(p.apt)}?u=${encodeURIComponent(p.umd || '')}${hit?.z ? '&z=' + hit.z : ''}`;
            }
          },
        });
        paintLegend();
      } catch (e) { box.innerHTML = `<div class="rt-none">지도를 열지 못했습니다.</div>`; }
    }, 120);
  }

  // 색 레이어 — 동 경계를 시세·평당가·1년 변동·거래량·인구 증감으로 칠한다
  function paintLegend() {
    const lg = body.querySelector('#rt-legend');
    const m = prefs.map?.metric === undefined ? 'price' : prefs.map.metric;
    body.querySelectorAll('#rt-layers [data-metric]').forEach((b) => b.classList.toggle('on', (b.dataset.metric || '') === (m || '')));
    body.querySelector('#rt-layers [data-dev]')?.classList.toggle('on', !!prefs.map?.dev);
    const l = mapApi?.legend?.();
    if (!lg) return;
    lg.innerHTML = l ? `<span class="lgd ${l.kind}"><i></i></span><span>${l.kind === 'level' ? `낮음 ${esc(l.min)} → 높음 ${esc(l.max)}` : `하락 ${esc(l.min)} ↔ 상승 ${esc(l.max)}`}</span><span class="dim">${esc(l.note)} · ${l.n}개 동</span>` : '';
  }
  body.querySelector('#rt-layers')?.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    prefs.map = { ...(prefs.map || {}) };
    if (b.dataset.dev !== undefined) prefs.map.dev = !prefs.map.dev;
    else prefs.map.metric = b.dataset.metric || null;
    savePrefs();
    mapApi?.setLayers?.({ metric: prefs.map.metric === undefined ? 'price' : prefs.map.metric, dev: !!prefs.map.dev });
    paintLegend();
  });

  // 필터 조작
  const on = (sel, attr, val, apply) => {
    const box = body.querySelector(sel);
    if (!box) return;
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      apply(b.dataset[val]);
      paint(true);
    });
  };
  on('#rt-dongs', 'umd', 'umd', (v) => { state.umd = v || ''; });
  on('#rt-band', 'band', 'band', (v) => { state.band = v; });
  on('#rt-price', 'price', 'price', (v) => { state.price = v; });
  const cond = body.querySelector('#rt-cond');
  cond.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cond]');
    if (!b) return;
    const k = b.dataset.cond;
    if (state.cond.has(k)) state.cond.delete(k); else state.cond.add(k);
    b.classList.toggle('on', state.cond.has(k));
    paint(true);
  });
  const q = body.querySelector('#rt-q');
  let qt = 0;
  q.addEventListener('input', (e) => { clearTimeout(qt); qt = setTimeout(() => { state.q = e.target.value; paint(true); }, 160); });
  body.querySelector('#rt-sort').addEventListener('change', (e) => { state.sort = e.target.value; paint(true); });

  // 카드 열기 · ♥는 그 자리에서
  body.addEventListener('click', (e) => {
    if (e.target.closest('[data-star]')) { setTimeout(() => { paint(); paintWatch(body); }, 0); return; }
    const c = e.target.closest('.rt-card');
    if (c) location.hash = c.dataset.href;
  });
  body.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const c = e.target.closest('.rt-card');
    if (c) { e.preventDefault(); location.hash = c.dataset.href; }
  });

  // 모바일: 목록 ↔ 지도
  const vsw = body.querySelector('#rt-vsw');
  if (vsw) vsw.addEventListener('click', () => {
    const on = body.classList.toggle('mapmode');
    vsw.setAttribute('aria-pressed', String(on));
    vsw.textContent = on ? '목록' : '지도';
  });

  paint(true);
  paintDongTable(body, region, trades, dongs, ctx);
  paintWatch(body);
  drawRegionChart(body, region, trades);

  // 지역 선택 패널 — 검색 + 시도별 전체 목록. 목록이 상단 헤더에 가려지지 않게
  // .cfgpop 은 .dtitle 기준 절대 위치·z-index 300 으로 헤더(60) 위에 뜬다(css/asset.css).
  const btn = document.querySelector('#region-btn');
  const pop = document.querySelector('#region-pop');
  if (!btn || !pop) return;
  pop.innerHTML = `<div style="padding:2px 0 10px"><label class="search" style="width:100%">
      <input id="region-q" placeholder="시·군·구 찾기" aria-label="지역 찾기"></label></div>
    <div id="region-list"></div>`;
  const optHtml = (r) => `<button class="opt${r.code === region.code ? ' on' : ''}" type="button" data-code="${r.code}">
      <span>${esc(r.name)}</span></button>`;
  const paintRegions = (v = '') => {
    const norm = v.trim();
    const listEl = pop.querySelector('#region-list');
    if (!norm) {
      // 검색어가 없을 땐 시도별로 묶은 전체 목록(자름 없음)
      const groups = [];
      for (const r of regions) {
        const g = groups.find((x) => x.label === r.group_label);
        if (g) g.items.push(r); else groups.push({ label: r.group_label, items: [r] });
      }
      listEl.innerHTML = groups.map((g) => `<div class="rg-h">${esc(g.label)} · ${g.items.length}곳</div>
        <div class="rg-grid">${g.items.map(optHtml).join('')}</div>`).join('');
      return;
    }
    const list = regions.filter((r) => r.name.includes(norm) || r.group_label.includes(norm));
    listEl.innerHTML = list.map(optHtml).join('') || '<div class="empty" style="padding:12px">없습니다</div>';
  };
  paintRegions();
  const closePop = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('open'); };
  btn.addEventListener('click', () => {
    pop.hidden = !pop.hidden;
    btn.setAttribute('aria-expanded', String(!pop.hidden));
    btn.classList.toggle('open', !pop.hidden);
    if (!pop.hidden) pop.querySelector('#region-q').focus();
  });
  pop.querySelector('#region-q').addEventListener('input', (e) => paintRegions(e.target.value));
  pop.querySelector('#region-q').addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-code]');
    if (!b) return;
    // 예전에는 해시만 바꿔 화면만 강남구로 가고 prefs.hood·헤더는 그대로였다.
    // 고른 지역을 먼저 저장하고 헤더를 다시 그리면, 다시 그려지기 전에도 헤더가 맞는다.
    const picked = regions.find((r) => String(r.code) === b.dataset.code);
    if (picked) syncHeaderHood(picked, null);
    closePop();
    location.hash = `#/hood/r/${b.dataset.code}`;
  });
  document.addEventListener('pointerdown', function close(ev) {
    if (pop.hidden) return;
    if (!pop.contains(ev.target) && !btn.contains(ev.target)) closePop();
  });
}

function paintWatch(body) {
  const el = body.querySelector('#rt-watch');
  if (!el) return;
  const a = watch.apts.length;
  el.closest('.rt-watchsec').hidden = !a;
  el.innerHTML = a
    ? `
       <div class="rt-wchips">${watch.apts.slice(0, 8).map((x) => `<a href="#/hood/a/${x.code}/${encodeURIComponent(x.apt)}?u=${encodeURIComponent(x.umd || '')}">${esc(x.apt)}</a>`).join('')}</div>`
    : '';
}

function paintDongTable(body, region, trades, dongs, ctx) {
  const el = body.querySelector('#rt-dongs-table');
  if (!el) return;
  const rows = dongTable(trades, dongs);
  el.innerHTML = rows.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th class="s"></th><th>동</th><th class="r">84㎡ 중위</th><th class="r hide-s">거래</th><th class="r hide-m">인구 12개월</th><th class="spkcell hide-m">6개월</th></tr></thead>
      <tbody>${rows.map((d) => `<tr>
        <td class="s">${star(watch.hoods.some((h) => sameHood(h, { code: region.code, umd: d.umd })), `data-star="hood" data-code="${region.code}" data-name="${esc(region.name)}" data-group="${esc(region.group_label)}" data-umd="${esc(d.umd)}"`, d.umd)}</td>
        <td><a href="#/hood/r/${region.code}/${encodeURIComponent(d.umd)}"><span class="nm">${esc(d.umd)}</span></a><div class="sub">${d.n}건</div></td>
        <td class="n r">${d.p84 ? eok(d.p84) : '—'}</td>
        <td class="dim r hide-s">${n(d.n)}</td>
        <td class="dim r hide-m">${popCell(ctx.pop, region.code, d.umd)}</td>
        <td class="spkcell hide-m">${spark(d.spark, { w: 84, h: 24 })}</td></tr>`).join('')}</tbody>
    </table></div>` : empty('동별 실거래 없음');
}

function drawRegionChart(body, region, trades) {
  let band = '84';
  const draw = () => {
    const box = body.querySelector('#hood-chart');
    if (!box) return;
    const series = dailySeries(trades, band, 30);
    if (series.length < 3) { box.innerHTML = '<div class="empty">이 범위의 실거래가 아직 없습니다.</div>'; return; }
    chart(box, { key: 'hood:region', series, height: 320, fmtV: (v) => eok(v, true), source: `${region.group_label} ${region.name} 아파트 매매 실거래 · 국토교통부` });
  };
  const chips = body.querySelector('#band-chips');
  if (chips) chips.addEventListener('click', (e) => {
    const b = e.target.closest('[data-band]');
    if (!b) return;
    band = b.dataset.band;
    chips.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    draw();
  });
  draw();
}

function todayStr() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
}

function dongTable(trades, dongs) {
  const cut = sixMonthsAgo(trades);
  return dongs.map((umd) => {
    const rows = trades.filter((t) => t.umd === umd && !t.cancel && t.area >= 80 && t.area <= 95 && t.date >= cut);
    const prices = rows.map((t) => t.price);
    const last = rows.length ? rows[rows.length - 1].date : null;
    const spk = dailySeries(trades, '84', 30, umd).slice(-18).map((x) => x.v);
    return { umd, n: rows.length, p84: prices.length >= 5 ? Math.round(median(prices)) : null, last, spark: spk };
  }).sort((a, b) => (b.p84 || 0) - (a.p84 || 0));
}

// 법정동 하나에 행정동이 여럿이면(반포본동·반포1~4동 → 반포동) 월별로 모두 합산한다.
// 첫 행정동만 쓰면 한 동의 급증·급감이 법정동 전체 변화로 잘못 표시된다.
function popAgg(pop, code, umd) {
  const d = pop?.dongs?.[code]?.dongs;
  if (!d) return null;
  let entries = Object.entries(d).filter(([admin]) => legalOf(admin) === umd).map(([, e]) => e);
  if (!entries.length) entries = Object.values(d).filter((x) => x.name === umd);
  entries = entries.filter((e) => e?.pop?.length);
  if (!entries.length) return null;
  const len = Math.min(...entries.map((e) => e.pop.length));
  const sum = (key) => Array.from({ length: len }, (_, i) =>
    entries.every((e) => e[key]?.[i] != null) ? entries.reduce((s, e) => s + e[key][i], 0) : null);
  return { pop: sum('pop'), hh: sum('hh') };
}

function popCell(pop, code, umd) {
  const entry = popAgg(pop, code, umd);
  if (!entry?.pop?.length || entry.pop.length < 2) return '—';
  const a = entry.pop[0], b = entry.pop[entry.pop.length - 1];
  if (!a || !b) return '—';
  const v = ((b / a - 1) * 100);
  return `<span class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${pct(v, 1)}</span>`;
}

// ---------- 동·단지 화면 ----------
async function renderScope(root, { region, rent, trades, scope, ctx, infoOf }) {
  const rows = trades.filter((t) => t.umd === legalOf(scope.umd) && !t.cancel);
  const prices84 = rows.filter((t) => t.area >= 80 && t.area <= 95 && t.date >= sixMonthsAgo(trades)).map((t) => t.price);
  const med = prices84.length >= 5 ? Math.round(median(prices84)) : null;
  const watched = watch.hoods.some((h) => sameHood(h, { code: region.code, umd: scope.umd }));
  const dp = popAgg(ctx?.pop, region.code, scope.umd);
  const r12 = dp?.pop?.length > 1 && dp.pop[0] && dp.pop[dp.pop.length - 1] ? (dp.pop[dp.pop.length - 1] / dp.pop[0] - 1) * 100 : null;
  const dgeo = ctx?.bounds?.dong?.[region.code]?.find((x) => x.name === scope.umd);
  const asks = [];
  for (const [key, item] of Object.entries((ctx.ls && ctx.ls.items) || {})) {
    const [c, apt, umd] = key.split('|');
    if (c === String(region.code) && umd === scope.umd && item.t && item.t['84']) asks.push({ apt, st: item.t['84'] });
  }
  asks.sort((a, b) => a.st.med - b.st.med);
  root.innerHTML = `
  <div class="crumb" style="margin-top:12px"><a href="#/hood">${esc(region.group_label)} ${esc(region.name)}</a><span class="csep">›</span><span>${esc(scope.umd)}</span></div>
  <section class="hero" style="padding-top:22px">
    <div class="kick"><span>내 동네 · 동</span>${tip(`실거래 ${rows.length ? dDot(rows[rows.length - 1].date) : '—'}`, 'tip-r', '자료 기준일')}</div>
    <div class="dtitle" style="margin-top:12px"><h1>${esc(scope.umd)}</h1>
      ${star(watched, `data-star="hood" data-code="${region.code}" data-name="${esc(region.name)}" data-group="${esc(region.group_label)}" data-umd="${esc(scope.umd)}"`, '이 동')}
    </div>
    ${naverRow({ query: `${region.name} ${scope.umd}`, lat: dgeo?.center?.[1] || null, lon: dgeo?.center?.[0] || null })}
    <div class="sig q4">
      <div><span class="k">84㎡ 중위</span><span class="v">${med ? eok(med) : '—'}</span><span class="d">최근 6개월 · ${prices84.length}건</span></div>
      <div><span class="k">84㎡ 호가</span><span class="v">${asks.length ? eok(asks[Math.floor(asks.length / 2)].st.med) : '—'}</span><span class="d">${asks.length}개 단지 · 매물 ${n(asks.reduce((s, x) => s + x.st.n, 0))}건</span></div>
      <div><span class="k">인구</span><span class="v">${dp?.pop ? n(dp.pop[dp.pop.length - 1]) : '—'}</span><span class="d">행안부 주민등록 · 12개월 ${r12 === null ? '—' : pct(r12, 1)}</span></div>
      <div><span class="k">단지</span><span class="v">${n(new Set(rows.map((t) => t.apt)).size)}<small>곳</small></span><span class="d">${dShort(rows[0]?.date || '')} ~ ${dShort(rows[rows.length - 1]?.date || '')}</span></div>
    </div>
    ${dp?.pop?.length ? `<div class="ms-flow wide">${flowBars(ctx.pop.months, dp.pop, { height: 64 })}<span class="ms-cap">주민등록 인구 12개월 · 세대 ${dp.hh ? n(dp.hh[dp.hh.length - 1]) : '—'}</span></div>` : ''}
  </section>
  ${sec('01', `${esc(scope.umd)} 시세변동`, '실거래 84㎡',
    `<div class="chips" id="band-chips">${BANDS.map(([k, l], i) => `<button type="button" data-band="${k}" class="${i === 0 ? 'on' : ''}">${l}</button>`).join('')}</div>
     <div id="hood-chart"></div>`)}
  ${sec('02', '최근 거래', `최근 ${Math.min(15, rows.length)}건`,
    rows.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th>날짜</th><th>단지</th><th class="r">전용</th><th class="r">층</th><th class="r">거래가</th></tr></thead>
      <tbody>${[...rows].reverse().slice(0, 15).map((t) => `<tr>
        <td class="dim">${dDot(t.date)}</td>
        <td><a href="#/hood/a/${region.code}/${encodeURIComponent(t.apt)}?u=${encodeURIComponent(t.umd || '')}"><span class="nm">${esc(t.apt)}</span></a></td>
        <td class="dim r">${n(t.area, 1)}㎡</td><td class="dim r">${t.floor || '—'}</td>
        <td class="n r">${eok(t.price)}</td></tr>`).join('')}</tbody></table></div>`
      : empty('이 동의 실거래가 아직 없습니다.'))}
  ${sec('03', '이 동의 단지', '♥로 좋아요에 담기', aptListFor(rows, region, scope.umd, infoOf))}`;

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
      <td><div class="cellico">${aptThumb(region.code, a.apt, 'xs', infoOf ? infoOf(a.apt, umd) : null)}<div class="tx"><a href="#/hood/a/${region.code}/${encodeURIComponent(a.apt)}?u=${encodeURIComponent(umd)}"><span class="nm">${esc(a.apt)}</span></a><div class="sub">${a.n}건${aptSpecLine(infoOf ? infoOf(a.apt, umd) : null)}</div></div></div></td>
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
  if (info.use_date) parts.push(`<span><b>${dDot(info.use_date)}</b> 준공</span>`);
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

function aptInfoSection(spec, info, rows, { aptQuery, lat, lon }, no = '01') {
  if (!spec) return '';
  const body = `${specGrid(spec)}${sizeBlock(spec, rows)}${facilityRows(spec)}
    <div style="margin-top:12px">${tip(`출처: 국토교통부 K-apt 공동주택 기본·상세 정보${spec.code ? ` (${spec.code})` : ''}. K-apt에 값이 없는 항목은 비워 두고 추정하지 않습니다. 사진·평면도·실거주 후기는 저작권이 있어 복제하지 않고 네이버 부동산에서 원문으로 엽니다.`, 'tip-d', '단지 정보 출처')}</div>
    <p class="nvone"><a href="${esc(naverLandUrl(aptQuery, lat, lon))}" target="_blank" rel="noopener">네이버 부동산에서 사진·평면도·실주거 후기 보기 ${icon.ext}</a></p>`;
  return sec(no, '단지 정보', `${n(info?.units || spec.units || 0)}세대${info?.dongs ? ` · ${n(info.dongs)}개 동` : ''} · K-apt`, body);
}

// ---------- 단지 화면 ----------
async function renderApt(root, route, { bldgOf, region, rent, aptData, rentApt, trades, ctx, infoOf, specOf }) {
  const name = route.apt;
  const rows = trades.filter((t) => t.apt === name && !t.cancel);
  const jrows = (rentApt?.[name] || []).map(([date, area, floor, price, umd]) => ({ date, area: +area, floor: +floor || null, price: +price, umd, cancel: 0 }));
  const umd = rows.length ? rows[0].umd : (route.u || '');
  const ask = await RT.askOf({ code: region.code, apt: name, umd, z: route.z }).catch(() => null);
  const detail = ask ? await RT.listingDetail(ask.z).catch(() => null) : null;
  const info0 = infoOf ? infoOf(name, umd) : null;
  const spec = specOf ? specOf(name, umd) : null;
  const info = info0 ? { ...info0, units: info0.units ?? spec?.units ?? null } : null;

  if (!rows.length && !detail) {
    root.innerHTML = `<div class="crumb" style="margin-top:12px"><a href="#/hood">${esc(region.group_label)} ${esc(region.name)}</a></div>
      <div class="hero"><h1 class="big">${esc(name)}</h1>
      <p class="lede">이 단지의 실거래·호가 자료가 아직 없습니다.</p></div>`;
    return;
  }

  const zinfo = detail?.info || null;
  const addr = zinfo?.addr || null;
  const units = info?.units ?? zinfo?.hh ?? null;
  const dongs = spec?.dongs ?? zinfo?.dn ?? info?.dongs ?? null;
  const bl = bldgOf ? bldgOf(name, umd) : null;
  const age = RT.buildAge({ info, spec, bldg: bl, zinfo });
  const year = age.year;
  const lat = info?.lat || zinfo?.lat || ask?.lat || null;
  const lon = info?.lon || zinfo?.lon || ask?.lon || null;
  const areas = [...new Set(rows.map((t) => Math.round(t.area)))].sort((a, b) => a - b);
  const p84 = rows.filter((t) => t.area >= 80 && t.area <= 95).map((t) => t.price);
  const last = rows.length ? rows[rows.length - 1] : null;
  const watched = watch.apts.some((x) => sameApt(x, { code: region.code, apt: name, umd }));
  const bandDefault = p84.length >= 3 ? '84' : (areas.length ? String(areas[0]) : 'all');
  const recent = [...rows].reverse().slice(0, 12);
  const navQuery = `${region.name} ${umd} ${info?.kapt || name}`.trim();
  const devNear = RT.devNear(ctx?.dev?.projects, { region: region.code, umd, lat, lon });
  const cues = RT.rebuildCues({ age, dev: devNear, units });
  // 면적대 — 84㎡ 거래가 없으면 이 단지에서 가장 많이 거래된 평형으로(최고가 대비를 같은 평형끼리 견주기 위해).
  const has84 = rows.some((t) => t.area >= 80 && t.area <= 95);
  let statBand = '84';
  if (!has84) {
    const c = new Map();
    for (const t of rows) c.set(Math.round(t.area), (c.get(Math.round(t.area)) || 0) + 1);
    const top = [...c.entries()].sort((a, b) => b[1] - a[1])[0];
    statBand = top ? top[0] : 'all';
  }
  const stat = RT.tradeStats(rows, statBand);
  const delta = RT.listingDelta(detail);
  const cancelled = trades.filter((t) => t.apt === name && t.cancel).length;
  const directN = rows.filter((t) => t.direct === 1).length;

  // 섹션 번호는 실제로 그려지는 순서대로 매긴다(있는 섹션만 번호를 쓴다).
  let no = 1;
  const nextNo = () => String(no++).padStart(2, '0');

  const tsec = trackSection({ detail, rows, name, code: region.code, umd, z: ask?.z, reg: zinfo?.reg, p84: p84.length >= 2 ? Math.round(median(p84)) : null, no: nextNo() });
  const infoSec = aptInfoSection(spec, info, rows, { aptQuery: navQuery, lat, lon }, nextNo());
  const bldgSec = bl ? `<p class="note" style="margin:10px 0 0">건축물대장 · ${[bl.far && `용적률 ${n(bl.far, 1)}%`, bl.bcr && `건폐율 ${n(bl.bcr, 1)}%`, bl.floor_up && `지상 ${bl.floor_up}층`, bl.floor_down && `지하 ${bl.floor_down}층`, bl.parking && `주차 ${n(bl.parking)}대`, bl.elevators && `승기 ${n(bl.elevators)}대`].filter(Boolean).join(' · ')} ${tip('출처: 국토교통부 건축HUB', 'tip-d', '출처')}</p>` : '';
  const ageSec = ageSection({ age, dev: devNear, cues, name, no: nextNo() });
  const chartSec = rows.length ? sec(nextNo(), `${esc(name)} 시세변동`, `실거래 · ${dShort(rows[0].date)} – ${dShort(last.date)}`,
    `<div class="chips" id="band-chips">${BANDS.map(([k, l]) => `<button type="button" data-band="${k}" class="${k === bandDefault ? 'on' : ''}">${l}</button>`).join('')}
       ${jrows.length >= 3 ? `<span class="rt-sepv"></span><span id="mode-chips" style="display:contents"><button type="button" data-mode="sale" class="on">매매</button><button type="button" data-mode="both">매매·전세</button></span>` : ''}</div>
     <div id="hood-chart"></div><div id="hood-dual-sum"></div>
     <div class="rt-fine" style="margin-top:10px">${tip('같은 단지·같은 면적대의 실거래만 씁니다. 거래가 드물어 최근 45일 거래의 중위가를 이어 그리고, 40일 이동평균선이 기본입니다. 지표 · 기간에서 보조지표를 켜고 기간을 바꿀 수 있습니다.', 'tip-d', '차트 읽는 법')}</div>`) : '';
  const insightSec = stat ? insightSection({ stat, delta, name, no: nextNo() }) : '';
  const sizes = sizeSection(rows);
  const sizesSec = sizes ? sec(nextNo(), '평형별 시세', sizes.sub, sizes.html) : '';
  const recentSec = rows.length ? sec(nextNo(), '최근 거래', `${recent.length}건`, recentBlock(recent, { cancelled, directN })) : '';
  const nearby = rows.length ? nearbySection(region, trades, name, umd, infoOf, specOf) : null;
  const nearbySec = nearby ? sec(nextNo(), '주변 단지 비교', nearby.sub, nearby.html) : '';
  const dongSec = umd ? sec(nextNo(), '같은 동의 다른 단지', esc(umd), aptListFor(trades.filter((t) => t.umd === umd && !t.cancel), region, umd, infoOf)) : '';

  const cmpSlot = `${region.code}|${name}|${umd || ''}`;
  root.innerHTML = `
  <div class="crumb" style="margin-top:12px"><a href="#/hood">${esc(region.group_label)} ${esc(region.name)}</a><span class="csep">›</span>${umd ? `<a href="#/hood/r/${region.code}/${encodeURIComponent(umd)}">${esc(umd)}</a><span class="csep">›</span>` : ''}<span>${esc(name)}</span></div>
  <section class="hero rt-apthero" style="padding-top:22px">
    <div class="kick"><span>내 동네 · 단지</span>${tip(`실거래 ${last ? dDot(last.date) : '없음'} · 호가 ${detail ? dDot(detail.updated) : '없음'} · 직방`, 'tip-r', '자료 기준일')}</div>
    <div class="apthero">
      ${aptThumb(region.code, name, 'lead', info)}
      <div>
        <div class="dtitle" style="margin-top:0"><h1>${esc(name)}</h1>
          ${star(watched, `data-star="apt" data-code="${region.code}" data-region="${esc(region.name)}" data-apt="${esc(name)}" data-umd="${esc(umd)}"`, '이 단지')}
          <span class="tick">${esc(umd || '')}${rows.length ? ` · 실거래 ${n(rows.length)}건` : ''}${detail ? ` · 매물 ${(detail.ls || []).filter((l) => l.st === 'active').length}건` : ''}</span></div>
        <div class="aptfacts"><div class="row">
          ${year ? `<span><b>${year}</b>년 준공</span>${age.seq ? `<span><b>${age.seq}</b>년차${age.over30 ? ' <em class="rt-flag">30년 경과</em>' : ''}</span>` : ''}` : ''}
          ${units ? `<span><b>${n(units)}</b>세대</span>` : ''}${dongs ? `<span><b>${n(dongs)}</b>개 동</span>` : ''}
          ${zinfo?.fl ? `<span>최고 <b>${n(zinfo.fl)}</b>층</span>` : ''}${zinfo?.pk ? `<span>주차 <b>${zinfo.pk}</b>대/세대</span>` : ''}${zinfo?.heat ? `<span>${esc(zinfo.heat)}</span>` : ''}
        </div>${addr ? `<div class="ad">${esc(addr)}</div>` : ''}
        ${zinfo?.reg ? `<div class="rt-reg">${esc(zinfo.reg)}</div>` : ''}</div>
        ${RT.extLinks({ name, umd, regionName: region.name, group: region.group, lat, lon, z: ask?.z, addr: info?.road || addr })}
        <a class="rt-cmpgo" href="#/hood/cmp?a=${encodeURIComponent(cmpSlot)}">다른 단지와 나란히 비교 ${icon.arrow}</a>
      </div>
    </div>
  </section>
  ${tsec}
  ${infoSec}${bldgSec}
  ${ageSec}
  ${chartSec}
  ${insightSec}
  ${sizesSec}
  ${recentSec}
  ${nearbySec}
  ${dongSec}`;

  RT.wireListings(root, detail || { ls: [] });
  wireTrack(root, detail);
  wireRecent(root, rows);
  if (rows.length) {
    let band = bandDefault;
    let mode = 'sale';
    const draw = () => {
      const box = root.querySelector('#hood-chart');
      const sum = root.querySelector('#hood-dual-sum');
      if (mode === 'both' && jrows.length) {
        const pts = dualSeries(rows, jrows, band);
        drawDual(box, sum, pts);
        return;
      }
      sum.innerHTML = '';
      const series = dailySeries(trades.filter((t) => t.apt === name), band, 45);
      if (series.length < 3) { box.innerHTML = '<div class="empty">이 범위의 실거래가 아직 없습니다.</div>'; return; }
      chart(box, { key: 'hood:apt', series, height: 320, fmtV: (v) => eok(v, true), source: `${name} 실거래 · 국토교통부` });
    };
    root.querySelector('#band-chips').addEventListener('click', (e) => {
      const m = e.target.closest('[data-mode]');
      if (m) {
        mode = m.dataset.mode;
        root.querySelectorAll('#mode-chips button').forEach((x) => x.classList.toggle('on', x === m));
        draw();
        return;
      }
      const b = e.target.closest('[data-band]');
      if (!b) return;
      band = b.dataset.band;
      root.querySelectorAll('#band-chips [data-band]').forEach((x) => x.classList.toggle('on', x === b));
      draw();
    });
    draw();
  }
  if (!watched && detail) highlightTrackCta(root);
}

/** 노후도·재건축 참고 지표 — 부동산플래닛(노후도)·리치고(재건축)를 우리 실측 자료로 대신한다. */
function ageSection({ age, dev, cues, name, no }) {
  const tile = (k, v, d = '') => `<div><span class="k">${k}</span><span class="v" data-roll="${v || '—'}">0</span>${d ? `<span class="d">${d}</span>` : ''}</div>`;
  const srcNote = [age.src ? `준공 ${age.src}` : '', age.farSrc ? `용적률 ${age.farSrc}` : ''].filter(Boolean).join(' · ');
  const head = `<div class="rt-sig rt-sig4">
    ${tile('준공', age.year ? `${age.year}년` : null, age.date ? dDot(age.date.length === 7 ? `${age.date}-01` : age.date) : '사용승인일')}
    ${tile('경과', age.years == null ? null : `${age.seq}년차`, age.over30 ? '30년 이상 — 재건축 논의 연한' : '30년 연한 전')}
    ${tile('용적률', age.far == null ? null : `${n(age.far, 1)}%`, age.far == null ? '자료 없음' : age.farSrc || '건축물대장')}
    ${tile('건폐율', age.bcr == null ? null : `${n(age.bcr, 1)}%`, age.bcr == null ? '자료 없음' : age.bcrSrc || '건축물대장')}
  </div>`;
  const crit = cues.cues.length ? `<ul class="rt-crit">${cues.cues.map((c) => `<li class="${c.ok === true ? 'on' : c.ok === false ? 'off' : ''}">
    <span class="k">${esc(c.k)}</span><b>${esc(c.v)}</b><i>${esc(c.note)}</i></li>`).join('')}</ul>` : '';
  const stages = ['구역지정', '추진위', '조합설립', '건축심의', '사업시행', '관리처분', '이주', '착공'];
  const stageBar = (p) => `<div class="rt-stage" title="${esc(p.stage || '단계 미상')}">${stages.map((_, i) => `<i class="${i <= (p.stage_index ?? -1) ? 'on' : ''}"></i>`).join('')}</div>`;
  const near = dev.sameDong.length
    ? `<div class="rt-devnear"><div class="hrow"><span class="k">같은 동 정비구역 <b>${dev.sameDong.length}</b>곳</span></div>
        <ul>${dev.sameDong.slice(0, 5).map((p) => `<li>${stageBar(p)}<div><b>${esc(p.name)}</b><span>${esc(p.stage || '단계 미상')}${p.units ? ` · 계획 ${n(p.units)}세대` : ''}${p.dates?.구역지정 ? ` · 지정 ${dDot(p.dates.구역지정)}` : ''}</span></div></li>`).join('')}</ul></div>`
    : dev.nearest
      ? `<div class="rt-devnear"><div class="hrow"><span class="k">가장 가까운 정비구역</span></div>
          <ul><li>${stageBar(dev.nearest)}<div><b>${esc(dev.nearest.name)}</b><span>${esc(dev.nearest.stage || '단계 미상')} · 약 ${dev.nearest.km < 1 ? Math.round(dev.nearest.km * 1000) + 'm' : dev.nearest.km.toFixed(1) + 'km'} (동 중심 근사)</span></div></li></ul></div>`
      : dev.total ? `<p class="note">같은 구에 정비구역 ${dev.total}곳이 있지만, 이 단지의 동·좌표 자료가 없어 거리를 계산하지 않았습니다.</p>`
      : '<p class="note">이 구의 정비사업 자료가 아직 없습니다(서울시 정비사업 추진현황 수집분만 표시).</p>';
  return sec(no, '노후도 · 재건축 참고', `${esc(name)} · ${cues.label}`,
    `${head}${crit}${near}
     <div class="rt-fine" style="margin-top:10px">${tip(`준공 연차는 사용승인일(${esc(srcNote || '자료 없음')})에서 계산한 만 나이입니다. 용적률·건폐율은 건축물대장 표제부, 없으면 직방 단지 정보를 씁니다. 정비구역은 서울시 정비사업 추진현황(OA-22856)과 전국 표준데이터에서 온 목록이고, 구역 좌표는 동 중심 근사라 거리는 참고 값입니다. 안전진단·정비구역 지정 여부는 공개 자료로 확정할 수 없어 점수나 확률을 만들어 내지 않습니다 — 위의 요건을 세어 '${esc(cues.label)}'(으)로만 적습니다.`, 'tip-d', '계산 기준과 한계')}</div>`);
}

/** 실거래 심층 지표 — 최고가 대비 현재, 평당가 24개월, 직거래·해제·매물 증감. */
function insightSection({ stat, delta, name, no }) {
  const label = stat.band === 'all' ? '전체 면적' : `${stat.band}㎡`;
  const ppy = stat.ppy.length > 1 ? RT.ppyChart(stat.ppy) : '<p class="note">평당가를 그릴 만큼 거래가 쌓이지 않았습니다(달마다 2건 이상 필요).</p>';
  const d1 = delta.d1 == null ? '' : `<span class="${delta.d1 > 0 ? 'up' : delta.d1 < 0 ? 'down' : ''}">${delta.d1 > 0 ? '+' : delta.d1 < 0 ? '−' : ''}${Math.abs(delta.d1)}</span>`;
  const d7 = delta.d7 == null ? '' : `<span class="${delta.d7 > 0 ? 'up' : delta.d7 < 0 ? 'down' : ''}">${delta.d7 > 0 ? '+' : delta.d7 < 0 ? '−' : ''}${Math.abs(delta.d7)}</span>`;
  const directLine = stat.directKnown
    ? `최근 6개월 거래 ${n(stat.directKnown)}건 중 직거래 ${n(stat.directN)}건`
    : '직거래 표시는 최근 6개월 신고분부터 확인됩니다';
  return sec(no, '실거래 심층 지표', `${label} · ${name}`,
    `<div class="rt-sig rt-sig4">
      <div><span class="k">최고가 (${label})</span><span class="v">${eok(stat.high.price)}</span><span class="d">${dDot(stat.high.date)} · ${stat.high.floor || '—'}층 ${n(stat.high.area, 1)}㎡</span></div>
      <div><span class="k">최고가 대비 현재</span><span class="v">${stat.fromHigh == null ? '—' : pct(stat.fromHigh, 1)}</span><span class="d">최근 6개월 중위 ${stat.cur ? eok(stat.cur) : '—'}</span></div>
      <div><span class="k">6개월 변동</span><span class="v">${stat.chg6 == null ? '—' : pct(stat.chg6, 1)}</span><span class="d">${stat.med6n}건 대 직전 6개월</span></div>
      <div><span class="k">평당가</span><span class="v">${stat.ppyNow ? `${n(stat.ppyNow)}만` : '—'}</span><span class="d">${stat.ppyNow ? `㎡당 ${n(Math.round(stat.ppyNow / 3.305785))}만 · ` : ''}최근 3개월 거래</span></div>
    </div>
    <div class="rt-chbox">${ppy}</div>
    <ul class="rt-facts">
      <li><span class="k">직거래·해제</span><b>${directLine}</b><i>계약해제 ${n(stat.cancelN)}건은 지표에서 제외</i></li>
      <li><span class="k">매물 증감</span><b>${delta.today == null ? '기록 없음' : `${n(delta.today)}건`} ${d1}</b><i>어제 대비 · 7일 ${d7 || '—'} · ${delta.days}일 기록</i></li>
    </ul>
    <div class="rt-fine">${tip(`최고가 대비 현재는 ${label} 최근 6개월 중위가를 전체 기간 최고 거래가로 나눈 값입니다. 평당가는 전용면적을 3.3㎡로 환산해 달마다 최근 3개월 거래의 중위를 이어 그립니다. 직거래 표시와 매물 증감은 국토부 신고분(직거래)·직방 호가 원장(매물 수)에서 오며, 신고가 늦어 비어 있을 수 있습니다.`, 'tip-d', '계산 기준')}</div>`);
}

/** 최근 거래 표 — 직거래 빼기 토글. 계약해제는 이미 빠져 있다(별도로 센다). */
function recentBlock(recent, { cancelled = 0, directN = 0 } = {}) {
  const chips = `<div class="chips" id="rt-recent-chips">
    <button type="button" data-f="all" class="on">전체 ${n(recent.length)}건</button>
    <button type="button" data-f="broker">직거래 빼기${directN ? ` (${n(directN)})` : ''}</button>
  </div>`;
  return `${chips}<div class="tw"><table class="tbl"><thead><tr><th>날짜</th><th class="r">전용</th><th class="r">층</th><th class="r">거래가</th><th class="r hide-m">평당</th><th class="hide-s">거래</th></tr></thead>
    <tbody id="rt-recent-body">${recentRows(recent, 'all')}</tbody></table></div>
    <p class="note">계약해제 ${n(cancelled)}건은 표에서 뺐습니다. 직거래 표시는 국토부 신고분의 최근 6개월 자료에서만 확인됩니다.</p>`;
}

function recentRows(list, filter) {
  const rows = filter === 'broker' ? list.filter((t) => t.direct !== 1) : list;
  if (!rows.length) return '<tr><td colspan="6" class="dimt">이 조건의 거래가 없습니다.</td></tr>';
  return rows.map((t) => `<tr><td class="dim">${dDot(t.date)}</td><td class="dim r">${n(t.area, 1)}㎡</td>
    <td class="dim r">${t.floor || '—'}</td><td class="n r">${eok(t.price)}</td>
    <td class="dim r hide-m">${n(Math.round(t.price / (t.area / 3.305785)))}만</td>
    <td class="hide-s">${t.direct === 1 ? '<span class="rt-tag">직거래</span>' : t.direct === 0 ? '<span class="dimt">중개</span>' : '<span class="dimt">—</span>'}</td></tr>`).join('');
}

function wireRecent(root, rows) {
  const chips = root.querySelector('#rt-recent-chips');
  const body = root.querySelector('#rt-recent-body');
  if (!chips || !body) return;
  const recent = rows.filter((t) => !t.cancel).slice(-12).reverse();
  chips.addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    chips.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    body.innerHTML = recentRows(recent, b.dataset.f);
  });
}

/** 호가·매물 추적 섹션 — 실거래와 같은 축에 호가를 놓고, 매물 한 건 한 건의 값을 펼친다. */
function trackSection({ detail, rows, name, code, umd, z, reg, p84, no = '01' }) {
  if (!detail) {
    return sec(no, '호가·매물 추적', '아직 기록 없음',
      `<div class="rt-cta">
        <b>${esc(name)}의 매물 호가를 매일 기록할 수 있습니다.</b>
        <p>♥를 누르면 이 단지가 <b>마이페이지 → 관심 아파트</b>에 들어가고, 그날부터 매물 한 건 한 건의 호가가 쌓입니다.</p>
        <button type="button" class="rt-cta-b" data-star="apt" data-code="${esc(code)}" data-apt="${esc(name)}" data-umd="${esc(umd || '')}" data-region="">♥ 관심 단지로 담기</button>
      </div>`);
  }
  const band = '84';
  const today = detail.days?.[detail.days.length - 1] || null;
  const a = today && today.A1 ? (today.A1[band] || today.A1.all) : null;
  const j = today && today.B1 ? today.B1.all : null;
  const act = (detail.ls || []).filter((l) => l.t === 'A1' && l.st === 'active');
  const gone = (detail.ls || []).filter((l) => l.t === 'A1' && l.st === 'gone');
  const gap = a && p84 ? (a.med / p84 - 1) * 100 : null;
  const chg = detail.days.length > 1 && detail.days[0].A1 ? (() => {
    const f = detail.days[0].A1[band] || detail.days[0].A1.all;
    return f && a && f.med ? (a.med / f.med - 1) * 100 : null;
  })() : null;
  const ev = RT.changes(detail, 6);
  return sec(no, '호가·매물 추적', `${a ? `매물 ${act.length}건 · ${dDot(detail.updated)}` : dDot(detail.updated)}`,
    `<div class="rt-sig rt-sig4">
      <div><span class="k">최저 호가</span><span class="v">${a ? eok(a.min) : '—'}</span><span class="d">${a ? a.n + '건 중' : ''}</span></div>
      <div><span class="k">중위 호가</span><span class="v">${a ? eok(a.med) : '—'}</span><span class="d">${chg == null ? '기록 시작' : `<span class="${chg > 0 ? 'up' : chg < 0 ? 'down' : ''}">${pct(chg, 1)}</span> · 첫 기록 대비`}</span></div>
      <div><span class="k">실거래 84㎡</span><span class="v">${p84 ? eok(p84) : '—'}</span><span class="d">${gap == null ? '' : `호가가 ${gap > 0 ? '+' : ''}${gap.toFixed(1)}%`}</span></div>
      <div><span class="k">전세 호가</span><span class="v">${j ? eok(j.med) : '—'}</span><span class="d">${j && a ? `전세가율 ${n(j.med / a.med * 100, 0)}%` : (j ? j.n + '건' : '기록 없음')}</span></div>
    </div>
    <div class="rt-chbox">${RT.priceChart({ days: detail.days, trade: 'A1', band, trades: rows, height: 250 })}</div>
    <h3 class="rt-h3">매물 <span>${act.length}건</span><i>· 사라짐 ${gone.length}건</i></h3>
    ${RT.listingsTable(detail, { trade: 'A1', band: '84', trades: rows })}
    ${ev.length ? `<h3 class="rt-h3">최근 변동</h3><ul class="rt-ev">${ev.map((e) => `<li class="${e.kind}"><span>${dDot(e.d)}</span><b>${esc(e.text)}</b></li>`).join('')}</ul>` : ''}
    <div class="rt-fine">${tip('호가는 직방 공개 매물 값입니다. 중개가 끝나거나 값을 바꿔 다시 올리면 앞 매물이 사라지고 새 매물로 잡힙니다. 실거래는 국토부 신고분이라 30일쯤 늦게 들어옵니다.', 'tip-d', '호가 기록 기준')}</div>`);
}

function wireTrack(root, detail) {
  const box = root.querySelector('#rt-track-trades');
  if (box && detail) {
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      const chartBox = root.querySelector('#rt-track-chart');
      const band = b.dataset.band || '84';
      chartBox.innerHTML = RT.priceChart({ days: detail.days, trade: b.dataset.t, band, height: 240 });
    });
  }
}

function highlightTrackCta(root) {
  const c = root.querySelector('.rt-cta-b');
  if (c) c.classList.add('pulse');
}

// ---------- 도우미 ----------
/** 실거래 평탄화 — apt/<code>.json(전 기간)을 쓰고, 최근 6개월 직거래 여부는 recent/<code>.json 에서 붙인다.
 *  apt 파일에는 직거래 항목이 없어(2026-12 기준) 최근 6개월만 알 수 있다 — 없는 기간은 null 로 둔다. */
function flatten(aptData, recent) {
  const direct = new Map();
  if (Array.isArray(recent)) {
    for (const r of recent) {
      const [date, , , area, floor, price, , , , dr] = r;
      if (!date) continue;
      direct.set(`${date}|${+area}|${+floor || 0}|${+price}`, +dr ? 1 : 0);
    }
  }
  const out = [];
  if (aptData && typeof aptData === 'object') {
    for (const [apt, rows] of Object.entries(aptData)) {
      for (const r of rows) {
        const [date, area, floor, price, cancel, , umd] = r;
        if (!date || !price) continue;
        out.push({ date, apt, umd, area: +area, floor: +floor || null, price: +price, cancel: +cancel || 0,
          direct: direct.has(`${date}|${+area}|${+floor || 0}|${+price}`) ? direct.get(`${date}|${+area}|${+floor || 0}|${+price}`) : null });
      }
    }
  } else if (Array.isArray(recent)) {
    for (const r of recent) {
      const [date, apt, umd, area, floor, price, , cancel, , dr] = r;
      if (!date || !price) continue;
      out.push({ date, apt, umd, area: +area, floor: +floor || null, price: +price, cancel: +cancel || 0, direct: +dr ? 1 : 0 });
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

function dShort(d) { return d ? dDot(d) : '—'; }


// ---------- 전월세 · 개발·인구 (2차 메뉴 화면) ----------
function rentSection(region, rentR, rent) {
  if (!rentR) return `<div data-vs="rent">${sec('01', '전월세', '', empty('전월세 없음'))}</div>`;
  const peers = (rent?.regions || []).filter((r) => r.group === rentR.group && r.ratio84 != null).sort((a, b) => b.ratio84 - a.ratio84);
  const max = Math.max(...peers.map((r) => r.ratio84), 1);
  const gap = rentR.sale84 && rentR.jeonse84 ? rentR.sale84 - rentR.jeonse84 : null;
  const kpi = `<div class="rt-sig">
      <div><span class="k">전세 84㎡</span><span class="v" data-roll="${eok(rentR.jeonse84)}">0</span><span class="d">매매 ${eok(rentR.sale84)}</span></div>
      <div><span class="k">전세가율 84㎡</span><span class="v" data-roll="${pct(rentR.ratio84, 1, false)}">0</span><span class="d">59㎡ ${rentR.ratio59 == null ? '—' : pct(rentR.ratio59, 1, false)}</span></div>
      <div><span class="k">매매–전세 차이</span><span class="v" data-roll="${gap == null ? '—' : eok(gap)}">0</span><span class="d"></span></div>
      <div><span class="k">월세 비중</span><span class="v" data-roll="${pct(rentR.wolse_share, 1, false)}">0</span><span class="d">갱신 ${pct(rentR.renewal_share, 1, false)} · 계약 ${n(rentR.n)}건</span></div>
    </div>`;
  const rank = peers.map((r, i) => `<tr class="${r.code === region.code ? 'me' : ''}"><td class="dim">${i + 1}</td>
      <td><a href="#/hood/r/${r.code}?v=rent"><span class="nm">${esc(r.name)}</span></a></td>
      <td class="r n">${eok(r.jeonse84)}</td><td class="r n">${eok(r.sale84)}</td>
      <td class="r n">${pct(r.ratio84, 1, false)}</td>
      <td class="hide-m"><div class="rt-rbar"><i style="width:${(r.ratio84 / max * 100).toFixed(1)}%"></i></div></td></tr>`).join('');
  return `<div data-vs="rent">${sec('01', `${esc(region.name)} 전월세`, '국토교통부 전월세 실거래', `${kpi}
    `)}
    ${sec('02', `${esc(rentR.group_label)} 전세가율 순위`, `${peers.length}곳 · 84㎡`, `<div class="tw"><table class="tbl rt-rank">
      <thead><tr><th></th><th>지역</th><th class="r">전세</th><th class="r">매매</th><th class="r">전세가율</th><th class="hide-m"></th></tr></thead>
      <tbody>${rank}</tbody></table></div>`)}</div>`;
}

function devSection(region, ctx) {
  const stages = ctx.dev?.stages || [];
  const list = (ctx.dev?.projects || []).filter((p) => String(p.region) === String(region.code))
    .sort((a, b) => (b.stage_index || 0) - (a.stage_index || 0));
  const proj = list.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th>사업명</th><th>동</th><th>유형</th><th>단계</th><th class="r hide-m">기존 세대</th><th class="r hide-m">계획 세대</th></tr></thead>
      <tbody>${list.map((p) => `<tr><td><span class="nm">${esc(p.name)}</span><div class="sub">${esc(p.kind || '')}${p.source?.url ? ` · <a href="${esc(p.source.url)}" target="_blank" rel="noopener">원문</a>` : ''}</div></td>
        <td class="dim">${esc(p.dong || '')}</td><td class="dim">${esc(p.type || '')}</td>
        <td><div class="rt-stage" title="${esc(p.stage)}">${stages.map((_, i) => `<i class="${i <= (p.stage_index ?? -1) ? 'on' : ''}"></i>`).join('')}</div><div class="sub">${esc(p.stage)}</div></td>
        <td class="n r hide-m">${p.old_households ? n(p.old_households) : '—'}</td><td class="n r hide-m">${p.units ? n(p.units) : '—'}</td></tr>`).join('')}</tbody></table></div>`
    : empty('정비사업 없음');
  const popR = ctx.pop?.regions?.[region.code];
  const dongRows = Object.values(ctx.pop?.dongs?.[region.code]?.dongs || {}).filter((d) => d.pop?.length > 1 && d.pop[0])
    .map((d) => ({ name: d.name, last: d.pop[d.pop.length - 1], hh: d.hh?.[d.hh.length - 1], chg: (d.pop[d.pop.length - 1] / d.pop[0] - 1) * 100 }))
    .sort((a, b) => b.last - a.last);
  const popFlow = popR?.pop?.length ? `<div class="ms-flow wide">${flowBars(ctx.pop.months, popR.pop, { height: 72 })}<span class="ms-cap">${esc(region.name)} 주민등록 인구 · 세대 ${popR.hh ? n(popR.hh[popR.hh.length - 1]) : '—'}</span></div>` : '';
  const dongTbl = dongRows.length ? `<div class="tw"><table class="tbl">
      <thead><tr><th>동</th><th class="r">인구</th><th class="r hide-m">세대</th><th class="r">12개월</th></tr></thead>
      <tbody>${dongRows.map((d) => `<tr><td><span class="nm">${esc(d.name)}</span></td><td class="n r">${n(d.last)}</td><td class="n r hide-m">${d.hh ? n(d.hh) : '—'}</td>
        <td class="n r"><span class="${d.chg > 0 ? 'up' : d.chg < 0 ? 'down' : ''}">${pct(d.chg, 1)}</span></td></tr>`).join('')}</tbody></table></div>` : empty('인구 없음');
  return `<div data-vs="dev">${sec('01', `${esc(region.name)} 정비사업`, `${list.length}건 · 서울시 정비사업 추진현황`, proj)}
    ${sec('02', `${esc(region.name)} 인구`, '행정안전부 주민등록', popFlow + dongTbl)}</div>`;
}

// ---------- 지도 색 레이어용 동별 값 ----------
/** 법정동별: 시세(84㎡ 6개월 중위) · 평당가 · 1년 변동 · 거래량(3개월). 표본이 5건 미만이면 비운다. */
function dongMetrics(trades) {
  const today = todayStr();
  const cut6 = shiftMonths(today, -6), cut12 = shiftMonths(today, -12), cut18 = shiftMonths(today, -18), cut3 = shiftMonths(today, -3);
  const ok = trades.filter((t) => !t.cancel && t.umd && t.price > 0);
  const is84 = (t) => t.area >= 80 && t.area <= 95;
  const by = (list) => { const m = {}; list.forEach((t) => { (m[t.umd] ||= []).push(t); }); return m; };
  const med = (list, f) => (list.length >= 5 ? Math.round(median(list.map(f))) : null);
  const now84 = by(ok.filter((t) => is84(t) && t.date >= cut6));
  const old84 = by(ok.filter((t) => is84(t) && t.date >= cut18 && t.date < cut12));
  const all6 = by(ok.filter((t) => t.area >= 40 && t.area <= 150 && t.date >= cut6));
  const last3 = by(ok.filter((t) => t.date >= cut3));
  const out = { price: {}, ppy: {}, yoy: {}, vol: {} };
  for (const u of Object.keys(by(ok))) {
    const p = med(now84[u] || [], (t) => t.price);
    const q = med(old84[u] || [], (t) => t.price);
    out.price[u] = p;
    out.ppy[u] = med(all6[u] || [], (t) => t.price / (t.area / 3.305785));
    out.yoy[u] = p && q ? (p / q - 1) * 100 : null;
    out.vol[u] = (last3[u] || []).length || null;
  }
  return out;
}

// ---------- 단지 매매·전세 통합 차트 ----------
const DUAL_WIN = 90; // 일 — 한 점은 그날까지 90일 거래의 중위가
const DAY = 86400000;
const toMs = (d) => Date.parse(`${d}T00:00:00Z`);
const toYmd = (ms) => new Date(ms).toISOString().slice(0, 10);
/** 매월 말(마지막 점은 마지막 거래일)마다 최근 90일 중위가. 90일 안에 거래가 2건 미만이면 비운다. */
function dualSeries(sale, jeon, band) {
  const prep = (rows) => rows.filter((t) => !t.cancel && t.price && inBand(t.area, band)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const S = prep(sale), J = prep(jeon);
  const all = [...S, ...J];
  if (!all.length) return [];
  const first = all.reduce((m, t) => (t.date < m ? t.date : m), all[0].date);
  const last = all.reduce((m, t) => (t.date > m ? t.date : m), all[0].date);
  const at = (rows, key) => {
    const lo = toYmd(toMs(key) - (DUAL_WIN - 1) * DAY);
    const w = rows.filter((t) => t.date <= key && t.date >= lo);
    return w.length >= 2 ? { v: Math.round(median(w.map((t) => t.price))), n: w.length } : null;
  };
  const keys = [];
  let y = +first.slice(0, 4), m = +first.slice(5, 7);
  for (;;) {
    const end = toYmd(Date.UTC(y, m, 0)); // 그 달 마지막 날
    if (end >= last) { keys.push(last); break; }
    keys.push(end);
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return keys.map((d) => {
    const s = at(S, d), j = at(J, d);
    return { d, s: s?.v ?? null, ns: s?.n || 0, j: j?.v ?? null, nj: j?.n || 0 };
  }).filter((p) => p.s !== null || p.j !== null);
}

function drawDual(box, sumBox, pts) {
  const hasS = pts.filter((p) => p.s !== null).length >= 2;
  const hasJ = pts.filter((p) => p.j !== null).length >= 2;
  if (!hasS && !hasJ) {
    box.innerHTML = '<div class="empty">이 면적대는 90일 안에 2건 이상 거래된 달이 적어 선을 그릴 수 없습니다. 다른 면적대를 골라 보세요.</div>';
    sumBox.innerHTML = '';
    return;
  }
  const W = Math.max(320, box.clientWidth || 800), H = 320, L = 8, R = 62, T = 14, B = 26;
  const vals = pts.flatMap((p) => [p.s, p.j]).filter((v) => v !== null);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.1 || hi * 0.05; lo = Math.max(0, lo - pad); hi += pad;
  const t0 = toMs(pts[0].d), t1 = toMs(pts[pts.length - 1].d) || t0 + 1;
  const X = (d) => L + (toMs(d) - t0) / Math.max(1, t1 - t0) * (W - L - R);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const line = (key) => {
    let d = '', pen = false;
    for (const p of pts) {
      if (p[key] === null) { pen = false; continue; }
      d += `${pen ? 'L' : 'M'}${X(p.d).toFixed(1)} ${Y(p[key]).toFixed(1)}`; pen = true;
    }
    return d;
  };
  // 두 선 사이(갭) 면 — 두 값이 모두 있는 구간만
  const both = pts.filter((p) => p.s !== null && p.j !== null);
  const gap = both.length >= 2
    ? `<path d="M${both.map((p) => `${X(p.d).toFixed(1)} ${Y(p.s).toFixed(1)}`).join('L')}L${[...both].reverse().map((p) => `${X(p.d).toFixed(1)} ${Y(p.j).toFixed(1)}`).join('L')}Z" fill="var(--ink)" fill-opacity="0.06"/>` : '';
  const ticks = Array.from({ length: 5 }, (_, i) => lo + (hi - lo) * i / 4);
  const xl = [];
  const step = Math.max(1, Math.round(pts.length / 6));
  pts.forEach((p, i) => { if (i % step === 0 || i === pts.length - 1) xl.push(p); });
  const lastS = [...pts].reverse().find((p) => p.s !== null), lastJ = [...pts].reverse().find((p) => p.j !== null);
  box.style.position = 'relative';
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="매매가와 전세가 추이">
    ${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="var(--hair2)"/><text x="${W - R + 6}" y="${(Y(v) + 4).toFixed(1)}" font-size="11" fill="var(--sub)">${eok(Math.round(v), true)}</text>`).join('')}
    ${xl.map((p) => `<text x="${X(p.d).toFixed(1)}" y="${H - 8}" font-size="11" fill="var(--sub)" text-anchor="${X(p.d) < 24 ? 'start' : 'middle'}">${p.d.slice(2, 4)}.${p.d.slice(5, 7)}</text>`).join('')}
    ${gap}
    ${hasJ ? `<path d="${line('j')}" fill="none" stroke="var(--sub)" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round"/>` : ''}
    ${hasS ? `<path d="${line('s')}" fill="none" stroke="var(--ink)" stroke-width="2.4" stroke-linejoin="round"/>` : ''}
    ${lastS ? `<circle cx="${X(lastS.d).toFixed(1)}" cy="${Y(lastS.s).toFixed(1)}" r="3.5" fill="var(--ink)"/><text x="${(X(lastS.d) - 2).toFixed(1)}" y="${(Y(lastS.s) - 9).toFixed(1)}" font-size="12" font-weight="800" fill="var(--ink)" text-anchor="end">매매</text>` : ''}
    ${lastJ ? `<circle cx="${X(lastJ.d).toFixed(1)}" cy="${Y(lastJ.j).toFixed(1)}" r="3.5" fill="var(--sub)"/><text x="${(X(lastJ.d) - 2).toFixed(1)}" y="${(Y(lastJ.j) + 18).toFixed(1)}" font-size="12" font-weight="800" fill="var(--sub)" text-anchor="end">전세</text>` : ''}
    <line class="dc-v" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--ink)" stroke-opacity=".35" visibility="hidden"/>
  </svg><div class="dc-tip" hidden></div>`;
  const svg = box.querySelector('svg'), vl = svg.querySelector('.dc-v'), tipEl = box.querySelector('.dc-tip');
  svg.addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width * W;
    let best = pts[0];
    for (const p of pts) if (Math.abs(X(p.d) - x) < Math.abs(X(best.d) - x)) best = p;
    const bx = X(best.d);
    vl.setAttribute('x1', bx); vl.setAttribute('x2', bx); vl.setAttribute('visibility', 'visible');
    const ratio = best.s && best.j ? `<div>전세가율 ${pct(best.j / best.s * 100, 1, false)}</div>` : '';
    tipEl.hidden = false;
    tipEl.innerHTML = `<b>${dDot(best.d)}</b><div>매매 ${best.s ? `${eok(best.s)} <i>${best.ns}건</i>` : '—'}</div><div>전세 ${best.j ? `${eok(best.j)} <i>${best.nj}건</i>` : '—'}</div>${ratio}`;
    tipEl.style.left = `${Math.min(r.width - 150, Math.max(0, bx / W * r.width + 10))}px`;
  });
  svg.addEventListener('pointerleave', () => { vl.setAttribute('visibility', 'hidden'); tipEl.hidden = true; });
  const cur = [...pts].reverse().find((p) => p.s !== null && p.j !== null);
  sumBox.innerHTML = cur ? `<div class="rt-sig" style="margin-top:14px">
      <div><span class="k">매매 중위</span><span class="v">${eok(cur.s)}</span><span class="d">${dDot(cur.d)} 기준 90일 · ${cur.ns}건</span></div>
      <div><span class="k">전세 중위</span><span class="v">${eok(cur.j)}</span><span class="d">90일 · ${cur.nj}건</span></div>
      <div><span class="k">전세가율</span><span class="v">${pct(cur.j / cur.s * 100, 1, false)}</span><span class="d">전세 ÷ 매매</span></div>
      <div><span class="k">매매−전세</span><span class="v">${eok(cur.s - cur.j)}</span><span class="d">단순 차이 · 갭</span></div></div>`
    : '<p class="note" style="margin-top:10px">매매와 전세가 같은 시점에 모두 90일 2건 이상 거래된 달이 아직 없어 전세가율은 계산하지 않았습니다.</p>';
}

// ---------- 단지 주변 비교 ----------
/** 같은 구의 단지를 이 단지의 84㎡(또는 가장 거래가 많은 면적대) 최근 6개월 중위가와 견준다.
 *  좌표가 있는 단지가 적어(약 2%) 거리 대신 '같은 법정동 → 같은 구, 가격이 가까운 순'으로 고른다. */
function nearbySection(region, trades, name, umd, infoOf, specOf) {
  const all = complexRows(region, trades, null, infoOf, specOf);
  const me = all.find((r) => r.apt === name && r.umd === umd) || all.find((r) => r.apt === name);
  if (!me) return null;
  const key = me.bands['84'] ? '84' : (me.bands.all ? 'all' : null);
  if (!key || !me.bands[key]) return null;
  const label = key === '84' ? '84㎡' : '전체 면적';
  const base = me.bands[key];
  const peers = all.filter((r) => r !== me && r.bands[key] && r.bandN[key] >= 2)
    .map((r) => ({ ...r, same: r.umd === me.umd, gap: Math.abs(r.bands[key] / base - 1) }))
    .sort((a, b) => (a.same === b.same ? a.gap - b.gap : a.same ? -1 : 1))
    .slice(0, 8);
  if (peers.length < 2) return null;
  const list = [{ ...me, me: true }, ...peers].sort((a, b) => b.bands[key] - a.bands[key]);
  const max = Math.max(...list.map((r) => r.bands[key]));
  const href = (r) => `#/hood/a/${r.code}/${encodeURIComponent(r.apt)}?u=${encodeURIComponent(r.umd || '')}`;
  const diff = (r) => (r.me ? '이 단지' : `${r.bands[key] >= base ? '+' : '−'}${n(Math.abs(r.bands[key] / base - 1) * 100, 0)}%`);
  const html = `<div class="tw"><table class="tbl rt-near">
    <thead><tr><th>단지</th><th>${label} 최근 6개월 중위</th><th class="r">이 단지 대비</th><th class="r hide-s">평당</th><th class="r hide-m">준공</th><th class="r hide-m">세대</th><th class="r hide-s">6개월 거래</th></tr></thead>
    <tbody>${list.map((r) => `<tr class="${r.me ? 'me' : ''}">
      <td>${r.me ? `<span class="nm">${esc(r.apt)}</span>` : `<a href="${href(r)}"><span class="nm">${esc(r.apt)}</span></a>`}<div class="sub">${esc(r.umd || '')}</div></td>
      <td><div class="rt-nbar"><b class="n">${eok(r.bands[key])}</b><i style="width:${(r.bands[key] / max * 100).toFixed(1)}%;opacity:${r.me ? 1 : 0.28}"></i></div></td>
      <td class="n r">${diff(r)}</td>
      <td class="dim r hide-s">${key === '84' ? `${n(Math.round(r.bands[key] / (84 / 3.305785)))}만` : '—'}</td>
      <td class="dim r hide-m">${r.year || '—'}</td><td class="dim r hide-m">${r.units ? n(r.units) : '—'}</td>
      <td class="dim r hide-s">${r.bandN[key]}건</td></tr>`).join('')}</tbody></table></div>
    <div class="rt-fine" style="margin-top:10px">${tip(`국토교통부 아파트 매매 실거래 기준입니다. 같은 법정동 단지를 먼저, 그다음 같은 ${esc(region.name)}에서 가격이 가까운 단지를 고릅니다(좌표가 없는 단지가 많아 거리 순은 쓰지 않습니다). 최근 6개월 ${label} 거래가 2건 이상인 단지만 올립니다.`, 'tip-d', '비교 기준')}</div>`;
  return { html, sub: `${esc(region.name)} · ${label} 최근 6개월` };
}

// ---------- 단지 평형별 시세 ----------
/** 전용면적을 반올림한 평형(㎡)별로 거래 수·최근 6개월 중위가·직전 6개월 대비·최근 거래·최고가를 모은다. 거래 1건뿐인 평형은 중위가 대신 그 거래를 쓴다. */
function sizeSection(rows) {
  if (!rows.length) return null;
  const lastD = rows[rows.length - 1].date;
  const c6 = shiftMonths(lastD, -6), c12 = shiftMonths(lastD, -12);
  const by = new Map();
  for (const t of rows) { const k = Math.round(t.area); if (!by.has(k)) by.set(k, []); by.get(k).push(t); }
  const list = [...by.entries()].map(([a, ts]) => {
    const cur = ts.filter((t) => t.date > c6).map((t) => t.price);
    const prev = ts.filter((t) => t.date > c12 && t.date <= c6).map((t) => t.price);
    const lastT = ts[ts.length - 1];
    const hi = ts.reduce((m, t) => (t.price > m.price ? t : m), ts[0]);
    return { a, n: ts.length, m: cur.length >= 2 ? Math.round(median(cur)) : null, nc: cur.length,
      chg: cur.length >= 2 && prev.length >= 2 ? (median(cur) / median(prev) - 1) * 100 : null, lastT, hi };
  }).sort((x, y) => x.a - y.a);
  const html = `<div class="tw"><table class="tbl">
    <thead><tr><th>전용</th><th class="r">최근 6개월 중위</th><th class="r hide-s">직전 6개월 대비</th><th class="r">최근 거래</th><th class="r hide-m">최고가</th><th class="r hide-s">전체 거래</th></tr></thead>
    <tbody>${list.map((r) => `<tr><td><span class="nm">${r.a}㎡</span><div class="sub">${n(r.a / 3.305785, 0)}평</div></td>
      <td class="n r">${r.m ? eok(r.m) : '—'}${r.nc ? `<div class="sub">${r.nc}건</div>` : '<div class="sub">거래 적음</div>'}</td>
      <td class="n r hide-s">${r.chg === null ? '—' : pctS(r.chg, 1)}</td>
      <td class="n r">${eok(r.lastT.price)}<div class="sub">${dDot(r.lastT.date)} · ${r.lastT.floor || '—'}층</div></td>
      <td class="dim r hide-m">${eok(r.hi.price)}<div class="sub">${dDot(r.hi.date)}</div></td>
      <td class="dim r hide-s">${r.n}건</td></tr>`).join('')}</tbody></table></div>
    <div class="rt-fine" style="margin-top:10px">${tip('국토교통부 아파트 매매 실거래 기준입니다. 전용면적을 반올림해 묶었고 해제된 거래는 뺐습니다. 최근 6개월 거래가 2건 미만이면 중위가를 계산하지 않고, 직전 6개월에도 2건 이상 있어야 변동률을 냅니다.', 'tip-d', '계산 기준')}</div>`;
  return { html, sub: `${list.length}개 평형 · 기준 ${dDot(lastD)}` };
}
