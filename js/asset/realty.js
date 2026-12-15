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

/** 면적대 판정 — 화면·지표·차트가 같은 기준을 쓴다(전용 ㎡).
 *  숫자를 주면 '그 평형(반올림 ㎡)' 하나만 본다 — 단지에 84㎡가 없을 때 가장 많이 거래된 평형으로 비교하기 위해서다. */
export function inBand(area, band) {
  const a = Number(area) || 0;
  if (!a) return false;
  if (typeof band === 'number') return Math.round(a) === band;
  if (band === '59') return a >= 55 && a <= 65;
  if (band === '74') return a > 65 && a <= 80;
  if (band === '84') return a >= 80 && a <= 95;
  if (band === '100') return a > 95 && a <= 115;
  if (band === 'big') return a > 115;
  return true;
}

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

/** 매물 하나의 호가 변화 — 작은 스파크라인 */export function spark(obs, w = 74, h = 20) {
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

// ================================================================ 노후도 · 재건축 참고 지표
// 부동산플래닛(노후도)·리치고(재건축) 같은 유료 지표를 우리 자료로 다시 만든다.
// 값은 모두 실측(사용승인일·건축물대장 용적률·정비구역 목록)에서 나오고, 없는 값은 비운다.
const YEAR_MS = 365.25 * 86400000;

/** 준공 정보 — K-apt 사용승인일 → 건축물대장 → 직방 입주년월 순. 없으면 null(추정하지 않는다). */
export function buildAge({ info, spec, bldg, zinfo, now = Date.now() }) {
  const raw = [info?.use_date, bldg?.use_date, zinfo?.bd].find(Boolean) || null;
  let date = null;
  if (raw) {
    const s = String(raw).replace(/[^0-9]/g, '');
    if (s.length >= 6) date = `${s.slice(0, 4)}-${s.slice(4, 6)}${s.length >= 8 ? `-${s.slice(6, 8)}` : ''}`;
  }
  const year = date ? +date.slice(0, 4) : (info?.build || null);
  const t0 = date ? Date.parse(date.length === 7 ? `${date}-01` : date) : (year ? Date.UTC(year, 0, 1) : null);
  const years = t0 ? Math.max(0, Math.floor((now - t0) / YEAR_MS)) : null;
  const far = bldg?.far ?? zinfo?.far ?? null;
  const bcr = bldg?.bcr ?? zinfo?.bcr ?? null;
  return {
    date, year, years,
    seq: years == null ? null : years + 1,        // 준공 1년차 = 사용승인한 해
    over30: years != null && years >= 30,
    over40: years != null && years >= 40,
    far, bcr,
    farSrc: bldg?.far != null ? '건축물대장' : (zinfo?.far != null ? '직방' : null),
    bcrSrc: bldg?.bcr != null ? '건축물대장' : (zinfo?.bcr != null ? '직방' : null),
    units: info?.units ?? spec?.units ?? zinfo?.hh ?? null,
    dongs: spec?.dongs ?? zinfo?.dn ?? info?.dongs ?? null,
    src: info?.use_date ? 'K-apt' : (bldg?.use_date ? '건축물대장' : (zinfo?.bd ? '직방' : null)),
  };
}

const kmDist = (a, b, c, d) => {
  if (!a || !b || !c || !d) return null;
  const p = Math.PI / 180;
  const x = Math.sin(((c - a) * p) / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin(((d - b) * p) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
};

/** 이 단지가 걸친 정비사업 — 같은 법정동 1순위, 좌표가 있으면 최근접 거리도 함께.
 *  정비구역 좌표는 동 중심 근사라 거리는 '참고'로만 쓴다(정확 필지 좌표가 공개되지 않는다). */
export function devNear(projects, { region, umd, lat = null, lon = null }) {
  const list = (projects || []).filter((p) => p.region && String(p.region) === String(region));
  const sameDong = umd ? list.filter((p) => p.dong && p.dong === umd) : [];
  const withKm = list
    .map((p) => ({ p, km: kmDist(lat, lon, p.lat, p.lon) }))
    .filter((x) => x.km != null)
    .sort((a, b) => a.km - b.km);
  const nearest = withKm.length ? { ...withKm[0].p, km: withKm[0].km } : null;
  return { sameDong, nearest, total: list.length, list };
}

/** 재건축·정비 참고 판정 — 근거가 되는 항목만 세고, 근거가 없으면 '판단 보류'로 둔다.
 *  (안전진단·정비구역 지정 여부는 공개 자료로 확정할 수 없다. 점수·확률을 만들어 내지 않는다.) */
export function rebuildCues({ age, dev, units }) {
  const cues = [];
  if (age?.years != null) {
    cues.push({
      k: '준공 연차',
      v: `${age.seq}년차`,
      ok: age.over30,
      note: age.over30 ? '30년 이상 — 재건축 논의 대상 연한' : '30년 미만',
    });
  }
  if (dev?.sameDong?.length) {
    const top = [...dev.sameDong].sort((a, b) => (b.stage_index ?? -1) - (a.stage_index ?? -1))[0];
    cues.push({ k: '같은 동 정비구역', v: `${dev.sameDong.length}곳`, ok: true, note: `${top.name} · ${top.stage || '단계 미상'}` });
  } else if (dev?.nearest?.km != null) {
    cues.push({ k: '인근 정비구역', v: `${dev.nearest.km < 1 ? Math.round(dev.nearest.km * 1000) + 'm' : dev.nearest.km.toFixed(1) + 'km'}`, ok: dev.nearest.km <= 1, note: `${dev.nearest.name} · ${dev.nearest.stage || '단계 미상'} (구역 좌표는 동 중심 근사)` });
  } else if (dev?.total != null) {
    cues.push({ k: '같은 구 정비구역', v: `${dev.total}곳`, ok: null, note: '같은 동·좌표 자료 없음' });
  }
  if (age?.far != null) {
    cues.push({ k: '용적률', v: `${n(age.far, 1)}%`, ok: null, note: `${age.farSrc} · 낮을수록 사업성 여지(용도지역 상한은 조례 확인 필요)` });
  }
  if (units) cues.push({ k: '세대수', v: `${n(units)}세대`, ok: units >= 500, note: units >= 500 ? '대단지 — 사업 추진 여건' : '소규모' });
  const known = cues.filter((c) => c.ok !== null);
  const hits = known.filter((c) => c.ok).length;
  const label = !known.length ? '판단 보류' : hits >= 2 ? '정비 논의 여건 있음' : hits === 1 ? '일부 요건 충족' : '해당 없음';
  return { cues, label, hits, known: known.length };
}

// ================================================================ 실거래 심층 지표 (아실형)
/** 단지·면적대의 실거래 통계 — 최고가, 최고가 대비 현재, 6개월·전년 변동, 평당가 24개월, 직거래·해제.
 *  rows: [{date, area, floor, price, cancel, direct}] (direct: 1/0/null — 최근 6개월만 알 수 있다) */
export function tradeStats(rows, band = '84') {
  const valid = (rows || []).filter((t) => t.price && !t.cancel && inBand(t.area, band));
  if (!valid.length) return null;
  const sorted = [...valid].sort((a, b) => (a.date < b.date ? -1 : 1));
  const lastDate = sorted[sorted.length - 1].date;
  const cut = (m) => shiftMonthsExcel(lastDate, -m);
  const high = sorted.reduce((a, b) => (b.price > a.price ? b : a), sorted[0]);
  const inWin = (from, to) => sorted.filter((t) => t.date > from && t.date <= to);
  const med6 = inWin(cut(6), lastDate).map((t) => t.price);
  const prev6 = inWin(cut(12), cut(6)).map((t) => t.price);
  const cur = med6.length >= 2 ? Math.round(medianOf(med6)) : null;
  const before = prev6.length >= 2 ? Math.round(medianOf(prev6)) : null;
  // 평당가 — 달마다 그 달까지 3개월 거래의 평당가 중위(거래가 없으면 그 달은 비운다)
  const monthly = [];
  const months = [];
  let [y, m] = lastDate.slice(0, 7).split('-').map(Number);
  for (let i = 0; i < 24; i++) {
    months.unshift(`${y}-${String(m).padStart(2, '0')}`);
    m -= 1; if (m === 0) { m = 12; y -= 1; }
  }
  for (const ym of months) {
    const end = `${ym}-31`;
    const from = shiftMonthsExcel(`${ym}-01`, -3);
    const vals = sorted.filter((t) => t.date <= end && t.date > from).map((t) => t.price / (t.area / 3.305785));
    if (vals.length >= 2) monthly.push({ d: ym, v: Math.round(medianOf(vals)), n: vals.length });
  }
  const directKnown = sorted.filter((t) => t.direct === 0 || t.direct === 1);
  const directN = directKnown.filter((t) => t.direct === 1).length;
  const cancelN = (rows || []).filter((t) => t.cancel && inBand(t.area, band)).length;
  return {
    band, n: sorted.length, lastDate,
    high: { price: high.price, date: high.date, area: high.area, floor: high.floor },
    cur, fromHigh: cur && high.price ? (cur / high.price - 1) * 100 : null,
    chg6: cur && before ? (cur / before - 1) * 100 : null,
    ppy: monthly, ppyNow: monthly.length ? monthly[monthly.length - 1].v : null,
    directN, directKnown: directKnown.length, cancelN,
    med6n: med6.length, prev6n: prev6.length,
  };
}

function medianOf(xs) {
  const a = [...xs].sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

function shiftMonthsExcel(dateStr, months) {
  const t = new Date(`${dateStr}T00:00:00Z`);
  const day = t.getUTCDate();
  t.setUTCDate(1);
  t.setUTCMonth(t.getUTCMonth() + months);
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.toISOString().slice(0, 10);
}

/** 평당가 추이 — 달마다의 평당 중위가(만원). 점 위에 마지막 값만 적는다. */
export function ppyChart(series, { width = 720, height = 180 } = {}) {
  if (!series || series.length < 2) return '';
  const P = { l: 46, r: 12, t: 14, b: 22 };
  const vs = series.map((p) => p.v);
  let lo = Math.min(...vs), hi = Math.max(...vs);
  const pad = (hi - lo) * 0.18 || hi * 0.03;
  lo -= pad; hi += pad;
  const X = (i) => P.l + (i / (series.length - 1)) * (width - P.l - P.r);
  const Y = (v) => P.t + (1 - (v - lo) / (hi - lo)) * (height - P.t - P.b);
  let g = '';
  for (let i = 0; i <= 3; i++) {
    const v = lo + ((hi - lo) * i) / 3;
    g += `<line class="rt-gl" x1="${P.l}" x2="${width - P.r}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/>`
      + `<text class="rt-gt" x="${P.l - 8}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${n(Math.round(v))}</text>`;
  }
  const line = series.map((p, i) => `${X(i).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  const area = `${X(0).toFixed(1)},${height - P.b} ${line} ${X(series.length - 1).toFixed(1)},${height - P.b}`;
  const last = series[series.length - 1];
  const first = series[0];
  const chg = first.v ? (last.v / first.v - 1) * 100 : null;
  g += `<polygon class="rt-band" points="${area}"/><polyline class="rt-med" points="${line}"/>`
    + `<circle class="rt-med-dot" cx="${X(series.length - 1).toFixed(1)}" cy="${Y(last.v).toFixed(1)}" r="3"/>`
    + `<text class="rt-gt" x="${(X(series.length - 1) - 4).toFixed(1)}" y="${(Y(last.v) - 8).toFixed(1)}" text-anchor="end" style="font-weight:800;fill:var(--ink)">${n(last.v)}만</text>`;
  const ticks = [0, Math.floor((series.length - 1) / 2), series.length - 1];
  for (const i of ticks) {
    const p = series[i];
    g += `<text class="rt-gt" x="${X(i).toFixed(1)}" y="${height - 6}" text-anchor="${i === 0 ? 'start' : i === series.length - 1 ? 'end' : 'middle'}">${p.d.slice(2, 4)}.${p.d.slice(5, 7)}</text>`;
  }
  return `<svg class="rt-ch" viewBox="0 0 ${width} ${height}" role="img" aria-label="평당가 추이">${g}</svg>`
    + `<div class="rt-leg"><span><i class="rt-l med"></i>평당 중위가</span>${chg == null ? '' : `<span class="rt-legn">${series.length}개월 ${chg > 0 ? '+' : ''}${chg.toFixed(1)}%</span>`}</div>`;
}

/** 어제 대비 매물 수 — 직방 호가 원장(days)의 매매(A1) 매물 수를 쓴다. */
export function listingDelta(detail) {
  const days = (detail && detail.days) || [];
  const cnt = (d) => {
    const a = d && d.A1;
    if (!a) return null;
    const st = a.all || a['84'];
    return st && st.n != null ? st.n : null;
  };
  const last = days.length ? days[days.length - 1] : null;
  const prev = days.length > 1 ? days[days.length - 2] : null;
  const wk = days.length > 7 ? days[days.length - 8] : null;
  const today = cnt(last), yesterday = cnt(prev), week = cnt(wk);
  return {
    today, d1: today != null && yesterday != null ? today - yesterday : null,
    d7: today != null && week != null ? today - week : null,
    days: days.length, since: days.length ? days[0].d : null,
  };
}

// ================================================================ 외부 바로가기 (S-MAP · 호갱노노 · 네이버 · 직방)
/* S-MAP 내부 좌표 = EPSG:5186(Korea 2000 중부원점) + y 100000.
   근거: S-MAP 기본 화면 중심(198046, 551895)이 시청·광화문의 5186 좌표(198056, 451885)와
   y만 정확히 100000 차이. 주소 해시는 `#{x},{y},{회전},{기울임},{거리}&encode=no&3D` 형식으로
   사이트 스크립트(application.js)가 그대로 읽는다. */
function tm5186(lat, lon) {
  const a = 6378137.0;
  const f = 1 / 298.257222101;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const rad = Math.PI / 180;
  const p = lat * rad, l = (lon - 127) * rad, l0 = 38 * rad;
  const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const T = Math.tan(p) ** 2, C = ep2 * Math.cos(p) ** 2, A = Math.cos(p) * l;
  const M = (q) => a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * q
    - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * q)
    + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * q)
    - ((35 * e2 ** 3) / 3072) * Math.sin(6 * q));
  const x = 200000 + N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5) / 120);
  const y = 500000 + M(p) - M(l0) + N * Math.tan(p) * ((A * A) / 2 + ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24
    + ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6) / 720);
  return [Math.round(x), Math.round(y)];
}

/** S-MAP 3D·일조권 지도 — 이 단지 위치로 열린다(서울 단지만). */
export function smapUrl(lat, lon, range = 600) {
  if (!lat || !lon) return 'https://smap.seoul.go.kr/';
  const [x, y] = tm5186(+lat, +lon);
  return `https://smap.seoul.go.kr/#${x},${y + 100000},0,55,${range}&encode=no&3D`;
}

/** 단지 상세의 외부 바로가기 — 실제로 동작하는 주소만 붙인다.
 *  직방은 단지 번호(z)가 있을 때만: 직방에는 이름으로 찾는 공개 주소가 없다(2026-12-16 실측). */
export function extLinks({ name, umd, regionName, group, lat = null, lon = null, z = null, addr = null }) {
  const q = [regionName, umd, name].filter(Boolean).join(' ');
  const a = (href, label, sub) => `<a class="rt-ext-b" href="${esc(href)}" target="_blank" rel="noopener" title="${esc(sub)}">${esc(label)}${icon.ext}</a>`;
  const naver = `https://fin.land.naver.com/search?q=${encodeURIComponent(q)}`;
  const naverMap = `https://map.naver.com/p/search/${encodeURIComponent(q)}`;
  const street = lat_lon_ok(lat, lon) ? `https://map.naver.com/p?lat=${lat}&lng=${lon}&zoom=18` : naverMap;
  const out = [];
  out.push(a(naver, '네이버부동산 매물', `${q} · 네이버부동산에서 매물·시세 더 보기`));
  if (lat_lon_ok(lat, lon)) out.push(a(street, '네이버 거리뷰', '이 위치의 네이버 거리뷰'));
  out.push(a(naverMap, '네이버 지도', `${q} · 네이버 지도`));
  out.push(a(`https://hogangnono.com/search?q=${encodeURIComponent(name)}`, '호갱노노 후기', `${name} · 호갱노노에서 입주민 후기 보기`));
  if (z) out.push(a(`https://www.zigbang.com/home/apt/danjis/${z}`, '직방 단지·3D', `${name} · 직방 단지 정보와 VR 홈투어`));
  if (group === 'seoul') out.push(a(smapUrl(lat, lon), 'S-MAP 3D·일조', `${addr || q} · 서울시 S-MAP 3D 지도(일조권·바람길)`));
  return `<div class="rt-ext"><span class="rt-ext-k">더 보기</span>${out.join('')}</div>`;
}

const lat_lon_ok = (lat, lon) => lat != null && lon != null && Math.abs(+lat) > 0 && Math.abs(+lon) > 0;
