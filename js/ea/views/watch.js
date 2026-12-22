// 관심 — 담아 둔 종목·지표와 단지를 한곳에서. 이 기기에 저장되고, 로그인하면 계정에도 이어집니다.
import { esc, n, pct, tone, eok, snapshot, universe, findSym, watch, curOf, isKR, reApt, signedIn, baseCode } from '../core.js';
import { spark } from '../chart.js';
import { px, symStar, aptStar, empty, loginCta } from '../ui.js';
import { aptStats, pickApt, mainArea, ofArea, THIN } from '../apts.js';

export async function render(root) {
  if (!signedIn()) {
    root.innerHTML = `<div class="page"><div class="page-hd"><div><h1>관심</h1><p>담아 둔 종목·단지는 로그인한 내 계정에만 저장됩니다</p></div></div>${loginCta('로그인하면 ★로 담은 종목·ETF·지표·단지를 내 계정에 저장하고 어느 기기에서나 이어 봅니다.')}</div>`;
    return;
  }
  const [snap, uni] = await Promise.all([snapshot(), universe()]);
  const syms = await Promise.all(watch.s.map((k) => findSym(k)));
  const rows = syms.map((x, i) => ({ k: watch.s[i], it: x.item, u: x.uni })).filter((x) => x.it || x.u);
  const aptRows = await Promise.all(watch.a.map(async (a) => { const d = await reApt(a.code).catch(() => null); const hit = d && pickApt(d, a.apt, a.umd); if (!hit) return { a, st: null }; if (!a.umd) a.umd = hit.umd; const area = mainArea(hit.rows); return { a, area, st: aptStats(ofArea(hit.rows, area)) }; }));
  root.innerHTML = `<div class="page"><div class="page-hd"><div><h1>관심</h1><p>${signedIn() ? '로그인한 내 계정에 저장됩니다' : ''}</p></div></div>
    <section><div class="sec-hd"><h2>종목 · 지표 ${rows.length}</h2></div>${rows.length ? `<div class="card" style="padding:8px 12px"><div class="scroll-x"><table class="tbl"><thead><tr><th>이름</th><th>현재가</th><th>등락</th><th class="hide-m">1개월</th><th class="hide-m">1년</th><th class="hide-m">추세</th><th></th></tr></thead><tbody>${rows.map(({ k, it, u }) => { const cur = curOf(it, u); const last = it ? it.last : u.p; const chg = it ? it.chg1d : u.c; const nm = it ? it.name : u.n; return `<tr class="click" data-k="${esc(k)}"><td><span class="nm">${esc(nm)}</span><span class="cd">${esc(baseCode(k))}${u ? ' · ' + esc(u.m) : ''}</span></td><td><b>${cur ? px(last, cur) : n(last, 2)}</b></td><td class="${tone(chg)}">${pct(chg)}</td><td class="hide-m ${tone(it && it.chg1m)}">${it ? pct(it.chg1m, 1) : '—'}</td><td class="hide-m ${tone(it && it.chg1y)}">${it ? pct(it.chg1y, 1) : '—'}</td><td class="hide-m">${it ? spark(it.spark, { w: 80, h: 24 }) : ''}</td><td>${symStar(k).replace('<button', `<button data-name="${esc(nm)}"`)}</td></tr>`; }).join('')}</tbody></table></div></div>` : empty('담아 둔 종목이 없습니다', '<p>종목·ETF·지표 화면의 ★를 눌러 담아 보세요.</p><p style="margin-top:12px"><a class="btn pri" href="#/market">종목 둘러보기</a></p>')}</section>
    <section class="block"><div class="sec-hd"><h2>단지 ${aptRows.length}</h2><a href="#/realty">지도에서 찾기 →</a></div>${aptRows.length ? `<div class="card"><div class="rows">${aptRows.map(({ a, st, area }) => `<a class="rowlink" href="#/apt/${a.code}/${encodeURIComponent(a.apt)}/${encodeURIComponent(a.umd || '')}"><div class="grow"><span class="nm">${esc(a.apt)}</span><span class="meta">${esc(a.region || '')}${a.umd ? ' · ' + esc(a.umd) : ''}${st ? ` · 전용 ${area}㎡ 실거래 ${st.n}건` : ''}</span></div><div class="r"><b>${st ? eok(st.med) : '—'}</b><br><span class="${tone(st && st.chg)}">${!st ? '' : st.chg !== null ? pct(st.chg, 1) : THIN}</span></div>${aptStar(a.code, a.apt, a.umd)}</a>`).join('')}</div></div>` : empty('담아 둔 단지가 없습니다', '<p>단지 화면이나 지도에서 ★로 담을 수 있어요.</p>')}</section></div>`;
  root.querySelector('tbody')?.addEventListener('click', (e) => { if (e.target.closest('[data-star]')) return; const tr = e.target.closest('tr[data-k]'); if (tr) location.hash = '#/s/' + encodeURIComponent(tr.dataset.k); });
  void snap; void uni; void isKR;
}
