// 앱 셸 — 라우팅, 축소 헤더(검색·통화·내 동네·계정), 통합 검색, 좋아요(♥). 시장온도는 홈 시장 스트립에 있다.
import { snapshot, itemCur, imageIndex, reSummary } from './data.js';
import { syncTargets } from './sync.js';
import { prefs, savePrefs, watch, toggleSymbol, toggleHood, toggleApt, sameSymbol, sameHood, sameApt, mergeAccountWatch } from './store.js';
import { setFx, cur as curState, n, dDot, esc, icon, pct } from './fmt.js?v=20261219b';
import { errBox, setImgIndex, bindPullDoc, btnDone, btnLoading, flipOpen, heartOn, refreshBlur, rollNumbers, shakeEl, skel, whenMotion } from './ui.js?v=20261220a';
import { bigMovers } from './calc.js';
import { mountHeaderSearch, renderSearch } from './views/search.js';
import * as today from './views/today.js?v=20261220a';
import * as home from './views/home.js?v=20261220a';
import * as capital from './views/capital.js';
import * as hood from './views/hood.js?v=20261220a';
import * as watchView from './views/watch.js';
import * as detail from './views/detail.js?v=20261220a';
import * as taste from './views/taste.js?v=20261220a';
import * as me from './views/me.js?v=20261220a';
import * as stocks from './views/stocks.js';
import * as laws from './views/laws.js?v=20261220a';
import { mountLawBar } from './lawbar.js?v=20261219c';

/* 메뉴는 2~4자 명사. 홈은 상단 로고(렛츠에셋)를 눌러 이동한다(LDS v4 머리말 규칙). */
/* 상단 내비게이션은 공용 메뉴만(LDS v5.3 §14). 좋아요·내 자산은 우측 [마이페이지] 안으로. */
const NAV = [
  ['home', '오늘', '종합', '#/home'],
  ['today', '금융·투자', '국내·미국·ETF', '#/today'],
  ['hood', '부동산', '시세·지도·단지', '#/hood'],
  ['laws', '법안', '렛츠로 연동', '#/hood/laws'],
  ['cmp', '비교·분석', '자산 비교·CSV', 'compare.html'],
];
/* 두 축(주식·부동산) 아래 2차 메뉴. 자산과 무관한 환산·인물·기록 화면은 제거했다. */
const SUB = {
  stock: [['today', '시장', '#/today'], ['kr', '국내', '#/stocks/kr'], ['us', '미국', '#/stocks/us'], ['etf', 'ETF·ETN', '#/stocks/etf'],
    ['macro', '원자재·환율·금리', '#/stocks/macro'], ['capital', '공시', '#/capital'], ['all', '전 종목', '#/stocks/all']],
  estate: [['map', '시세·지도', 'map'], ['complex', '단지', 'complex'], ['rent', '전월세', 'rent'], ['dev', '개발·인구', 'dev'], ['laws', '법안', '#/hood/laws'], ['cmp', '단지 비교', '#/hood/cmp']],
};
function axisOf(name) { return name === 'hood' ? 'estate' : (['home', 'watch', 'taste', 'me', 'search'].includes(name) ? null : 'stock'); }
const app = document.getElementById('app');
let gen = 0;

curState.mode = prefs.mode;

// ---------- 다크 모드 ----------
// 화면 설정(테마·글자 크기)은 통합 계정 SDK의 '마이페이지 → 설정' 하나로 모은다.
// 여기서는 그 설정이 바뀌면 차트처럼 색을 계산해 그린 화면을 다시 그리기만 한다.
(function () {
  const A = window.LetsAuth;
  if (A && typeof A.on === 'function') A.on('settings', () => { try { route(); } catch (e) { /* 첫 부팅 전 */ } });
})();

// ---------- 통합 계정 좋아요(♥) ↔ 이 기기 목록
// 다른 기기·마이페이지에서 누른 ♥를 이 기기 좋아요 목록에 합친다.
(function () {
  const A = window.LetsAuth;
  if (!A) return;
  const sync = () => { try { if (mergeAccountWatch()) refreshNav(); } catch (e) { /* 무시 */ } };
  A.on('ready', sync);
  A.on('auth', sync);
  A.on('likes', sync);
  document.addEventListener('lets:likes', sync);
})();

// ---------- 모바일에서 긴 화면 접기 ----------
function foldLong(root, name) {
  if (!window.matchMedia || !window.matchMedia('(max-width: 640px)').matches) return;
  if (!['today', 'capital'].includes(name)) return;
  const secs = [...root.querySelectorAll('.sec')];
  secs.slice(name === 'today' ? 4 : 2).forEach((s) => {
    s.classList.add('fold');
    const sh = s.querySelector('.sh');
    if (!sh) return;
    sh.setAttribute('role', 'button'); sh.setAttribute('tabindex', '0'); sh.setAttribute('aria-expanded', 'false');
    const flip = () => { const open = s.classList.toggle('open'); sh.setAttribute('aria-expanded', String(open)); };
    sh.addEventListener('click', flip);
    sh.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
  });
}

function navKeyOf(active, r) {
  if (active === 'hood') return r && r.laws ? 'laws' : 'hood';
  if (active === 'home') return 'home';
  /* 내 자산(#/me)·좋아요·취향은 개인 화면이라 공용 메뉴에 두지 않는다(§14) — 활성 항목 없음 */
  if (['me', 'watch', 'taste'].includes(active)) return '';
  return axisOf(active) === 'stock' ? 'today' : '';
}

function paintNav(active, r) {
  const key = navKeyOf(active, r);
  const items = NAV.map(([k, label, subl, href]) => {
    const on = k === key;
    return `<a href="${href}" class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}><b>${label}</b>${subl ? `<small>${subl}</small>` : ''}</a>`;
  }).join('');
  document.getElementById('nav').innerHTML = items;
  document.querySelectorAll('[data-nav]').forEach((el) => { el.innerHTML = items; });
  /* 끌기 줄에 들어간 탭이라도 활성 탭은 처음 화면 안에 보이게(§4-2) */
  document.querySelectorAll('#nav .on, [data-nav] .on').forEach((a) => {
    const box = a.closest('.menu');
    if (!box || box.offsetParent === null) return;
    const ar = a.getBoundingClientRect(), br = box.getBoundingClientRect();
    if (ar.left < br.left || ar.right > br.right) box.scrollLeft += (ar.left + ar.width / 2) - (br.left + br.width / 2);
  });
  paintSub(active);
}

function paintSub(active, tab = '') {
  const el = document.getElementById('subnav');
  if (!el) return;
  const ax = axisOf(active);
  const list = ax ? SUB[ax] : [];
  const cur = active === 'stocks' || active === 'hood' ? tab : (active === 'detail' ? '' : active);
  const hc = prefs.hood.code;
  const a = list.map(([k, label, href0]) => { const href = href0.startsWith('#') ? href0 : (ax === 'estate' ? (prefs.hood.set ? `#/hood/r/${hc}?v=${href0}` : '#/hood') : href0); return `<a href="${href}" class="${k === cur ? 'on' : ''}">${label}</a>`; }).join('');
  el.innerHTML = a ? `<div class="wrap"><div class="subin"><nav aria-label="2차 메뉴">${a}</nav></div></div>` : '';
}

/* 좋아요(♥)와 취향 분석은 쓰임이 다르다 — 한 화면에서 탭으로 나란히 본다.
   좋아요 = 모아 둔 목록, 취향 분석 = 👍/👎로 배운 추천. */
async function renderWatchTabs(root, tab) {
  const cur = tab === 'taste' ? 'taste' : 'watch';
  root.innerHTML = `
    <div class="wxtabs" role="tablist" aria-label="좋아요와 취향">
      <button type="button" role="tab" class="wxtab ${cur === 'watch' ? 'on' : ''}" data-wxtab="watch" aria-selected="${cur === 'watch'}">좋아요 목록</button>
      <button type="button" role="tab" class="wxtab ${cur === 'taste' ? 'on' : ''}" data-wxtab="taste" aria-selected="${cur === 'taste'}">취향 분석</button>
    </div>
    <div id="wxPane"></div>`;
  const pane = root.querySelector('#wxPane');
  root.querySelectorAll('[data-wxtab]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.wxtab === cur) return;
    location.hash = b.dataset.wxtab === 'taste' ? '#/me?tab=taste' : '#/me?tab=watch';
  }));
  if (cur === 'taste') await taste.render(pane);
  else await watchView.render(pane);
}

/* 마이페이지(#/me)가 기준 — 내 자산 아래에 좋아요·취향(#/watch)을 합친다.
   로그인 전에도 이 기기의 좋아요는 그대로 보인다. */
async function renderMe(root, tab) {
  root.innerHTML = '<div id="mePane"></div><div id="meWatch"></div>';
  const mePane = root.querySelector('#mePane');
  const watchPane = root.querySelector('#meWatch');
  await Promise.all([
    me.render(mePane),
    renderWatchTabs(watchPane, tab).catch((e) => { watchPane.innerHTML = errBox(e); }),
  ]);
  if (tab === 'watch' || tab === 'taste') watchPane.scrollIntoView();
}

function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/home';
  const [path, query] = raw.split('?');
  const seg = path.split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
  const q = new URLSearchParams(query || '');
  const qs = q.get('q') || '';
  const tab = q.get('tab') || '';
  if (seg[0] === 's' && seg[1]) return { name: 'detail', symbol: seg.slice(1).join('/') };
  if (seg[0] === 'watch') return { name: 'watch', tab };
  if (seg[0] === 'hood') {
    if (seg[1] === 'cmp') return { name: 'hood', cmp: true, a: q.get('a') || '', b: q.get('b') || '' };
    // 부동산 법안 원장 — 지역 선택 없이 열리는 화면(법은 동네와 무관하다)
    if (seg[1] === 'laws') return { name: 'hood', laws: true, no: q.get('no') || '', cat: q.get('cat') || '', q: qs };
    if (seg[1] === 'r') return { name: 'hood', code: seg[2], umd: seg[3] ? seg.slice(3).join('/') : null, v: seg[3] ? '' : (q.get('v') || 'map') };
    if (seg[1] === 'a') return { name: 'hood', code: seg[2], apt: seg.slice(3).join('/') || null, u: q.get('u'), z: q.get('z') };
    return { name: 'hood', code: null, v: q.get('v') || 'map' };
  }
  if (seg[0] === 'stocks') return { name: 'stocks', tab: ['kr', 'us', 'etf', 'macro', 'all'].includes(seg[1]) ? seg[1] : 'kr' };
  if (seg[0] === 'search') return { name: 'search', q: qs };
  if (seg[0] === 'me') return { name: 'me', tab };
  const known = ['home', 'today', 'stocks', 'capital', 'watch', 'taste', 'me'];
  return { name: known.includes(seg[0]) ? seg[0] : 'home' };
}

async function route() {
  const my = ++gen;
  const r = parseRoute();
  paintNav(r.name === 'search' ? 'search' : r.name, r);
  paintSub(r.name, r.name === 'hood' ? (r.cmp ? 'cmp' : r.laws ? 'laws' : (r.v === 'ask' ? 'complex' : r.v)) : r.tab);
  app.innerHTML = skel(4, { block: true }); // §32-6 뼈대 먼저 보이기
  window.scrollTo(0, 0);
  try {
    if (r.name === 'home') await home.render(app);
    else if (r.name === 'today') await today.render(app);
    else if (r.name === 'stocks') await stocks.render(app, { tab: r.tab });
    else if (r.name === 'capital') await capital.render(app);
    else if (r.name === 'hood' && r.laws) await laws.render(app, { no: r.no, cat: r.cat, q: r.q });
    else if (r.name === 'hood') await hood.render(app, { code: r.code, umd: r.umd, apt: r.apt, u: r.u, z: r.z, v: r.v, cmp: r.cmp, a: r.a, b: r.b });
    else if (r.name === 'watch') { location.replace(r.tab === 'taste' ? '#/me?tab=taste' : '#/me?tab=watch'); return; }
    else if (r.name === 'taste') { location.replace('#/me?tab=taste'); return; }
    else if (r.name === 'me') await renderMe(app, r.tab);
    else if (r.name === 'detail') await detail.render(app, { symbol: r.symbol });
    else if (r.name === 'search') await renderSearch(app, { q: r.q });
  } catch (e) {
    if (my !== gen) return;
    console.error(e);
    app.innerHTML = errBox(e);
  }
  if (my !== gen) return;
  // 상단 법안 알림 — 첫 화면(주식)과 부동산 화면 위에만 붙는다.
  if (r.name === 'today' || r.name === 'hood') { try { mountLawBar(); } catch (e) { /* 알림은 화면을 막지 않는다 */ } }
  else { const lb = document.getElementById('lawbar'); if (lb) lb.hidden = true; }
  animate(app);
  rollNumbers(app);      // §32-5 숫자 굴리기
  refreshBlur(app);      // §32-10 흐릅에서 선명하게 (동적 이미지)
  foldLong(app, r.name);
  // 화면이 바뀌면 키보드·스크린리더 포커스를 본문 맨 앞으로
  app.setAttribute('tabindex', '-1');
  app.focus({ preventScroll: true });
  const titles = { home: '종합 · 내 통합 자산', today: '오늘 내 자산', stocks: '주식', capital: '자본·공시', hood: r.laws ? '부동산 법안' : '내 동네', watch: '좋아요·취향', taste: '좋아요·취향', me: '마이페이지 · 좋아요·취향', detail: '종목', search: '검색' };
  document.title = `렛츠에셋 — ${titles[r.name] || '오늘'}`;
}

// ---------- 등장·숫자 마이크로 인터랙션 ----------
function animate(root) {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const secs = [...root.querySelectorAll('.sec')];
  if (reduce || !('IntersectionObserver' in window)) {
    secs.forEach((s) => s.classList.add('in'));
  } else {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.02 });
    secs.forEach((s, i) => {
      s.classList.add('reveal');
      if (i === 0) s.classList.add('in'); else io.observe(s);
    });
  }
  // 숫자 카운트업 — 표·숫자는 그대로 두고 첫 화면 값만 부드럽게 채운다
  root.querySelectorAll('[data-count]').forEach((el) => {
    const target = Number(el.dataset.count);
    if (!Number.isFinite(target) || target === 0) return;
    const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.nodeValue.trim());
    if (!node) return;
    const original = node.nodeValue;
    if (reduce) return;
    const t0 = performance.now();
    const dur = 700;
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      node.nodeValue = original.replace(/[\d,]+/, Math.round(target * eased).toLocaleString('en-US'));
      if (k < 1) requestAnimationFrame(tick); else node.nodeValue = original;
    };
    requestAnimationFrame(tick);
  });
}

// ---------- 헤더 ----------
async function header() {
  imageIndex().then(setImgIndex).catch(() => {});
  try {
    const snap = await snapshot();
    const fx = snap._idx.get('KRW=X');
    if (fx) setFx(fx.last);
    // 좋아요한 종목이 하루에 5% 이상 움직였으면 알린다(이 브라우저 안에서만 계산)
    const moved = bigMovers(watch.symbols.map((w) => snap._idx.get(w.k) || snap._byCode.get(String(w.k).replace(/\.(KS|KQ)$/, ''))), 5);
    const ab = document.getElementById('alertbar');
    if (ab && moved.length) {
      ab.hidden = false;
      ab.innerHTML = `좋아요 종목 ${moved.length}개가 하루에 크게 움직였습니다 — ${moved.slice(0, 3).map((i) => `<b>${esc(i.name)} ${pct(i.chg1d)}</b>`).join(' · ')}${moved.length > 3 ? ' 외' : ''} <a href="#/me?tab=watch">좋아요 보기</a>`;
    }
    const ageH = (Date.now() - new Date(snap.updated_at).getTime()) / 36e5;
    // 시장 수집은 한 시간 간격으로 돈다 — 6시간이 넘게 묵었으면 수집이 멈춘 것이다.
    const late = ageH > 6 ? ` · 수집이 ${Math.floor(ageH / 24) >= 1 ? Math.floor(ageH / 24) + '일' : Math.floor(ageH) + '시간'} 늦어졌습니다` : '';
    const foot = document.getElementById('foottip');
    // 기준일·출처는 상시 문구가 아니라 ⓘ 를 눌렀을 때만 보여준다.
    const footTip = `시세 ${dDot(snap.updated_at.slice(0, 10))} ${snap.updated_at.slice(11, 16)} KST · ${n(snap.items.length)}개 자산`
      + `\n출처: 금융감독원 DART · 국토교통부 아파트 실거래가 · 네이버 증권 · 한국거래소 · 위키백과`
      + `${late ? '\n시세 갱신이 늦어지고 있습니다(6시간 기준).' : ''}`
      + `\n렛츠에셋은 투자 권유를 하지 않습니다.`;
    if (foot) foot.setAttribute('data-tip', footTip);
  } catch {
    const foot = document.getElementById('foottip');
    if (foot) foot.setAttribute('data-tip', '시세 자료를 불러오지 못했습니다. 네트워크를 확인한 뒤 새로고침해 주세요.');
  }
  paintLoc();
  paintCur();
}

function paintCur() {
  const b1 = document.getElementById('curbtn');
  b1.innerHTML = prefs.mode === 'USD' ? '<b>$ 달러</b>' : '<b>원화</b>';
  b1.classList.toggle('usd', prefs.mode === 'USD');
  const b2 = document.getElementById('curbtn-m');
  b2.innerHTML = prefs.mode === 'USD' ? '<b>$ 달러</b>' : '<b>원화</b>';
  // 달러 모드인데 환율(KRW=X)이 아직 없으면 money()는 조용히 원화로 물러난다.
  // 버튼에 이유를 적어 두면 '눌러도 안 바뀐다'는 혼란이 없다.
  const noFx = prefs.mode === 'USD' && !curState.fx;
  const hint = noFx ? '달러 환율 자료가 없어 원화로 표시합니다'
    : (curState.fx ? `원/달러 ${n(curState.fx, 2)} 기준` : '');
  b1.title = hint;
  b1.setAttribute('aria-label', noFx ? '표시 통화 바꾸기 — 환율 자료 없음' : '표시 통화 바꾸기');
  if (b2) b2.title = hint;
  curState.mode = prefs.mode;
}

function paintLoc() {
  const label = prefs.hood.set ? (prefs.hood.umd || prefs.hood.name || '내 동네') : '내 동네';
  document.getElementById('locname').textContent = label;
  document.querySelectorAll('[data-locname]').forEach((el) => { el.textContent = label; });
}

async function toggleCur() {
  prefs.mode = prefs.mode === 'USD' ? 'KRW' : 'USD';
  savePrefs();
  paintCur();
  // 부팅 때 시세 스냅샷이 아직 안 왔거나 실패했으면 cur.fx가 비어 달러 표시가 안 된다.
  // 토글할 때 한 번 더 받아오면, 늦게 온 환율에도 달러 표시가 붙는다.
  if (prefs.mode === 'USD' && !curState.fx) {
    try {
      const snap = await snapshot();
      const fx = snap._idx.get('KRW=X');
      if (fx) setFx(fx.last);
    } catch { /* 환율 없이 원화로 표시 — paintCur()이 버튼에 이유를 적는다 */ }
    paintCur();
  }
  route();
}

function locPanel(anchor) {
  document.querySelectorAll('.pop').forEach((p) => p.remove());
  const el = document.createElement('div');
  el.className = 'pop';
  const w = watch.hoods.map((h) => `<button class="opt" type="button" data-hood="${h.code}" data-name="${esc(h.name)}" data-group="${esc(h.group || '')}" data-umd="${esc(h.umd || '')}">
      <span>${esc(h.umd || h.name)}</span><small>${esc(h.name)}</small></button>`).join('');
  el.innerHTML = `<div class="hd2">내 동네</div>
    ${prefs.hood.set ? `<button class="opt on" type="button" data-set="current"><span>${esc(prefs.hood.umd || prefs.hood.name)}</span><small>${esc(prefs.hood.name)}</small></button>` : '<div class="empty">아직 고른 동네가 없습니다. 아래에서 내 동네를 골라 주세요.</div>'}
    ${w ? `<div class="hd2">좋아요 동네</div>${w}` : `<div class="empty">아직 좋아요한 동네가 없습니다. 내 동네 화면에서 동네를 골라 ♥를 눌러 좋아요에 모입니다.</div>`}
    <div class="hd2">전체 지역</div>
    <div style="padding:2px 14px 6px"><label class="search" style="width:100%">
      <input id="loc-q" placeholder="시·군·구 찾기" aria-label="지역 찾기" autocomplete="off"></label></div>
    <div id="loc-regions" style="max-height:min(56vh,420px);overflow:auto"><div class="empty">지역 목록을 불러오는 중…</div></div>
    ${prefs.hood.set ? `<div class="foot2"><a href="#/hood/r/${prefs.hood.code}${prefs.hood.umd ? '/' + encodeURIComponent(prefs.hood.umd) : ''}">내 동네 화면 열기 ${icon.arrow}</a></div>` : ''}`;
  document.body.appendChild(el);
  const rect = anchor.getBoundingClientRect();
  el.style.position = 'fixed';
  el.style.top = rect.bottom + 8 + 'px';
  el.style.right = Math.max(12, Math.min(window.innerWidth - rect.right, window.innerWidth - el.offsetWidth - 12)) + 'px';
  // 전체 지역 목록 — 좋아요가 없어도 헤더에서 바로 지역을 바꿀 수 있게 한다.
  // hood 화면의 '지역 바꾸기'와 같은 시도별 전체 목록 + 검색이다.
  const listEl = el.querySelector('#loc-regions');
  let regions = null;
  const paintRegions = (v = '') => {
    if (!regions) return;
    const norm = v.trim();
    const optHtml = (r) => `<button class="opt${prefs.hood.set && r.code === prefs.hood.code ? ' on' : ''}" type="button" data-code="${r.code}">
      <span>${esc(r.name)}</span></button>`;
    if (!norm) {
      const groups = [];
      for (const r of regions) {
        const g = groups.find((x) => x.label === r.group_label);
        if (g) g.items.push(r); else groups.push({ label: r.group_label, items: [r] });
      }
      listEl.innerHTML = groups.map((g) => `<div class="hd2">${esc(g.label)} · ${g.items.length}곳</div>${g.items.map(optHtml).join('')}`).join('');
      return;
    }
    const list = regions.filter((r) => r.name.includes(norm) || r.group_label.includes(norm));
    listEl.innerHTML = list.map(optHtml).join('') || '<div class="empty" style="padding:12px">없습니다</div>';
  };
  reSummary().then((sum) => {
    regions = sum.regions.filter((r) => r.months && r.n3);
    paintRegions(el.querySelector('#loc-q')?.value || '');
  }).catch(() => { listEl.innerHTML = '<div class="empty" style="padding:12px">지역 목록을 불러오지 못했습니다.</div>'; });
  el.querySelector('#loc-q').addEventListener('input', (e) => paintRegions(e.target.value));
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.set === 'current') {
      location.hash = `#/hood/r/${prefs.hood.code}${prefs.hood.umd ? '/' + encodeURIComponent(prefs.hood.umd) : ''}`;
    } else if (b.dataset.hood) {
      prefs.hood = { code: b.dataset.hood, name: b.dataset.name || b.dataset.hood, group: b.dataset.group || '', umd: b.dataset.umd || null, set: true };
      savePrefs(); paintLoc();
      location.hash = `#/hood/r/${prefs.hood.code}${prefs.hood.umd ? '/' + encodeURIComponent(prefs.hood.umd) : ''}`;
    } else if (b.dataset.code) {
      const picked = regions && regions.find((r) => String(r.code) === b.dataset.code);
      if (!picked) return;
      prefs.hood = { code: String(picked.code), name: picked.name, group: picked.group_label || '', umd: null, set: true };
      savePrefs(); paintLoc();
      location.hash = `#/hood/r/${picked.code}`;
    }
    el.remove();
  });
  setTimeout(() => {
    document.addEventListener('pointerdown', function off(ev) {
      if (!el.contains(ev.target) && !anchor.contains(ev.target)) { el.remove(); document.removeEventListener('pointerdown', off); }
    });
  }, 0);
}

// ---------- 좋아요(♥) ----------
function refreshNav() { const r = parseRoute(); paintNav(r.name, r); }

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-star]');
  if (!b) return;
  const type = b.dataset.star;
  let added = false;
  if (type === 'symbol') {
    added = toggleSymbol({ k: b.dataset.k, n: b.dataset.n, m: b.dataset.m });
  } else if (type === 'hood') {
    const h = { code: b.dataset.code, name: b.dataset.name, group: b.dataset.group, umd: b.dataset.umd || null };
    added = toggleHood(h);
    if (added) { prefs.hood = { ...h, set: true }; savePrefs(); paintLoc(); }
  } else if (type === 'apt') {
    added = toggleApt({ code: b.dataset.code, region: b.dataset.region, apt: b.dataset.apt, umd: b.dataset.umd });
  }
  b.classList.toggle('on', added);
  b.setAttribute('aria-pressed', String(added));
  b.innerHTML = added ? icon.heartFill : icon.heart;
  if (added) heartOn(b, { size: 60 }); // §32-1 하트 터부리기 — 켤 때만
  refreshNav();
});

// ---------- 표 행 클릭 ----------
// 화면 안내("행을 누르면 …상세로")와 실제 동작을 맞춘다 — 이름 글자만 눌리는 좁은 링크 대신 행 전체가 열린다.
document.addEventListener('click', (e) => {
  if (e.target.closest('a,button,[data-star]')) return;
  const tr = e.target.closest('tr.arow');
  if (!tr) return;
  const a = tr.querySelector('a[href^="#/s/"]');
  if (!a) return;
  if (String(window.getSelection ? window.getSelection() : '')) return;
  const href = a.getAttribute('href');
  /* §32-2 그 자리에서 펼치기 — 누른 행의 자리에서 종목 상세 머리말이 이어서 펼쳐진다 */
  flipOpen(tr, async () => {
    location.hash = href;
    for (let i = 0; i < 40; i++) {
      await new Promise((resolve) => setTimeout(resolve, 40));
      const head = document.querySelector('.dhead');
      if (head) return head;
    }
    return null;
  });
});

// ---------- 부팅 ----------
document.getElementById('curbtn').addEventListener('click', toggleCur);
document.getElementById('curbtn-m').addEventListener('click', toggleCur);
document.getElementById('locbtn').addEventListener('click', (e) => locPanel(e.currentTarget));
document.getElementById('locbtn-m').addEventListener('click', (e) => locPanel(e.currentTarget));
window.addEventListener('hashchange', route);
/* §32-7 당기면 늘어나기 — 맨 위에서 당기면 기운 시세·실거래를 다시 받아온다 */
bindPullDoc(() => location.reload());
// 지역 선택기·지도·동 화면에서 prefs.hood가 바뀌면 헤더 '내 동네' 표시를 다시 그린다.
// (예전에는 header() 부팅 때만 paintLoc()이 돌아 헤더가 예전 동에 머물렀다.)
window.addEventListener('lets:hood-change', paintLoc);
window.addEventListener('watch-change', syncTargets);
mountHeaderSearch();
header();
route();
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
