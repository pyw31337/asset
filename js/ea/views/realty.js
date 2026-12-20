// 부동산 — 지도에서 구 → 동 → 단지로 들어가며 실거래·호가를 보고, 내 집·관심 단지를 한 지도에 겹쳐 봅니다.
import { esc, n, pct, tone, eok, dDot, reSummary, reApt, aptInfo, aptIndex, geoBounds, askIndex, watch, prefs, savePrefs, signedIn, median, aptKey, hasApt, ago } from '../core.js';
import { mountMap, geocode, cachedGeo } from '../map.js';
import { loadAssets } from '../mine.js';
import { homeRole } from '../ledger.js';
import { aptStar, empty } from '../ui.js';

export const BANDS = { all: ['전체', 0, 999], s: ['~65㎡', 0, 66], m: ['66~79㎡', 66, 80], l: ['84㎡대', 80, 96], xl: ['96㎡~', 96, 999] };
const norm = (s) => String(s || '').replace(/아파트|\s|[()[\]·.,-]/g, '').toLowerCase();
const DAY = 86400000;

/** 단지 거래 → 요약. rows: [date, area, floor, price(만원), cancel, dong, umd] */
export function aptStats(rows, band = 'all', now = Date.now()) {
  const [, lo, hi] = BANDS[band];
  const ok = rows.filter((r) => !r[4] && r[1] >= lo && r[1] < hi).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  if (!ok.length) return null;
  const t = (r) => Date.parse(r[0]);
  const recent = ok.filter((r) => now - t(r) <= 120 * DAY); const prev = ok.filter((r) => now - t(r) > 120 * DAY && now - t(r) <= 300 * DAY);
  const base = recent.length ? recent : ok.slice(0, 3);
  const med = median(base.map((r) => r[3])); const pm = prev.length >= 1 ? median(prev.map((r) => r[3])) : null;
  return { last: ok[0], med, chg: pm && med ? (med / pm - 1) * 100 : null, n: ok.length, nRecent: recent.length, hi: Math.max(...ok.map((r) => r[3])) };
}

export async function render(root, params) {
  const [sum, bounds, info, aidx, ask] = await Promise.all([reSummary(), geoBounds(), aptInfo(), aptIndex().catch(() => []), askIndex().catch(() => null)]);
  const regions = new Map(sum.regions.map((r) => [r.code, r]));
  // 경계 파일은 통계청 코드, 실거래는 법정동 코드 → 시도 접두 + 이름으로 연결
  const KP = { 11: '11', 26: '21', 27: '22', 28: '23', 29: '24', 30: '25', 31: '26', 36: '29', 41: '31', 51: '32', 43: '33', 44: '34', 52: '35', 46: '36', 47: '37', 48: '38', 50: '39' };
  const sgg = new Map();
  for (const r of sum.regions) {
    const hit = ((bounds && bounds.sgg) || []).find((b) => b.name === r.name && b.code.slice(0, 2) === KP[+r.code.slice(0, 2)]);
    if (hit) sgg.set(r.code, { ...hit, bcode: hit.code });
  }
  const S = { code: params.q.get('c') || (prefs.hood && prefs.hood.code) || '11530', umd: params.q.get('u') || '', band: 'l', sort: 'n', q: '', hot: null, tradesBy: new Map() };
  if (!regions.has(S.code)) S.code = '11530';
  const assets = signedIn() ? await loadAssets().catch(() => []) : [];
  const mineList = [];
  for (const a of assets.filter((x) => x.category === 'realestate')) { const m = a.meta || {}; if (m.apt_code && m.apt_name) mineList.push({ code: m.apt_code, apt: m.apt_name, umd: m.umd || '', role: homeRole(a) }); }
  for (const w of watch.a) if (!mineList.some((x) => x.code === w.code && x.apt === w.apt)) mineList.push({ code: w.code, apt: w.apt, umd: w.umd || '', role: 'watch' });
  const infoBy = new Map(); for (const [k, v] of Object.entries((info && info.items) || {})) infoBy.set(k, v);
  const askBy = new Map(); if (ask) for (const [k, v] of Object.entries(ask.items || {})) askBy.set(k, v);

  root.innerHTML = `<div class="rmap"><aside class="rside" id="side"><div class="dock" aria-hidden="true"></div><div class="rside-hd"><div class="crumbs" id="crumb"></div>
      <div class="filters"><select id="f-gu" aria-label="지역"></select><select id="f-band" aria-label="면적">${Object.entries(BANDS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select><select id="f-sort" aria-label="정렬"><option value="n">거래 많은 순</option><option value="p">가격 높은 순</option><option value="c">상승률 순</option><option value="d">최근 거래 순</option><option value="a">가나다 순</option></select></div>
      <input id="f-q" type="search" placeholder="단지명 필터" style="margin-top:8px;width:100%;height:34px;border:1px solid var(--line);border-radius:9px;padding:0 10px;background:var(--card)"></div><div class="rside-body" id="list"></div></aside>
    <div class="rmap-m"><div class="map-box" id="mapbox"></div><div class="map-hud"><div class="seg" id="mine-seg"><button type="button" class="on" data-v="1">내 집·관심 표시</button></div></div><div class="map-legend" id="mlg">빨강 = 상승 · 파랑 = 하락 · 검정 = 내 단지</div></div></div>`;
  const $ = (s) => root.querySelector(s);
  const sel = $('#f-gu'); sel.innerHTML = [...sum.regions].sort((a, b) => (a.group_label + a.name).localeCompare(b.group_label + b.name, 'ko')).map((r) => `<option value="${r.code}">${esc(r.group_label)} ${esc(r.name)}</option>`).join('');
  $('#f-band').value = S.band;

  /* 구별 거래 자료(필요할 때만 읽음) */
  const loadGu = async (code) => { if (S.tradesBy.has(code)) return S.tradesBy.get(code); const p = reApt(code).then((d) => d || {}); S.tradesBy.set(code, p); return p; };
  const coordOf = (code, name, umd) => {
    const it = infoBy.get(aptKey(code, name, umd)); if (it && it.lat) return [it.lat, it.lon];
    const a = askBy.get(aptKey(code, name, umd)); if (a && a.lat) return [a.lat, a.lon];
    const reg = regions.get(code); const g = cachedGeo(`${reg ? reg.group_label + ' ' + reg.name : ''} ${umd} ${name}`.trim()); return g || null;
  };
  const askOf = (code, name, umd) => askBy.get(aptKey(code, name, umd)) || null;

  let map = null; let seq = 0;
  const regLabel = (c) => { const r = regions.get(c); return r ? `${r.group_label} ${r.name}` : c; };
  const priceTxt = (v) => (v == null ? '—' : eok(v, true));

  async function guList() {
    const data = await loadGu(S.code); const out = [];
    for (const [name, rows] of Object.entries(data)) {
      const umd = (rows[0] && rows[0][6]) || ''; if (S.umd && umd !== S.umd) continue;
      if (S.q && !norm(name).includes(norm(S.q))) continue;
      const st = aptStats(rows, S.band); if (!st) continue;
      out.push({ code: S.code, name, umd, st, ask: askOf(S.code, name, umd), ll: coordOf(S.code, name, umd) });
    }
    const by = { n: (a, b) => b.st.n - a.st.n, p: (a, b) => b.st.med - a.st.med, c: (a, b) => (b.st.chg ?? -999) - (a.st.chg ?? -999), d: (a, b) => (a.st.last[0] < b.st.last[0] ? 1 : -1), a: (a, b) => a.name.localeCompare(b.name, 'ko') };
    return out.sort(by[S.sort]);
  }
  async function paintList() {
    const my = ++seq; const list = await guList(); if (my !== seq) return;
    const r = regions.get(S.code);
    $('#crumb').innerHTML = `<a href="#/realty" data-reset>전국</a> › <a href="#/realty?c=${S.code}">${esc(regLabel(S.code))}</a>${S.umd ? ` › <b>${esc(S.umd)}</b>` : ''}${r && r.p84_3 ? ` <span class="sub2">· 84㎡ 중위 ${eok(r.p84_3, true)} · 3개월 ${n(r.n3)}건</span>` : ''}`;
    $('#list').innerHTML = list.length ? list.slice(0, 120).map((x, i) => { const a = x.ask && x.ask.t && (x.ask.t[S.band === 'l' ? '84' : 'all'] || x.ask.t.all); return `<div class="aptrow ${S.hot === x.name ? 'hot' : ''}" data-i="${i}"><span class="nm">${esc(x.name)} ${hasApt(x.code, x.name) ? '<span class="badge ok">관심</span>' : ''}</span><span class="p">${priceTxt(x.st.med)}</span><span class="m">${esc(x.umd)} · 실거래 ${x.st.n}건 · ${dDot(x.st.last[0]).slice(0, 10)}${a && a.med ? ` · 호가 ${priceTxt(a.med)}` : ''}</span><span class="d ${tone(x.st.chg)}">${x.st.chg === null ? '' : pct(x.st.chg, 1)}</span></div>`; }).join('') + (list.length > 120 ? `<p class="note" style="padding:12px 16px">상위 120개만 표시합니다. 필터로 좁혀 보세요.</p>` : '') : `<div style="padding:24px 16px">${empty('이 조건의 실거래가 없습니다', '<p>면적이나 동 선택을 바꿔 보세요.</p>')}</div>`;
    $('#list').onclick = (e) => { const row = e.target.closest('.aptrow'); if (!row) return; const x = list[+row.dataset.i]; if (x.ll && map) { map.moveTo(x.ll[0], x.ll[1], Math.max(map.view().zoom, 16)); S.hot = x.name; } else location.hash = `#/apt/${x.code}/${encodeURIComponent(x.name)}/${encodeURIComponent(x.umd)}`; };
    $('#list').ondblclick = (e) => { const row = e.target.closest('.aptrow'); if (!row) return; const x = list[+row.dataset.i]; location.hash = `#/apt/${x.code}/${encodeURIComponent(x.name)}/${encodeURIComponent(x.umd)}`; };
    return list;
  }

  /* 지도 배지 */
  const nearestGu = (lat, lon) => { let best = null; let bd = 1e9; for (const [c, s] of sgg) { if (!regions.has(c)) continue; const d = (s.center[1] - lat) ** 2 + ((s.center[0] - lon) * 0.8) ** 2; if (d < bd) { bd = d; best = c; } } return best; };
  let geoBusy = false;
  async function paintMap() {
    if (!map) return; const v = map.view(); const z = v.zoom; const items = []; const polys = [];
    const inView = (lat, lon) => lon >= v.bbox[0] && lon <= v.bbox[2] && lat >= v.bbox[1] && lat <= v.bbox[3];
    if (z < 12) {
      for (const [c, s] of sgg) { const r = regions.get(c); if (!r || !r.p84_3 || !inView(s.center[1], s.center[0])) continue; items.push({ id: 'g' + c, lat: s.center[1], lon: s.center[0], cls: 'gu ' + tone(r.ppy3_yoy), html: `<span class="pill"><small>${esc(r.name)}</small><b>${eok(r.p84_3, true)}</b></span>`, z: 5, kind: 'gu', code: c }); }
      if (z >= 9) for (const [c, s] of sgg) if (c === S.code) polys.push({ rings: s.rings, hot: true, fillOpacity: 0.04 });
    } else {
      const code = S.code; const s = sgg.get(code); const dongs = (bounds && bounds.dong && bounds.dong[code]) || [];
      const data = await loadGu(code);
      const byUmd = new Map();
      for (const [name, rows] of Object.entries(data)) { const st = aptStats(rows, 'l'); if (!st) continue; const u = rows[0][6]; (byUmd.get(u) || byUmd.set(u, []).get(u)).push(...rows.filter((r) => !r[4] && r[1] >= 80 && r[1] < 96 && Date.now() - Date.parse(r[0]) <= 180 * DAY).map((r) => r[3])); }
      if (z < 15) for (const d of dongs) {
        polys.push({ rings: d.rings, hot: d.name === S.umd, fillOpacity: d.name === S.umd ? 0.12 : 0.05, onClick: () => { S.umd = d.name === S.umd ? '' : d.name; paintList(); paintMap(); } });
        const arr = byUmd.get(d.name); if (!arr || arr.length < 3 || !inView(d.center[1], d.center[0])) continue;
        items.push({ id: 'd' + code + d.name, lat: d.center[1], lon: d.center[0], cls: 'dim', html: `<span class="pill"><small>${esc(d.name)}</small><b>${eok(median(arr), true)}</b></span>`, z: 4, kind: 'dong', umd: d.name });
      }
      if (z >= 14 || !dongs.length) {
        const list = await guList(); let tried = 0;
        for (const x of list) {
          if (!x.ll && !geoBusy && tried < 8 && map.kind === 'kakao' && z >= 15) { tried += 1; const reg = regions.get(code); const ll = await geocode(`${reg.group_label} ${reg.name} ${x.umd} ${x.name}`); if (ll) x.ll = ll; }
          if (!x.ll || !inView(x.ll[0], x.ll[1])) continue;
          const a = x.ask && x.ask.t && (x.ask.t.all || null);
          items.push({ id: 'a' + code + x.name, lat: x.ll[0], lon: x.ll[1], cls: tone(x.st.chg), html: `<span class="pill"><small>${esc(x.name)}</small><b>${priceTxt(x.st.med)}</b>${a && a.med ? `<small>호가 ${priceTxt(a.med)}</small>` : ''}</span>`, z: 6 + (x.name === S.hot ? 50 : 0), kind: 'apt', code, name: x.name, umd: x.umd });
          if (items.length > 220) break;
        }
      }
      if (s && z >= 12) polys.push({ rings: s.rings, hot: false, fillOpacity: 0, stroke: '#0F172A' });
    }
    // 내 집·관심
    const mineBtn = $('#mine-seg button'); if (!mineBtn) return;
    if (mineBtn.classList.contains('on')) for (const m of mineList) {
      const reg = regions.get(m.code); let ll = coordOf(m.code, m.apt, m.umd);
      if (!ll && map.kind === 'kakao' && reg) ll = await geocode(`${reg.group_label} ${reg.name} ${m.umd} ${m.apt}`);
      if (!ll) continue;
      items.push({ id: 'm' + m.code + m.apt, lat: ll[0], lon: ll[1], cls: 'mine', html: `<span class="pill"><small>${m.role === 'own' ? '내 집' : m.role === 'past' ? '살았던 집' : m.role === 'candidate' ? '관심 집' : '관심'}</small><b>${esc(m.apt)}</b></span>`, z: 100, kind: 'apt', code: m.code, name: m.apt, umd: m.umd });
    }
    map.setItems(items); map.setPolys(polys);
  }

  map = await mountMap($('#mapbox'), {
    center: sgg.get(S.code) ? [sgg.get(S.code).center[1], sgg.get(S.code).center[0]] : [37.5665, 126.978], zoom: params.q.get('u') ? 14 : 12,
    onPick: (it) => {
      if (it.kind === 'gu') { S.code = it.code; S.umd = ''; sel.value = S.code; const s = sgg.get(it.code); map.moveTo(s.center[1], s.center[0], 13); paintList(); }
      else if (it.kind === 'dong') { S.umd = it.umd; map.moveTo(it.lat, it.lon, 15); paintList(); }
      else location.hash = `#/apt/${it.code}/${encodeURIComponent(it.name)}/${encodeURIComponent(it.umd || '')}`;
    },
  });
  map.onIdle((v) => {
    if (v.zoom >= 11) { const c = nearestGu(v.center[0], v.center[1]); if (c && c !== S.code) { S.code = c; S.umd = ''; sel.value = c; prefs.hood = { code: c }; savePrefs(); paintList(); } }
    paintMap();
  });
  sel.value = S.code;
  sel.onchange = () => { S.code = sel.value; S.umd = ''; const s = sgg.get(S.code); if (s) map.moveTo(s.center[1], s.center[0], 13); paintList(); paintMap(); };
  $('#f-band').onchange = (e) => { S.band = e.target.value; paintList(); paintMap(); };
  $('#f-sort').onchange = (e) => { S.sort = e.target.value; paintList(); };
  let t = 0; $('#f-q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { S.q = e.target.value; paintList(); paintMap(); }, 180); };
  $('#mine-seg').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; b.classList.toggle('on'); paintMap(); };
  $('#crumb').addEventListener('click', (e) => { if (e.target.closest('[data-reset]')) { e.preventDefault(); S.umd = ''; map.moveTo(36.4, 127.8, 7); paintMap(); } });
  const side = $('#side'); side.querySelector('.dock').addEventListener('click', () => { side.classList.toggle('full'); });
  const s0 = sgg.get(S.code); if (s0) map.moveTo(s0.center[1], s0.center[0], params.q.get('u') ? 14 : 12);
  await paintList(); await paintMap();
  void ago; void askBy;
  return () => map && map.destroy();
}
