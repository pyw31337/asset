// 지도 — 카카오 지도(한국어 지명·도로·지하철). 키가 없거나 SDK를 못 받으면 저장소 경계(SVG)로 자동 대체한다.
// 두 엔진은 같은 인터페이스: setItems(배지) · setPolys(경계) · view() · moveTo() · onIdle().
// 키: <meta name="kakao-js-key"> — 배포 워크플로(.github/workflows/pages.yml)가 빌드 시 주입한다.
import { esc, lsGet, lsSet } from './core.js';

let kakaoP = null;
export function loadKakao() {
  if (window.kakao && window.kakao.maps && window.kakao.maps.Map) return Promise.resolve(window.kakao.maps);
  if (kakaoP) return kakaoP;
  kakaoP = new Promise((resolve, reject) => {
    const key = document.querySelector('meta[name="kakao-js-key"]');
    const k = key && key.content && key.content.trim();
    if (!k) { reject(new Error('kakao key missing')); return; }
    const s = document.createElement('script');
    s.src = 'https://dapi.kakao.com/v2/maps/sdk.js?appkey=' + encodeURIComponent(k) + '&libraries=services&autoload=false';
    s.async = true;
    s.onload = () => {
      if (!window.kakao || !window.kakao.maps || !window.kakao.maps.load) { reject(new Error('kakao sdk incomplete')); return; }
      window.kakao.maps.load(() => (window.kakao.maps.Map ? resolve(window.kakao.maps) : reject(new Error('kakao maps missing'))));
    };
    s.onerror = () => reject(new Error('kakao sdk load failed'));
    document.head.appendChild(s);
    setTimeout(() => reject(new Error('kakao timeout')), 9000);
  });
  kakaoP.catch(() => { kakaoP = null; });
  return kakaoP;
}

/* ------------------------------------------------------------------ 좌표 찾기(카카오 지오코더, 이 기기에 저장) */
const GEO_KEY = 'ea.geo.v1';
const geoCache = lsGet(GEO_KEY, {});
let geoDirty = false;
let geoTimer = 0;
function saveGeo() {
  geoDirty = true; clearTimeout(geoTimer);
  geoTimer = setTimeout(() => { if (geoDirty) { geoDirty = false; const keys = Object.keys(geoCache); if (keys.length > 4000) for (const k of keys.slice(0, keys.length - 4000)) delete geoCache[k]; lsSet(GEO_KEY, geoCache); } }, 800);
}
/** 키워드(예: '서울 구로구 오류동 한마을아파트')의 위치. 카카오 지도가 열려 있을 때만 동작하고, 못 찾으면 null(추정하지 않는다). */
export async function geocode(query) {
  if (geoCache[query] !== undefined) return geoCache[query];
  let maps;
  try { maps = await loadKakao(); } catch { return null; }
  if (!maps.services) return null;
  const places = new maps.services.Places();
  const res = await new Promise((resolve) => places.keywordSearch(query, (data, status) => resolve(status === maps.services.Status.OK ? data : null), { size: 1 }));
  const hit = res && res[0] ? [Number(res[0].y), Number(res[0].x)] : null;
  geoCache[query] = hit; saveGeo();
  return hit;
}
export const cachedGeo = (query) => geoCache[query];
/** 동네 이름(예: '서울 관악구 봉천동')의 가운데. 장소 검색과 달리 행정구역 주소로만 찾는다. */
export async function geocodeArea(query) {
  const key = 'area:' + query;
  if (geoCache[key] !== undefined) return geoCache[key];
  let maps;
  try { maps = await loadKakao(); } catch { return null; }
  if (!maps.services) return null;
  const { status, data } = await new Promise((resolve) => new maps.services.Geocoder().addressSearch(query, (d, s) => resolve({ data: d, status: s })));
  if (status !== maps.services.Status.OK && status !== maps.services.Status.ZERO_RESULT) return null; // 일시 오류는 저장하지 않는다
  const r = (data || []).find((x) => x.address_type === 'REGION');
  geoCache[key] = r ? [Number(r.y), Number(r.x)] : null; saveGeo();
  return geoCache[key];
}

/* ------------------------------------------------------------------ 공통 */
const LEVEL_TO_Z = (l) => 19 - l;
const Z_TO_LEVEL = (z) => Math.max(1, Math.min(14, Math.round(19 - z)));

/** 배지 HTML(두 엔진 공통). it: {html, cls} */
function badgeEl(it, onPick) {
  const el = document.createElement('button');
  el.type = 'button'; el.className = 'mk ' + (it.cls || '');
  el.innerHTML = it.html;
  el.addEventListener('click', (e) => { e.stopPropagation(); if (onPick) onPick(it); });
  return el;
}

/* ------------------------------------------------------------------ 카카오 엔진 */
function kakaoEngine(maps, box, opts, onPick) {
  const root = document.createElement('div'); root.className = 'map-root'; box.appendChild(root);
  const map = new maps.Map(root, { center: new maps.LatLng(opts.center[0], opts.center[1]), level: Z_TO_LEVEL(opts.zoom) });
  map.addControl(new maps.ZoomControl(), maps.ControlPosition.RIGHT);
  const overlays = new Map(); const polys = [];
  const idleFns = [];
  maps.event.addListener(map, 'idle', () => idleFns.forEach((f) => f(view())));
  function view() {
    const b = map.getBounds(); const sw = b.getSouthWest(); const ne = b.getNorthEast(); const c = map.getCenter();
    return { center: [c.getLat(), c.getLng()], zoom: LEVEL_TO_Z(map.getLevel()), bbox: [sw.getLng(), sw.getLat(), ne.getLng(), ne.getLat()] };
  }
  return {
    kind: 'kakao', root,
    view,
    onIdle(fn) { idleFns.push(fn); },
    moveTo(lat, lon, zoom) { map.setLevel(Z_TO_LEVEL(zoom ?? LEVEL_TO_Z(map.getLevel()))); map.setCenter(new maps.LatLng(lat, lon)); },
    setItems(items) {
      const seen = new Set();
      for (const it of items) {
        seen.add(it.id);
        const old = overlays.get(it.id);
        if (old && old.sig === it.html + it.cls) { old.ov.setZIndex(it.z || 1); continue; }
        if (old) old.ov.setMap(null);
        const ov = new maps.CustomOverlay({ position: new maps.LatLng(it.lat, it.lon), content: badgeEl(it, onPick), yAnchor: 1, zIndex: it.z || 1 });
        ov.setMap(map); overlays.set(it.id, { ov, sig: it.html + it.cls });
      }
      for (const [id, o] of overlays) if (!seen.has(id)) { o.ov.setMap(null); overlays.delete(id); }
    },
    setPolys(list) {
      polys.splice(0).forEach((p) => p.setMap(null));
      for (const pl of list) {
        for (const ring of pl.rings) {
          const p = new maps.Polygon({ map, path: ring.map(([lo, la]) => new maps.LatLng(la, lo)), strokeWeight: pl.hot ? 2.5 : 1, strokeColor: pl.stroke || '#64748B', strokeOpacity: pl.hot ? 0.95 : 0.55, fillColor: pl.fill || '#94A3B8', fillOpacity: pl.fillOpacity ?? 0.08 });
          if (pl.onClick) maps.event.addListener(p, 'click', () => pl.onClick(pl));
          polys.push(p);
        }
      }
    },
    relayout() { map.relayout(); },
    destroy() { overlays.forEach((o) => o.ov.setMap(null)); root.remove(); },
  };
}

/* ------------------------------------------------------------------ SVG 대체 엔진 */
function svgEngine(box, opts, onPick) {
  const root = document.createElement('div'); root.className = 'map-root map-svg'; box.appendChild(root);
  root.innerHTML = '<svg class="fm-svg" aria-hidden="true"></svg><div class="fm-badges"></div><div class="fm-zoom"><button type="button" data-z="1" aria-label="확대">+</button><button type="button" data-z="-1" aria-label="축소">−</button></div><div class="fm-note">간이 지도 · 카카오 지도를 불러오지 못해 행정 경계로 보여 드립니다</div>';
  const svg = root.querySelector('svg'); const layer = root.querySelector('.fm-badges');
  let st = { lat: opts.center[0], lon: opts.center[1], z: opts.zoom };
  let items = []; let polys = []; const idleFns = []; let raf = 0; let idleT = 0;
  const T = 256;
  const wx = (lon, z) => ((lon + 180) / 360) * T * 2 ** z;
  const wy = (lat, z) => { const s = Math.sin((lat * Math.PI) / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * T * 2 ** z; };
  const lonOf = (x, z) => (x / (T * 2 ** z)) * 360 - 180;
  const latOf = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / (T * 2 ** z); return (180 / Math.PI) * Math.atan(Math.sinh(n)); };
  const size = () => ({ w: root.clientWidth || 600, h: root.clientHeight || 400 });
  function view() {
    const { w, h } = size(); const cx = wx(st.lon, st.z); const cy = wy(st.lat, st.z);
    return { center: [st.lat, st.lon], zoom: st.z, bbox: [lonOf(cx - w / 2, st.z), latOf(cy + h / 2, st.z), lonOf(cx + w / 2, st.z), latOf(cy - h / 2, st.z)] };
  }
  function draw() {
    raf = 0;
    const { w, h } = size(); const cx = wx(st.lon, st.z); const cy = wy(st.lat, st.z);
    const P = (lon, lat) => [wx(lon, st.z) - cx + w / 2, wy(lat, st.z) - cy + h / 2];
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    let s = '';
    for (const pl of polys) {
      const d = pl.rings.map((r) => 'M' + r.map(([lo, la]) => P(lo, la).map((v) => v.toFixed(1)).join(',')).join('L') + 'Z').join('');
      s += `<path d="${d}" class="fm-poly ${pl.hot ? 'hot' : ''}" data-i="${polys.indexOf(pl)}"/>`;
    }
    svg.innerHTML = s;
    layer.innerHTML = '';
    for (const it of items) {
      const [x, y] = P(it.lon, it.lat);
      if (x < -60 || y < -40 || x > w + 60 || y > h + 40) continue;
      const el = badgeEl(it, onPick); el.style.left = x.toFixed(0) + 'px'; el.style.top = y.toFixed(0) + 'px'; el.style.zIndex = it.z || 1;
      layer.appendChild(el);
    }
  }
  const sched = () => { if (!raf) raf = requestAnimationFrame(draw); clearTimeout(idleT); idleT = setTimeout(() => idleFns.forEach((f) => f(view())), 220); };
  svg.addEventListener('click', (e) => { const t = e.target.closest('path[data-i]'); if (t) { const pl = polys[+t.dataset.i]; if (pl && pl.onClick) pl.onClick(pl); } });
  let drag = null;
  root.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; drag = { x: e.clientX, y: e.clientY, cx: wx(st.lon, st.z), cy: wy(st.lat, st.z), moved: false }; root.setPointerCapture(e.pointerId); });
  root.addEventListener('pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x; const dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true; st.lon = lonOf(drag.cx - dx, st.z); st.lat = latOf(drag.cy - dy, st.z); sched(); });
  root.addEventListener('pointerup', () => { drag = null; });
  root.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1 : -1); }, { passive: false });
  function zoomBy(d) { st.z = Math.max(6, Math.min(18, st.z + d)); sched(); }
  root.querySelector('.fm-zoom').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) zoomBy(+b.dataset.z); });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => sched()) : null; if (ro) ro.observe(root);
  sched();
  return {
    kind: 'svg', root, view, onIdle(fn) { idleFns.push(fn); },
    moveTo(lat, lon, zoom) { st = { lat, lon, z: zoom ?? st.z }; sched(); },
    setItems(list) { items = list; sched(); },
    setPolys(list) { polys = list; sched(); },
    relayout() { sched(); },
    destroy() { if (ro) ro.disconnect(); root.remove(); },
  };
}

/** 지도 하나를 box 안에 만든다. opts: { center:[lat,lon], zoom, onPick(item) } */
export async function mountMap(box, opts) {
  box.innerHTML = '';
  try {
    const maps = await loadKakao();
    return kakaoEngine(maps, box, opts, opts.onPick);
  } catch (e) {
    return svgEngine(box, opts, opts.onPick);
  }
}

/** 두 좌표 사이 대략 거리(m) */
export function distM(a, b) {
  const R = 6371000; const rad = (x) => (x * Math.PI) / 180;
  const dLa = rad(b[0] - a[0]); const dLo = rad(b[1] - a[1]);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export { esc };
