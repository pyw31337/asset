// 단지 상세 — 실거래 추이 · 호가(직방, 일 단위) · 전세 · 단지 정보. 호갱노노·네이버부동산이 보여 주는 것을 공개 자료로 이어 붙입니다.
import { esc, n, pct, tone, eok, dDot, median, reSummary, reApt, reRent, aptInfo, askIndex, askDetail, aptKey, today, shiftDays } from '../core.js';
import { line, spark } from '../chart.js';
import { aptStats, BANDS } from './realty.js';
import { aptStar, empty } from '../ui.js';

const norm = (s) => String(s || '').replace(/아파트|\s|[()[\]·.,-]/g, '').toLowerCase();
const AREA_KEY = { s: 'all', m: 'all', l: '84', xl: 'big', all: 'all' };

export async function render(root, params, app) {
  const [code, name, umdArg] = params.m;
  const [sum, data, rent, info, ask] = await Promise.all([reSummary(), reApt(code), reRent(code), aptInfo(), askIndex().catch(() => null)]);
  const reg = sum.regions.find((r) => r.code === code);
  const key = Object.keys(data || {}).find((k) => k === name) || Object.keys(data || {}).find((k) => norm(k) === norm(name));
  app.setTitle(name);
  if (!key) { root.innerHTML = `<div class="page">${empty('이 단지의 실거래 기록이 없습니다', `<p>${esc(name)}</p><p style="margin-top:12px"><a class="btn pri" href="#/realty?c=${code}">지도로 돌아가기</a></p>`)}</div>`; return; }
  const rows = data[key]; const umd = umdArg || (rows[0] && rows[0][6]) || '';
  const ik = aptKey(code, key, umd); const meta = info && info.items && info.items[ik]; const spec = info && info.spec && info.spec.items && info.spec.items[ik];
  const askItem = ask && ask.items && ask.items[ik]; const askD = askItem ? await askDetail(askItem.z).catch(() => null) : null;
  const rentRows = rent && (rent[key] || rent[Object.keys(rent).find((k) => norm(k) === norm(key))]) || [];
  // 면적 탭: 거래가 많은 전용면적(반올림)
  const cnt = new Map(); for (const r of rows) if (!r[4]) { const a = Math.round(r[1]); cnt.set(a, (cnt.get(a) || 0) + 1); }
  const areas = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]).sort((a, b) => a - b);
  const S = { area: areas.includes(84) ? 84 : areas[Math.floor(areas.length / 2)] || 0 };
  const st = (a) => { const sub = a ? rows.filter((r) => Math.round(r[1]) === a) : rows; return aptStats(sub, 'all'); };

  root.innerHTML = `<div class="page"><p class="crumbs"><a href="#/realty">부동산</a> › <a href="#/realty?c=${code}">${esc(reg ? reg.group_label + ' ' + reg.name : code)}</a> › ${esc(umd)}</p>
    <div class="apt-hero" style="margin-top:8px"><div><h1>${esc(key)}</h1><p class="sub">${esc((meta && meta.road) || (meta && meta.addr) || umd)}${meta && meta.build ? ` · ${meta.build}년 준공` : ''}${meta && meta.units ? ` · ${n(meta.units)}세대` : ''}</p></div>
      <div style="display:flex;gap:8px;align-items:center">${aptStar(code, key).replace('<button', `<button data-umd="${esc(umd)}" data-region="${esc(reg ? reg.group_label + ' ' + reg.name : '')}"`)}<a class="btn" href="#/realty?c=${code}&u=${encodeURIComponent(umd)}">지도에서 보기</a><a class="btn line" href="#/me/homes">내 부동산에 기록</a></div></div>
    <div class="card" style="margin-top:14px"><div class="seg pyung-tabs" id="at">${areas.map((a) => `<button type="button" data-a="${a}">${a}㎡</button>`).join('')}<button type="button" data-a="0">전체</button></div><div id="pb"></div>
      <div class="chart-bar" style="margin-top:12px"><div class="legend" id="lg"></div></div><div class="chart-box" id="cb"></div></div>
    <div class="grid g-main" style="margin-top:14px"><div class="card"><div class="sec-hd"><h2>최근 실거래</h2><span class="note">국토교통부 · 해제 거래 제외</span></div><div class="scroll-x"><table class="tbl"><thead><tr><th>계약일</th><th>전용</th><th>층</th><th>동</th><th>거래가</th></tr></thead><tbody id="tb"></tbody></table></div></div>
      <div class="grid" style="align-content:start"><div class="card"><div class="sec-hd"><h2>단지 정보</h2></div><dl class="spec" style="grid-template-columns:1fr">${[
        meta && meta.units ? ['세대수', n(meta.units) + '세대'] : null, meta && meta.dongs ? ['동 수', meta.dongs + '개 동'] : null, meta && meta.use_date ? ['사용승인', meta.use_date] : null,
        spec && spec.builder ? ['시공사', esc(spec.builder)] : null, spec && spec.heat_type ? ['난방', esc(spec.heat_type)] : null, spec && spec.hall_type ? ['복도', esc(spec.hall_type)] : null,
        spec && spec.park_total ? ['주차', `${n(spec.park_total)}대 (세대당 ${spec.park_per_unit ?? '-'})`] : null, spec && spec.top_floor ? ['최고층', spec.top_floor + '층'] : null,
        spec && spec.subway_station ? ['지하철', `${esc(spec.subway_line || '')} ${esc(spec.subway_station)}${spec.subway_time ? ' · ' + esc(spec.subway_time) : ''}`] : null, spec && spec.education ? ['학교', esc(spec.education)] : null,
        askD && askD.info && askD.info.far ? ['용적률/건폐율', `${askD.info.far}% / ${askD.info.bcr}%`] : null,
      ].filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('') || '<p class="sub">단지 정보를 아직 받지 못했습니다.</p>'}</dl><p class="note" style="margin-top:8px">출처: 국토교통부 K-apt · 직방 · OpenStreetMap</p></div>
      <div class="card" id="rentbox"></div></div></div></div>`;

  const $ = (s) => root.querySelector(s); let ctl = null;
  function paint() {
    const a = S.area; const sub = a ? rows.filter((r) => Math.round(r[1]) === a) : rows; const s = st(a);
    root.querySelectorAll('#at button').forEach((b) => b.classList.toggle('on', +b.dataset.a === a));
    const bandKey = a ? (a >= 96 ? 'big' : a >= 80 ? '84' : a >= 56 ? '59' : 'all') : 'all';
    const ak = askD && askD.days && askD.days.length ? askD.days[askD.days.length - 1] : null; const ask1 = ak && ak.A1 && (ak.A1[bandKey] || ak.A1.all);
    const jeon = rentRows.filter((r) => (a ? Math.round(r[1]) === a : true) && r[3] > 0); const jm = jeon.length ? median(jeon.sort((x, y) => (x[0] < y[0] ? 1 : -1)).slice(0, 6).map((r) => r[3])) : null;
    $('#pb').innerHTML = s ? `<div class="pricebox"><div><small>실거래 중위 (최근 4개월)</small><b>${eok(s.med)}</b> ${s.chg !== null ? `<span class="${tone(s.chg)}" style="font-weight:700">${pct(s.chg, 1)}</span>` : ''}</div><div><small>마지막 거래</small><b>${eok(s.last[3])}</b> <span class="sub">${dDot(s.last[0])} · ${s.last[2]}층</span></div><div><small>최고가 (기록 기간)</small><b>${eok(s.hi)}</b></div>${ask1 ? `<div><small>호가 중위 (매매 ${ask1.n}건)</small><b>${eok(ask1.med)}</b> <span class="${tone(ask1.med - s.med)}" style="font-weight:700">${pct((ask1.med / s.med - 1) * 100, 1)}</span></div>` : ''}${jm ? `<div><small>전세 중위</small><b>${eok(jm)}</b> <span class="sub">전세가율 ${n(jm / s.med * 100, 0)}%</span></div>` : ''}</div>` : '<p class="sub" style="margin-top:12px">이 면적의 거래가 없습니다.</p>';
    // 일 단위 중위가 + 30일 이동 중위
    const byD = new Map(); for (const r of sub) if (!r[4]) (byD.get(r[0]) || byD.set(r[0], []).get(r[0])).push(r[3]);
    const ds = [...byD.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([d, v]) => ({ d, v: median(v) }));
    const ma = ds.map((p) => { const from = shiftDays(p.d, -45); const w = ds.filter((q) => q.d <= p.d && q.d >= from).map((q) => q.v); return { d: p.d, v: median(w) }; });
    const series = [{ name: '실거래가', rows: ds, color: 'var(--c1)', w: 1.4 }, { name: '45일 중위', rows: ma, color: 'var(--ink)', w: 2.4 }];
    const rr = jeon.map((r) => ({ d: r[0], v: r[3] })).sort((x, y) => (x.d < y.d ? -1 : 1)); if (rr.length > 1) series.push({ name: '전세', rows: rr, color: 'var(--c2)', dash: '4 3', w: 1.4 });
    if (askD && askD.days) { const ar = askD.days.map((d) => ({ d: d.d, v: d.A1 && (d.A1[bandKey] || d.A1.all) ? (d.A1[bandKey] || d.A1.all).med : null })).filter((x) => x.v); if (ar.length > 1) series.push({ name: '호가 중위', rows: ar, color: 'var(--c5)', w: 2 }); }
    if (ctl) ctl.destroy();
    if (ds.length < 2) { $('#cb').innerHTML = '<div class="chart-empty">그래프를 그릴 만큼 거래가 쌓이지 않았습니다. (수집 기간 안에서 거래가 1일뿐)</div>'; $('#lg').innerHTML = ''; }
    else { ctl = line($('#cb'), { series, fmt: (v) => eok(v, true), height: window.innerWidth < 760 ? 240 : 300, label: `${key} 실거래 추이` }); $('#lg').innerHTML = series.map((x) => `<span><i style="background:${x.color}"></i>${esc(x.name)}</span>`).join('') + `<span>실거래 기록 ${esc(reg ? reg.from : '')}~</span>`; }
    $('#tb').innerHTML = [...sub].sort((x, y) => (x[0] < y[0] ? 1 : -1)).slice(0, 24).map((r) => `<tr class="${r[4] ? 'sub2' : ''}"><td>${dDot(r[0])}</td><td>${n(r[1], 1)}㎡</td><td>${r[2]}층</td><td>${esc(r[5] || '—')}</td><td><b>${eok(r[3])}</b>${r[4] ? ' <span class="badge">해제</span>' : ''}</td></tr>`).join('');
    // 전세 박스
    $('#rentbox').innerHTML = rentRows.length ? `<div class="sec-hd"><h2>전세·월세</h2></div><div class="rows">${[...rentRows].filter((r) => r[3] > 0).sort((x, y) => (x[0] < y[0] ? 1 : -1)).slice(0, 5).map((r) => `<div><div class="grow"><span class="nm">전세 ${eok(r[3])}</span><span class="meta">${dDot(r[0])} · ${n(r[1], 0)}㎡ · ${r[2]}층</span></div></div>`).join('')}</div><p class="note">최근 6개월 신고분 · 월세 제외</p>` : '<div class="sec-hd"><h2>전세·월세</h2></div><p class="sub">전세 신고 기록이 없습니다.</p>';
  }
  $('#at').addEventListener('click', (e) => { const b = e.target.closest('button[data-a]'); if (!b) return; S.area = +b.dataset.a; paint(); });
  paint();
  void spark; void today; void BANDS; void AREA_KEY; void umdArg;
  return () => { if (ctl) ctl.destroy(); };
}
