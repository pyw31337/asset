// 부동산 — 지도에서 구 → 동 → 단지로 들어가며 실거래·호가를 보고, 내 집·관심 단지를 한 지도에 겹쳐 봅니다.
import { esc, n, pct, tone, eok, dDot, reSummary, reApt, aptInfo, aptIndex, geoBounds, askIndex, watch, prefs, savePrefs, signedIn, median, aptKey, hasApt, geoDong } from '../core.js';
import { mountMap, geocode, geocodeArea, cachedGeo } from '../map.js';
import { linkDongs, sggAt, spread } from '../dongs.js';
import { loadAssets } from '../mine.js';
import { homeRole } from '../ledger.js';
import { empty } from '../ui.js';
import { BANDS, norm, aptStats, aptGroups, THIN } from '../apts.js';

const DAY = 86400000;

export async function render(root, params) {
  const [sum, bounds, info, aidx, ask] = await Promise.all([reSummary(), geoBounds(), aptInfo(), aptIndex().catch(() => []), askIndex().catch(() => null)]);
  const regions = new Map(sum.regions.map((r) => [r.code, r]));
  const sgg = new Map(((bounds && bounds.sgg) || []).filter((b) => regions.has(b.code)).map((b) => [b.code, b])); // 경계와 실거래가 같은 시군구 코드를 쓴다
  const sggList = [...sgg.values()];
  const S = { code: params.q.get('c') || (prefs.hood && prefs.hood.code) || '11530', umd: params.q.get('u') || '', umds: params.q.get('u') ? [params.q.get('u')] : null, band: 'l', sort: 'n', q: '', hot: null, tradesBy: new Map() };
  if (!regions.has(S.code)) S.code = '11530';
  const assets = signedIn() ? await loadAssets().catch(() => []) : [];
  const mineList = [];
  for (const a of assets.filter((x) => x.category === 'realestate')) { const m = a.meta || {}; if (m.apt_code && m.apt_name) mineList.push({ code: m.apt_code, apt: m.apt_name, umd: m.umd || '', role: homeRole(a) }); }
  for (const w of watch.a) if (!mineList.some((x) => x.code === w.code && x.apt === w.apt && (!x.umd || !w.umd || x.umd === w.umd))) mineList.push({ code: w.code, apt: w.apt, umd: w.umd || '', role: 'watch' });
  const infoBy = new Map(); for (const [k, v] of Object.entries((info && info.items) || {})) infoBy.set(k, v);
  const askBy = new Map(); if (ask) for (const [k, v] of Object.entries(ask.items || {})) askBy.set(k, v);

  root.innerHTML = `<div class="rmap"><aside class="rside" id="side"><div class="dock" aria-hidden="true"></div><div class="rside-hd"><div class="crumbs" id="crumb"></div>
      <div class="filters"><select id="f-gu" aria-label="지역"></select><select id="f-band" aria-label="면적">${Object.entries(BANDS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select></div>
      <div class="rl-search-row"><input id="f-q" type="search" placeholder="단지명 검색"><button type="button" class="ea-search-btn" id="f-q-btn">검색</button></div>
      <div class="ea-list-head rl-list-head"><span class="sub" id="rl-count"></span><div class="ea-list-sort"><select id="f-sort" aria-label="정렬"><option value="n">거래 많은 순</option><option value="p">가격 높은 순</option><option value="c">상승률 순</option><option value="d">최근 거래 순</option><option value="a">가나다 순</option></select></div></div></div><div class="rside-body" id="list"></div></aside>
    <div class="rmap-m"><div class="map-box" id="mapbox"></div><div class="map-hud"><div class="seg" id="mine-seg"><button type="button" class="on" data-v="1">내 집·관심 표시</button></div></div><div class="map-legend" id="mlg">빨강 = 상승 · 파랑 = 하락 · 검정 = 내 단지<br>경계: 통계청 SGIS · <a class="link" href="https://github.com/vuski/admdongkor" target="_blank" rel="noopener">vuski/admdongkor</a> (CC BY 4.0, 단순화)</div></div></div>`;
  const $ = (s) => root.querySelector(s);
  const sel = $('#f-gu'); sel.innerHTML = [...sum.regions].sort((a, b) => (a.group_label + a.name).localeCompare(b.group_label + b.name, 'ko')).map((r) => `<option value="${r.code}">${esc(r.group_label)} ${esc(r.name)}</option>`).join('');
  $('#f-band').value = S.band;

  /* 구별 거래 자료(필요할 때만 읽음) */
  const loadGu = async (code) => { if (S.tradesBy.has(code)) return S.tradesBy.get(code); const p = reApt(code).then(aptGroups); S.tradesBy.set(code, p); return p; };
  const coordOf = (code, name, umd) => {
    const it = infoBy.get(aptKey(code, name, umd)); if (it && it.lat) return [it.lat, it.lon];
    const a = askBy.get(aptKey(code, name, umd)); if (a && a.lat) return [a.lat, a.lon];
    const reg = regions.get(code); const g = cachedGeo(`${reg ? reg.group_label + ' ' + reg.name : ''} ${umd} ${name}`.trim()); return g && inGu(code, g) ? g : null;
  };
  const askOf = (code, name, umd) => askBy.get(aptKey(code, name, umd)) || null;

  let map = null; let seq = 0; let mapSeq = 0; const asked = new Set();
  const regLabel = (c) => { const r = regions.get(c); return r ? `${r.group_label} ${r.name}` : c; };
  const priceTxt = (v) => (v == null ? '—' : eok(v, true));

  async function guList() {
    const data = await loadGu(S.code); const out = [];
    for (const { name, umd, rows } of data) {
      if (S.umds && !S.umds.includes(umd)) continue;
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
    const rlCnt = $('#rl-count'); if (rlCnt) rlCnt.textContent = `${n(list.length)}개 단지`;
    $('#crumb').innerHTML = `<a href="#/realty" data-reset>전국</a> › <a href="#/realty?c=${S.code}">${esc(regLabel(S.code))}</a>${S.umd ? ` › <b>${esc(S.umd)}</b>` : ''}${r && r.p84_3 ? ` <span class="sub2">· 84㎡ 중위 ${eok(r.p84_3, true)} · 3개월 ${n(r.n3)}건</span>` : ''}`;
    $('#list').innerHTML = list.length ? list.slice(0, 120).map((x, i) => { const a = x.ask && x.ask.t && (x.ask.t[S.band === 'l' ? '84' : 'all'] || x.ask.t.all); return `<div class="aptrow ${S.hot === x.name + '|' + x.umd ? 'hot' : ''}" data-i="${i}"><span class="nm">${esc(x.name)} ${hasApt(x.code, x.name, x.umd) ? '<span class="badge ok">관심</span>' : ''}</span><span class="p">${priceTxt(x.st.med)}</span><span class="m">${esc(x.umd)} · 실거래 ${x.st.n}건 · ${dDot(x.st.last[0]).slice(0, 10)}${a && a.med ? ` · 호가 ${priceTxt(a.med)}` : ''}</span><span class="d ${tone(x.st.chg)}">${x.st.chg === null ? THIN : pct(x.st.chg, 1)}</span></div>`; }).join('') + (list.length > 120 ? `<p class="note" style="padding:12px 16px">상위 120개만 표시합니다. 필터로 좁혀 보세요.</p>` : '') : `<div style="padding:24px 16px">${empty('이 조건의 실거래가 없습니다', '<p>면적이나 동 선택을 바꿔 보세요.</p>')}</div>`;
    $('#list').onclick = (e) => { const row = e.target.closest('.aptrow'); if (!row) return; const x = list[+row.dataset.i]; if (x.ll && map) { map.moveTo(x.ll[0], x.ll[1], Math.max(map.view().zoom, 16)); S.hot = x.name + '|' + x.umd; } else location.hash = `#/apt/${x.code}/${encodeURIComponent(x.name)}/${encodeURIComponent(x.umd)}`; };
    $('#list').ondblclick = (e) => { const row = e.target.closest('.aptrow'); if (!row) return; const x = list[+row.dataset.i]; location.hash = `#/apt/${x.code}/${encodeURIComponent(x.name)}/${encodeURIComponent(x.umd)}`; };
    return list;
  }

  /* 지도 배지 */
  const dongCache = new Map();
  /** 이 구의 동 묶음: 행정동 경계와 실거래 법정동을 이은 것 + 경계를 찾지 못한 동 */
  const loadDongs = (code) => { if (!dongCache.has(code)) dongCache.set(code, Promise.all([geoDong(code).catch(() => null), loadGu(code)]).then(([d, data]) => ({ dongs: d || [], ...linkDongs(d || [], new Set(data.map((x) => x.umd).filter(Boolean))) }))); return dongCache.get(code); };
  const inGu = (code, ll) => { const b = sgg.get(code) && sgg.get(code).bbox; return !b || (ll[1] >= b[0] - 0.01 && ll[1] <= b[2] + 0.01 && ll[0] >= b[1] - 0.01 && ll[0] <= b[3] + 0.01); }; // 이름만 같은 다른 지역 결과를 거른다
  const find = async (fn, code, q) => { const ll = await fn(q); return ll && inGu(code, ll) ? ll : null; };
  const pickDong = async (umds, label) => { S.umds = umds; S.umd = label; await paintList(); await paintMap(); };
  async function paintMap() {
    if (!map) return; const v = map.view(); const z = v.zoom; const items = []; const polys = [];
    const my = ++mapSeq; const jobs = [];
    const later = (q, fn) => { if (!asked.has(q)) jobs.push([q, fn]); };
    const inView = (lat, lon) => lon >= v.bbox[0] && lon <= v.bbox[2] && lat >= v.bbox[1] && lat <= v.bbox[3];
    if (z < 12) {
      const px = map.root.clientWidth / (v.bbox[2] - v.bbox[0]); const py = map.root.clientHeight / (v.bbox[3] - v.bbox[1]);
      const cand = sggList.map((g) => ({ g, r: regions.get(g.code) })).filter(({ g, r }) => r.p84_3 && inView(g.center[1], g.center[0])).sort((a, b) => (b.g.code === S.code) - (a.g.code === S.code) || b.r.n3 - a.r.n3);
      for (const { g, r } of spread(cand, (x) => [x.g.center[0] * px, x.g.center[1] * py])) items.push({ id: 'g' + g.code, lat: g.center[1], lon: g.center[0], cls: 'gu ' + tone(r.ppy3_yoy), html: `<span class="pill"><small>${esc(r.name.length < 3 ? r.group_label + ' ' + r.name : r.name)}</small><b>${eok(r.p84_3, true)}</b></span>`, z: 5, kind: 'gu', code: g.code });
      if (z >= 9 && sgg.has(S.code)) polys.push({ rings: sgg.get(S.code).rings, hot: true, fillOpacity: 0.04 });
    } else {
      const code = S.code; const s = sgg.get(code); const reg = regions.get(code); const place = `${reg.group_label} ${reg.name}`;
      const [data, D] = await Promise.all([loadGu(code), loadDongs(code)]); if (my !== mapSeq) return;
      const byUmd = new Map();
      for (const { umd: u, rows } of data) { (byUmd.get(u) || byUmd.set(u, []).get(u)).push(...rows.filter((r) => !r[4] && r[1] >= 80 && r[1] < 96 && Date.now() - Date.parse(r[0]) <= 180 * DAY).map((r) => r[3])); }
      const { dongs } = D;
      if (z < 15) {
        const on = (g) => !!S.umds && g.umds.some((u) => S.umds.includes(u));
        for (const d of dongs) {
          const g = D.groups.find((x) => x.parts.includes(d)); const hot = !!g && on(g);
          polys.push({ rings: d.rings, hot, fillOpacity: hot ? 0.12 : 0.05, onClick: g ? () => (hot ? pickDong(null, '') : pickDong(g.umds, g.label)) : null });
        }
        const badge = (umds, label, ll) => { const arr = umds.flatMap((u) => byUmd.get(u) || []); if (arr.length >= 3 && inView(ll[0], ll[1])) items.push({ id: 'd' + code + label + umds.length, lat: ll[0], lon: ll[1], cls: 'dim', html: `<span class="pill"><small>${esc(label)}</small><b>${eok(median(arr), true)}</b></span>`, z: 4, kind: 'dong', umd: label, umds }); };
        for (const g of D.groups) badge(g.umds, g.label, [g.center[1], g.center[0]]);
        // 경계 이름과 다른 법정동(봉천동 등)은 카카오 주소 검색으로 자리만 찾는다. 못 찾으면 지도에 올리지 않고 목록에만 둔다.
        const loose = map.kind === 'kakao' ? D.loose.filter((u) => (byUmd.get(u) || []).length >= 3) : [];
        for (const u of loose) { const q = `${place} ${u}`; const ll = cachedGeo('area:' + q); if (ll && inGu(code, ll)) badge([u], u, ll); else if (ll === undefined) later('area:' + q, () => geocodeArea(q)); }
      }
      if (z >= 14 || !dongs.length) {
        const list = await guList();
        // 좌표가 없는 단지는 거래 많은 순으로 찾아 채운다(찾은 자리는 이 기기에 저장돼 다음에는 바로 나온다)
        if (map.kind === 'kakao') for (const x of list.filter((y) => !y.ll && cachedGeo(`${place} ${y.umd} ${y.name}`) === undefined).slice(0, 24)) later(`${place} ${x.umd} ${x.name}`, async () => { x.ll = await find(geocode, code, `${place} ${x.umd} ${x.name}`); });
        for (const x of list) {
          if (!x.ll || !inView(x.ll[0], x.ll[1])) continue;
          const a = x.ask && x.ask.t && (x.ask.t.all || null);
          items.push({ id: 'a' + code + x.name + '|' + x.umd, lat: x.ll[0], lon: x.ll[1], cls: tone(x.st.chg), html: `<span class="pill"><small>${esc(x.name)}</small><b>${priceTxt(x.st.med)}</b>${a && a.med ? `<small>호가 ${priceTxt(a.med)}</small>` : ''}</span>`, z: 6 + (x.name + '|' + x.umd === S.hot ? 50 : 0), kind: 'apt', code, name: x.name, umd: x.umd });
          if (items.length > 220) break;
        }
      }
      if (s && z >= 12) polys.push({ rings: s.rings, hot: false, fillOpacity: 0, stroke: '#0F172A' });
    }
    // 내 집·관심
    const mineBtn = $('#mine-seg button'); if (!mineBtn) return;
    if (mineBtn.classList.contains('on')) for (const m of mineList) {
      const reg = regions.get(m.code); let ll = coordOf(m.code, m.apt, m.umd);
      if (!ll && map.kind === 'kakao' && reg) ll = await find(geocode, m.code, `${reg.group_label} ${reg.name} ${m.umd} ${m.apt}`);
      if (!ll) continue;
      items.push({ id: 'm' + m.code + m.apt + '|' + m.umd, lat: ll[0], lon: ll[1], cls: 'mine', html: `<span class="pill"><small>${m.role === 'own' ? '내 집' : m.role === 'past' ? '살았던 집' : m.role === 'candidate' ? '관심 집' : '관심'}</small><b>${esc(m.apt)}</b></span>`, z: 100, kind: 'apt', code: m.code, name: m.apt, umd: m.umd });
    }
    if (my !== mapSeq) return; // 그리는 사이 지도가 움직였으면 새 그림에 맡긴다
    map.setItems(items); map.setPolys(polys);
    // 있는 것부터 그린 뒤, 자리를 모르는 곳을 6개씩 찾아 다시 그린다. 같은 곳은 한 번만 묻는다.
    for (let i = 0; i < jobs.length; i += 6) { if (my !== mapSeq) return; await Promise.all(jobs.slice(i, i + 6).map(([q, fn]) => { asked.add(q); return Promise.resolve(fn()).catch(() => null); })); }
    if (jobs.length && my === mapSeq) paintMap();
  }

  map = await mountMap($('#mapbox'), {
    center: sgg.get(S.code) ? [sgg.get(S.code).center[1], sgg.get(S.code).center[0]] : [37.5665, 126.978], zoom: params.q.get('u') ? 14 : 12,
    onPick: (it) => {
      if (it.kind === 'gu') { S.code = it.code; S.umd = ''; S.umds = null; sel.value = S.code; const s = sgg.get(it.code); map.moveTo(s.center[1], s.center[0], 13); paintList(); }
      else if (it.kind === 'dong') { S.umd = it.umd; S.umds = it.umds; map.moveTo(it.lat, it.lon, 15); paintList(); }
      else location.hash = `#/apt/${it.code}/${encodeURIComponent(it.name)}/${encodeURIComponent(it.umd || '')}`;
    },
  });
  map.onIdle((v) => {
    if (v.zoom >= 11) { const c = sggAt(sggList, v.center[0], v.center[1]); if (c && c !== S.code) { S.code = c; S.umd = ''; S.umds = null; sel.value = c; prefs.hood = { code: c }; savePrefs(); paintList(); } }
    paintMap();
  });
  sel.value = S.code;
  sel.onchange = () => { S.code = sel.value; S.umd = ''; S.umds = null; const s = sgg.get(S.code); if (s) map.moveTo(s.center[1], s.center[0], 13); paintList(); paintMap(); };
  $('#f-band').onchange = (e) => { S.band = e.target.value; paintList(); paintMap(); };
  $('#f-sort').onchange = (e) => { S.sort = e.target.value; paintList(); };
  let t = 0; $('#f-q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { S.q = e.target.value; paintList(); paintMap(); }, 180); };
  $('#f-q-btn').onclick = () => { S.q = $('#f-q').value; paintList(); paintMap(); $('#f-q').blur(); };
  $('#mine-seg').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; b.classList.toggle('on'); paintMap(); };
  $('#crumb').addEventListener('click', (e) => { if (e.target.closest('[data-reset]')) { e.preventDefault(); S.umd = ''; S.umds = null; map.moveTo(36.4, 127.8, 7); paintMap(); } });
  const side = $('#side'); side.querySelector('.dock').addEventListener('click', () => { side.classList.toggle('full'); });
  const s0 = sgg.get(S.code); const g0 = s0 && S.umds && (await loadDongs(S.code)).groups.find((g) => g.umds.includes(S.umd));
  if (s0) { const c = g0 ? g0.center : s0.center; map.moveTo(c[1], c[0], S.umds ? 14 : 12); }
  await paintList(); await paintMap();
  return () => map && map.destroy();
}
