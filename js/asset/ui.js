// 화면 조각 — 섹션 머리, 표, 막대, 별표 버튼.
import { esc, pct, n, icon } from './fmt.js';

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

export function star(active, attrs, label = '관심') {
  return `<button class="star ${active ? 'on' : ''}" type="button" ${attrs} aria-pressed="${active}" aria-label="${esc(label)} ${active ? '해제' : '추가'}" title="${esc(label)} ${active ? '해제' : '추가'}">
    ${active ? icon.starFill : icon.star}</button>`;
}

export function th(rows) { return rows.map((r) => `<th class="${r.cls || ''}">${r.t}</th>`).join(''); }

export function srcLink(url, label = '원문') {
  return `<a class="src" href="${esc(url)}" target="_blank" rel="noopener">${label} ${icon.ext}</a>`;
}

export function tag(t) { return `<span class="tag">${esc(t)}</span>`; }

export function empty(body) { return `<div class="empty">${body}</div>`; }

export function errBox(e) {
  return `<div class="err"><b>자료를 불러오지 못했습니다.</b><br>${esc(e?.message || e)}<br>
    <span class="note">잠시 뒤 다시 열거나, 자료 수집이 끝난 뒤 새로고침해 주세요.</span></div>`;
}

export function kv(items) {
  return `<div class="kv">${items.map((i) => `<div><span class="k">${i.k}</span><div class="v">${i.v}${i.s ? `<small>${i.s}</small>` : ''}</div>${i.d ? `<div class="d">${i.d}</div>` : ''}</div>`).join('')}</div>`;
}

export function listRow(dt, tt, vv, href) {
  const inner = `<span class="dt">${dt}</span><span class="tt">${tt}</span><span class="vv">${vv || ''}</span>`;
  return href ? `<a class="row" href="${esc(href)}">${inner}</a>` : `<div class="row">${inner}</div>`;
}

export { pct, n };
