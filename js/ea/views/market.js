// 시장 — 국내·미국 상장 종목과 ETF 전체를 훑어보는 탐색 화면(약 1.1만 종목).
import { esc, n, pct, tone, won, universe, isKR, hasSym, ago } from '../core.js';
import { px, symStar, empty, icon, openFilterSheet } from '../ui.js';

const TABS = [
  ['kr', '국내 주식', (r) => r.t === 'stock' && isKR(r.m)],
  ['us', '미국 주식', (r) => r.t === 'stock' && !isKR(r.m)],
  ['kretf', '국내 ETF', (r) => r.t === 'etf' && isKR(r.m)],
  ['usetf', '미국 ETF', (r) => r.t === 'etf' && !isKR(r.m)],
  ['etn', '국내 ETN', (r) => r.t === 'etn'],
];
const SORTS = { cap: ['시가총액', (a, b) => (b.cap || 0) - (a.cap || 0)], up: ['상승률', (a, b) => (b.c ?? -1e9) - (a.c ?? -1e9)], dn: ['하락률', (a, b) => (a.c ?? 1e9) - (b.c ?? 1e9)], tv: ['거래대금', (a, b) => (b.tv || 0) - (a.tv || 0)], m3: ['3개월 수익률', (a, b) => (b.c3 ?? -1e9) - (a.c3 ?? -1e9)], az: ['가나다', (a, b) => a.n.localeCompare(b.n, 'ko')] };
const S = { tab: 'kr', mk: '', sort: 'cap', q: '', shown: 50 };

const capTxt = (r) => (r.cap == null ? '—' : isKR(r.m) ? won(r.cap * 1e8) : '$' + won(r.cap * 1e6, 1).replace('원', ''));
const tvTxt = (r) => (r.tv == null ? '—' : isKR(r.m) ? won(r.tv * 1e6) : '$' + won(r.tv * 1e3, 1));
const sector = (r) => { if (!r.x) return ''; const p = String(r.x).split('|'); return p[2] || p[1] || ''; };

export async function render(root) {
  const uni = await universe();
  let curMarks = [];
  // 백드롭 시트 우측 건수 — 목록과 같은 기준(현재가 있는 종목)으로 실제 등록 종목 수를 센다.
  const priced = uni._rows.filter((r) => r.p !== null && r.p !== undefined);
  const tabCount = (f) => priced.filter(f).length;
  const paint = () => {
    const tab = TABS.find((t) => t[0] === S.tab); let rows = uni._rows.filter(tab[2]);
    const marks = [...new Set(rows.map((r) => r.m))];
    curMarks = marks;
    if (S.mk && !marks.includes(S.mk)) S.mk = '';
    if (S.mk) rows = rows.filter((r) => r.m === S.mk);
    const q = S.q.trim().toLowerCase();
    if (q) rows = rows.filter((r) => r.n.toLowerCase().includes(q) || r.k.toLowerCase().includes(q) || sector(r).toLowerCase().includes(q));
    rows = rows.filter((r) => r.p !== null && r.p !== undefined);
    const sorter = SORTS[S.sort][1]; rows = [...rows].sort(sorter);
    const etf = tab[0].endsWith('etf') || tab[0] === 'etn';
    const list = rows.slice(0, S.shown);
    root.querySelector('#mk-body').innerHTML = list.length ? `<div class="card" style="padding:8px 12px"><div class="scroll-x"><table class="tbl"><thead><tr><th>종목</th><th class="px">현재가<span class="mob-hd"> · 등락</span></th><th class="chg">등락</th>${etf ? '<th class="hide-m">3개월</th><th class="hide-m">괴리</th>' : '<th class="hide-m">업종</th>'}<th class="hide-m">시가총액</th><th class="hide-m">거래대금</th><th></th></tr></thead><tbody>${list.map((r) => {
      const cur = isKR(r.m) ? 'KRW' : 'USD'; const gap = r.nav ? (r.p / r.nav - 1) * 100 : null;
      return `<tr class="click" data-k="${esc(r.k)}"><td><span class="nm">${esc(r.n)}</span><span class="cd"><span class="cd-full">${esc(r.k.replace(/\..*$/, ''))} · ${esc(r.m)}</span><span class="cd-mob"><span class="mkt-badge">${esc(r.m)}</span><span class="stk-code">${esc(r.k.replace(/\..*$/, ''))}</span></span></span></td><td class="px"><b>${px(r.p, cur)}</b></td><td class="chg ${tone(r.c)}">${pct(r.c)}</td>${etf ? `<td class="hide-m ${tone(r.c3)}">${pct(r.c3, 1)}</td><td class="hide-m ${tone(gap)}">${gap === null ? '—' : pct(gap, 2)}</td>` : `<td class="hide-m sub" style="max-width:150px;overflow:hidden;text-overflow:ellipsis">${esc(sector(r))}</td>`}<td class="hide-m">${capTxt(r)}</td><td class="hide-m">${tvTxt(r)}</td><td>${symStar(r.k).replace('<button', `<button data-name="${esc(r.n)}" data-sub="${esc(r.m)}"`)}</td></tr>`;
    }).join('')}</tbody></table></div>${rows.length > S.shown ? `<p style="text-align:center;padding:12px"><button class="btn" type="button" id="more">더 보기 (${n(rows.length - S.shown)}개 남음)</button></p>` : ''}</div>` : empty('조건에 맞는 종목이 없습니다', '<p>검색어나 시장 선택을 바꿔 보세요.</p>');
    root.querySelector('#mk-count').textContent = `${n(rows.length)}개`;
    root.querySelectorAll('#mk-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === S.tab));
    root.querySelector('#mk-mk').innerHTML = '<button type="button" class="chip ' + (S.mk ? '' : 'on') + '" data-mk="">전체</button>' + marks.map((m) => `<button type="button" class="chip ${S.mk === m ? 'on' : ''}" data-mk="${esc(m)}">${esc(m)}</button>`).join('');
    const mobTab = root.querySelector('#mk-mob-tab');
    const mobMk = root.querySelector('#mk-mob-mk');
    if (mobTab) mobTab.querySelector('.mob-pick-val').textContent = tab[1];
    if (mobMk) {
      mobMk.querySelector('.mob-pick-val').textContent = S.mk || '전체 거래소';
      mobMk.classList.toggle('active', !!S.mk);
      mobMk.hidden = marks.length <= 1;
    }
    const more = root.querySelector('#more'); if (more) more.onclick = () => { S.shown += 100; paint(); };
  };
  root.innerHTML = `<div class="page"><div class="page-hd"><div><h1>시장</h1><p class="mob-hide">국내·미국 상장 종목과 ETF ${n(uni._rows.length)}개 · ${esc(uni.source || '')} · ${esc(ago(uni.updated_at))} 갱신</p></div></div>
    <div class="seg desk-only" id="mk-tabs" role="tablist" style="margin-bottom:12px">${TABS.map((t) => `<button type="button" data-t="${t[0]}" role="tab">${t[1]}</button>`).join('')}</div>
    <div class="mob-pick-row mob-only" style="margin-bottom:8px">
      <button type="button" class="mob-pick-btn active" id="mk-mob-tab" aria-haspopup="dialog"><span class="mob-pick-val">국내 주식</span>${icon('down', 'mob-pick-ic')}</button>
      <button type="button" class="mob-pick-btn" id="mk-mob-mk" aria-haspopup="dialog"><span class="mob-pick-val">전체 거래소</span>${icon('down', 'mob-pick-ic')}</button>
    </div>
    <div class="mk-toolbar"><div class="chips desk-only" id="mk-mk"></div><span class="desk-only" style="flex:1"></span>
      <div class="mk-search-row">
        <input id="mk-q" type="search" placeholder="이름·코드·업종 검색" value="${esc(S.q)}">
        <button type="button" class="ea-search-btn" id="mk-q-btn">검색</button>
      </div>
    </div>
    <div class="ea-list-head">
      <span class="sub" id="mk-count"></span>
      <div class="ea-list-sort">
        <label class="sr" for="mk-sort">정렬</label>
        <select id="mk-sort" class="btn">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${S.sort === k ? 'selected' : ''}>${v[0]}순</option>`).join('')}</select>
      </div>
    </div>
    <div id="mk-body"></div>
    <p class="note" style="margin-top:12px">시세는 직전 거래일 종가 기준일 수 있습니다. 시가총액: 국내 억원·미국 백만달러(원본 단위를 환산). ETF 괴리 = 현재가와 순자산가치(NAV)의 차이. 차트와 분석은 대표 종목·보유 종목부터 제공합니다.</p></div>`;
  root.querySelector('#mk-tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (!b) return; S.tab = b.dataset.t; S.mk = ''; S.shown = 50; S.sort = 'cap'; root.querySelector('#mk-sort').value = 'cap'; paint(); });
  root.querySelector('#mk-mk').addEventListener('click', (e) => { const b = e.target.closest('button[data-mk]'); if (!b) return; S.mk = b.dataset.mk; S.shown = 50; paint(); });
  root.querySelector('#mk-mob-tab').addEventListener('click', () => {
    openFilterSheet({
      title: '시장 구분',
      items: TABS.map(([id, label, f]) => ({ value: id, label, count: tabCount(f), active: S.tab === id })),
      onSelect: (id) => { S.tab = id; S.mk = ''; S.shown = 50; S.sort = 'cap'; root.querySelector('#mk-sort').value = 'cap'; paint(); },
    });
  });
  root.querySelector('#mk-mob-mk').addEventListener('click', () => {
    openFilterSheet({
      title: '거래소 선택',
      items: (() => { const inTab = priced.filter(TABS.find((t) => t[0] === S.tab)[2]); return [{ value: '', label: '전체 거래소', count: inTab.length, active: S.mk === '' }, ...curMarks.map((m) => ({ value: m, label: m, count: inTab.filter((r) => r.m === m).length, active: S.mk === m }))]; })(),
      onSelect: (m) => { S.mk = m; S.shown = 50; paint(); },
    });
  });
  root.querySelector('#mk-sort').addEventListener('change', (e) => { S.sort = e.target.value; S.shown = 50; paint(); });
  let t = 0; root.querySelector('#mk-q').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { S.q = e.target.value; S.shown = 50; paint(); }, 160); });
  root.querySelector('#mk-q-btn').addEventListener('click', () => { const inp = root.querySelector('#mk-q'); S.q = inp.value; S.shown = 50; paint(); inp.blur(); });
  root.querySelector('#mk-body').addEventListener('click', (e) => { if (e.target.closest('[data-star]')) return; const tr = e.target.closest('tr[data-k]'); if (tr) location.hash = '#/s/' + encodeURIComponent(tr.dataset.k); });
  paint();
}
