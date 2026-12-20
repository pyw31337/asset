// 목록용 시각 조각 — 스파크라인(최근 3개월)과 자산 행.
// 표를 숫자만 남기지 않고, 한 행에서 흐름이 먼저 보이게 한다.
import { n, pctS, esc, money } from './fmt.js';
import { itemCur } from './data.js';
import { logo, liveTag } from './ui.js?v=20261220a';

// vals: 숫자 배열. 상승/하락은 첫값 대비 마지막값으로만 색을 정한다.
export function spark(vals, { w = 72, h = 22, fill = true, dot = true, cls: extra = '' } = {}) {
  if (!vals || vals.length < 2) return `<span class="spk ${extra}"></span>`;
  const v = vals.filter((x) => Number.isFinite(x));
  if (v.length < 2) return `<span class="spk ${extra}"></span>`;
  const lo = Math.min(...v), hi = Math.max(...v);
  const span = hi - lo || 1;
  const step = w / (v.length - 1);
  const pts = v.map((x, i) => [i * step, h - 2 - ((x - lo) / span) * (h - 4)]);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const up = v[v.length - 1] >= v[0];
  const stroke = up ? 'var(--up)' : 'var(--down)';
  const area = fill ? `<path d="${d}L${w},${h}L0,${h}Z" fill="${up ? 'var(--up)' : 'var(--down)'}" fill-opacity=".07"/>` : '';
  const last = pts[pts.length - 1];
  return `<svg class="spk ${extra}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true" preserveAspectRatio="none">
    ${area}<path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/>
    ${dot ? `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="1.6" fill="${stroke}"/>` : ''}</svg>`;
}

// 자산 한 행 — 로고 · 이름 · 가격 · 1일 · 1년 · 스파크라인
export function assetRow(i, { rank } = {}) {
  const cur = itemCur(i);
  const price = i.group === 'kr_index' || i.group === 'us_index' || i.group === 'world_index' || i.group === 'rate'
    ? n(i.last, 2) : money(i.last, cur);
  return `<tr class="arow">
    <td class="rankcell">${rank ? `<span class="rk">${rank}</span>` : ''}${logo(i.y, i.name)}</td>
    <td><a href="#/s/${encodeURIComponent(i.y)}"><span class="nm">${esc(i.name)}</span></a>
      <div class="sub">${esc(i.group === 'kr_etf' ? '국내 ETF' : i.group === 'etf' ? '미국 ETF' : (i.market || ''))} ${esc(String(i.y).replace(/\.(KS|KQ)$/, ''))}</div></td>
    <td class="n r">${price}${liveTag(i.quote_status)}</td>
    <td class="n r">${pctS(i.chg1d)}</td>
    <td class="n r hide-s">${pctS(i.chg1w)}</td>
    <td class="n r">${pctS(i.chg1y, 1)}</td>
    <td class="spkcell">${spark(i.spark, { w: 84, h: 24 })}</td>
  </tr>`;
}

export function assetTable(items, { rank = false } = {}) {
  if (!items.length) return '<div class="empty">표시할 자산이 없습니다.</div>';
  return `<div class="tw"><table class="tbl assets">
    <thead><tr><th class="rankcell"></th><th>자산</th><th class="r">현재</th><th class="r">1일</th><th class="r hide-s">1주</th><th class="r">1년</th><th class="spkcell">3개월</th></tr></thead>
    <tbody>${items.map((i, k) => assetRow(i, { rank: rank ? k + 1 : null })).join('')}</tbody>
  </table></div>`;
}

export function topMovers(items, n = 6) {
  const rows = items.filter((i) => Number.isFinite(i.chg1d)).sort((a, b) => b.chg1d - a.chg1d);
  return { up: rows.slice(0, n), down: rows.slice(-n).reverse() };
}
