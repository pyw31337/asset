// 부동산 호가·매물 추적 — 직방에서 매일 모은 호가 원장(data/realestate/ls)을 화면에 쓴다.
// 실거래(국토부, 공개·무료)와 호가(직방, 매일 수집)를 같은 축에 놓고, 매물 한 건 한 건의 값 변화를 보여 준다.
import { optional } from './data.js';
import { eok, n, pct, dDot, esc, tip, icon } from './fmt.js';

const TRADE = { A1: '매매', B1: '전세', B2: '월세' };
const BAND_LABEL = { all: '전체', '59': '59㎡', '74': '74㎡', '84': '84㎡', '100': '100㎡', big: '115㎡+' };

let IDX = null;
export function resetIndex() { IDX = null; }

/** 호가 색인 — 단지 하나를 (구코드·단지명·동) 또는 직방 번호로 찾는다. */
export async function listingIndex() {
  if (IDX) return IDX;
  const raw = await optional('data/realestate/ls/index.json').catch(() => null);
  IDX = { raw, items: (raw && raw.items) || {}, byKey: new Map(), byZ: new Map(), byName: new Map() };
  const norm = (s) => String(s || '').replace(/아파트|\s|[()[\]·.,-]/g, '').toLowerCase();
  for (const [k, v] of Object.entries(IDX.items)) {
    const [code, apt, umd] = k.split('|');
    IDX.byKey.set(`${code}|${apt}|${umd}`, v);
    IDX.byName.set(`${code}|${norm(apt)}|${umd}`, v);
    if (v.z) IDX.byZ.set(String(v.z), v);
  }
  return IDX;
}

/** 단지 하나의 호가 요약. 없으면 null. */
export async function askOf({ code, apt, umd, z }) {
  const idx = await listingIndex();
  if (z && idx.byZ.has(String(z))) return idx.byZ.get(String(z));
  const norm = (s) => String(s || '').replace(/아파트|\s|[()[\]·.,-]/g, '').toLowerCase();
  const direct = idx.byKey.get(`${code}|${apt}|${umd}`) || idx.byName.get(`${code}|${norm(apt)}|${umd}`);
  if (direct) return direct;
  // 동이 비어 있으면 이름으로만 찾는다(같은 구에 이름이 하나뿐일 때)
  let hit = null;
  for (const [k, v] of idx.byKey) {
    const [c, a] = k.split('|');
    if (c === String(code) && norm(a) === norm(apt)) { if (hit) return null; hit = v; }
  }
  return hit;
}

/** 매물 원장(추적 단지) — 하루 한 건씩 쌓인다. */
export const listingDetail = (z) => optional(`data/realestate/ls/${z}.json`).catch(() => null);

// ---------------------------------------------------------------- 숫자 도우미
const won = (v) => (v == null ? '—' : eok(v));            // 만원 → '8억 4,800만'
const bandStat = (st, band) => (st && (st[band] || st.all)) || null;
const basBand = (band) => (band && band !== 'all' ? band : '84');

export function bandOfArea(area) {
  const a = Number(area) || 0;
  if (!a) return null;
  if (a <= 65) return '59';
  if (a <= 80) return '74';
  if (a <= 95) return '84';
  if (a <= 115) return '100';
  return 'big';
}

/** 호가 요약 한 줄 — '84㎡ 중위 12억 7,500만 · 4건' */
export function askLine(item, band = '84') {
  if (!item) return '';
  const st = bandStat(item.t, band) || bandStat(item.t, 'all');
  if (!st) return '';
  return `${(item.t[band] ? BAND_LABEL[band] : '전체')} 중위 <b>${won(st.med)}</b> · ${st.n}건`;
}

// ---------------------------------------------------------------- 차트
const DAY = 86400000;
const t = (d) => Date.parse(String(d).length === 10 ? d + 'T00:00:00Z' : d);

/** 호가(최저·중위·최고 띠) + 실거래 점. 누적 데이터 데일리 차트 규칙(§20)에 맞춘 자체 SVG. */
export function priceChart({ days = [], trade = 'A1', band = '84', trades = [], height = 240, width = 760 }) {
  const pts = [];
  for (const row of days) {
    const st = bandStat(row[trade], band) || (band !== 'all' ? null : row[trade] && row[trade].all);
    if (!st) continue;
    pts.push({ d: row.d, min: st.min, med: st.med, max: st.max, k: st.n });
  }
  // 실거래 점도 같은 면적대만 — 68㎡ 거래를 84㎡ 호가와 겹쳐 놓으면 값이 틀린 그림이 된다.
  const inBand = (a) => (band === '84' ? a >= 80 && a <= 95 : band === '59' ? a >= 55 && a <= 65 : band === '74' ? a > 65 && a <= 80 : band === '100' ? a > 95 && a <= 115 : band === 'big' ? a > 115 : true);
  const dots = trades.filter((x) => !x.cancel && x.price && (!x.area || inBand(x.area)));
  if (!pts.length && !dots.length) return '';
  const P = { l: 54, r: 12, t: 12, b: 24 };
  const xs = [...pts.map((p) => p.d), ...dots.map((x) => x.date)].map(t);
  let x0 = Math.min(...xs), x1 = Math.max(...xs);
  if (x1 === x0) { x0 -= DAY * 5; x1 += DAY * 5; }
  const ys = [...pts.flatMap((p) => [p.min, p.max]), ...dots.map((x) => x.price)];
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  const pad = (y1 - y0) * 0.16 || y1 * 0.02;
  y0 -= pad; y1 += pad;
  const X = (d) => P.l + ((t(d) - x0) / (x1 - x0)) * (width - P.l - P.r);
  const Y = (v) => P.t + (1 - (v - y0) / (y1 - y0)) * (height - P.t - P.b);
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const v = y0 + ((y1 - y0) * i) / 4;
    g += `<line x1="${P.l}" x2="${width - P.r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="rt-gl"/>`
      + `<text x="${P.l - 8}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end" class="rt-gt">${esc(eok(Math.round(v / 100) * 100, true))}</text>`;
  }
  for (let i = 0; i <= 3; i++) {
    const d = new Date(x0 + ((x1 - x0) * i) / 3).toISOString().slice(0, 10);
    g += `<text x="${X(d).toFixed(1)}" y="${height - 8}" text-anchor="middle" class="rt-gt">${d.slice(5).replace('-', '.')}</text>`;
  }
  if (pts.length > 1) {
    // 최저~최고 띠 → 그 사이가 '지금 나와 있는 호가의 폭'
    const up = pts.map((p) => `${X(p.d).toFixed(1)},${Y(p.max).toFixed(1)}`);
    const dn = [...pts].reverse().map((p) => `${X(p.d).toFixed(1)},${Y(p.min).toFixed(1)}`);
    g += `<polygon points="${up.concat(dn).join(' ')}" class="rt-band"/>`;
    g += `<polyline points="${pts.map((p) => `${X(p.d).toFixed(1)},${Y(p.med).toFixed(1)}`).join(' ')}" class="rt-med"/>`;
    g += `<polyline points="${pts.map((p) => `${X(p.d).toFixed(1)},${Y(p.min).toFixed(1)}`).join(' ')}" class="rt-min"/>`;
  }
  if (pts.length === 1) {
    const p = pts[0];
    g += `<line x1="${X(p.d).toFixed(1)}" x2="${X(p.d).toFixed(1)}" y1="${Y(p.max).toFixed(1)}" y2="${Y(p.min).toFixed(1)}" class="rt-min"/>`
      + `<circle cx="${X(p.d).toFixed(1)}" cy="${Y(p.med).toFixed(1)}" r="3" class="rt-med-dot"/>`;
  }
  for (const x of dots) {
    g += `<circle cx="${X(x.date).toFixed(1)}" cy="${Y(x.price).toFixed(1)}" r="3.1" class="rt-trade"><title>${esc(`${x.date} ${won(x.price)} ${x.floor || ''}층 ${n(x.area, 1)}㎡`)}</title></circle>`;
  }
  const leg = `${pts.length ? `<span><i class="rt-l med"></i>호가 중위</span><span><i class="rt-l band"></i>최저~최고</span>` : ''}`
    + `${dots.length ? `<span><i class="rt-l dot"></i>실거래</span>` : ''}`;
  return `<svg class="rt-ch" viewBox="0 0 ${width} ${height}" role="img" aria-label="호가와 실거래 추이">${g}</svg>`
    + `<div class="rt-leg">${leg}<span class="rt-legn">${TRADE[trade]} · ${BAND_LABEL[band] || band}</span></div>`;
}

/** 매물 하나의 호가 변화 — 작은 스파크라인 */
export function spark(obs, w = 74, h = 20) {
  if (!obs || obs.length < 2) return '';
  const vs = obs.map((o) => o[1]);
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const p = obs.map((o, i) => `${((i / (obs.length - 1)) * w).toFixed(1)},${(hi === lo ? h / 2 : h - 2 - ((o[1] - lo) / (hi - lo)) * (h - 4)).toFixed(1)}`).join(' ');
  const cls = vs[vs.length - 1] > vs[0] ? 'up' : vs[vs.length - 1] < vs[0] ? 'down' : '';
  return `<svg class="rt-sp ${cls}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${p}"/></svg>`;
}

// ---------------------------------------------------------------- 매물 표
/** 매물 목록 — 상태·동/층·면적·호가·변화·기간·추이. 클릭하면 그 매물의 값 변화가 펼쳐진다. */
export function listingsTable(detail, { trade = 'A1', band = 'all', trades = [] } = {}) {
  const rows = (detail.ls || []).filter((l) => l.t === trade
    && (band === 'all' || bandOfArea(l.a) === band));
  if (!rows.length) return `<p class="rt-empty">이 조건의 매물 기록이 아직 없습니다.</p>`;
  const active = rows.filter((l) => l.st === 'active');
  const sold = rows.filter((l) => l.st === 'gone');
  const sorted = [...active, ...sold];
  return `<div class="rt-tblwrap"><table class="tbl rt-tbl">
    <thead><tr><th>상태</th><th>동 · 층</th><th class="r">전용</th><th class="r">호가</th><th class="r hide-s">첫 기록 → 지금</th><th class="hide-s">기간</th><th class="r hide-m">추이</th></tr></thead>
    <tbody>${sorted.slice(0, 120).map((l) => {
      const ob = l.ob || [];
      const diff = ob.length > 1 ? (l.p - ob[0][1]) : null;
      const diffPct = diff && ob[0][1] ? (diff / ob[0][1]) * 100 : null;
      const st = l.st === 'gone' ? '<span class="rt-tag gone">사라짐</span>' : '<span class="rt-tag on">판매중</span>';
      const fl = l.fl == null ? '' : (l.fl === '중' ? '중간층' : `${l.fl}층`);
      return `<tr class="rt-row" data-i="${esc(l.i)}" tabindex="0">
        <td>${st}</td>
        <td><span class="nm2">${esc(l.dg || '')}</span> <span class="dimt">${esc(fl)}</span></td>
        <td class="r dimt">${l.a ? n(l.a, 1) + '㎡' : '—'}</td>
        <td class="r n"><b>${won(l.p)}</b></td>
        <td class="r ${diff > 0 ? 'up' : diff < 0 ? 'down' : 'dimt'} hide-s">${diff == null ? '—' : (diff > 0 ? '+' : '−') + won(Math.abs(diff)).replace('억 ', '억 ')}${diffPct ? ` <small>${diffPct > 0 ? '+' : ''}${diffPct.toFixed(1)}%</small>` : ''}</td>
        <td class="dimt hide-s">${(l.fd || '').slice(5).replace('-', '.')} ~ ${(l.st === 'gone' ? l.gd : l.ld || '').slice(5).replace('-', '.')}</td>
        <td class="r hide-m">${spark(ob)}</td></tr>
        <tr class="rt-x" id="rtx-${esc(l.i)}" hidden><td colspan="7"></td></tr>`;
    }).join('')}</tbody></table></div>
    <div class="rt-note2">${tip(`직방에 올라온 매물을 하루 한 번 모아 값이 바뀐 날만 남깁니다. 매물 번호가 같으면 같은 매물로 봅니다. 사라진 매물은 중개가 끝났거나 값이 내려 다시 올린 경우입니다(국토부 신고는 30일쯤 늦게 들어옵니다).`, 'tip-d', '매물 기록 기준')}</div>`;
}

/** 매물 행을 누르면 그 매물의 호가 변화만 크게 보여 준다. */
export function wireListings(root, detail) {
  root.querySelectorAll('tr.rt-row').forEach((tr) => {
    const open = () => {
      const box = root.querySelector('#rtx-' + CSS.escape(tr.dataset.i));
      if (!box) return;
      box.hidden = !box.hidden;
      if (box.hidden || box.dataset.done) return;
      box.dataset.done = '1';
      const l = (detail.ls || []).find((x) => String(x.i) === tr.dataset.i);
      if (!l) return;
      box.firstElementChild.innerHTML = listingDetailHtml(l);
    };
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
}

function listingDetailHtml(l) {
  const ob = l.ob || [];
  const w = 700, h = 150, P = 34;
  let svg = '';
  if (ob.length > 1) {
    const xs = ob.map((o) => t(o[0])), vs = ob.map((o) => o[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs) || x0 + DAY;
    const lo = Math.min(...vs), hi = Math.max(...vs);
    const X = (d) => P + ((t(d) - x0) / (x1 - x0 || 1)) * (w - P - 10);
    const Y = (v) => (hi === lo ? h / 2 : h - 26 - ((v - lo) / (hi - lo)) * (h - 46));
    svg = `<svg class="rt-ch sm" viewBox="0 0 ${w} ${h}">${ob.map((o) => `<circle cx="${X(o[0]).toFixed(1)}" cy="${Y(o[1]).toFixed(1)}" r="2.6" class="rt-trade"><title>${o[0]} ${won(o[1])}</title></circle>`).join('')}
      <polyline points="${ob.map((o) => `${X(o[0]).toFixed(1)},${Y(o[1]).toFixed(1)}`).join(' ')}" class="rt-med"/></svg>`;
  }
  const rows = ob.map((o, i) => {
    const prev = i ? ob[i - 1][1] : null;
    const d = prev == null ? null : o[1] - prev;
    return `<li><span>${dDot(o[0])}</span><b>${won(o[1])}</b><i class="${d > 0 ? 'up' : d < 0 ? 'down' : 'dimt'}">${d == null ? '첫 기록' : (d > 0 ? '+' : '−') + won(Math.abs(d))}</i></li>`;
  }).reverse().join('');
  return `<div class="rt-xbox">
    <div class="rt-xh"><b>${esc(l.dg || '')} ${l.fl == null ? '' : (l.fl === '중' ? '중간층' : l.fl + '층')}</b>
      <span class="dimt">${n(l.a, 1)}㎡ · ${esc(l.rt || '')} · ${l.st === 'gone' ? '사라짐' : '판매중'}</span></div>
    ${l.ds ? `<p class="rt-desc">${esc(l.ds)}</p>` : ''}
    ${svg}
    <ul class="rt-ob">${rows || '<li class="dimt">값 변화 기록이 아직 없습니다.</li>'}</ul>
  </div>`;
}

// ---------------------------------------------------------------- 단지 요약 카드(마이페이지)
/** 관심 단지 한 곳의 추적 카드 — 실거래·호가·매물 변동을 한 장에. */
export function trackCard({ code, apt, umd, z, book, trades, detail, ask, thumb = '' }) {
  const band = '84';
  const days = (detail && detail.days) || [];
  const last = days.length ? days[days.length - 1] : null;
  const first = days.length ? days[0] : null;
  // 호가: 매일 쌓인 원장이 있으면 그것, 아직 없으면 오늘 색인의 스냅샷(첫 수집 전에도 값은 보인다).
  const snap = ask ? (ask.t && (ask.t[band] || ask.t.all)) || null : null;
  const a = last && last.A1 ? (last.A1[band] || last.A1.all) : snap;
  const j = last && last.B1 ? (last.B1.all || null) : (ask && ask.j ? ask.j[band] || ask.j.all : null);
  const askMed = a ? a.med : null;
  const tMed = trades && trades.median ? trades.median : null;
  const gap = askMed && tMed ? (askMed / tMed - 1) * 100 : null;
  const act = detail ? (detail.ls || []).filter((l) => l.t === 'A1' && l.st === 'active') : [];
  const chg = days.length > 1 && first && first.A1 ? (() => {
    const f = first.A1[band] || first.A1.all, l = last.A1[band] || last.A1.all;
    return f && l && f.med ? (l.med / f.med - 1) * 100 : null;
  })() : null;
  const chars = [];
  for (let i = Math.max(0, days.length - 30); i < days.length; i++) {
    const st = days[i].A1 && (days[i].A1[band] || days[i].A1.all);
    if (st) chars.push([days[i].d, st.med]);
  }
  const href = `#/hood/a/${code}/${encodeURIComponent(apt)}?u=${encodeURIComponent(umd || '')}${z ? '&z=' + z : ''}`;
  return `<a class="rt-track${thumb ? ' has-thumb' : ''}" href="${href}">
    ${thumb}<div class="rt-tc">
    <div class="rt-th">
      <div class="rt-tn">${esc(apt)}<span>${esc(umd || '')}</span>${book ? '<i class="rt-book">내 집</i>' : ''}</div>
      <div class="rt-td">${detail ? `매물 ${act.length}건 · ${dDot(detail.updated)} 기록` : (snap ? `매물 ${a.n}건 · 오늘부터 기록` : '기록 준비 중')}</div>
    </div>
    <div class="rt-tg">
      <div><span>실거래 ${band}㎡</span><b>${tMed ? won(Math.round(tMed)) : '—'}</b><i>${trades && trades.count ? trades.count + '건' : ''}</i></div>
      <div><span>호가 중위</span><b>${askMed ? won(askMed) : '—'}</b><i class="${chg > 0 ? 'up' : chg < 0 ? 'down' : ''}">${chg == null ? (a ? a.n + '건' : '') : pct(chg, 1)}</i></div>
      <div><span>최저 호가</span><b>${a ? won(a.min) : '—'}</b><i>${j ? `전세 ${won(j.med)}` : ''}</i></div>
      ${book ? `<div><span>내 매입가</span><b>${won(Math.round(book / 1e4))}</b><i class="${askMed && book && askMed * 1e4 > book ? 'up' : 'down'}">${askMed && book ? pct((askMed * 1e4 / book - 1) * 100, 1) : ''}</i></div>` : ''}
    </div>
    <div class="rt-tb">
      ${chars.length > 1 ? `<svg class="rt-tsp" viewBox="0 0 120 26" preserveAspectRatio="none">${sparkline(chars, 120, 26)}</svg>` : '<span class="dimt">추이는 내일부터</span>'}
      <span class="rt-gap">${gap == null ? '' : `호가가 실거래보다 ${gap > 0 ? '+' : ''}${gap.toFixed(1)}%`}</span>
      <span class="rt-more">${icon.arrow}</span>
    </div></div>
  </a>`;
}

function sparkline(pts, w, h) {
  const vs = pts.map((p) => p[1]);
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const d = pts.map((p, i) => `${((i / (pts.length - 1)) * w).toFixed(1)},${(hi === lo ? h / 2 : h - 3 - ((p[1] - lo) / (hi - lo)) * (h - 6)).toFixed(1)}`).join(' ');
  return `<polyline points="${d}" class="rt-tsp-l"/>`;
}

/** 최근 변동 — 새 매물·사라진 매물·값이 바뀐 매물을 날짜순으로. */
export function changes(detail, limit = 8) {
  if (!detail) return [];
  const out = [];
  for (const l of detail.ls || []) {
    const ob = l.ob || [];
    if (ob.length > 1) {
      const [d, p] = ob[ob.length - 1];
      const prev = ob[ob.length - 2][1];
      out.push({ d, kind: p > prev ? 'up' : 'down', text: `${l.dg || ''} ${l.a ? n(l.a, 0) + '㎡' : ''} 호가 ${won(prev)} → ${won(p)}`, delta: p - prev });
    }
    if (l.st === 'gone' && l.gd) out.push({ d: l.gd, kind: 'gone', text: `${l.dg || ''} ${l.a ? n(l.a, 0) + '㎡' : ''} 매물 사라짐 (마지막 ${won(l.p)})` });
    if (l.st === 'active' && l.fd && l.fd === detail.updated) out.push({ d: l.fd, kind: 'new', text: `${l.dg || ''} ${l.a ? n(l.a, 0) + '㎡' : ''} 새 매물 ${won(l.p)}` });
  }
  out.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
  return out.slice(0, limit);
}
