// 투자지표 — 지수·원자재(금·은·원유…)·환율·금리·가상자산·비율을 한 화면에서 비교하고, 눌러서 추이와 분석으로 들어간다.
import { esc, n, pct, tone, snapshot, hist, curOf, lsGet, lsSet, ago } from '../core.js';
import { line, spark, sliceRange, RANGES } from '../chart.js';
import { rebase } from '../stats.js';
import { quoteCard, empty, icon, openFilterSheet } from '../ui.js';

const SHOW = ['kr_index', 'us_index', 'world_index', 'commodity', 'fx', 'rate', 'crypto', 'ratio', 'etf', 'kr_etf'];
const K = 'ea.cmp.v1';
const COLORS = ['var(--ink)', 'var(--c1)', 'var(--c5)', 'var(--c3)', 'var(--c2)', 'var(--c4)'];

export async function render(root) {
  const snap = await snapshot();
  const groups = snap.groups.filter((g) => SHOW.includes(g.id));
  const grpLabel = new Map(groups.map((g) => [g.id, g.label]));
  const by = (g) => snap.items.filter((i) => i.group === g);
  const saved = lsGet(K, null) || { sel: ['^KS11', '^GSPC', 'GC=F', 'KRW=X', 'BTC-USD'], range: 12 };
  const all = snap.items.filter((i) => SHOW.includes(i.group));
  const poolItems = all.filter((i) => !['ratio'].includes(i.group));
  const movers = [...all].filter((i) => i.chg1m != null && !['ratio', 'rate'].includes(i.group)).sort((a, b) => b.chg1m - a.chg1m);
  const mv = (it) => `<a class="rowlink" href="#/i/${encodeURIComponent(it.y)}"><div class="grow"><span class="nm">${esc(it.name)}</span></div><div class="r"><b class="${tone(it.chg1m)}">${pct(it.chg1m, 1)}</b></div></a>`;
  root.innerHTML = `<div class="page"><div class="page-hd"><div><h1>투자지표</h1><p class="mob-hide">지수 · 원자재 · 환율 · 금리 · 가상자산 ${n(all.length)}개 · ${esc(String(snap.source || ''))} · ${esc(ago(snap.fetched_at || snap.updated_at))} 갱신</p></div></div>
    <div class="card"><div class="sec-hd"><h2>지표 비교</h2><span class="note mob-hide">시작일을 100으로 맞춰 흐름을 겹쳐 봅니다</span></div>
      <div class="chart-bar"><div class="seg" id="rg">${RANGES.map(([l, m]) => `<button type="button" data-m="${m}" class="${saved.range === m ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <button type="button" class="mob-pick-btn mob-only" id="ind-mob-pick" aria-haspopup="dialog"><span class="mob-pick-val" id="ind-mob-val">비교 지표 선택</span>${icon('down', 'mob-pick-ic')}</button>
      <div class="chips desk-only" id="sel" style="margin-bottom:8px"></div><div class="chart-box" id="cb"></div><div class="legend" id="lg" style="margin-top:6px"></div>
      <details class="desk-only" id="ind-pool-det" style="margin-top:10px"><summary class="link" style="cursor:pointer">지표 추가·제거</summary><div class="chips" id="pool" style="margin-top:8px"></div></details></div>
    <div class="grid g2" style="margin-top:14px"><div class="card"><div class="sec-hd"><h2>한 달 강세</h2></div><div class="rows">${movers.slice(0, 6).map(mv).join('')}</div></div><div class="card"><div class="sec-hd"><h2>한 달 약세</h2></div><div class="rows">${movers.slice(-6).reverse().map(mv).join('')}</div></div></div>
    ${groups.map((g) => `<section class="block"><div class="sec-hd"><h2>${esc(g.label)}</h2></div><div class="qgrid">${by(g.id).map((it) => quoteCard(it, spark(it.spark, { w: 70, h: 26 }))).join('')}</div></section>`).join('')}
    <p class="note" style="margin-top:20px">원자재는 선물 기준, 가상자산·금 1돈 환산 등은 계산값입니다. 출처: Yahoo Finance 일봉.</p></div>`;
  const sel = root.querySelector('#sel'); const cb = root.querySelector('#cb'); let ctl = null;
  const pool = root.querySelector('#pool');
  const mobPick = root.querySelector('#ind-mob-pick');
  const mobVal = root.querySelector('#ind-mob-val');
  pool.innerHTML = poolItems.map((i) => `<button type="button" class="chip" data-k="${esc(i.y)}">${esc(i.name)}</button>`).join('');
  function updateMobLabel() {
    const names = saved.sel.map((k) => snap._idx.get(k)?.name).filter(Boolean);
    if (!names.length) { mobVal.textContent = '비교 지표 선택'; mobPick.classList.remove('active'); }
    else if (names.length === 1) { mobVal.textContent = names[0]; mobPick.classList.add('active'); }
    else if (names.length === 2) { mobVal.textContent = `${names[0]} · ${names[1]}`; mobPick.classList.add('active'); }
    else { mobVal.textContent = `${names[0]} · ${names[1]} 외 ${names.length - 2}개`; mobPick.classList.add('active'); }
  }
  async function draw() {
    if (ctl) ctl.destroy();
    saved.sel = saved.sel.filter((k) => snap._idx.get(k)).slice(0, 6); lsSet(K, saved);
    updateMobLabel();
    sel.innerHTML = saved.sel.map((k, i) => `<button type="button" class="chip on" data-k="${esc(k)}" style="background:${COLORS[i]};color:#fff">${esc(snap._idx.get(k).name)} ✕</button>`).join('') || '<span class="sub">아래에서 지표를 골라 주세요.</span>';
    pool.querySelectorAll('button').forEach((b) => b.classList.toggle('on', saved.sel.includes(b.dataset.k)));
    const hs = (await Promise.all(saved.sel.map((k) => hist(k)))).map((h, i) => ({ k: saved.sel[i], rows: h ? h.rows : [] })).filter((x) => x.rows.length > 1);
    if (!cb.isConnected || !root.querySelector('#lg')) return;
    if (!hs.length) { cb.innerHTML = '<div class="chart-empty">비교할 지표를 골라 주세요.</div>'; root.querySelector('#lg').innerHTML = ''; return; }
    const cut = hs.map((x) => sliceRange(x.rows, saved.range)); const rb = rebase(cut);
    ctl = line(cb, { series: hs.map((x, i) => ({ name: snap._idx.get(x.k).name, rows: rb[i], color: COLORS[saved.sel.indexOf(x.k)], w: i === 0 ? 2.2 : 1.8 })), fmt: (v) => n(v, 1), height: window.innerWidth < 760 ? 240 : 320, label: '지표 비교 차트(시작=100)' });
    root.querySelector('#lg').innerHTML = hs.map((x, i) => { const r = rb[i]; const ch = r.length ? r[r.length - 1].v - 100 : null; return `<span><i style="background:${COLORS[saved.sel.indexOf(x.k)]}"></i>${esc(snap._idx.get(x.k).name)} <b class="${tone(ch)}">${pct(ch, 1)}</b></span>`; }).join('');
  }
  const toggleKey = (k) => { saved.sel = saved.sel.includes(k) ? saved.sel.filter((x) => x !== k) : [...saved.sel, k].slice(-6); draw(); };
  const toggle = (e) => { const b = e.target.closest('button[data-k]'); if (!b) return; toggleKey(b.dataset.k); };
  sel.addEventListener('click', toggle); pool.addEventListener('click', toggle);
  mobPick.addEventListener('click', () => {
    openFilterSheet({
      title: '비교 지표 선택',
      subtitle: `최대 6개 비교 · 현재 ${saved.sel.length}개 선택`,
      searchable: true,
      searchPlaceholder: '지표 검색 (예: 코스피, 금, 환율)',
      selectedChips: saved.sel.map((k, i) => ({ value: k, label: snap._idx.get(k)?.name || k, color: COLORS[i] })),
      items: poolItems.map((it) => ({
        value: it.y,
        label: it.name,
        group: grpLabel.get(it.group) || it.group,
        groupCount: poolItems.filter((x) => x.group === it.group).length,
        count: it.n ?? null, countLabel: '기록', countUnit: '일',
        active: saved.sel.includes(it.y),
      })),
      onSelect: (k) => toggleKey(k),
    });
  });
  root.querySelector('#rg').addEventListener('click', (e) => { const b = e.target.closest('button[data-m]'); if (!b) return; saved.range = +b.dataset.m; root.querySelectorAll('#rg button').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
  draw();
  void curOf; void empty;
  return () => { if (ctl) ctl.destroy(); };
}
