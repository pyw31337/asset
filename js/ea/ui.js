// 공통 화면 부품 — 아이콘 · 별표 · 시세 줄 · 모달 · 불러오기/오류 상태.
import { esc, n, pct, tone, price, curOf, hasSym, hasApt, signedIn } from './core.js';

const P = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18M16 15h2"/>',
  chart: '<path d="M4 19V5M4 19h16"/><path d="M8 15l4-5 3 3 5-7"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  map: '<path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9L3.5 9.7l5.9-.8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
};
export const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`;

export const starBtn = (kind, key, on) => `<button type="button" class="star ${on ? 'on' : ''}" data-star="${kind}" data-key="${esc(key)}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${on ? '관심 해제' : '관심 추가'}">${icon('star')}</button>`;
export const symStar = (k) => starBtn('sym', k, hasSym(k));
export const aptStar = (code, apt, umd = '') => starBtn('apt', code + '\u0001' + apt + '\u0001' + umd, hasApt(code, apt, umd));

export const loading = () => '<div class="load" aria-busy="true"><div class="skel" style="height:34px;width:40%"></div><div class="skel" style="height:180px"></div><div class="skel" style="height:90px"></div></div>';
export const empty = (title, body = '') => `<div class="empty"><b>${esc(title)}</b>${body}</div>`;
export const failed = (msg = '자료를 불러오지 못했습니다.') => `<div class="empty"><b>${esc(msg)}</b><p>잠시 뒤 다시 시도해 주세요.</p><p style="margin-top:12px"><button class="btn pri" type="button" data-reload>다시 시도</button></p></div>`;

/** 값 표기: 통화에 맞춰 가격을 보여 준다. */
export function px(v, cur) {
  if (v === null || v === undefined) return '—';
  if (cur === 'USD') return '$' + price(v, 'USD');
  if (cur === 'KRW') return price(v, 'KRW') + '원';
  return price(v, null);
}

/** 시세 카드(스냅샷 항목) */
export function quoteCard(it, spark) {
  const cur = curOf(it);
  const unit = it.unit && it.unit !== '원' && it.unit !== 'pt' ? ' ' + esc(it.unit) : '';
  return `<a class="qcard" href="#/i/${encodeURIComponent(it.y)}"><span class="t">${esc(it.name)}</span><span class="v">${cur ? px(it.last, cur) : n(it.last, Math.abs(it.last) >= 100 ? 1 : 2)}${cur ? '' : unit}</span><span class="${tone(it.chg1d)}">${pct(it.chg1d)}</span>${spark ? `<span class="sp">${spark}</span>` : ''}</a>`;
}

/** 모달 — body 는 HTML. 반환: { el, close } */
export function modal(html, { onClose } = {}) {
  const back = document.createElement('div'); back.className = 'modal-back';
  back.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(back);
  const prev = document.activeElement;
  const close = () => { back.remove(); document.removeEventListener('keydown', key); if (prev && prev.focus) prev.focus(); if (onClose) onClose(); };
  const key = (e) => { if (e.key === 'Escape') close(); };
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', key);
  const first = back.querySelector('input,select,textarea,button'); if (first) setTimeout(() => first.focus(), 30);
  back.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  return { el: back.firstElementChild, close };
}

export function loginCta(text = '로그인하면 내 보유 종목과 부동산 이력을 비공개로 기록하고 어디서든 볼 수 있어요.') {
  return `<div class="login-cta"><div><b>내 자산 원장</b><p class="sub">${esc(text)}</p></div><button class="btn pri" type="button" data-lauth="login">로그인</button></div>`;
}

/** 로그인 창을 연다(계정 SDK의 전역 위임을 이용). */
export function promptLogin() {
  const b = document.createElement('button'); b.setAttribute('data-lauth', 'login'); b.hidden = true; document.body.appendChild(b); b.click(); b.remove();
}

export const COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)', 'var(--c7)'];
export { esc, signedIn };
