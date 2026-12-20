// 화면 조각 — 섹션 머리, 표, 막대, 좋아요(♥) 버튼, 로고·단지 썸네일.
import { esc, pct, n, icon } from './fmt.js';
import { monogram, bldg } from './icons.js';
import { safeUrl } from './calc.js';

let IMG = null;
export function setImgIndex(idx) { IMG = idx; }
const root = new URL('../../', import.meta.url).href;

/* ── LDS v5.9 §32 마이크로인터랙션 ───────────────────────────────
   애니메이션 CSS/JS는 서비스에 복제하지 않고 공용 SDK(window.LDSMotion)만 부른다.
   SDK(lds-motion.js)는 lets-auth.js가 뒤늦게 싣기 때문에 whenMotion 재시도로 기다린다. */
export const motion = () => (typeof window !== 'undefined' && (window.LDSMotion || window.LdsMotion)) || null;
const motionWaiters = [];
let motionTimer = 0;
export function whenMotion(fn) {
  const m = motion();
  if (m) { try { return fn(m); } catch (e) { /* SDK 오류는 화면을 막지 않는다 */ } return; }
  if (typeof window === 'undefined') return;
  motionWaiters.push(fn);
  if (motionTimer) return;
  let tries = 0;
  motionTimer = setInterval(() => {
    const mm = motion();
    if (mm || ++tries > 100) {
      clearInterval(motionTimer); motionTimer = 0;
      if (!mm) { motionWaiters.length = 0; return; }
      motionWaiters.splice(0).forEach((f) => { try { f(mm); } catch (e) { /* noop */ } });
    }
  }, 60);
}
/* 32-1 하트 터부리기 — 좋아요가 새로 켜질 때만 */
export function heartOn(el, opts) {
  if (!el) return;
  whenMotion((m) => { if (m.heartBurst) m.heartBurst(el, opts || { size: 60 }); });
}
/* 32-2 그 자리에서 펼치기 */
export function flipOpen(source, update, opts = {}) {
  const m = motion();
  if (m && m.expandInPlace && source && source.getBoundingClientRect) {
    try { return m.expandInPlace(source, update, opts); } catch (e) { /* SDK 오류 시 바로 연다 */ }
  }
  return Promise.resolve().then(update);
}
/* 32-5 숫자 굴리기 */
export function rollNumbers(rootEl = document) {
  if (!rootEl || !rootEl.querySelectorAll) return;
  whenMotion((m) => {
    if (!m.rollNumber) return;
    rootEl.querySelectorAll('[data-roll]').forEach((el) => {
      if (el.dataset.rolled) return;
      el.dataset.rolled = '1';
      const to = el.getAttribute('data-roll');
      if (to == null || to === '' || !/\d/.test(to)) return;
      el.textContent = '0';
      m.rollNumber(el, to);
    });
  });
}
/* 32-6 뼈대 먼저 보이기 */
export function skel(rows = 4, opts = {}) {
  const parts = [];
  if (opts.title !== false) parts.push('<span class="lds-skeleton lds-skeleton--title" aria-hidden="true"></span>');
  if (opts.avatar) parts.push('<span class="lds-skeleton lds-skeleton--avatar" aria-hidden="true"></span>');
  if (opts.block) parts.push('<span class="lds-skeleton lds-skeleton--block" aria-hidden="true"></span>');
  for (let i = 0; i < rows; i++) parts.push('<span class="lds-skeleton lds-skeleton--text" aria-hidden="true"></span>');
  return '<div class="lds-skeleton-group" aria-busy="true" aria-label="불러오는 중">' + parts.join('') + '</div>';
}
export function skelList(rows = 4) {
  return Array.from({ length: rows }, () => '<li class="lds-skel-li" aria-hidden="true">' + skel(2, { title: false }) + '</li>').join('');
}
/* 32-7 당기면 늘어나기 — 문서 스크롤 맨 위에서 당기면 onRefresh() */
export function bindPullDoc(onRefresh, threshold = 64) {
  whenMotion((m) => {
    const el = document.documentElement;
    if (!el || !m.bindPull || el.__ldsPullBound) return;
    m.bindPull(el, { threshold, content: el, onRefresh });
  });
}
/* 32-4 흔들어 알리기 */
export function shakeEl(el) {
  if (el) whenMotion((m) => { if (m.shake) m.shake(el); });
}
/* 32-8 버튼 안 로딩 · 32-9 체크로 끝내기 */
export function btnLoading(btn, on) {
  if (btn) whenMotion((m) => { if (m.setButtonLoading) m.setButtonLoading(btn, !!on); });
}
export function btnDone(btn, opts) {
  if (btn) whenMotion((m) => { if (m.setButtonDone) m.setButtonDone(btn, opts || { resetAfter: 1600 }); });
}
export function btnReset(btn) {
  if (btn) whenMotion((m) => { if (m.setButtonDone && m.setButtonDone.reset) m.setButtonDone.reset(btn); });
}
export function refreshBlur(rootEl = document) {
  whenMotion((m) => { if (m.blurImages) m.blurImages(rootEl); });
}

// 종목 로고 — 수집된 WebP가 있으면 그것, 없으면 모노그램
export function logo(sym, name, cls = '') {
  const f = IMG?.items?.[sym]?.f;
  const fallback = monogram(name);
  if (!f) return `<span class="lgimg ${cls}" data-ph="1">${fallback}</span>`;
  return `<span class="lgimg ${cls}"><img src="${root}data/img/logo/${esc(f)}" alt="${esc(name ? name + ' 로고' : '')}" width="20" height="20" loading="lazy" data-lg>${fallback}</span>`;
}

// 단지 썸네일 — ① 좌표가 있으면 카카오 정적 지도 ② 자유 라이선스 사진 ③ 세대수·준공 스펙 도식 ④ 건물 도식
// 출처 표기는 파일마다 다르다: 새로 받은 파일은 index.json에 src:'© Kakao'가 있고,
// src가 없는 기존 32곳은 OSM 시절 파일이라 OSM 표기를 그대로 둔다(--force로 다시 받으면 바뀐다).
export function aptThumb(code, apt, cls = '', info = null) {
  const map = IMG?.aptmap?.[`${code}|${apt}`];
  if (map?.f) {
    const credit = map.src || '© OpenStreetMap contributors';
    return `<span class="at map ${cls}" title="${esc(apt)} 위치 · ${esc(credit)}"><img src="${root}data/img/aptmap/${esc(map.f)}" alt="${esc(apt)} 위치 지도" loading="lazy" width="420" height="280" data-lds-blur></span>`;
  }
  const it = IMG?.apt?.[`${code}|${apt}`];
  if (it?.f) {
    const credit = [it.artist, it.license].filter(Boolean).join(' · ');
    return `<span class="at ${cls}" title="${esc(credit)}"><img src="${root}data/img/apt/${esc(it.f)}" alt="${esc(apt)} 단지 사진" loading="lazy" width="420" height="280" data-lds-blur></span>`;
  }
  if (info && (info.units || info.use_date)) {
    const year = info.use_date ? info.use_date.slice(0, 4) : (info.build ? String(info.build) : null);
    return `<span class="at ph spec ${cls}" title="${esc([info.units ? info.units + '세대' : '', year ? year + '년 준공' : ''].filter(Boolean).join(' · '))}">
      ${info.units ? `<strong>${n(info.units)}</strong><em>세대</em>` : (year ? `<strong>${year}</strong><em>준공</em>` : '')}
      ${info.units && year ? `<span>${year}년 준공</span>` : ''}
      ${info.dongs ? `<span>${info.dongs}개 동</span>` : ''}</span>`;
  }
  return `<span class="at ph ${cls}">${bldg(apt)}<i>도식</i></span>`;
}


// 인물 아바타 — 렛츠피플·위키데이터 사진이 있으면 원형 썸네일, 없으면 모노그램
export function avatar(name, cls = '') {
  const it = IMG?.people?.[name];
  const mono = `<span class="mono">${esc(String(name || '').slice(0, 1))}</span>`;
  if (!it?.f) return `<span class="pav ph ${cls}" aria-hidden="true">${mono}</span>`;
  const credit = [it.artist, it.license].filter(Boolean).join(' · ');
  return `<span class="pav ${cls}" title="${esc(credit || name)}" aria-hidden="true">
    <img src="${root}data/img/people/${esc(it.f)}" alt="" width="96" height="96" loading="lazy" data-lds-blur
      onerror="this.parentNode.classList.add('ph');this.remove()">${mono}</span>`;
}
export function hasAvatar(name) {
  return !!(IMG?.people?.[name]?.f);
}
export function avatarUrl(name) {
  const f = IMG?.people?.[name]?.f;
  return f ? `${root}data/img/people/${f}` : null;
}

export function sec(no, title, meta, body, cls = '') {
  return `<section class="sec ${cls}">
    <div class="sh"><span class="no">${no}</span><h2>${title}</h2>${meta ? `<span class="meta">${meta}</span>` : ''}</div>
    ${body}</section>`;
}

export function posBar(pos, v = null) {
  if (pos === null || pos === undefined || Number.isNaN(pos)) return '<span class="note">—</span>';
  const p = Math.max(0, Math.min(100, pos));
  return `<div class="pos ${v === null ? '' : (v > 0 ? 'up' : 'down')}" style="width:100%"><b style="left:${p.toFixed(1)}%"></b></div>`;
}

export function dbar(v, max) {
  // v: -max..max, 0 기준 발산
  const w = Math.min(50, Math.abs(v) / max * 50);
  return `<div class="dbar"><span class="mid"></span><i class="${v >= 0 ? 'up' : 'down'}" style="left:${v >= 0 ? 50 : 50 - w}%;width:${w}%"></i></div>`;
}

export function bar(v, max, soft = false) {
  const w = max ? Math.max(0.5, Math.min(100, Math.abs(v) / max * 100)) : 0;
  return `<div class="bar ${soft ? 'soft' : ''}"><i style="width:${w.toFixed(1)}%"></i></div>`;
}

/* 좋아요(♥) — 별(★) 대신 어디서나 같은 하트. 기본은 라인, 누르면 채운 하트.
   누른 것은 이 기기 목록과 렛츠 계정 좋아요(/me/likes)에 함께 모인다. */
export function star(active, attrs, label = '좋아요') {
  return `<button class="star ${active ? 'on' : ''}" type="button" ${attrs} aria-pressed="${active}" aria-label="${esc(label)} ${active ? '해제' : '추가'}" title="${esc(label)} — 마이페이지에 모읍니다">
    ${active ? icon.heartFill : icon.heart}</button>`;
}

export function th(rows) { return rows.map((r) => `<th class="${r.cls || ''}">${r.t}</th>`).join(''); }

export function srcLink(url, label = '원문') {
  return `<a class="src" href="${esc(safeUrl(url))}" target="_blank" rel="noopener">${label} ${icon.ext}</a>`;
}

export function tag(t) { return `<span class="tag">${esc(t)}</span>`; }

// 시세 상태 — '종가'가 아니라 '장중'(아직 열려 있는 시장의 수집 시점 값)임을 값 옆에서 바로 알린다.
// 스냅샷의 quote_status 를 그대로 쓰고, 확인된 종가(closed·previous)에는 아무 표시도 붙이지 않는다.
export function liveTag(status, at = '') {
  if (status !== 'intraday') return '';
  const when = at ? ` ${esc(at)} 수집 시점` : '';
  return `<span class="tag live" title="이 시장은 아직 열려 있습니다.${when}의 값이며 종가가 아닙니다">장중</span>`;
}

// ---------- 네이버 연계 (지도 · 거리뷰 · 부동산) ----------
// 네이버 지도 검색: 구·동·단지명을 함께 넣어야 '한마을' 같은 흔한 이름이 같은 구 안에서 먼저 나온다.
// 좌표 링크는 map.naver.com/p?lat=&lng=&zoom= (2026-12-04 실측),
// 네이버 부동산은 fin.land.naver.com/map?center=<경도>-<위도>&zoom= (좌표는 62진수 압축 — 126.9779692 → 3zhF48).
const B62 = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
function pack(v) {
  let n = Math.round(v * 1e7) + 2000000000;
  let s = '';
  while (n > 0) { s = B62[n % 62] + s; n = Math.floor(n / 62); }
  return s || '0';
}
export function naverMapUrl(q) {
  return `https://map.naver.com/p/search/${encodeURIComponent(q)}`;
}
export function naverStreetUrl(q, lat, lon) {
  if (lat && lon) return `https://map.naver.com/p?lat=${lat}&lng=${lon}&zoom=18`;
  return naverMapUrl(q);
}
export function naverLandUrl(q, lat, lon) {
  if (lat && lon) return `https://fin.land.naver.com/map?center=${pack(lon)}-${pack(lat)}&zoom=16&q=${encodeURIComponent(q)}`;
  return `https://fin.land.naver.com/search?q=${encodeURIComponent(q)}`;
}
// 단지·동 공통 — 좌표가 없으면 검색 링크로 물러난다(추정 좌표를 만들지 않는다).
export function naverRow({ query, lat = null, lon = null, small = false }) {
  if (!query) return '';
  const a = (href, label, sub) => `<a class="nvbtn${small ? ' sm' : ''}" href="${esc(href)}" target="_blank" rel="noopener" title="${esc(sub)}">${label} ${icon.ext}</a>`;
  return `<div class="nvrow${small ? ' sm' : ''}" aria-label="네이버에서 보기">
    <span class="nv-k">네이버</span>
    ${a(naverMapUrl(query), '지도', `${query} · 네이버 지도`)}
    ${a(naverStreetUrl(query, lat, lon), '거리뷰', lat ? '이 위치의 네이버 거리뷰' : '네이버 지도에서 거리뷰')}
    ${a(naverLandUrl(query, lat, lon), '부동산', `${query} · 네이버 부동산`)}
  </div>`;
}

export function empty(body) { return `<div class="empty">${body}</div>`; }

/* 오류 화면(1단계 공통 패턴): 원시 오류문(예: Failed to fetch) 대신 이유·다시 시도·마지막 자료 시각 */
export function errBox(e) {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const why = offline ? '인터넷 연결이 끊겨 있습니다. 연결을 확인한 뒤 다시 시도해 주세요.'
    : e?.timeout ? '응답이 너무 늦어 불러오기를 멈췄습니다. 잠시 후 다시 시도해 주세요.'
    : e?.status === 404 ? '이 자료는 아직 수집되지 않았습니다. 자료 수집이 끝난 뒤 다시 열어 주세요.'
    : '일시적인 네트워크 문제일 수 있습니다. 잠시 후 다시 시도해 주세요.';
  let last = '';
  try { const v = localStorage.getItem('asset.lastData'); const d = v ? new Date(v) : null; if (d && !isNaN(d)) last = `마지막으로 확인된 시세 자료: ${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; } catch (_) { /* ignore */ }
  return `<div class="err" role="alert"><b>자료를 불러오지 못했습니다.</b><br>${why}${last ? `<br><span class="note">${last}</span>` : ''}
    <div class="err-acts"><button type="button" class="err-retry" onclick="location.reload()">다시 시도</button></div></div>`;
}

export function kv(items) {
  return `<div class="kv">${items.map((i) => `<div><span class="k">${i.k}</span><div class="v">${i.v}${i.s ? `<small>${i.s}</small>` : ''}</div>${i.d ? `<div class="d">${i.d}</div>` : ''}</div>`).join('')}</div>`;
}

export function listRow(dt, tt, vv, href) {
  const inner = `<span class="dt">${dt}</span><span class="tt">${tt}</span><span class="vv">${vv || ''}</span>`;
  return href ? `<a class="row" href="${esc(href)}">${inner}</a>` : `<div class="row">${inner}</div>`;
}

export { pct, n };

/* 32-1 하트 터부리기 — 통합 로그인 좋아요 버튼([data-lets-like] + data-lds-heart)은
   lets-auth.js의 캐처 처리기가 전파를 멈추므로 그 전에 공용 하트 버스트를 터부린다. */
if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => {
    const hb = event.target && event.target.closest ? event.target.closest('[data-lds-heart][data-lets-like]') : null;
    if (!hb || hb.getAttribute('aria-pressed') === 'true') return;
    if (window.LetsAuth && !window.LetsAuth.token) return;
    heartOn(hb, { size: 64 });
  }, true);
}

// 로고 이미지 로딩 실패 → 모노그램으로 (인라인 핸들러 대신 캡처 리스너 — CSP를 걸어도 동작)
if (typeof document !== 'undefined') {
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t.tagName === 'IMG' && t.hasAttribute('data-lg')) { t.parentNode.dataset.ph = 1; t.remove(); }
  }, true);
}
