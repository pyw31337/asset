// 렛츠에셋 셸 — 해시 라우터 · 통합 검색 · 관심(★) 처리 · 계정 연결.
import { esc, $, $$, snapshot, universe, aptIndex, reSummary, toggleSym, toggleApt, signedIn, syncWatchUser, watch, mergeAccountWatch, onWatch, toast, prefs, savePrefs, n, pct, tone } from './core.js';
import { invalidate as invalidateMine } from './mine.js';
import { loading, failed, icon, promptLogin } from './ui.js';

const ROUTES = [
  { re: /^$|^home$|^today$/, mod: './views/home.js', nav: 'home', title: '홈' },
  { re: /^me(?:\/(\w+))?$/, mod: './views/me.js', nav: 'me', title: '마이페이지' },
  { re: /^market$/, mod: './views/market.js', nav: 'market', title: '시장' },
  { re: /^(?:s|i)\/(.+)$/, mod: './views/detail.js', nav: 'market', title: '' },
  { re: /^indicators$/, mod: './views/indicators.js', nav: 'ind', title: '투자지표' },
  { re: /^realty$/, mod: './views/realty.js', nav: 'realty', title: '부동산', map: true },
  { re: /^apt\/(\d+)\/([^/]+)(?:\/([^/]+))?$/, mod: './views/apt.js', nav: 'realty', title: '' },
  { re: /^watch$/, mod: './views/watch.js', nav: 'watch', title: '관심' },
];
const NAV = [['home', '홈', '#/'], ['market', '시장', '#/market'], ['ind', '투자지표', '#/indicators'], ['realty', '부동산', '#/realty'], ['me', '마이페이지', '#/me']];
const TAB_ICON = { home: 'home', me: 'user', market: 'chart', ind: 'globe', realty: 'map' };

/** 이전 주소(#/hood/…, #/stocks …)를 새 주소로 옮긴다. */
function legacy(path) {
  let m;
  if ((m = path.match(/^hood\/a\/(\d+)\/([^/]+)(?:\/([^/]+))?/))) return `apt/${m[1]}/${m[2]}${m[3] ? '/' + m[3] : ''}`;
  if ((m = path.match(/^hood\/r\/(\d+)(?:\/([^/]+))?/))) return `realty?c=${m[1]}${m[2] ? '&u=' + m[2] : ''}`;
  if (/^hood/.test(path) || /^laws/.test(path)) return 'realty';
  if (/^(stocks|cross|capital|record|search)/.test(path)) return 'market';
  if (/^(compare|cmp)/.test(path)) return 'indicators';
  return null;
}

const root = () => $('#app');
let cleanup = null; let seq = 0;

function parse() {
  const raw = (location.hash || '#/').replace(/^#\/?/, '');
  const [path, qs] = raw.split('?');
  return { path: decodeURI(path).replace(/\/+$/, ''), q: new URLSearchParams(qs || '') };
}

export async function go() {
  const { path, q } = parse();
  const old = legacy(path);
  if (old) { location.replace('#/' + old); return; }
  let route = null; let m = null;
  for (const r of ROUTES) { m = path.match(r.re); if (m) { route = r; break; } }
  if (!route) { root().innerHTML = '<div class="page">' + failed('없는 화면입니다.').replace('data-reload', 'data-home') + '</div>'; return; }
  const mine = ++seq;
  if (cleanup) { try { cleanup(); } catch { /* 이전 화면 정리 실패는 무시 */ } cleanup = null; }
  document.body.classList.toggle('map-page', !!route.map);
  paintNav(route.nav);
  if (route.title) document.title = `${route.title} · 렛츠에셋`;
  const el = root();
  el.innerHTML = '<div class="page">' + loading() + '</div>';
  window.scrollTo(0, 0);
  try {
    const mod = await import(route.mod + '?v=' + window.__EA_V);
    if (mine !== seq) return;
    const params = { path, q, m: m.slice(1).map((x) => (x === undefined ? undefined : decodeURIComponent(x))) };
    const out = await mod.render(el, params, { setTitle: (t) => { document.title = `${t} · 렛츠에셋`; } });
    if (mine !== seq) { if (typeof out === 'function') out(); return; }
    cleanup = typeof out === 'function' ? out : null;
    el.focus({ preventScroll: true });
  } catch (e) {
    if (mine !== seq) return;
    console.error('[route]', e);
    el.innerHTML = '<div class="page">' + failed() + '</div>';
  }
}

function paintNav(on) {
  $('#nav').innerHTML = NAV.map(([k, label, href]) => `<a href="${href}" class="${k === on ? 'on' : ''}" ${k === on ? 'aria-current="page"' : ''}>${label}</a>`).join('');
  $('#tabbar').innerHTML = NAV.map(([k, label, href]) => `<a href="${href}" class="${k === on ? 'on' : ''}">${icon(TAB_ICON[k])}<span>${label}</span></a>`).join('');
  const w = $('#watchbtn'); if (w) w.classList.toggle('on', on === 'watch');
}

/* ------------------------------------------------------------------ 검색 */
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const choOf = (s) => [...String(s)].map((ch) => { const c = ch.charCodeAt(0) - 0xac00; return c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : ch; }).join('');
const norm = (s) => String(s || '').toLowerCase().replace(/\s|아파트/g, '');
let idx = null;
async function loadIdx() {
  if (idx) return idx;
  const [u, a, s, sum] = await Promise.all([universe(), aptIndex().catch(() => []), snapshot(), reSummary().catch(() => ({ regions: [] }))]);
  idx = {
    stocks: u._rows.map((r) => ({ r, nn: norm(r.n), k: r.k.toLowerCase(), cho: choOf(norm(r.n)) })).filter((x) => x.r.p),
    inds: s.items.filter((i) => ['commodity', 'fx', 'rate', 'crypto', 'kr_index', 'us_index', 'world_index', 'ratio'].includes(i.group)).map((i) => ({ i, nn: norm(i.name), k: String(i.y).toLowerCase() })),
    apts: a.map((r) => ({ r, nn: norm(r.n) })),
    regs: sum.regions.map((r) => ({ r, nn: norm(r.name + r.group_label) })),
  };
  return idx;
}
function rank(items, q, qc, getCap, limit) {
  const hits = [];
  for (const it of items) {
    let sc = 0;
    if (it.nn === q || it.k === q) sc = 5; else if (it.nn.startsWith(q) || (it.k && it.k.startsWith(q))) sc = 4; else if (it.nn.includes(q)) sc = 3; else if (it.cho && qc && it.cho.startsWith(qc)) sc = 2; else if (it.k && it.k.includes(q)) sc = 1;
    if (sc) hits.push([sc, getCap(it), it]);
  }
  return hits.sort((a, b) => b[0] - a[0] || b[1] - a[1]).slice(0, limit).map((h) => h[2]);
}
async function runSearch(qRaw) {
  const q = norm(qRaw); if (!q) return '';
  const x = await loadIdx(); const qc = /^[ㄱ-ㅎ]+$/.test(qRaw.trim()) ? qRaw.trim() : '';
  const inds = rank(x.inds, q, '', () => 0, 4);
  const stocks = rank(x.stocks, q, qc, (it) => it.r.cap || 0, 7);
  const apts = rank(x.apts.map((a) => ({ ...a, k: '' })), q, '', (it) => it.r.t || 0, 7);
  const regs = rank(x.regs.map((r) => ({ ...r, k: '' })), q, '', () => 0, 3);
  let h = '';
  if (inds.length) h += '<h4>투자지표</h4>' + inds.map(({ i }) => `<a href="#/i/${encodeURIComponent(i.y)}"><span>${esc(i.name)}</span><small class="${tone(i.chg1d)}">${pct(i.chg1d)}</small></a>`).join('');
  if (stocks.length) h += '<h4>종목 · ETF</h4>' + stocks.map(({ r }) => `<a href="#/s/${encodeURIComponent(r.k)}"><span>${esc(r.n)} <small>${esc(r.k.replace(/\..*$/, ''))}</small></span><small>${esc(r.m)}${r.t === 'etf' ? ' · ETF' : ''}</small></a>`).join('');
  if (apts.length) h += '<h4>아파트 단지</h4>' + apts.map(({ r }) => `<a href="#/apt/${r.c}/${encodeURIComponent(r.n)}/${encodeURIComponent(r.u)}"><span>${esc(r.n)}</span><small>${esc(r.u)}</small></a>`).join('');
  if (regs.length) h += '<h4>지역</h4>' + regs.map(({ r }) => `<a href="#/realty?c=${r.code}"><span>${esc(r.group_label)} ${esc(r.name)}</span><small>시세 지도</small></a>`).join('');
  return h || '<h4>결과가 없습니다</h4>';
}
function wireSearch() {
  const input = $('#q'); const box = $('#qbox'); let t = 0; let hot = -1;
  const close = () => { box.hidden = true; hot = -1; };
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      const v = input.value.trim();
      if (!v) { close(); return; }
      box.innerHTML = '<h4>찾는 중…</h4>'; box.hidden = false;
      try { box.innerHTML = await runSearch(v); } catch { box.innerHTML = '<h4>검색 색인을 불러오지 못했습니다</h4>'; }
    }, 140);
  });
  input.addEventListener('keydown', (e) => {
    const links = $$('a', box);
    if (e.key === 'Escape') { close(); input.blur(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hot = (hot + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % (links.length || 1); links.forEach((a, i) => a.classList.toggle('hot', i === hot)); }
    else if (e.key === 'Enter') { const a = links[Math.max(hot, 0)]; if (a) { location.hash = a.getAttribute('href'); close(); input.value = ''; input.blur(); } }
  });
  box.addEventListener('click', () => { setTimeout(() => { close(); input.value = ''; }, 0); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.search')) close(); });
  input.addEventListener('focus', () => { loadIdx().catch(() => {}); });
  document.addEventListener('keydown', (e) => { if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) { e.preventDefault(); input.focus(); } });
}

/* ------------------------------------------------------------------ 전역 위임 */
function wireGlobal() {
  document.addEventListener('click', async (e) => {
    const s = e.target.closest('[data-star]');
    if (s) {
      e.preventDefault(); e.stopPropagation();
      if (!signedIn()) { toast('로그인하면 관심 목록이 내 계정에 저장돼요'); promptLogin(); return; }
      const kind = s.dataset.star; const key = s.dataset.key; let on;
      if (kind === 'sym') on = toggleSym(key, s.dataset.name || key, s.dataset.sub || '');
      else { const [code, apt, umd] = key.split('\u0001'); on = toggleApt(code, apt, umd || s.dataset.umd || '', s.dataset.region || ''); }
      s.classList.toggle('on', on); s.setAttribute('aria-pressed', String(on));
      toast(on ? '관심 목록에 담았어요' : '관심 목록에서 뺐어요');
      return;
    }
    if (e.target.closest('[data-reload]')) { location.reload(); return; }
    if (e.target.closest('[data-home]')) { location.hash = '#/'; }
  });
  $('#curs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cur]'); if (!b) return;
    prefs.cur = b.dataset.cur; savePrefs(); paintCur(); go();
  });
}
function paintCur() { $$('#curs button').forEach((b) => b.classList.toggle('on', b.dataset.cur === prefs.cur)); }

export function boot() {
  window.__EA_V = window.__EA_V || '0';
  syncWatchUser(); wireSearch(); wireGlobal(); paintCur();
  window.addEventListener('hashchange', go);
  window.addEventListener('ea:needlogin', () => { toast('로그인하면 관심 목록이 내 계정에 저장돼요'); promptLogin(); });
  const A = window.LetsAuth;
  if (A && A.on) {
    A.on('ready', () => { mergeAccountWatch(); go(); });
    A.on('likes', () => { if (mergeAccountWatch()) { const h = location.hash; if (/^#\/(watch)?$/.test(h) || h === '') go(); } });
    A.on('auth', () => { invalidateMine(); mergeAccountWatch(); go(); });
  }
  // 데이터 갱신 시각 표시
  snapshot().then((s) => { const f = $('#asof'); if (f) f.textContent = `시세 기준 ${String(s.updated_at || '').replace('T', ' ').slice(0, 16)}`; }).catch(() => {});
  go();
}
export { n, watch, onWatch };
