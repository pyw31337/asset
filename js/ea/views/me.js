// 마이페이지(내 자산) — 보유 현황 · 거래 이력(이력관리) · 부동산 이력 · 현금·부채. 로그인한 본인의 비공개 원장.
import { esc, n, pct, tone, won, wonFull, price, dDot, today, signedIn, hist, yahooSym, fxRows, eok, aptIndex, reApt, prefs, toast } from '../core.js';
import { line, sliceRange, donut } from '../chart.js';
import { loginCta, loading, empty, modal, COLORS, px } from '../ui.js';
import { portfolio, saveAsset, addAsset, removeAsset, writeTrades } from '../mine.js';
import { CATS, CAT_ORDER, equityCurve, replay, tradesOf, homeRole, ROLE_LABEL, ordered } from '../ledger.js';
import { openTrade } from '../tradeform.js';
import { pickApt } from '../apts.js';

const TABS = [['', '보유 현황'], ['trades', '거래 이력'], ['homes', '부동산 이력'], ['other', '현금·부채']];
let curveRange = 12;

function head(tab) {
  return `<div class="page-hd"><div><h1>마이페이지</h1><p>보유 종목과 부동산의 이력을 기록하고 평가합니다 · 로그인한 나만 보는 비공개 원장</p></div><button class="btn pri" type="button" id="addtr">+ 거래 기록</button></div>
  <div class="seg" style="margin-bottom:16px">${TABS.map(([k, l]) => `<a href="#/me${k ? '/' + k : ''}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>`;
}
const sgn = (v, f) => (v === null || v === undefined ? '—' : (v >= 0 ? '+' : '−') + f(Math.abs(v)));
const qtyTxt = (q) => n(q, 4).replace(/\.?0+$/, '');

/* ------------------------------------------------------------ 보유 현황 */
async function overview(box, pf, again) {
  const { sum, rows, fx } = pf; const f = (v) => (prefs.cur === 'USD' && fx ? '$' + n(v / fx, 0) : won(v));
  const open = rows.filter((r) => !r.closed).sort((a, b) => (b.evalKrw || 0) - (a.evalKrw || 0));
  const closed = rows.filter((r) => r.closed);
  const cats = CAT_ORDER.filter((c) => c !== 'debt' && sum.by[c] > 0);
  const items = cats.map((c, i) => ({ label: CATS[c], value: sum.by[c], color: COLORS[i % COLORS.length] }));
  box.innerHTML = `<div class="card"><div class="alloc"><div style="flex:1;min-width:240px"><p class="sub">순자산${sum.pension ? ' <span class="note">연금 제외</span>' : ''}</p><p class="big">${f(sum.net)}</p>
      <dl class="kpis" style="margin-top:16px"><div><dt>총자산</dt><dd>${f(sum.gross)}</dd></div><div><dt>부채</dt><dd>${f(sum.debt)}</dd></div>${sum.pension ? `<div><dt>연금 (별도)</dt><dd>${f(sum.pension)}</dd></div>` : ''}<div><dt>평가손익 (보유 종목)</dt><dd class="${tone(sum.pnl)}">${sgn(sum.pnl, f)} <small>${pct(sum.pnlPct, 1)}</small></dd></div><div><dt>실현손익 (누적)</dt><dd class="${tone(sum.realized)}">${sgn(sum.realized, f)}</dd></div></dl></div>
      ${items.length ? `<div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">${donut(items, { size: 160, center: '<b style="color:var(--ink);font-size:13px">자산 구성</b>' })}<ul class="alloc" style="min-width:160px">${items.map((i) => `<li><i style="background:${i.color}"></i>${esc(i.label)}<b>${n(i.value / sum.gross * 100, 0)}%</b></li>`).join('')}</ul></div>` : ''}</div>
      ${sum.unknown ? `<p class="note" style="margin-top:10px">시세나 금액을 알 수 없는 항목 ${sum.unknown}개는 합계에서 뺐습니다.</p>` : ''}</div>
    <section class="block"><div class="sec-hd"><h2>평가금액 추이</h2><div class="seg" id="crg">${[['6M', 6], ['1Y', 12], ['3Y', 36], ['전체', 0]].map(([l, m]) => `<button type="button" data-m="${m}" class="${curveRange === m ? 'on' : ''}">${l}</button>`).join('')}</div></div><div class="card"><div class="chart-box" id="curve"><div class="chart-empty">계산 중…</div></div><div class="legend" id="curvelg" style="margin-top:6px"></div></div></section>
    <section class="block"><div class="sec-hd"><h2>보유 종목</h2></div>${open.length ? `<div class="card" style="padding:8px 12px"><div class="scroll-x"><table class="tbl"><thead><tr><th>종목</th><th>수량</th><th class="hide-m">평단</th><th>현재가</th><th>평가금액</th><th>손익</th><th class="hide-m">비중</th></tr></thead><tbody>${open.map((r) => `<tr class="click" data-k="${esc(r.symbol)}"><td><span class="nm">${esc(r.name)}</span><span class="cd">${esc(r.symbol.replace(/\..*$/, ''))} · ${CATS[r.category]}${r.cur === 'USD' ? ' · 달러' : ''}</span></td><td>${qtyTxt(r.qty)}</td><td class="hide-m">${r.avgNative === null ? '—' : px(r.avgNative, r.cur)}</td><td>${px(r.price, r.cur)}<span class="cd ${tone(r.chg1d)}">${r.chg1d === null ? '' : pct(r.chg1d)}</span></td><td><b>${f(r.evalKrw)}</b></td><td class="${tone(r.pnl)}">${sgn(r.pnl, f)}<span class="cd ${tone(r.pnl)}">${pct(r.pnlPct, 1)}</span></td><td class="hide-m">${r.evalKrw && sum.gross ? n(r.evalKrw / sum.gross * 100, 1) + '%' : '—'}</td></tr>`).join('')}</tbody></table></div></div>` : empty('보유 종목이 없습니다', '<p>거래를 기록하면 평단·손익이 자동으로 계산됩니다.</p>')}
    ${closed.length ? `<details style="margin-top:12px"><summary class="link" style="cursor:pointer">정리한 종목 ${closed.length}개 · 실현손익 ${sgn(closed.reduce((a, r) => a + r.realized, 0), f)}</summary><div class="rows card" style="margin-top:8px">${closed.map((r) => `<a class="rowlink" href="#/s/${encodeURIComponent(r.symbol)}"><div class="grow"><span class="nm">${esc(r.name)}</span><span class="meta">${r.trades}건 거래</span></div><div class="r"><b class="${tone(r.realized)}">${sgn(r.realized, f)}</b></div></a>`).join('')}</div></details>` : ''}</section>
    <p class="note" style="margin-top:14px">평단은 이동평균법, 달러 종목은 거래일 환율로 원화 환산한 값입니다. 수수료·세금은 입력한 만큼만 반영됩니다. 시세는 직전 거래일 종가일 수 있습니다.</p>`;
  box.querySelector('tbody')?.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-k]'); if (tr) location.hash = '#/s/' + encodeURIComponent(tr.dataset.k); });
  // 추이
  const fxr = await fxRows();
  const itemsC = await Promise.all(pf.assets.filter((a) => a.category === 'stock' || a.category === 'etf').map(async (a) => {
    const rw = rows.find((r) => r.id === a.id); const { item, uni } = pf.ctx.find(a.symbol_or_code); const key = item ? item.y : uni ? yahooSym(uni) : a.symbol_or_code;
    const h = await hist(key).catch(() => null);
    return { trades: pf.trades(a), hist: h && h.rows, usd: rw && rw.cur === 'USD' };
  }));
  const cur = equityCurve(itemsC, fxr);
  const cv = box.querySelector('#curve');
  if (cur.points.length < 2) { cv.innerHTML = '<div class="chart-empty">거래 이력과 시세 기록이 쌓이면 추이가 그려집니다.</div>'; return; }
  const paint = () => {
    const pts = curveRange ? sliceRange(cur.points.map((p) => ({ d: p.d, v: p.v, c: p.c })), curveRange) : cur.points;
    const from = pts[0].d; const inv = cur.points.filter((p) => p.d >= from).map((p) => ({ d: p.d, v: p.c }));
    line(cv, { series: [{ name: '평가금액', rows: pts.map((p) => ({ d: p.d, v: p.v })), color: 'var(--ink)', area: true, w: 2 }, { name: '투입 원금', rows: inv, color: 'var(--c3)', dash: '4 3', w: 1.5 }], fmt: (v) => won(v, 1), height: 260, label: '평가금액 추이' });
    box.querySelector('#curvelg').innerHTML = `<span><i style="background:var(--ink)"></i>평가금액</span><span><i style="background:var(--c3)"></i>투입 원금(매수 누적 − 매도 원가)</span><span>시세 기록이 있는 ${cur.covered}/${cur.total}종목 기준</span>`;
  };
  paint();
  box.querySelector('#crg').addEventListener('click', (e) => { const b = e.target.closest('button[data-m]'); if (!b) return; curveRange = +b.dataset.m; box.querySelectorAll('#crg button').forEach((x) => x.classList.toggle('on', x === b)); paint(); });
  void again;
}

/* ------------------------------------------------------------ 거래 이력 */
function tradesTab(box, pf, again) {
  const all = [];
  for (const a of pf.assets.filter((x) => x.category === 'stock' || x.category === 'etf')) {
    const list = tradesOf(a); const adj = pf.trades(a); const fills = replay(adj).fills; const byI = new Map(fills.map((f) => [f.i, f]));
    const usd = a.currency === 'USD';
    list.forEach((t, i) => { const fl = byI.get(i); all.push({ a, i, d: t[0], side: t[1], q: t[2], p: t[3], fx: t[4], fee: t[5], usd, fl, sq: adj[i] !== t ? adj[i][2] : null, legacy: !(a.meta && a.meta.tr && a.meta.tr.length) }); });
  }
  all.sort((x, y) => (x.d < y.d ? 1 : x.d > y.d ? -1 : y.i - x.i));
  box.innerHTML = all.length ? `<div class="card" style="padding:8px 12px"><div class="scroll-x"><table class="tbl"><thead><tr><th>날짜</th><th>종목</th><th>구분</th><th>수량</th><th>가격</th><th class="hide-m">거래금액(원)</th><th>실현손익</th><th></th></tr></thead><tbody>${all.map((r) => `<tr><td>${dDot(r.d)}</td><td style="text-align:left"><a class="nm" href="#/s/${encodeURIComponent(r.a.symbol_or_code)}">${esc(r.a.name)}</a></td><td><span class="badge ${r.side === 'B' ? 'up' : 'down'}">${r.side === 'B' ? '매수' : '매도'}</span></td><td>${qtyTxt(r.q)}${r.sq === null ? '' : `<span class="cd">분할 반영 ${qtyTxt(r.sq)}</span>`}</td><td>${r.usd ? '$' + price(r.p, 'USD') : n(r.p, r.p < 100 ? 2 : 0)}${r.usd && r.fx ? `<span class="cd">× ${n(r.fx, 0)}원</span>` : ''}</td><td class="hide-m">${n(r.q * r.p * (r.fx || 1))}</td><td class="${tone(r.fl && r.fl.realized)}">${r.fl && r.fl.realized !== undefined ? sgn(r.fl.realized, wonFull) : '—'}</td><td>${r.legacy ? '<span class="cd">이전 기록</span>' : `<button type="button" class="iconbtn" style="width:30px;height:30px" data-del="${esc(r.a.id)}:${r.i}" aria-label="이 거래 삭제" title="삭제">✕</button>`}</td></tr>`).join('')}</tbody></table></div></div><p class="note" style="margin-top:10px">실현손익 = 매도금액 − 매도 시점 평단 × 수량 − 수수료. 잘못 적은 거래는 ✕로 지우고 다시 기록하세요.</p>` : empty('거래 기록이 없습니다', '<p>매수·매도를 기록하면 평단과 손익, 추이가 자동으로 만들어집니다.</p>');
  box.addEventListener('click', async (e) => {
    const d = e.target.closest('[data-del]'); if (!d) return;
    const [id, ix] = d.dataset.del.split(':'); const a = pf.assets.find((x) => x.id === id); if (!a) return;
    if (!confirm('이 거래를 지울까요? 평단과 손익이 다시 계산됩니다.')) return;
    const list = tradesOf(a).filter((_, i) => i !== +ix);
    try { await writeTrades(a, list); toast('지웠어요'); again(); } catch (ex) { toast(ex.message || '지우지 못했습니다'); }
  });
}

/* ------------------------------------------------------------ 부동산 이력 */
function homeForm(a, onDone) {
  const m = a ? a.meta || {} : {}; const role = a ? homeRole(a) : 'own';
  const mo = modal(`<h3>${a ? '부동산 기록 수정' : '부동산 기록 추가'}</h3><form id="hf" autocomplete="off">
    <div class="field"><label>구분</label><div class="seg" role="group">${Object.entries(ROLE_LABEL).map(([k, l]) => `<button type="button" data-role="${k}" class="${k === role ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="field"><label for="hf-n">단지 이름</label><input id="hf-n" value="${esc(a ? m.apt_name || a.name : '')}" required placeholder="예: 천왕역모아엘가"><div class="rows" id="hf-res" style="max-height:170px;overflow:auto"></div><span class="hint" id="hf-sel">${m.apt_code ? '지도·시세와 연결됨' : '검색 결과에서 고르면 지도·실거래와 연결돼요'}</span></div>
    <div class="frow"><div class="field"><label for="hf-in">입주일</label><input id="hf-in" type="date" value="${esc(m.moved_in || '')}"></div><div class="field"><label for="hf-out">퇴거·매도일</label><input id="hf-out" type="date" value="${esc(m.moved_out || '')}"></div></div>
    <div class="frow"><div class="field"><label for="hf-ar">전용면적 (㎡)</label><input id="hf-ar" type="number" step="0.01" value="${esc(m.area || '')}" placeholder="84"></div><div class="field"><label for="hf-bk">장부가 (원, 보유 중일 때)</label><input id="hf-bk" type="number" step="any" value="${a && a.manual_value_krw ? a.manual_value_krw : ''}"></div></div>
    <div class="frow"><div class="field"><label for="hf-by">매수가 (만원)</label><input id="hf-by" type="number" step="any" value="${esc(m.buy_man || '')}"></div><div class="field"><label for="hf-sl">매도가 (만원)</label><input id="hf-sl" type="number" step="any" value="${esc(m.sell_man || '')}"></div></div>
    <div class="field"><label for="hf-memo">메모</label><input id="hf-memo" value="${esc(m.memo || '')}" maxlength="80"></div>
    <p class="err" id="hf-err" role="alert"></p><div class="acts">${a ? '<button type="button" class="btn danger" id="hf-del" style="margin-right:auto">삭제</button>' : ''}<button type="button" class="btn" data-close>취소</button><button class="btn pri" type="submit">저장</button></div></form>`);
  const el = mo.el; const $ = (s) => el.querySelector(s); let roleSel = role; let code = m.apt_code || ''; let umd = m.umd || ''; let region = m.region || '';
  el.querySelectorAll('[data-role]').forEach((b) => b.addEventListener('click', () => { roleSel = b.dataset.role; el.querySelectorAll('[data-role]').forEach((x) => x.classList.toggle('on', x === b)); }));
  let t = 0; $('#hf-n').addEventListener('input', () => { code = ''; clearTimeout(t); t = setTimeout(async () => {
    const q = $('#hf-n').value.trim().replace(/\s/g, '').toLowerCase(); if (q.length < 2) { $('#hf-res').innerHTML = ''; return; }
    const idx = await aptIndex().catch(() => []); const hit = idx.filter((r) => r.n.replace(/\s/g, '').toLowerCase().includes(q)).sort((x, y) => y.t - x.t).slice(0, 6);
    $('#hf-res').innerHTML = hit.map((r, i) => `<a class="rowlink" href="#" data-i="${i}" style="padding:8px 4px"><div class="grow"><span class="nm">${esc(r.n)}</span><span class="meta">${esc(r.u)} · 실거래 ${r.t}건</span></div></a>`).join('');
    $('#hf-res').onclick = (ev) => { const x = ev.target.closest('a[data-i]'); if (!x) return; ev.preventDefault(); const r = hit[+x.dataset.i]; $('#hf-n').value = r.n; code = r.c; umd = r.u; $('#hf-res').innerHTML = ''; $('#hf-sel').textContent = `${r.u} · 시세와 연결됨`; };
  }, 160); });
  const del = $('#hf-del'); if (del) del.addEventListener('click', async () => { if (!confirm('이 기록을 지울까요?')) return; try { await removeAsset(a.id); mo.close(); onDone(); } catch (ex) { $('#hf-err').textContent = ex.message; } });
  $('#hf').addEventListener('submit', async (e) => {
    e.preventDefault(); const name = $('#hf-n').value.trim(); if (!name) return;
    const meta = { ...(m || {}), role: roleSel, apt_name: name, apt_code: code || undefined, umd: umd || undefined, moved_in: $('#hf-in').value || undefined, moved_out: $('#hf-out').value || undefined, area: Number($('#hf-ar').value) || undefined, buy_man: Number($('#hf-by').value) || undefined, sell_man: Number($('#hf-sl').value) || undefined, memo: $('#hf-memo').value.trim() || undefined, as_of: today() };
    Object.keys(meta).forEach((k) => meta[k] === undefined && delete meta[k]);
    const body = { category: 'realestate', name, currency: 'KRW', manual_value_krw: roleSel === 'own' ? Number($('#hf-bk').value) || 0 : 0, meta };
    try { if (a) await saveAsset(a.id, body); else await addAsset(body); mo.close(); toast('저장했어요'); onDone(); } catch (ex) { $('#hf-err').textContent = ex.message || '저장하지 못했습니다.'; }
  });
  void region;
}
async function homesTab(box, pf, again) {
  const homes = pf.assets.filter((a) => a.category === 'realestate').sort((a, b) => String((b.meta || {}).moved_in || '9999').localeCompare(String((a.meta || {}).moved_in || '9999')));
  box.innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:12px"><p class="sub">살았던 집과 보유 중인 집, 눈여겨보는 단지를 한 줄로 이어 기록합니다.</p><button class="btn pri" type="button" id="addhome">+ 부동산 추가</button></div>
    ${homes.length ? `<div class="card"><ol class="tl">${homes.map((a) => { const m = a.meta || {}; const role = homeRole(a); const per = m.moved_in || m.moved_out ? `${m.moved_in ? dDot(m.moved_in) : '?'} ~ ${m.moved_out ? dDot(m.moved_out) : role === 'own' ? '현재' : ''}` : ''; return `<li class="${role === 'past' ? 'past' : role === 'candidate' ? 'cand' : 'own'}" data-id="${esc(a.id)}"><p class="when">${esc(per)}</p><p><span class="badge ${role === 'own' ? 'ok' : ''}">${ROLE_LABEL[role]}</span> <b style="font-size:16px">${esc(m.apt_name || a.name)}</b> <span class="sub">${esc(m.umd || '')}${m.area ? ' · ' + n(m.area, 0) + '㎡' : ''}</span></p>
      <p class="sub" style="margin-top:2px">${[m.buy_man ? `매수 ${eok(m.buy_man)}` : '', m.sell_man ? `매도 ${eok(m.sell_man)}` : '', role === 'own' && a.manual_value_krw ? `장부가 ${won(a.manual_value_krw)}` : '', m.memo || ''].filter(Boolean).map(esc).join(' · ')}</p><p class="mkt note" data-code="${esc(m.apt_code || '')}" data-name="${esc(m.apt_name || a.name)}" data-area="${esc(m.area || '')}" data-umd="${esc(m.umd || '')}"></p>
      <p style="margin-top:4px"><button type="button" class="link" data-edit="${esc(a.id)}">수정</button>${m.apt_code ? ` · <a class="link" href="#/apt/${m.apt_code}/${encodeURIComponent(m.apt_name || a.name)}/${encodeURIComponent(m.umd || '')}">시세·실거래 보기</a>` : ''}</p></li>`; }).join('')}</ol></div>` : empty('부동산 기록이 없습니다', '<p>지금까지 살았던 집과 보유 집, 관심 단지를 추가해 보세요.</p>')}`;
  box.querySelector('#addhome').onclick = () => homeForm(null, again);
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-edit]'); if (b) homeForm(pf.assets.find((x) => x.id === b.dataset.edit), again); });
  // 현재 시세(최근 실거래)
  for (const el of box.querySelectorAll('.mkt[data-code]')) {
    const code = el.dataset.code; if (!code) continue;
    reApt(code).then((d) => {
      const hit = d && pickApt(d, el.dataset.name, el.dataset.umd); if (!hit || (!hit.matched && hit.others.length)) return;
      const area = Number(el.dataset.area) || 84; const tr = hit.rows.filter((r) => !r[4] && Math.abs(r[1] - area) <= 4).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, 3);
      if (tr.length) el.innerHTML = `최근 실거래 ${n(area, 0)}㎡대 <b>${eok(tr[0][3])}</b> (${dDot(tr[0][0])}, ${tr[0][2]}층)`;
    }).catch(() => {});
  }
}

/* ------------------------------------------------------------ 현금·부채 */
function otherTab(box, pf, again) {
  const list = pf.assets.filter((a) => !['stock', 'etf', 'realestate'].includes(a.category));
  box.innerHTML = `<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;margin-bottom:12px"><p class="sub">예금·현금·연금·대출처럼 시세가 없는 항목은 금액을 직접 적고 갱신합니다. 연금은 순자산에 넣지 않고 따로 보여 줍니다.</p><button class="btn pri" type="button" id="addo">+ 항목 추가</button></div>
    ${list.length ? `<div class="card"><div class="rows">${list.map((a) => `<a class="rowlink" href="#" data-edit="${esc(a.id)}"><div class="grow"><span class="nm">${esc(a.name)}</span><span class="meta">${esc(CATS[a.category] || a.category)}${a.meta && a.meta.memo ? ' · ' + esc(a.meta.memo) : ''}${a.meta && a.meta.as_of ? ' · ' + dDot(a.meta.as_of) + ' 기준' : ''}</span></div><div class="r"><b class="${a.category === 'debt' ? 'down' : ''}">${a.category === 'debt' ? '−' : ''}${wonFull(a.manual_value_krw)}</b></div></a>`).join('')}</div></div>` : empty('기록이 없습니다')}`;
  const form = (a) => {
    const cat = a ? a.category : 'cash';
    const mo = modal(`<h3>${a ? '항목 수정' : '항목 추가'}</h3><form id="of"><div class="field"><label for="of-c">종류</label><select id="of-c">${['cash', 'pension', 'debt', 'other'].map((c) => `<option value="${c}" ${c === cat ? 'selected' : ''}>${CATS[c]}</option>`).join('')}</select></div><div class="field"><label for="of-n">이름</label><input id="of-n" value="${esc(a ? a.name : '')}" required></div><div class="field"><label for="of-v">금액 (원)</label><input id="of-v" type="number" step="any" min="0" value="${a ? a.manual_value_krw ?? '' : ''}" required></div><div class="field"><label for="of-m">메모 (금리·만기 등)</label><input id="of-m" maxlength="60" value="${esc(a && a.meta ? a.meta.memo || '' : '')}"></div><p class="err" id="of-e"></p><div class="acts">${a ? '<button type="button" class="btn danger" id="of-d" style="margin-right:auto">삭제</button>' : ''}<button type="button" class="btn" data-close>취소</button><button class="btn pri" type="submit">저장</button></div></form>`);
    const el = mo.el;
    const d = el.querySelector('#of-d'); if (d) d.onclick = async () => { if (!confirm('지울까요?')) return; try { await removeAsset(a.id); mo.close(); again(); } catch (ex) { el.querySelector('#of-e').textContent = ex.message; } };
    el.querySelector('#of').onsubmit = async (e) => { e.preventDefault(); const body = { category: el.querySelector('#of-c').value, name: el.querySelector('#of-n').value.trim(), currency: 'KRW', manual_value_krw: Number(el.querySelector('#of-v').value), meta: { ...(a ? a.meta : {}), memo: el.querySelector('#of-m').value.trim() || undefined, as_of: today() } }; try { if (a) await saveAsset(a.id, body); else await addAsset(body); mo.close(); again(); } catch (ex) { el.querySelector('#of-e').textContent = ex.message || '저장하지 못했습니다.'; } };
  };
  box.querySelector('#addo').onclick = () => form(null);
  box.addEventListener('click', (e) => { const r = e.target.closest('[data-edit]'); if (r) { e.preventDefault(); form(pf.assets.find((x) => x.id === r.dataset.edit)); } });
}

export async function render(root, params) {
  const tab = params.m[0] || '';
  if (!signedIn()) {
    root.innerHTML = `<div class="page"><div class="page-hd"><div><h1>마이페이지</h1><p>보유 종목과 부동산의 이력을 기록하고 평가합니다</p></div></div>${loginCta()}
      <div class="grid g3" style="margin-top:14px">${[['거래 이력', '매수·매도를 날짜별로 적으면 평단과 실현·평가손익, 시간에 따른 평가금액 추이가 자동으로 만들어집니다.'], ['부동산 이력', '살았던 집과 보유 중인 집, 눈여겨보는 단지를 시간 순서로 적고 현재 실거래가와 함께 봅니다.'], ['비공개 원장', '기록은 로그인한 본인만 읽을 수 있는 서버에 저장되고, 공개 저장소에는 어떤 값도 올라가지 않습니다.']].map(([t, b]) => `<div class="card"><h2>${t}</h2><p class="sub" style="margin-top:6px">${b}</p></div>`).join('')}</div></div>`;
    return;
  }
  const pf = await portfolio().catch((e) => { console.warn('[me]', e); return undefined; });
  if (pf === undefined) { root.innerHTML = `<div class="page">${head(tab)}${empty('원장을 불러오지 못했습니다', '<p>잠시 뒤 다시 시도해 주세요.</p>')}</div>`; return; }
  root.innerHTML = `<div class="page">${head(tab)}<div id="tab"></div></div>`;
  const box = root.querySelector('#tab'); const again = () => render(root, params);
  root.querySelector('#addtr').addEventListener('click', () => openTrade({ onSaved: again }));
  if (tab === 'trades') tradesTab(box, pf, again); else if (tab === 'homes') await homesTab(box, pf, again); else if (tab === 'other') otherTab(box, pf, again); else await overview(box, pf, again);
  void loading; void ordered;
}
