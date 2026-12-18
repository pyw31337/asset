// 지도 — 카카오 지도(한국어 지명·도로·철도) 위에 동 경계·가격 배지·보조지표 레이어를 얹는다.
// 카카오 SDK를 못 받으면 저장소 경계(SVG)로 자동 대체한다.
//
//  · 기본 지도: 카카오 지도(ROADMAP). 위성은 HYBRID.
//  · 배지: 네이버 부동산식 알약(동 이름 + 84㎡ 중위가). 줌·겹침에 따라 라벨만 접는다.
//  · 키: <meta name="kakao-js-key"> — 배포 워크플로(.github/workflows/pages.yml)가 빌드 시 주입한다.
//    (JavaScript 키. REST 키와는 별개다. 코드·저장소에는 키 값을 두지 않는다.)
import { esc, n, pct, eok, cssv } from './fmt.js';

// 카카오 지도 JavaScript SDK. autoload=false 로 받아 kakao.maps.load() 로 초기화한다.
const SDK_BASE = 'https://dapi.kakao.com/v2/maps/sdk.js?appkey=';

let kakaoP = null;
function loadKakao() {
  if (window.kakao?.maps?.Map) return Promise.resolve(window.kakao.maps);
  if (kakaoP) return kakaoP;
  kakaoP = new Promise((resolve, reject) => {
    const key = document.querySelector('meta[name="kakao-js-key"]')?.content?.trim();
    if (!key) { reject(new Error('kakao key missing')); return; }
    const s = document.createElement('script');
    s.src = SDK_BASE + encodeURIComponent(key) + '&libraries=services&autoload=false';
    s.async = true;
    s.onload = () => {
      try {
        if (!window.kakao?.maps?.load) { reject(new Error('kakao sdk incomplete')); return; }
        window.kakao.maps.load(() => {
          if (window.kakao?.maps?.Map) resolve(window.kakao.maps);
          else reject(new Error('kakao maps missing'));
        });
      } catch (e) { reject(e); }
    };
    s.onerror = () => reject(new Error('kakao sdk load failed'));
    document.head.appendChild(s);
    setTimeout(() => { if (!window.kakao?.maps?.Map) reject(new Error('kakao timeout')); }, 9000);
  });
  // 실패하면 캐시를 비워 다음 호출이 다시 시도하게 한다(거부는 그대로 호출자에게 전달).
  kakaoP.catch(() => { kakaoP = null; });
  return kakaoP;
}

// 데이터 좌표는 [경도, 위도] 순서. 카카오 LatLng(위도, 경도)로 바꾼다.
const ll = ([lon, lat]) => new kakao.maps.LatLng(lat, lon);
// 카카오 레벨 ↔ 기존 줌 근사 변환 (레벨 = 19 - 줌). declutter 임계값·초기 배율을 기존 기준으로 재사용하기 위함.
// (카카오 레벨 1~14, 숫자가 작을수록 확대. 기존 줌 13 ≈ 레벨 6, 줌 15 ≈ 레벨 4.)
const zoomOf = (level) => 19 - level;

function rate(pop) {
  if (!pop || pop.length < 2) return null;
  const a = pop[0], b = pop[pop.length - 1];
  if (!a || !b) return null;
  return (b / a - 1) * 100;
}
function mom(pop) {
  if (!pop || pop.length < 2) return null;
  const a = pop[pop.length - 2], b = pop[pop.length - 1];
  if (!a || !b) return null;
  return { delta: b - a, pct: (b / a - 1) * 100 };
}
function tint(v, cap = 3) {
  if (v === null || v === undefined) return null;
  const a = Math.min(1, Math.abs(v) / cap);
  return v >= 0 ? `rgba(217,45,32,${(0.05 + a * 0.3).toFixed(3)})` : `rgba(21,112,239,${(0.05 + a * 0.3).toFixed(3)})`;
}

// ---------- 색 레이어 ----------
// 수준(시세·평당가·거래량)은 잉크 농도로, 변화(1년 변동·인구 증감)는 상승 빨강/하락 파랑으로만 칠한다(디자인 규칙: 색은 오르내림에만).
export const METRICS = [
  ['price', '시세', 'level'], ['ppy', '평당가', 'level'], ['yoy', '1년 변동', 'diverge'],
  ['vol', '거래량', 'level'], ['pop', '인구 증감', 'diverge'],
];
const METRIC_TEXT = {
  price: (v) => eok(v, true), ppy: (v) => `${n(Math.round(v))}만`, yoy: (v) => pct(v, 1),
  vol: (v) => `${n(v)}건`, pop: (v) => pct(v, 1),
};
const METRIC_NOTE = {
  price: '84㎡ 최근 6개월 중위', ppy: '최근 6개월 평당가 중위', yoy: '84㎡ 최근 6개월 ÷ 1년 전 같은 기간',
  vol: '최근 3개월 거래 건수', pop: '주민등록 인구 12개월',
};
/** 동별 값 → 칠하는 법. values: { 동이름: 숫자 } */
function metricPainter(key, values) {
  const kind = (METRICS.find((m) => m[0] === key) || [])[2];
  const vs = Object.values(values).filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  if (!kind || !vs.length) return null;
  const min = Math.min(...vs), max = Math.max(...vs);
  const cap = Math.max(3, ...vs.map((v) => Math.abs(v)));
  const at = (v) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return null;
    if (kind === 'level') {
      const t = max === min ? 0.5 : (v - min) / (max - min);
      return { color: 'ink', opacity: 0.05 + t * 0.3, text: METRIC_TEXT[key](v) };
    }
    return { color: v >= 0 ? 'up' : 'down', opacity: 0.1 + Math.min(1, Math.abs(v) / cap) * 0.3, text: METRIC_TEXT[key](v) };
  };
  return { at, kind, min, max, note: METRIC_NOTE[key], fmt: METRIC_TEXT[key], n: vs.length };
}

// ---------- 진입점 ----------
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

/* 단지 썸네일 — 미리 만든 지도 이미지가 없는 단지를 위해, 브라우저에서 카카오 키워드 검색으로 위치를 찾아
 * 작은 정적 지도를 그린다. 위치는 이 브라우저에만 저장하고(localStorage), 못 찾으면 false 를 돌려 호출자가 도식으로 둔다.
 * 단지명이 겹쳐 엉뚱한 곳이 잡히지 않도록 '동 이름이 주소에 들어 있는 첫 결과'만 쓴다. */
const GEO_KEY = 'lets.aptgeo.v1';
const readGeo = () => { try { return JSON.parse(localStorage.getItem(GEO_KEY) || '{}'); } catch (e) { return {}; } };
let geoQueue = Promise.resolve();
export function liveThumb(box, { query, umd = '', level = 4 }) {
  const run = async () => {
    const maps = await loadKakao();
    const cache = readGeo();
    let pos = cache[query];
    if (pos === undefined) {
      pos = await new Promise((resolve) => {
        try {
          new maps.services.Places().keywordSearch(query, (res, status) => {
            if (status !== maps.services.Status.OK || !res?.length) { resolve(null); return; }
            const hit = res.find((r) => !umd || String(r.address_name || '').includes(umd) || String(r.road_address_name || '').includes(umd));
            resolve(hit ? [Number(hit.y), Number(hit.x)] : null);
          });
        } catch (e) { resolve(undefined); }
      });
      if (pos === undefined) return false; // 검색 도구를 못 썼으면 기록하지 않고 다음에 다시 시도
      try { localStorage.setItem(GEO_KEY, JSON.stringify({ ...readGeo(), [query]: pos })); } catch (e) { /* 저장 불가는 무시 */ }
    }
    if (!pos) return false;
    box.innerHTML = '';
    new maps.StaticMap(box, { center: new maps.LatLng(pos[0], pos[1]), level, marker: true });
    return true;
  };
  // 한 번에 하나씩 — 목록이 길어도 검색 요청이 몰리지 않게 한다.
  const p = geoQueue.then(() => run().catch(() => false));
  geoQueue = p.then(() => new Promise((r) => setTimeout(r, 150)));
  return p;
}

export async function mountMap(box, ctx) {
  // SDK를 받는 동안(최대 9초) 빈 박스 대신 높이가 맞는 스켈레톤을 먼저 보여준다.
  // mountKakao()/mountFallback()이 box를 통째로 갈아끼우므로, 스켈레톤은 여기서만 둔다.
  box.innerHTML = '<div class="mapwrap tilemap mapskeleton" role="status" aria-label="지도를 불러오는 중"><div class="mapskel-bar"></div><span class="mapskel-note">지도를 불러오는 중…</span></div>';
  try {
    await loadKakao();
    return await mountKakao(box, ctx);
  } catch (e) {
    console.warn('[map] 카카오 지도를 열지 못해 경계 도면으로 대체합니다', e);
    return mountFallback(box, ctx);
  }
}

// ---------- 카카오 지도 ----------
async function mountKakao(box, ctx) {
  const {
    bounds, population, dev, regionCode, regionLabel, umd, layers, metro,
    aptsByDong = {}, aptPoints = [], onPick, initialView,
  } = ctx;
  const sgg = (bounds?.sgg || []).filter((s) => s.legal);
  const region = sgg.find((s) => s.legal === regionCode) || null;
  const dongs = bounds?.dong?.[regionCode] || [];
  const dongPop = population?.dongs?.[regionCode]?.dongs || {};
  const regionPop = population?.regions || {};
  const projects = (dev?.projects || []).filter((p) => p.lat && p.lon);
  const rail = (dev?.rail || []).filter((r) => r.lat && r.lon);
  const near = region
    ? (s) => s.lat > region.bbox[1] - 0.045 && s.lat < region.bbox[3] + 0.045
        && s.lon > region.bbox[0] - 0.045 && s.lon < region.bbox[2] + 0.045
    : () => true;
  const stations = (metro?.stations || []).filter((s) => s.lat && s.lon && near(s));

  let selected = umd && dongs.some((d) => d.name === umd) ? umd : null;
  let baseKey = 'roadmap';
  const legalOfK = (nm) => (ctx.legalOf ? ctx.legalOf(nm) : nm);
  let painter = null;
  const buildPainter = () => {
    const key = layers.metric;
    if (!key) { painter = null; return; }
    const vals = {};
    for (const d of dongs) {
      vals[d.name] = key === 'pop' ? rate(dongPop[d.name]?.pop) : (ctx.metrics?.[key]?.[legalOfK(d.name)] ?? ctx.metrics?.[key]?.[d.name] ?? null);
    }
    painter = metricPainter(key, vals);
    painter && (painter.vals = vals);
  };
  const paintAt = (name) => (painter ? painter.at(painter.vals[name]) : null);
  buildPainter();

  box.innerHTML = `<div class="mapwrap tilemap" data-base="roadmap">
      <div class="lmap" role="application" aria-label="${esc(regionLabel || '내 동네')} 지도"></div>
      <div class="mapctl" role="group" aria-label="지도 조작">
        <button type="button" data-z="in" aria-label="확대">+</button>
        <button type="button" data-z="out" aria-label="축소">−</button>
        <button type="button" data-z="home" aria-label="내 동네로"><span>내 동네</span></button>
      </div>
      <div class="mapstyle" role="group" aria-label="지도 스타일">
        <button type="button" data-base="roadmap" class="on">지도</button>
        <button type="button" data-base="hybrid">위성</button>
      </div>
      <div class="mapchips" id="mapchips" hidden></div>
      <div class="maptip" id="maptip" hidden></div>
    </div>`;
  const wrap = box.querySelector('.mapwrap');
  const el = box.querySelector('.lmap');
  const chips = box.querySelector('#mapchips');

  // 레이아웃(폭·높이)이 확정된 뒤에 지도를 만든다 — 0×0 에서 만들면 타일 원점이 어긋난다
  await nextFrame();

  const center = region?.center || [126.888, 37.525];
  const map = new kakao.maps.Map(el, {
    center: ll(center),
    level: 6,
    mapTypeId: kakao.maps.MapTypeId.ROADMAP,
  });
  map.setMinLevel(1);
  map.setMaxLevel(12);
  const zoom = () => zoomOf(map.getLevel());

  // 커스텀 오버레이 — 기존 divIcon(iconSize 0, iconAnchor 0,0)과 동일하게,
  // 내용의 왼쪽 위를 좌표에 맞춘다(xAnchor 0, yAnchor 0). 내용은 position:relative 로 두고
  // 안쪽 .dot/.lb(absolute)가 그 기준으로 붙게 한다. asset.css는 건드리지 않는다.
  function overlayAt(lat, lon, cls, html, { z = 400, clickable = true } = {}) {
    const node = document.createElement('div');
    node.className = cls;
    node.style.position = 'relative';
    node.innerHTML = html;
    const ov = new kakao.maps.CustomOverlay({
      map,
      position: new kakao.maps.LatLng(lat, lon),
      content: node,
      xAnchor: 0,
      yAnchor: 0,
      zIndex: z,
      clickable,
    });
    ov._el = node;
    return ov;
  }
  const ringPath = (rings) => rings.map((ring) => ring.map(([lon, lat]) => new kakao.maps.LatLng(lat, lon)));

  // ---------- 경계 ----------
  const styleFor = (name) => {
    const on = selected === name;
    const dp = dongPop[name];
    const m = paintAt(name);
    return {
      strokeColor: on ? cssv('--ink', '#111') : cssv('--sub', '#55554F'),
      strokeWeight: on ? 1.6 : 1,
      strokeOpacity: on ? 0.7 : 0.28,
      strokeStyle: on ? 'solid' : 'shortdash',
      fillColor: m ? (m.color === 'up' ? cssv('--up', '#D92D20') : m.color === 'down' ? cssv('--down', '#1570EF') : cssv('--ink', '#111')) : cssv('--ink', '#111'),
      fillOpacity: painter ? (m ? m.opacity : 0) : (on ? 0.05 : 0),
    };
  };
  // 동 이름 말풍선(폴리곤 호버) — 클릭을 가로채지 않게 clickable:false
  const tipNode = document.createElement('div');
  tipNode.className = 'maptt';
  tipNode.style.position = 'relative';
  const tipOv = new kakao.maps.CustomOverlay({
    content: tipNode,
    xAnchor: 0.5,
    yAnchor: 1,
    zIndex: 1000,
    clickable: false,
  });
  const dongPolys = dongs.map((d) => {
    const poly = new kakao.maps.Polygon({
      map,
      path: ringPath(d.rings),
      ...styleFor(d.name),
    });
    kakao.maps.event.addListener(poly, 'click', () => select(d.name));
    kakao.maps.event.addListener(poly, 'mouseover', (e) => {
      tipNode.textContent = d.name;
      tipOv.setPosition(e.latLng);
      tipOv.setMap(map);
    });
    kakao.maps.event.addListener(poly, 'mousemove', (e) => tipOv.setPosition(e.latLng));
    kakao.maps.event.addListener(poly, 'mouseout', () => tipOv.setMap(null));
    return { name: d.name, polygon: poly };
  });
  // 우리 구 경계 — 동 경계보다 진하게 한 겹
  const regionPolys = [];
  if (region) {
    regionPolys.push(new kakao.maps.Polygon({
      map,
      path: ringPath(region.rings),
      strokeColor: cssv('--ink', '#111'),
      strokeWeight: 2,
      strokeOpacity: 0.6,
      strokeStyle: 'solid',
      fillColor: cssv('--ink', '#111'),
      fillOpacity: 0,
    }));
  }
  // 이웃 구 — 같은 톤의 옅은 선만
  (sgg.filter((s) => s.legal !== regionCode)).forEach((s) => {
    regionPolys.push(new kakao.maps.Polygon({
      map,
      path: ringPath(s.rings),
      strokeColor: cssv('--sub', '#55554F'),
      strokeWeight: 0.7,
      strokeOpacity: 0.10,
      strokeStyle: 'shortdash',
      fillColor: cssv('--sub', '#55554F'),
      fillOpacity: 0,
    }));
  });

  // ---------- 자본·가격 배지 (동) ----------
  const legalOf = (umdName) => ctx.legalOf ? ctx.legalOf(umdName) : umdName;
  const dongPrice = (name) => {
    const list = aptsByDong[legalOf(name)] || aptsByDong[name] || [];
    const prices = list.map((a) => a.p84).filter(Boolean);
    const med = prices.length ? prices.sort((a, b) => a - b)[Math.floor(prices.length / 2)] : null;
    const cnt = list.reduce((s, a) => s + (a.n || 0), 0);
    return { med, cnt, apts: list };
  };
  const pillMarkers = [];
  dongs.forEach((d) => {
    const p = dongPrice(d.name);
    const dp = dongPop[d.name];
    const r = rate(dp?.pop);
    const pm = paintAt(d.name);
    const sub = painter
      ? (pm ? pm.text : '')
      : (p.med ? eok(p.med, true) : (p.cnt ? `${n(p.cnt)}건` : ''));
    const ov = overlayAt(d.center[1], d.center[0], 'dmark' + (selected === d.name ? ' on' : ''),
      `<i class="dot"></i><span class="lb"><b>${esc(d.name)}</b>${sub ? `<em>${esc(sub)}</em>` : ''}</span>`,
      { z: selected === d.name ? 900 : 400 });
    ov._el.addEventListener('click', () => select(d.name));
    ov._el.setAttribute('role', 'button');
    ov._el.setAttribute('tabindex', '0');
    ov._el.setAttribute('title', d.name);
    ov._el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(d.name); } });
    ov.dongName = d.name;
    ov.priority = (p.cnt || 0) + (p.med ? p.med / 10000 : 0) + (dongs.length - dongs.indexOf(d)) * 0.01;
    pillMarkers.push(ov);
  });

  // ---------- 단지 핀 (좌표가 확보된 단지) ----------
  // 줌 15 이상에서만 보인다 — 동 배지가 읽히는 배율을 해치지 않게. 가격은 84㎡ 중위(최근 전체 거래).
  const aptOvs = aptPoints.map((a) => {
    const price = a.p84 ? eok(a.p84, true) : (a.n ? `${n(a.n)}건` : '');
    const label = a.tagLabel ? [a.tagLabel, price].filter(Boolean).join(' · ') : price;
    const meta = [a.units ? `${n(a.units)}세대` : '', a.year ? `${a.year}년` : ''].filter(Boolean).join(' · ');
    const ov = overlayAt(a.lat, a.lon, a.tag ? `amark mine ${a.tag}` : 'amark',
      `<i></i><span class="lb"><b>${esc(a.apt)}</b>${label ? `<em>${esc(label)}</em>` : ''}${meta ? `<small>${esc(meta)}</small>` : ''}</span>`,
      { z: 300 });
    ov._el.addEventListener('click', () => onPick?.({ type: 'apt', apt: a.apt, umd: a.umd }));
    ov._el.setAttribute('role', 'button');
    ov._el.setAttribute('tabindex', '0');
    ov._el.setAttribute('title', `${a.apt}${label ? ' · ' + label : ''}`);
    ov._el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick?.({ type: 'apt', apt: a.apt, umd: a.umd }); } });
    ov.aptName = a.apt;
    ov.marked = !!a.tag; // 내 집·후보지 핀은 줌과 상관없이 늘 보인다
    ov.priority = a.tag ? 2000 : 300 + Math.min(200, (a.n || 0) / 2);
    return ov;
  });
  const syncApt = () => {
    const show = zoom() >= 15;
    aptOvs.forEach((o) => o._el.classList.toggle('hide', !show && !o.marked));
    // 세대수·준공은 줌 17 이상에서만 — 좁은 화면에서 이름·가격이 먼저 읽히게
    wrap.classList.toggle('apt-spec', zoom() >= 17);
  };

  // ---------- 지하철역 ----------
  const stationOvs = stations.map((s) => {
    const ov = overlayAt(s.lat, s.lon, 'smark', `<i></i><span class="lb">${esc(s.n)}</span>`, { z: 100, clickable: false });
    ov.stationName = s.n;
    ov.priority = 100; // 역 이름은 동 배지보다 먼저 자리를 잡는다
    return ov;
  });

  // ---------- 개발호재 ----------
  const devOvs = [];
  const devCircles = [];
  // 개발 팝업 — 한 번만 만들어 내용·위치만 갈아 끼운다
  const popNode = document.createElement('div');
  popNode.className = 'mpop';
  popNode.style.position = 'relative';
  popNode.style.width = '280px';
  popNode.style.maxWidth = 'calc(100vw - 32px)';
  const popOv = new kakao.maps.CustomOverlay({
    content: popNode,
    xAnchor: 0.5,
    yAnchor: 1,
    zIndex: 2000,
    clickable: true,
  });
  const closePop = () => popOv.setMap(null);
  if (layers.dev) {
    projects.filter((p) => {
      if (p.region === regionCode) return true;
      if (!region) return false;
      return Math.hypot(p.lon - region.center[0], p.lat - region.center[1]) < 0.22;
    }).slice(0, 60).forEach((p) => {
      const ov = overlayAt(p.lat, p.lon, 'devmark' + (p.stage === '착공' ? ' work' : ''), '<i></i>', { z: 500 });
      ov._el.setAttribute('role', 'button');
      ov._el.setAttribute('tabindex', '0');
      ov._el.setAttribute('title', `${p.name} · ${p.stage}`);
      const open = () => {
        popNode.innerHTML = devCard(p) + '<button type="button" class="x" aria-label="닫기">×</button>';
        popNode.querySelector('.x')?.addEventListener('click', closePop);
        popOv.setPosition(new kakao.maps.LatLng(p.lat, p.lon));
        popOv.setMap(map);
      };
      ov._el.addEventListener('click', open);
      ov._el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
      devOvs.push(ov);
    });
    rail.forEach((r) => {
      devCircles.push(new kakao.maps.Circle({
        map,
        center: new kakao.maps.LatLng(r.lat, r.lon),
        radius: r.radius_m || 800,
        strokeWeight: 1,
        strokeColor: cssv('--ink', '#111'),
        strokeOpacity: 0.35,
        strokeStyle: 'shortdash',
        fillColor: cssv('--ink', '#111'),
        fillOpacity: 0.03,
      }));
    });
  }

  // ---------- 라벨 겹침 정리 (네이버 지도처럼) ----------
  // 붙어 있는 배지는 라벨만 접고 점은 남긴다. 줌이 낮으면 중요한 것부터.
  let raf = 0;
  function declutter() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const z = zoom();
      const proj = map.getProjection();
      const items = [];
      for (const o of [...pillMarkers, ...stationOvs, ...(z >= 15 ? aptOvs : aptOvs.filter((x) => x.marked))]) {
        const lb = o._el.querySelector('.lb');
        if (!lb) continue;
        lb.classList.remove('off'); // 다시 재기 전에 전부 펴 둔다
        const pt = proj.containerPointFromCoords(o.getPosition());
        items.push({ o, lb, x: pt.x, y: pt.y, pr: o.priority || 0, station: o.stationName != null, apt: o.aptName != null, marked: !!o.marked });
      }
      items.sort((a, b) => b.pr - a.pr);
      const boxes = [];
      let shownDong = 0, shownSt = 0, shownApt = 0;
      const capDong = z >= 15 ? 999 : z >= 14 ? 70 : z >= 13 ? 34 : z >= 12 ? 16 : 6;
      const capSt = z >= 16 ? 60 : z >= 15 ? 34 : z >= 14 ? 16 : 0;
      const narrow = el.clientWidth < 560;
      const capApt = narrow ? (z >= 17 ? 12 : z >= 16 ? 7 : z >= 15 ? 4 : 0)
        : (z >= 17 ? 80 : z >= 16 ? 48 : z >= 15 ? 26 : 0);
      const W = el.clientWidth, H = el.clientHeight;
      for (const o of items) {
        const cap = o.apt ? capApt : o.station ? capSt : capDong;
        const used = o.apt ? shownApt : o.station ? shownSt : shownDong;
        const w = o.lb.offsetWidth || 54, h = o.lb.offsetHeight || 15;
        const box = { x1: o.x + 3, y1: o.y - 18, x2: o.x + 3 + w + 6, y2: o.y - 18 + h + 4 };
        const forced = o.marked || (!o.station && !o.apt && o.o.dongName === selected); // 고른 동은 항상 보이게
        let show = forced || (used < cap && o.x > -50 && o.x < W + 50 && o.y > -30 && o.y < H + 30);
        if (show && !forced && boxes.some((b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2))) show = false;
        if (show) { boxes.push(box); if (o.apt) shownApt += 1; else if (o.station) shownSt += 1; else shownDong += 1; }
        o.lb.classList.toggle('off', !show);
      }
    });
  }
  kakao.maps.event.addListener(map, 'zoom_changed', () => { syncApt(); declutter(); });
  kakao.maps.event.addListener(map, 'dragend', () => { syncApt(); declutter(); });
  // panTo()(동 선택·'내 동네로')는 dragend가 안 뜬다 — 움직임이 끝나는 idle에서 다시 정리해야
  // 이동 뒤 라벨이 겹친 채로 남지 않는다.
  kakao.maps.event.addListener(map, 'idle', () => { syncApt(); declutter(); });
  syncApt();
  setTimeout(declutter, 80);

  // ---------- 선택 ----------
  function select(name, { notify = true } = {}) {
    selected = name;
    dongPolys.forEach((d) => d.polygon.setOptions(styleFor(d.name)));
    pillMarkers.forEach((o) => {
      o._el.classList.toggle('on', o.dongName === name);
      o.setZIndex(o.dongName === name ? 900 : 400);
    });
    const d = dongs.find((x) => x.name === name);
    if (d) map.panTo(new kakao.maps.LatLng(d.center[1], d.center[0]), 60);
    paintChips(name);
    declutter();
    if (notify) onPick?.({ type: 'dong', umd: name });
  }

  // 선택한 동의 단지 — 지도 아래 알약 목록(좌표가 없는 단지도 여기서 찾는다)
  function paintChips(name) {
    const list = name ? (aptsByDong[legalOf(name)] || []) : [];
    // 좁은 화면에서는 지도 아래 목록이 지도를 가리므로 핀·아래 단지 표에 맡긴다
    if (!name || !list.length || el.clientWidth < 560) { chips.hidden = true; chips.innerHTML = ''; return; }
    chips.hidden = false;
    chips.innerHTML = `<div class="ch"><span class="k">${esc(name)} 단지</span>
      <div class="row">${list.slice(0, 12).map((a) => `<a class="apill" href="#/hood/a/${esc(regionCode || '')}/${encodeURIComponent(a.apt)}">
        <b>${esc(a.apt)}</b><i>${a.p84 ? eok(a.p84, true) : n(a.n) + '건'}</i></a>`).join('')}</div></div>`;
  }

  // ---------- 조작 ----------
  wrap.querySelectorAll('[data-z]').forEach((b) => {
    b.addEventListener('click', () => {
      const k = b.dataset.z;
      if (k === 'in') map.setLevel(map.getLevel() - 1);
      else if (k === 'out') map.setLevel(map.getLevel() + 1);
      else {
        fitRegion(true);
        if (selected) setTimeout(() => onPick?.({ type: 'dong', umd: selected }), 10);
      }
    });
  });
  wrap.querySelectorAll('[data-base]').forEach((b) => {
    b.addEventListener('click', () => {
      const k = b.dataset.base;
      if (k === baseKey) return;
      baseKey = k;
      map.setMapTypeId(k === 'hybrid' ? kakao.maps.MapTypeId.HYBRID : kakao.maps.MapTypeId.ROADMAP);
      wrap.dataset.base = k;
      wrap.querySelectorAll('[data-base]').forEach((x) => x.classList.toggle('on', x.dataset.base === k));
    });
  });

  // 구 전체가 들어오는 배율 — 영역에 맞춘다
  function fitRegion(animate = false) {
    void animate;
    if (!region) { map.setCenter(ll(center)); map.setLevel(6); return; }
    const b = region.bbox;
    map.setBounds(new kakao.maps.LatLngBounds(
      new kakao.maps.LatLng(b[1], b[0]),
      new kakao.maps.LatLng(b[3], b[2]),
    ));
  }

  // 처음 화면 — 내 동네가 있으면 그 동, 없으면 구 전체
  if (initialView === 'dong' && selected) {
    const d = dongs.find((x) => x.name === selected);
    map.setCenter(new kakao.maps.LatLng(d.center[1], d.center[0]));
    map.setLevel(4);
  } else {
    fitRegion();
  }
  paintChips(selected);
  // 크기가 늦게 확정되는 환경(폰트·그리드)에서도 타일 원점을 다시 맞춘다
  const relayout = (fit) => {
    map.relayout();
    if (fit) fitRegion();
    declutter();
  };
  setTimeout(() => relayout(true), 120);
  setTimeout(() => relayout(false), 700);
  if ('ResizeObserver' in window) {
    // 크기만 다시 맞추면 라벨 위치가 어긋난다 — relayout 뒤 declutter까지 돌린다.
    const ro = new ResizeObserver(() => relayout(false));
    ro.observe(el);
  }

  function devCard(p) {
    return `<div class="mpop-h"><b>${esc(p.name)}</b><span>${esc(p.gu || '')} ${esc(p.dong || '')}</span></div>
      <div class="mpop-g"><div><span>단계</span><b>${esc(p.stage)}</b></div>
      <div><span>세대</span><b>${p.units ? n(p.units) : '—'}</b></div>
      <div><span>사업</span><b>${esc(p.kind || '정비사업')}</b></div>
      <div><span>구분</span><b>${esc(p.public || '')}</b></div></div>
      <p class="mpop-n">${esc(p.addr || '')}${p.loc_approx ? ` · 위치 ${esc(p.loc_approx)}` : ''}</p>
      <div class="mpop-l"><span class="k">출처</span><a href="${esc(p.source.url)}" target="_blank" rel="noopener">서울시 정비사업 추진현황 ↗</a></div>`;
  }

  function repaintBadges() {
    dongs.forEach((d) => {
      const p = dongPrice(d.name);
      const pm = paintAt(d.name);
      const sub = painter ? (pm ? pm.text : '') : (p.med ? eok(p.med, true) : (p.cnt ? `${n(p.cnt)}건` : ''));
      const ov = pillMarkers.find((m) => m.dongName === d.name);
      const lb = ov?._el?.querySelector('.lb');
      if (lb) lb.innerHTML = `<b>${esc(d.name)}</b>${sub ? `<em>${esc(sub)}</em>` : ''}`;
    });
  }

  return {
    draw() { declutter(); },
    setUmd(u) { if (u) select(u, { notify: false }); },
    legend() { return painter ? { kind: painter.kind, min: painter.fmt(painter.min), max: painter.fmt(painter.max), note: painter.note, n: painter.n } : null; },
    setLayers(s) {
      layers.metric = s.metric || null;
      layers.dev = !!s.dev;
      buildPainter();
      dongPolys.forEach((d) => d.polygon.setOptions(styleFor(d.name)));
      repaintBadges();
      if (layers.dev) {
        devOvs.forEach((o) => o.setMap(map));
        devCircles.forEach((c) => c.setMap(map));
      } else {
        devOvs.forEach((o) => o.setMap(null));
        devCircles.forEach((c) => c.setMap(null));
        closePop();
      }
      declutter();
      paintChips(selected);
    },
    destroy() {
      [...pillMarkers, ...aptOvs, ...stationOvs, ...devOvs].forEach((o) => o.setMap(null));
      devCircles.forEach((c) => c.setMap(null));
      dongPolys.forEach((d) => d.polygon.setMap(null));
      regionPolys.forEach((p) => p.setMap(null));
      tipOv.setMap(null);
      popOv.setMap(null);
    },
  };
}

// ---------- 대체 도면 (타일을 못 받을 때) ----------
const PAD = 22;
const ic_home = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5L12 4l8 6.5V20H4z"/><path d="M9.5 20v-6h5v6"/></svg>';

function projector(area, W, H) {
  const [x0, y0, x1, y1] = area;
  const kx = Math.cos(((y0 + y1) / 2) * Math.PI / 180);
  const gw = (x1 - x0) * kx, gh = (y1 - y0);
  const s = Math.min((W - PAD * 2) / gw, (H - PAD * 2) / gh);
  const ox = (W - gw * s) / 2, oy = (H - gh * s) / 2;
  const fx = (lon) => ox + (lon - x0) * kx * s;
  const fy = (lat) => oy + (y1 - lat) * s;
  fx.scale = s; fx.metersPerPx = 111320 / s;
  return [fx, fy];
}

function pathOf(rings, fx, fy) {
  let d = '';
  for (const ring of rings) d += 'M' + ring.map(([x, y]) => `${fx(x).toFixed(1)},${fy(y).toFixed(1)}`).join('L') + 'Z';
  return d;
}

function mountFallback(box, ctx) {
  const { bounds, population, dev, regionCode, regionLabel, umd, layers, aptsByDong = {}, aptPoints = [], onPick } = ctx;
  const sgg = (bounds?.sgg || []).filter((s) => s.legal);
  const byLegal = new Map(sgg.map((s) => [s.legal, s]));
  const region = byLegal.get(regionCode) || null;
  const dongs = bounds?.dong?.[regionCode] || [];
  const dongPop = population?.dongs?.[regionCode]?.dongs || {};
  const regionPop = population?.regions || {};
  const popProjects = (regionCode && dev?.projects ? dev.projects.filter((p) => p.region === regionCode && p.lat && p.lon) : []);
  let selected = umd && dongs.some((d) => d.name === umd) ? umd : null;
  let painter = null;
  const buildPainter = () => {
    const key = layers.metric;
    if (!key) { painter = null; return; }
    const vals = {};
    for (const d of dongs) {
      const lg = ctx.legalOf ? ctx.legalOf(d.name) : d.name;
      vals[d.name] = key === 'pop' ? rate(dongPop[d.name]?.pop) : (ctx.metrics?.[key]?.[lg] ?? ctx.metrics?.[key]?.[d.name] ?? null);
    }
    painter = metricPainter(key, vals);
    painter && (painter.vals = vals);
  };
  const paintAt = (name) => (painter ? painter.at(painter.vals[name]) : null);
  const rgba = (m) => (m.color === 'up' ? `rgba(217,45,32,${m.opacity})` : m.color === 'down' ? `rgba(21,112,239,${m.opacity})` : `rgba(13,13,13,${m.opacity})`);
  buildPainter();

  box.innerHTML = `<div class="mapwrap"><div class="mapcanvas"></div><div class="maplayers"></div>
    <p class="mapnote">지도를 불러오지 못했어요. 네트워크를 확인한 뒤 다시 시도해 주세요.</p></div>`;
  const wrap = box.querySelector('.mapwrap');
  const canvas = box.querySelector('.mapcanvas');
  const layerBox = box.querySelector('.maplayers');

  function area() {
    if (region) {
      const b = region.bbox, w = b[2] - b[0], h = b[3] - b[1], pad = 0.003;
      return [b[0] - w * 0.035 - pad, b[1] - h * 0.05 - pad, b[2] + w * 0.035 + pad, b[3] + h * 0.05 + pad];
    }
    const xs = sgg.flatMap((s) => [s.bbox[0], s.bbox[2]]), ys = sgg.flatMap((s) => [s.bbox[1], s.bbox[3]]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }

  function draw() {
    const W = Math.max(280, wrap.clientWidth || 800);
    const H = Math.round(Math.min(520, Math.max(300, W * 0.62)));
    const [fx, fy] = projector(area(), W, H);
    const parts = [];
    for (const s of sgg) {
      if (s.legal === regionCode) continue;
      parts.push(`<path d="${pathOf(s.rings, fx, fy)}" style="fill:var(--surface);stroke:var(--hatch,var(--line-2))" stroke-width="0.8"/>`);
    }
    if (region) {
      parts.push(`<path d="${pathOf(region.rings, fx, fy)}" style="fill:var(--paper);stroke:var(--ink)" stroke-width="1.2"/>`);
      for (const d of dongs) {
        const on = selected === d.name;
        const m = paintAt(d.name);
        parts.push(`<path class="dpoly${on ? ' on' : ''}" data-umd="${esc(d.name)}" d="${pathOf(d.rings, fx, fy)}"
          fill="${m ? rgba(m) : 'transparent'}" style="stroke:${on ? 'var(--ink)' : 'var(--line-2)'}" stroke-width="${on ? 1.4 : 0.8}"/>`);
      }
    }
    canvas.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(regionLabel || '서울')} 지도">${parts.join('')}</svg>`;
    const pins = [];
    if (region) {
      dongs.forEach((d) => {
        const p = dongPrice(d.name);
        const pm = paintAt(d.name);
        pins.push(`<button class="mpin${selected === d.name ? ' on' : ''}" type="button" data-umd="${esc(d.name)}"
          style="left:${(fx(d.center[0]) / W * 100).toFixed(2)}%;top:${(fy(d.center[1]) / H * 100).toFixed(2)}%">
          <span class="dot"></span><span class="lb">${esc(d.name)}${painter ? (pm ? `<i>${esc(pm.text)}</i>` : '') : p.med ? `<i>${eok(p.med, true)}</i>` : ''}</span></button>`);
      });
      // 내 집·후보지 핀(홈 지도) — 좌표가 있는 표시 단지만
      for (const a of aptPoints.filter((x) => x.tag && x.lat && x.lon)) {
        pins.push(`<button class="mpin mine ${esc(a.tag)}" type="button" data-apt="${esc(a.apt)}" style="left:${(fx(a.lon) / W * 100).toFixed(2)}%;top:${(fy(a.lat) / H * 100).toFixed(2)}%;z-index:6" title="${esc(a.apt)}">
          <span class="dot"></span><span class="lb"><b>${esc(a.apt)}</b>${a.tagLabel ? `<i>${esc(a.tagLabel)}</i>` : ''}</span></button>`);
      }
      if (layers.dev) {
        for (const p of popProjects.slice(0, 20)) {
          pins.push(`<button class="dvin" type="button" data-dev="${esc(p.id)}" style="left:${(fx(p.lon) / W * 100).toFixed(2)}%;top:${(fy(p.lat) / H * 100).toFixed(2)}%" title="${esc(p.name)} · ${esc(p.stage)}"></button>`);
        }
      }
    }
    layerBox.innerHTML = pins.join('');
    layerBox.style.height = H + 'px';
    declutterFallback();
  }

    // ---------- 폴백 타일맵 라벨 겹침 정리 (AS-P1-1, 320px) ----------
  // 카카오 경로의 declutter()와 같은 원칙을 폴백에도 적용한다.
  // 폴백에는 줌이 없어 지도 폭으로 표시 상한을 정한다: 320px 뷰포트에서
  // 지도 폭 292px(.wrap 좌우 14px)일 때 최대 6개, 560px 미만 12개.
  // 선택된 동은 항상 표시하고, 겹치는 라벨은 접고 점(.dot)만 남긴다.
  // draw()가 다시 그릴 때마다(선택 변경·리사이즈) 처음부터 다시 정리한다.
  function declutterFallback() {
    const pins = [...layerBox.querySelectorAll('.mpin:not(.mine)')];
    if (!pins.length) return;
    const W = wrap.clientWidth || 0;
    const cap = W < 380 ? 6 : W < 560 ? 12 : 999;
    const wr = wrap.getBoundingClientRect();
    const items = pins.map((pin) => {
      const lb = pin.querySelector('.lb');
      const r = lb ? lb.getBoundingClientRect() : null;
      return {
        pin, lb,
        x: r ? r.left - wr.left : 0, y: r ? r.top - wr.top : 0,
        w: r ? r.width : 0, h: r ? r.height : 0,
        on: pin.classList.contains('on'),
      };
    });
    // 선택된 동을 먼저 배치해 항상 보이게 한다.
    items.sort((a, b) => (b.on ? 1 : 0) - (a.on ? 1 : 0));
    const boxes = [];
    let shown = 0;
    for (const it of items) {
      if (!it.lb) continue;
      const box = { x1: it.x - 2, y1: it.y - 2, x2: it.x + it.w + 2, y2: it.y + it.h + 2 };
      const overlap = boxes.some((b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2));
      const show = it.on || (shown < cap && !overlap);
      if (show) { boxes.push(box); shown += 1; }
      it.lb.classList.toggle('off', !show);
    }
  }

  function dongPrice(name) {
    const legal = ctx.legalOf ? ctx.legalOf(name) : name;
    const list = aptsByDong[legal] || [];
    const prices = list.map((a) => a.p84).filter(Boolean);
    return { med: prices.length ? prices.sort((a, b) => a - b)[Math.floor(prices.length / 2)] : null };
  }

  layerBox.addEventListener('click', (e) => {
    const ap = e.target.closest('[data-apt]');
    if (ap) { onPick?.({ type: 'apt', apt: ap.dataset.apt, umd: '' }); return; }
    const pin = e.target.closest('[data-umd]');
    if (pin) { selected = pin.dataset.umd; draw(); onPick?.({ type: 'dong', umd: selected }); }
  });
  canvas.addEventListener('click', (e) => {
    const p = e.target.closest('.dpoly');
    if (!p) return;
    selected = p.dataset.umd; draw(); onPick?.({ type: 'dong', umd: selected });
  });
  draw();
  const ro = new ResizeObserver(() => draw());
  ro.observe(wrap);
  return {
    draw, setUmd(u) { selected = u; draw(); },
    legend() { return painter ? { kind: painter.kind, min: painter.fmt(painter.min), max: painter.fmt(painter.max), note: painter.note, n: painter.n } : null; },
    setLayers(st) { layers.metric = st.metric || null; layers.dev = !!st.dev; buildPainter(); draw(); },
  };
}

// 인구 흐름 인포그래픽 — 12개월 막대(증감은 부호로만 색을 쓴다)
export function flowBars(months, pop, { height = 54, label = true } = {}) {
  if (!pop || pop.length < 2) return '<div class="empty tiny">인구 자료가 없습니다.</div>';
  const vals = pop.map((v) => v || 0);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = Math.max(1, hi - lo);
  const W = 240, H = height, gap = 2;
  const bw = (W - gap * (vals.length - 1)) / vals.length;
  const bars = vals.map((v, i) => {
    const h = 6 + ((v - lo) / span) * (H - 12);
    const up = i > 0 ? v >= vals[i - 1] : true;
    return `<rect x="${(i * (bw + gap)).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}"
      style="fill:${up ? 'var(--up)' : 'var(--down)'}" fill-opacity="${i === vals.length - 1 ? 0.9 : 0.28}" class="flowbar" style="--i:${i}"></rect>`;
  }).join('');
  return `<div class="flow"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" width="100%" height="${H}" aria-hidden="true">${bars}</svg>
    ${label ? `<div class="flowx"><span>${esc(months[0])}</span><span>${esc(months[months.length - 1])}</span></div>` : ''}</div>`;
}
