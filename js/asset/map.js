// 지도 — 실제 지도 타일(한국어 지명·도로·철도) 위에 동 경계·가격 배지·보조지표 레이어를 얹는다.
// 타일·Leaflet 을 못 받으면 저장소 경계(SVG)로 자동 대체한다.
//
//  · 기본 타일: OpenStreetMap 표준(한국어 지명·역명·건물 구획) — CSS 로 채도를 낮춰 라이트 파스텔톤
//  · 차분한 타일: CARTO Positron(모노톤)
//  · 배지: 네이버 부동산식 알약(동 이름 + 84㎡ 중위가). 줌·겹침에 따라 라벨만 접는다.
import { esc, n, pct, eok, cssv } from './fmt.js';

const CDN = {
  css: 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css',
  js: 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js',
};
const TILE = {
  osm: { url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', attr: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 기여자', max: 19 },
  mono: { url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', attr: '© OpenStreetMap 기여자 · © <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a>', max: 20, sub: 'abcd' },
};

let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletP) return leafletP;
  leafletP = new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-leaflet]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet'; link.href = CDN.css; link.dataset.leaflet = '1';
      document.head.appendChild(link);
    }
    const s = document.createElement('script');
    s.src = CDN.js; s.async = true; s.crossOrigin = '';
    s.onload = () => (window.L ? resolve(window.L) : reject(new Error('leaflet missing')));
    s.onerror = () => reject(new Error('leaflet load failed'));
    document.head.appendChild(s);
    setTimeout(() => { if (!window.L) reject(new Error('leaflet timeout')); }, 9000);
  }).catch((e) => { leafletP = null; throw e; });
  return leafletP;
}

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

// ---------- 진입점 ----------
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

export async function mountMap(box, ctx) {
  try {
    const L = await loadLeaflet();
    return await mountTiled(L, box, ctx);
  } catch (e) {
    console.warn('[map] 타일 지도를 열지 못해 경계 도면으로 대체합니다', e);
    return mountFallback(box, ctx);
  }
}

// ---------- 실제 타일 지도 ----------
async function mountTiled(L, box, ctx) {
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
  let baseKey = 'osm';

  box.innerHTML = `<div class="mapwrap tilemap" data-base="osm">
      <div class="lmap" role="application" aria-label="${esc(regionLabel || '내 동네')} 지도"></div>
      <div class="mapctl" role="group" aria-label="지도 조작">
        <button type="button" data-z="in" aria-label="확대">+</button>
        <button type="button" data-z="out" aria-label="축소">−</button>
        <button type="button" data-z="home" aria-label="내 동네로"><span>내 동네</span></button>
      </div>
      <div class="mapstyle" role="group" aria-label="지도 스타일">
        <button type="button" data-base="osm" class="on">한국어 지도</button>
        <button type="button" data-base="mono">모노톤</button>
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
  const map = L.map(el, {
    center: [center[1], center[0]],
    zoom: 13,
    zoomControl: false,
    attributionControl: true,
    preferCanvas: false,
    minZoom: 7,
    maxZoom: 19,
    zoomAnimation: false,       // 타일이 겹쳐 보이거나 원점이 어긋나는 것을 막는다
    fadeAnimation: false,
    markerZoomAnimation: false,
  });
  map.attributionControl.setPrefix(false);
  const tile = (key) => {
    const t = TILE[key];
    return L.tileLayer(t.url, { maxZoom: t.max, attribution: t.attr, subdomains: t.sub || 'abc', detectRetina: true });
  };
  let base = tile(baseKey).addTo(map);
  L.control.scale({ imperial: false, position: 'bottomleft', maxWidth: 90 }).addTo(map);

  // ---------- 경계 ----------
  const geojson = {
    type: 'FeatureCollection',
    features: dongs.map((d) => ({ type: 'Feature', properties: { name: d.name }, geometry: { type: 'Polygon', coordinates: d.rings } })),
  };
  const styleFor = (name) => {
    const on = selected === name;
    const dp = dongPop[name];
    const r = layers.pop ? rate(dp?.pop) : null;
    return {
      color: on ? cssv('--ink','#111') : cssv('--sub','#55554F'), weight: on ? 1.6 : 1, opacity: on ? 0.7 : 0.28,
      fill: true, fillColor: r === null || r === undefined ? cssv('--ink','#111') : (r >= 0 ? cssv('--up','#D92D20') : cssv('--down','#1570EF')),
      fillOpacity: layers.pop ? (r === null ? 0 : 0.14 + Math.min(0.22, Math.abs(r) / 12)) : (on ? 0.05 : 0),
      dashArray: on ? null : '3 4',
    };
  };
  const dongLayer = L.geoJSON(geojson, {
    style: (f) => styleFor(f.properties.name),
    onEachFeature: (f, layer) => {
      layer.bindTooltip(esc(f.properties.name), { direction: 'center', className: 'maptt' });
      layer.on('click', () => select(f.properties.name));
    },
  }).addTo(map);
  // 우리 구 경계 — 동 경계보다 진하게 한 겹
  if (region) {
    L.polygon(region.rings.map((ring) => ring.map(([lon, lat]) => [lat, lon])), {
      color: cssv('--ink','#111'), weight: 2, opacity: 0.6, fill: false, interactive: false,
    }).addTo(map);
  }
  // 이웃 구 — 같은 톤의 옅은 선만
  (sgg.filter((s) => s.legal !== regionCode)).forEach((s) => {
    L.polygon(s.rings.map((ring) => ring.map(([lon, lat]) => [lat, lon])), {
      color: cssv('--sub','#55554F'), weight: 0.7, opacity: 0.10, fill: false, interactive: false, dashArray: '2 5',
    }).addTo(map);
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
  const markerLayer = L.layerGroup().addTo(map);
  dongs.forEach((d) => {
    const p = dongPrice(d.name);
    const dp = dongPop[d.name];
    const r = rate(dp?.pop);
    const sub = layers.pop
      ? (r === null ? '' : pct(r, 1))
      : (p.med ? eok(p.med, true) : (p.cnt ? `${n(p.cnt)}건` : ''));
    const mk = L.marker([d.center[1], d.center[0]], {
      icon: L.divIcon({
        className: 'dmark' + (selected === d.name ? ' on' : ''),
        html: `<i class="dot"></i><span class="lb"><b>${esc(d.name)}</b>${sub ? `<em>${esc(sub)}</em>` : ''}</span>`,
        iconSize: [0, 0], iconAnchor: [0, 0],
      }),
      keyboard: true, title: d.name, riseOnHover: true, zIndexOffset: selected === d.name ? 900 : 400,
    });
    mk.on('click', () => select(d.name));
    mk.dongName = d.name;
    mk.priority = (p.cnt || 0) + (p.med ? p.med / 10000 : 0) + (dongs.length - dongs.indexOf(d)) * 0.01;
    mk.addTo(markerLayer);
    pillMarkers.push(mk);
  });

  // ---------- 단지 핀 (좌표가 확보된 단지) ----------
  // 줌 15 이상에서만 보인다 — 동 배지가 읽히는 배율을 해치지 않게. 가격은 84㎡ 중위(최근 전체 거래).
  const aptLayer = L.layerGroup().addTo(map);
  aptPoints.forEach((a) => {
    const label = a.p84 ? eok(a.p84, true) : (a.n ? `${n(a.n)}건` : '');
    const meta = [a.units ? `${n(a.units)}세대` : '', a.year ? `${a.year}년` : ''].filter(Boolean).join(' · ');
    const mk = L.marker([a.lat, a.lon], {
      icon: L.divIcon({
        className: 'amark',
        html: `<i></i><span class="lb"><b>${esc(a.apt)}</b>${label ? `<em>${esc(label)}</em>` : ''}${meta ? `<small>${esc(meta)}</small>` : ''}</span>`,
        iconSize: [0, 0], iconAnchor: [0, 0],
      }),
      keyboard: true, title: `${a.apt}${label ? ' · ' + label : ''}`, riseOnHover: true, zIndexOffset: 300,
    });
    mk.on('click', () => onPick?.({ type: 'apt', apt: a.apt, umd: a.umd }));
    mk.aptName = a.apt;
    mk.priority = 300 + Math.min(200, (a.n || 0) / 2);
    mk.addTo(aptLayer);
  });
  const syncApt = () => {
    const show = map.getZoom() >= 15;
    aptLayer.eachLayer((m) => m.getElement()?.classList.toggle('hide', !show));
    // 세대수·준공은 줌 17 이상에서만 — 좁은 화면에서 이름·가격이 먼저 읽히게
    wrap.classList.toggle('apt-spec', map.getZoom() >= 17);
  };

  // ---------- 지하철역 ----------
  const stationLayer = L.layerGroup().addTo(map);
  stations.forEach((s) => {
    const mk = L.marker([s.lat, s.lon], {
      icon: L.divIcon({ className: 'smark', html: `<i></i><span class="lb">${esc(s.n)}</span>`, iconSize: [0, 0], iconAnchor: [0, 0] }),
      interactive: false, keyboard: false,
    });
    mk.stationName = s.n;
    mk.priority = 100; // 역 이름은 동 배지보다 먼저 자리를 잡는다
    mk.addTo(stationLayer);
  });

  // ---------- 개발호재 ----------
  const devLayer = L.layerGroup();
  if (layers.dev) {
    projects.filter((p) => {
      if (p.region === regionCode) return true;
      if (!region) return false;
      return Math.hypot(p.lon - region.center[0], p.lat - region.center[1]) < 0.22;
    }).slice(0, 60).forEach((p) => {
      const mk = L.marker([p.lat, p.lon], {
        icon: L.divIcon({ className: 'devmark' + (p.stage === '착공' ? ' work' : ''), html: '<i></i>', iconSize: [0, 0], iconAnchor: [0, 0] }),
        title: `${p.name} · ${p.stage}`, keyboard: true,
      });
      mk.on('click', () => mk.bindPopup(devCard(p), { className: 'mpop2', offset: [0, -6] }).openPopup());
      mk.addTo(devLayer);
    });
    rail.forEach((r) => {
      L.circle([r.lat, r.lon], {
        radius: r.radius_m || 800, color: cssv('--ink','#111'), weight: 1, opacity: 0.35, dashArray: '3 4',
        fillColor: cssv('--ink','#111'), fillOpacity: 0.03, interactive: false,
      }).addTo(devLayer);
    });
    devLayer.addTo(map);
  }

  // ---------- 라벨 겹침 정리 (네이버 지도처럼) ----------
  // 붙어 있는 배지는 라벨만 접고 점은 남긴다. 줌이 낮으면 중요한 것부터.
  let raf = 0;
  function declutter() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const z = map.getZoom();
      const items = [];
      for (const m of [...markerLayer.getLayers(), ...stationLayer.getLayers(), ...(map.getZoom() >= 15 ? aptLayer.getLayers() : [])]) {
        const node = m.getElement();
        const lb = node?.querySelector('.lb');
        if (!lb) continue;
        lb.classList.remove('off'); // 다시 재기 전에 전부 펴 둔다
        const pt = map.latLngToContainerPoint(m.getLatLng());
        items.push({ m, lb, x: pt.x, y: pt.y, pr: m.priority || 0, station: m.stationName != null, apt: m.aptName != null });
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
        const forced = !o.station && !o.apt && o.m.dongName === selected; // 고른 동은 항상 보이게
        let show = forced || (used < cap && o.x > -50 && o.x < W + 50 && o.y > -30 && o.y < H + 30);
        if (show && !forced && boxes.some((b) => !(box.x2 < b.x1 || box.x1 > b.x2 || box.y2 < b.y1 || box.y1 > b.y2))) show = false;
        if (show) { boxes.push(box); if (o.apt) shownApt += 1; else if (o.station) shownSt += 1; else shownDong += 1; }
        o.lb.classList.toggle('off', !show);
      }
    });
  }
  map.on('zoomend moveend', () => { syncApt(); declutter(); });
  map.whenReady(() => { syncApt(); setTimeout(declutter, 80); });

  // ---------- 선택 ----------
  function select(name, { notify = true } = {}) {
    selected = name;
    dongLayer.eachLayer((l) => l.setStyle(styleFor(l.feature.properties.name)));
    markerLayer.eachLayer((m) => {
      m.getElement()?.querySelector('.lb')?.parentElement?.classList.toggle('on', m.dongName === name);
      m.setZIndexOffset(m.dongName === name ? 900 : 400);
    });
    map.panInside([dongs.find((d) => d.name === name)?.center[1] || map.getCenter().lat,
      dongs.find((d) => d.name === name)?.center[0] || map.getCenter().lng], { padding: [60, 60] });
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
      if (k === 'in') map.zoomIn();
      else if (k === 'out') map.zoomOut();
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
      map.removeLayer(base);
      base = tile(k).addTo(map);
      base.bringToBack();
      wrap.dataset.base = k;
      wrap.querySelectorAll('[data-base]').forEach((x) => x.classList.toggle('on', x.dataset.base === k));
    });
  });

  // 구 전체가 들어오는 배율 — 타일 배율 공식으로 직접 계산한다
  function fitRegion(animate = false) {
    if (!region) { map.setView([center[1], center[0]], 13, { animate }); return; }
    const b = region.bbox;
    const W = Math.max(320, el.clientWidth), H = Math.max(240, el.clientHeight);
    const lat = (b[1] + b[3]) / 2;
    const mPerPx = 156543.03392 * Math.cos(lat * Math.PI / 180);
    const wm = Math.abs(b[2] - b[0]) * 111320 * Math.cos(lat * Math.PI / 180);
    const hm = Math.abs(b[3] - b[1]) * 110574;
    const z = Math.min(15, Math.max(10, Math.floor(Math.log2((mPerPx * Math.min(W / wm, H / hm)) || 13))));
    map.setView([lat, (b[0] + b[2]) / 2], z, { animate });
  }
  map.invalidateSize(false);

  // 처음 화면 — 내 동네가 있으면 그 동, 없으면 구 전체
  if (initialView === 'dong' && selected) {
    const d = dongs.find((x) => x.name === selected);
    map.setView([d.center[1], d.center[0]], 15, { animate: false });
  } else {
    fitRegion();
  }
  paintChips(selected);
  // 크기가 늦게 확정되는 환경(폰트·그리드)에서도 타일 원점을 다시 맞춘다
  const relayout = (fit) => {
    map.invalidateSize(false);
    if (fit) fitRegion();
    declutter();
  };
  setTimeout(() => relayout(true), 120);
  setTimeout(() => relayout(false), 700);
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => map.invalidateSize());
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
      const r = rate(dongPop[d.name]?.pop);
      const sub = layers.pop ? (r === null ? '' : pct(r, 1)) : (p.med ? eok(p.med, true) : (p.cnt ? `${n(p.cnt)}건` : ''));
      const mk = pillMarkers.find((m) => m.dongName === d.name);
      const lb = mk?.getElement()?.querySelector('.lb');
      if (lb) lb.innerHTML = `<b>${esc(d.name)}</b>${sub ? `<em>${esc(sub)}</em>` : ''}`;
    });
  }

  return {
    draw() { declutter(); },
    setUmd(u) { if (u) select(u, { notify: false }); },
    setLayers(s) {
      layers.pop = !!s.pop;
      layers.dev = !!s.dev;
      dongLayer.eachLayer((l) => l.setStyle(styleFor(l.feature.properties.name)));
      repaintBadges();
      if (layers.dev) devLayer.addTo(map); else map.removeLayer(devLayer);
      declutter();
      paintChips(selected);
    },
    destroy() { map.remove(); },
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
  const { bounds, population, dev, regionCode, regionLabel, umd, layers, aptsByDong = {}, onPick } = ctx;
  const sgg = (bounds?.sgg || []).filter((s) => s.legal);
  const byLegal = new Map(sgg.map((s) => [s.legal, s]));
  const region = byLegal.get(regionCode) || null;
  const dongs = bounds?.dong?.[regionCode] || [];
  const dongPop = population?.dongs?.[regionCode]?.dongs || {};
  const regionPop = population?.regions || {};
  const popProjects = (regionCode && dev?.projects ? dev.projects.filter((p) => p.region === regionCode && p.lat && p.lon) : []);
  let selected = umd && dongs.some((d) => d.name === umd) ? umd : null;

  box.innerHTML = `<div class="mapwrap"><div class="mapcanvas"></div><div class="maplayers"></div>
    <p class="mapnote">지도 타일을 불러오지 못해 경계 도면으로 표시합니다.</p></div>`;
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
        const r = layers.pop ? rate(dongPop[d.name]?.pop) : null;
        parts.push(`<path class="dpoly${on ? ' on' : ''}" data-umd="${esc(d.name)}" d="${pathOf(d.rings, fx, fy)}"
          fill="${r === null || r === undefined ? 'transparent' : tint(r, 3)}" style="stroke:${on ? 'var(--ink)' : 'var(--line-2)'}" stroke-width="${on ? 1.4 : 0.8}"/>`);
      }
    }
    canvas.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(regionLabel || '서울')} 지도">${parts.join('')}</svg>`;
    const pins = [];
    if (region) {
      dongs.forEach((d) => {
        const p = dongPrice(d.name);
        const r = rate(dongPop[d.name]?.pop);
        pins.push(`<button class="mpin${selected === d.name ? ' on' : ''}" type="button" data-umd="${esc(d.name)}"
          style="left:${(fx(d.center[0]) / W * 100).toFixed(2)}%;top:${(fy(d.center[1]) / H * 100).toFixed(2)}%">
          <span class="dot"></span><span class="lb">${esc(d.name)}${layers.pop && r !== null ? `<i class="${r >= 0 ? 'up' : 'down'}">${pct(r, 1)}</i>` : p.med ? `<i>${eok(p.med, true)}</i>` : ''}</span></button>`);
      });
      if (layers.dev) {
        for (const p of popProjects.slice(0, 20)) {
          pins.push(`<button class="dvin" type="button" data-dev="${esc(p.id)}" style="left:${(fx(p.lon) / W * 100).toFixed(2)}%;top:${(fy(p.lat) / H * 100).toFixed(2)}%" title="${esc(p.name)} · ${esc(p.stage)}"></button>`);
        }
      }
    }
    layerBox.innerHTML = pins.join('');
    layerBox.style.height = H + 'px';
  }

  function dongPrice(name) {
    const legal = ctx.legalOf ? ctx.legalOf(name) : name;
    const list = aptsByDong[legal] || [];
    const prices = list.map((a) => a.p84).filter(Boolean);
    return { med: prices.length ? prices.sort((a, b) => a - b)[Math.floor(prices.length / 2)] : null };
  }

  layerBox.addEventListener('click', (e) => {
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
  return { draw, setUmd(u) { selected = u; draw(); } };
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
