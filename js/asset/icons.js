// 선형(stroke) 아이콘 세트 — 24px 격자, currentColor, 1.6 굵기. 화면 곳곳에서 같은 선을 쓴다.
const svg = (p, cls = '') => `<svg class="ic ${cls}" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;

export const ic = {
  map: (c) => svg('<path d="M9 4L3.6 5.8A1 1 0 003 6.7v12.6a1 1 0 001.3 1L9 18.4l6 1.8 5.7-1.9a1 1 0 00.7-1V4.7a1 1 0 00-1.3-1L15 5.6 9 4z"/><path d="M9 4v14.4M15 5.6V20"/>', c),
  users: (c) => svg('<circle cx="9" cy="8" r="3.2"/><path d="M3.4 20c.5-3.4 2.9-5.3 5.6-5.3s5.1 1.9 5.6 5.3"/><path d="M16 5.4a3 3 0 010 5.6M17.6 14.9c1.7.7 2.8 2.3 3 4.6"/>', c),
  crane: (c) => svg('<path d="M4 21V4h12"/><path d="M4 8h9"/><path d="M7 4v8"/><path d="M16 4v6"/><path d="M13.5 13.5h5l-1 7h-3z"/><path d="M9 21h11"/>', c),
  home: (c) => svg('<path d="M4 10.5L12 4l8 6.5V20H4z"/><path d="M9.5 20v-6h5v6"/>', c),
  chart: (c) => svg('<path d="M4 19V5"/><path d="M4 15l4.5-4.5 3.5 3 7-7"/><path d="M15 6.5h4v4"/>', c),
  layers: (c) => svg('<path d="M12 3.5l8.5 4.6L12 12.7 3.5 8.1z"/><path d="M3.5 12.4L12 17l8.5-4.6"/><path d="M3.5 16.6L12 21.2l8.5-4.6"/>', c),
  pin: (c) => svg('<path d="M12 21s7-6.1 7-11a7 7 0 10-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.4"/>', c),
  train: (c) => svg('<rect x="5" y="3.5" width="14" height="13" rx="2"/><path d="M5 11h14"/><path d="M8 20l2-3.5M16 20l-2-3.5"/><circle cx="8.6" cy="13.6" r=".8"/><circle cx="15.4" cy="13.6" r=".8"/>', c),
  scale: (c) => svg('<path d="M12 4v16"/><path d="M4 8h16"/><path d="M7 8l-3 6h6z"/><path d="M17 8l-3 6h6z"/>', c),
  spark: (c) => svg('<path d="M3 17l5-6 4 3 3-4 6 7"/>', c),
  grid: (c) => svg('<rect x="3.5" y="3.5" width="7" height="7"/><rect x="13.5" y="3.5" width="7" height="7"/><rect x="3.5" y="13.5" width="7" height="7"/><rect x="13.5" y="13.5" width="7" height="7"/>', c),
  arrowR: (c) => svg('<path d="M4 12h15"/><path d="M14 7l5 5-5 5"/>', c),
  ext: (c) => svg('<path d="M7 17L17 7"/><path d="M9 7h8v8"/>', c),
  check: (c) => svg('<path d="M4.5 12.5l4.5 4.5 10-10"/>', c),
  info: (c) => svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="8" r=".9" fill="currentColor" stroke="none"/>', c),
};

// 모노그램 — 로고가 없을 때. 이름 첫 글자(한글 1자/영문 2자)와 회색 톤.
export function monogram(name) {
  const nm = String(name || '?').replace(/\(.*?\)/g, '').trim();
  const isKR = /[가-힣]/.test(nm[0] || '');
  const txt = isKR ? nm.slice(0, 1) : nm.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?';
  return `<span class="mg">${txt}</span>`;
}

// 단지 도식 — 사진이 없을 때. 이름 해시로 창문 배치가 달라져 같은 단지는 늘 같은 그림.
export function bldg(name, { w = 64, h = 44 } = {}) {
  let hsh = 0;
  for (const ch of String(name || 'a')) hsh = (hsh * 31 + ch.charCodeAt(0)) % 9973;
  const towers = [0, 1, 2].map((i) => {
    const seed = (hsh >> (i * 2)) & 7;
    const bw = 10 + (seed % 3) * 3;
    const bh = h - 8 - (seed % 4) * 4;
    const x = 6 + i * (w - 16) / 3 + (seed % 2);
    return `<rect x="${x.toFixed(1)}" y="${(h - 4 - bh).toFixed(1)}" width="${bw}" height="${bh}" fill="none" stroke="currentColor" stroke-width="1"/>` +
      Array.from({ length: Math.floor(bh / 7) }, (_, r) =>
        `<line x1="${(x + 2).toFixed(1)}" y1="${(h - 4 - bh + 4 + r * 7).toFixed(1)}" x2="${(x + bw - 2).toFixed(1)}" y2="${(h - 4 - bh + 4 + r * 7).toFixed(1)}" stroke="currentColor" stroke-width=".5" stroke-opacity=".55"/>`).join('');
  }).join('');
  return `<svg class="bldg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" aria-hidden="true">${towers}<line x1="0" y1="${h - 3.5}" x2="${w}" y2="${h - 3.5}" stroke="currentColor" stroke-width="1"/></svg>`;
}
