// 렛츠에셋 v3-C — 셸(헤더·드로어·하단 탭)과 해시 라우터.
// 5+1 IA: 오늘(#/today, #/) · 환산(#/convert) · 흐름(#/flow) · 내 동네(#/hood) · 기록(#/record) · 내 자산(#/me)
// 기존 주소(#/market, #/indicators, #/realty, #/apt/…, #/s/…, #/i/…, #/watch, #/me/trades…)는 그대로 연다.
import { $, $$, esc, toast, openSearch, closeSearch, setSearchIndex, tablist, dDot } from './core.js';
import { loadData } from './data.js';
import { renderToday, renderConvert, renderFlow, renderHood, renderRecord, renderMeGate, refreshToday, isSignedIn } from './pages.js';
import { syncWatchUser, mergeAccountWatch } from '../ea/core.js';

const PAGE_TITLE = { today: '오늘', convert: '환산', flow: '흐름', hood: '내 동네', record: '기록', me: '내 자산' };
const NAV_KEY = { today: 'today', convert: 'convert', flow: 'flow', hood: 'hood', record: 'record', me: 'me' };

/* 화면마다 먼저 받아야 할 무거운 자료(첫 화면이 실제로 쓰는 것). 나머지는 오늘 화면에서 첫 페이트 뒤에 받는다.
   #/flow → 법안·로펌, #/hood·#/convert → 실거래 요약, #/record → 없음, 오늘(#/today) → 실거래 요약 + (첫 페인트 뒤) 종목·법안·로펌. */
const ROUTE_PARTS = {
  today: ['realestate'],
  convert: ['realestate'],
  flow: ['law', 'lawyers'],
  hood: ['realestate'],
  record: [],
};
const TODAY_LATE = ['universe', 'law', 'lawyers'];

const ROUTES = [
  { name: 'today', re: /^$|^today$/ },
  { name: 'convert', re: /^convert$/ },
  { name: 'flow', re: /^flow$/ },
  { name: 'hood', re: /^hood$/ },
  { name: 'record', re: /^record$/ },
  { name: 'me', re: /^me(?:\/(\w+))?$/ },
  { name: 'market', legacy: true, re: /^market$/ },
  { name: 'indicators', legacy: true, re: /^indicators$/ },
  { name: 'realty', legacy: true, map: true, re: /^realty$/ },
  { name: 'apt', legacy: true, re: /^apt\/(\d+)\/([^/]+)(?:\/([^/]+))?$/ },
  { name: 'detail', legacy: true, re: /^(?:s|i)\/(.+)$/ },
  { name: 'watch', legacy: true, re: /^watch$/ },
];

const LEGACY_MOD = {
  market: '../ea/views/market.js', indicators: '../ea/views/indicators.js', realty: '../ea/views/realty.js',
  apt: '../ea/views/apt.js', detail: '../ea/views/detail.js', watch: '../ea/views/watch.js', me: '../ea/views/me.js',
};

function parse() {
  const raw = (location.hash || '#/').replace(/^#\/?/, '');
  const [mainPart, anchor = ''] = raw.split('#');
  const [pathRaw, qs] = mainPart.split('?');
  let path = pathRaw; try { path = decodeURIComponent(pathRaw); } catch { /* 그대로 */ }
  path = path.replace(/\/+$/, '');
  return { path, q: new URLSearchParams(qs || ''), anchor };
}

/** 옛 주소를 새 주소로 옮긴다(기존 북마크 보존). */
function legacyRedirect(path) {
  let m;
  if ((m = path.match(/^hood\/a\/(\d+)\/([^/]+)(?:\/([^/]+))?/))) return `apt/${m[1]}/${m[2]}${m[3] ? '/' + m[3] : ''}`;
  if ((m = path.match(/^hood\/r\/(\d+)(?:\/([^/]+))?/))) return `realty?c=${m[1]}${m[2] ? '&u=' + m[2] : ''}`;
  if (/^hood\/.+/.test(path)) return 'hood';
  if (/^laws/.test(path)) return 'flow';
  if (/^(capital|stocks|search)/.test(path)) return 'flow';
  if (/^cross/.test(path)) return 'convert';
  if (/^(compare|cmp)/.test(path)) return 'indicators';
  return null;
}

function setActiveNav(name) {
  const key = name === 'me' ? 'me' : NAV_KEY[name] || (name === 'realty' || name === 'apt' ? 'hood' : name === 'watch' ? 'me' : 'today');
  $$('.site-nav a').forEach((a) => { const on = a.getAttribute('href') === '#/' + key; a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $$('.tabbar a').forEach((a) => { const on = a.getAttribute('href') === '#/' + key; a.classList.toggle('on', on); });
  $$('.drawer nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#/' + key));
}

const root = () => $('#app');
let seq = 0; let cleanup = null;

async function go() {
  let { path, q, anchor } = parse();
  const moved = legacyRedirect(path);
  if (moved) { location.replace('#/' + moved); return; }
  let route = null; let m = null;
  for (const r of ROUTES) { m = path.match(r.re); if (m) { route = r; break; } }
  if (!route) {
    root().innerHTML = `<div class="v3c-page"><section class="sec wrap" style="padding-top:60px"><div class="empty-v3"><b>없는 화면입니다</b><p>주소를 확인하거나 <a class="link-v3" href="#/today">오늘</a>로 돌아가세요.</p></section></div>`;
    return;
  }
  const mine = ++seq;
  if (cleanup) { try { cleanup(); } catch { /* 이전 정리 실패 무시 */ } cleanup = null; }
  document.body.classList.remove('map-page');
  if (route.map) document.body.classList.add('map-page');
  document.body.classList.remove('drawer-open');
  setActiveNav(route.name);
  document.title = `${PAGE_TITLE[route.name] || (route.name === 'me' ? '내 자산' : '렛츠에셋')} · 렛츠에셋`;
  const el = root();
  el.innerHTML = `<div class="v3c-page"><div class="load-v3" aria-busy="true"><div class="skel-v3" style="height:34px;width:38%"></div><div class="skel-v3" style="height:220px"></div><div class="skel-v3" style="height:120px"></div></div></div>`;
  window.scrollTo(0, 0);
  const params = { path, q, m: m.slice(1).map((x) => (x === undefined ? undefined : decodeURIComponent(x))) };
  const app = { setTitle: (t) => { document.title = `${t} · 렛츠에셋`; } };
  try {
    if (route.legacy) {
      el.innerHTML = `<div class="ea-root" id="ea-root"></div>`;
      const box = $('#ea-root', el);
      const mod = await import(LEGACY_MOD[route.name] + '?v=' + (window.__EA_V || '0'));
      if (mine !== seq) return;
      const out = await mod.render(box, params, app);
      if (mine !== seq) { if (typeof out === 'function') out(); return; }
      cleanup = typeof out === 'function' ? out : null;
    } else if (route.name === 'me') {
      // 전용 마이페이지 — 비로그인이면 v3-C 빈 상태/통합 로그인 안내, 로그인하면 기존 비공개 원장을 그 안에 연다.
      if (!isSignedIn()) { renderMeGate(el); }
      else {
        const tab = params.m[0] || '';
        el.innerHTML = `<div class="v3c-page" data-page="me">
          <section class="sec wrap" style="padding-top:36px;padding-bottom:0">
            <div class="sec-hd"><div><div class="ey">내 자산 — 비공개 원장</div><h2>내 자산</h2></div><p class="lead">로그인한 본인만 볼 수 있는 렛츠에셋 전용 원장입니다. 거래·부동산·현금·부채를 이곳에서 관리합니다.</p></div>
          </section>
          <div class="wrap" style="padding-bottom:40px"><div class="ea-root" id="ea-root"></div></div>
        </div>`;
        const box = $('#ea-root', el);
        const mod = await import(LEGACY_MOD.me + '?v=' + (window.__EA_V || '0'));
        if (mine !== seq) return;
        const out = await mod.render(box, { path: params.path, q: params.q, m: [tab] }, app);
        if (mine !== seq) { if (typeof out === 'function') out(); return; }
        cleanup = typeof out === 'function' ? out : null;
      }
    } else {
      const D = await loadData(ROUTE_PARTS[route.name] || []);
      if (mine !== seq) return;
      setSearchIndex(D.search);
      paintFooter(D);
      const fn = { today: renderToday, convert: renderConvert, flow: renderFlow, hood: renderHood, record: renderRecord }[route.name];
      const out = await fn(el, D);
      if (mine !== seq) { if (typeof out === 'function') out(); return; }
      cleanup = typeof out === 'function' ? out : null;
      // 오늘 화면: 첫 페인트가 끝난 뒤에야 첫 화면 밖의 무거운 자료를 받아 해당 블록만 다시 그린다.
      if (route.name === 'today') {
        const raf = window.requestAnimationFrame || ((f) => setTimeout(f, 16));
        raf(() => setTimeout(() => {
          if (mine !== seq) return;
          loadData(TODAY_LATE).then((D2) => {
            if (mine !== seq) return;
            refreshToday(el, D2);
            setSearchIndex(D2.search);
            paintFooter(D2);
          }).catch(() => {});
        }, 0));
      }
    }
    if (anchor) setTimeout(() => { const target = document.getElementById(anchor); if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80);
  } catch (e) {
    if (mine !== seq) return;
    console.error('[v3c route]', e);
    el.innerHTML = `<div class="v3c-page"><section class="sec wrap" style="padding-top:60px"><div class="empty-v3"><b>자료를 불러오지 못했습니다</b><p>잠시 뒤 다시 시도해 주세요.</p><p style="margin-top:12px"><button class="bt" type="button" data-reload>다시 시도</button></p></div></section></div>`;
  }
}

function paintFooter(D) {
  const m = D.meta || {};
  const note = $('#foot-basis');
  if (note) note.textContent = `시세 ${String(m.market_asof || '').slice(0, 10)} · 공시 ${String(m.disclosure_asof || '').slice(0, 10)} · 실거래 ${String(m.trade_asof || '').slice(0, 10)} · 법안 ${String(m.law_asof || '').slice(0, 10)} · 사건 ${String(m.events_asof || '').slice(0, 10)} 기준. 투자 판단과 책임은 본인에게 있으며 매수·매도를 권하지 않습니다. 개인 보유 자산·수량·주소는 공개 화면에 담지 않습니다.`;
  const asof = $('#asof'); if (asof) asof.textContent = '';
}

function wireShell() {
  const menuBtn = document.getElementById('menuBtn');
  if (menuBtn) menuBtn.addEventListener('click', () => document.body.classList.toggle('drawer-open'));
  $$('[data-drawer-close]').forEach((el) => el.addEventListener('click', () => document.body.classList.remove('drawer-open')));
  $$('.drawer nav a').forEach((a) => a.addEventListener('click', () => document.body.classList.remove('drawer-open')));
  document.addEventListener('click', (e) => {
    const s = e.target.closest('[data-search-open]');
    if (s) { e.preventDefault(); document.body.classList.remove('drawer-open'); openSearch(); return; }
    if (e.target.closest('[data-reload]')) { location.reload(); return; }
    if (e.target.closest('[data-home]')) { location.hash = '#/'; }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement && document.activeElement.tagName || '') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName || '')) { e.preventDefault(); openSearch(); }
  });
  window.addEventListener('hashchange', go);
}

export function boot() {
  window.__EA_V = window.__EA_V || '0';
  syncWatchUser();
  wireShell();
  const A = window.LetsAuth;
  if (A && A.on) {
    A.on('ready', () => { mergeAccountWatch(); go(); });
    A.on('auth', () => { syncWatchUser(); mergeAccountWatch(); go(); });
  }
  // 푸터 기준일은 화면 자료를 읽을 때 go() 가 채운다(부팅 때 전 자료를 미리 받지 않는다).
  go();
}
