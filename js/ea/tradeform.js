// 거래 기록 입력창 — 매수·매도 한 건을 적으면 평단·손익은 원장 계산이 알아서 다시 만든다.
import { esc, n, today, universe, snapshot, fxOn, fxNow, isKR, baseCode, toast, signedIn } from './core.js';
import { modal, promptLogin } from './ui.js';
import { loadAssets, writeTrades, tradesOf, valuationCtx, adjusted } from './mine.js';
import { trade, replay } from './ledger.js';

async function pickCandidates(q) {
  const u = await universe(); const s = await snapshot();
  const t = q.trim().toLowerCase(); if (!t) return [];
  const out = [];
  for (const r of u._rows) {
    if (!r.p) continue;
    if (r.n.toLowerCase().includes(t) || r.k.toLowerCase().startsWith(t)) out.push(r);
    if (out.length > 400) break;
  }
  return out.sort((a, b) => (b.cap || 0) - (a.cap || 0)).slice(0, 7).map((r) => {
    const it = s._code.get(baseCode(r.k)); return { r, key: it ? it.y : r.k };
  });
}

/**
 * openTrade({ asset, sym, name, side, onSaved })
 *  asset 가 있으면 그 종목에 거래 추가, 없으면 종목을 먼저 고른다.
 */
export async function openTrade(opts = {}) {
  if (!signedIn()) { promptLogin(); return; }
  const assets = await loadAssets().catch(() => []);
  let target = opts.asset || null; let pick = null;
  if (!target && opts.sym) {
    const base = baseCode(opts.sym).toUpperCase();
    target = assets.find((a) => (a.category === 'stock' || a.category === 'etf') && baseCode(a.symbol_or_code).toUpperCase() === base) || null;
    if (!target) { const u = await universe(); const r = u._by.get(opts.sym) || u._base.get(baseCode(opts.sym)); pick = { key: opts.sym, r, name: opts.name || (r && r.n) || opts.sym }; }
  }
  const info = target ? { name: target.name, symbol: target.symbol_or_code, usd: target.currency === 'USD', cat: target.category } : pick ? { name: pick.name, symbol: pick.key, usd: pick.r ? !isKR(pick.r.m) : false, cat: pick.r && pick.r.t === 'etf' ? 'etf' : 'stock' } : null;
  const m = modal(`<h3>${info ? esc(info.name) + ' 거래 기록' : '거래 기록'}</h3>
    <form id="tf" autocomplete="off">
      ${info ? '' : '<div class="field"><label for="tf-q">종목 · ETF</label><input id="tf-q" type="search" placeholder="이름이나 코드를 입력" required><div class="rows" id="tf-res" style="max-height:200px;overflow:auto"></div></div>'}
      <div class="field"><label>구분</label><div class="seg" role="group"><button type="button" class="on" data-side="B">매수</button><button type="button" data-side="S">매도</button></div></div>
      <div class="frow"><div class="field"><label for="tf-d">날짜</label><input id="tf-d" type="date" value="${opts.date || today()}" max="${today()}" required></div>
      <div class="field"><label for="tf-q2">수량</label><input id="tf-q2" type="number" step="any" min="0" inputmode="decimal" required></div></div>
      <div class="frow"><div class="field"><label for="tf-p" id="tf-pl">가격 (${info && info.usd ? '달러' : '원'})</label><input id="tf-p" type="number" step="any" min="0" inputmode="decimal" required></div>
      <div class="field" id="tf-fxw" ${info && info.usd ? '' : 'hidden'}><label for="tf-fx">환율 (원/달러)</label><input id="tf-fx" type="number" step="any" min="0" inputmode="decimal"><span class="hint" id="tf-fxh"></span></div></div>
      <div class="field"><label for="tf-f">수수료·세금 (원, 선택)</label><input id="tf-f" type="number" step="any" min="0" inputmode="decimal" placeholder="0"></div>
      <p class="err" id="tf-err" role="alert"></p>
      <div class="acts"><button type="button" class="btn" data-close>취소</button><button type="submit" class="btn pri">기록하기</button></div>
    </form>`);
  const el = m.el; const $ = (s) => el.querySelector(s);
  let side = 'B'; let chosen = info; let chosenKey = info ? info.symbol : '';
  el.querySelectorAll('[data-side]').forEach((b) => b.addEventListener('click', () => { side = b.dataset.side; el.querySelectorAll('[data-side]').forEach((x) => x.classList.toggle('on', x === b)); }));
  async function fillFx() {
    if (!chosen || !chosen.usd) return;
    const d = $('#tf-d').value; const v = (d && (await fxOn(d))) || (await fxNow());
    if (v && !$('#tf-fx').dataset.touched) { $('#tf-fx').value = Math.round(v * 100) / 100; $('#tf-fxh').textContent = `${d} 종가 기준 자동 입력 — 실제 체결 환율로 고칠 수 있어요`; }
  }
  $('#tf-fx').addEventListener('input', () => { $('#tf-fx').dataset.touched = '1'; });
  $('#tf-d').addEventListener('change', () => { $('#tf-fx').dataset.touched = ''; fillFx(); });
  fillFx();
  if (!info) {
    const q = $('#tf-q'); let tm = 0;
    q.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(async () => {
      const list = await pickCandidates(q.value);
      $('#tf-res').innerHTML = list.map((c, i) => `<a class="rowlink" href="#" data-i="${i}" style="padding:9px 4px"><div class="grow"><span class="nm">${esc(c.r.n)}</span><span class="meta">${esc(c.r.k.replace(/\..*$/, ''))} · ${esc(c.r.m)}</span></div></a>`).join('');
      $('#tf-res').onclick = (e) => { const a = e.target.closest('a[data-i]'); if (!a) return; e.preventDefault(); const c = list[+a.dataset.i]; chosen = { name: c.r.n, symbol: c.key, usd: !isKR(c.r.m), cat: c.r.t === 'etf' ? 'etf' : 'stock' }; chosenKey = c.key; q.value = c.r.n; $('#tf-res').innerHTML = ''; $('#tf-fxw').hidden = !chosen.usd; $('#tf-pl').textContent = `가격 (${chosen.usd ? '달러' : '원'})`; $('#tf-fx').dataset.touched = ''; fillFx(); };
    }, 150); });
  }
  $('#tf').addEventListener('submit', async (e) => {
    e.preventDefault(); const err = $('#tf-err'); err.textContent = '';
    if (!chosen) { err.textContent = '종목을 먼저 골라 주세요.'; return; }
    const q = Number($('#tf-q2').value); const p = Number($('#tf-p').value); const d = $('#tf-d').value; const fee = Number($('#tf-f').value) || 0;
    const fx = chosen.usd ? Number($('#tf-fx').value) : null;
    if (!(q > 0) || !(p >= 0)) { err.textContent = '수량과 가격을 확인해 주세요.'; return; }
    if (chosen.usd && !(fx > 0)) { err.textContent = '환율을 입력해 주세요.'; return; }
    const base = target || { category: chosen.cat, symbol_or_code: chosen.symbol, name: chosen.name, currency: chosen.usd ? 'USD' : 'KRW', meta: { market: chosen.usd ? 'US' : 'KR' } };
    const list = [...tradesOf(base), trade(d, side, q, p, fx, fee)];
    const adj = side === 'S' ? await valuationCtx().then((ctx) => adjusted(base, ctx, list)).catch(() => list) : list;
    if (side === 'S' && replay(adj).issues.length) { err.textContent = '보유 수량보다 많이 팔 수는 없습니다. 이전 매수 기록부터 확인해 주세요.'; return; }
    const btn = e.submitter; if (btn) btn.disabled = true;
    try { await writeTrades(base, list); m.close(); toast('기록했어요'); if (opts.onSaved) opts.onSaved(); }
    catch (ex) { err.textContent = ex.message || '저장하지 못했습니다.'; if (btn) btn.disabled = false; }
  });
  void chosenKey; void n;
}
