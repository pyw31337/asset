// 종합 대시보드(#/home) — "내 통합 자산 & 생애 주기 이력".
// 2026-12-17 리뉴얼 시안(v4) 반영. 규칙:
//  - 개인 값(자산·주소·금액)은 이 파일·저장소 어디에도 적지 않는다. 로그인 후 /me/assets(비공개 D1)에서만 읽는다.
//  - 시안의 예시 숫자는 쓰지 않는다. 모든 수치는 data/ 의 실측 또는 내 원장에서 계산한다(RULE #75).
//  - 값이 없으면 지어내지 않고 빈 상태를 그린다.
import { snapshot, reSummary, reApt, imageIndex } from '../data.js';
import { aptThumb, setImgIndex, errBox } from '../ui.js';
import { n, pct, pctS, esc, icon, wonShort, eokKr, dKr, tip, cls } from '../fmt.js';
import { spark } from '../lists.js';
import { watch, prefs } from '../store.js';
import * as P from '../portfolio.js';
import { mountMarkedMap } from './hood.js?v=20261218a';
import { lawIndex, lawAlerts, krDate } from '../lawsdata.js?v=20261218a';

const auth = () => window.LetsAuth;
const won = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? '—' : eokKr(Math.round(Number(v) / 1e4)));

/* 오른쪽 '실시간 주요 지표' — 스냅샷 항목 그대로(없으면 그 칸을 그리지 않는다). */
const INDICATORS = [
  ['^KS11', '코스피', 2], ['^KQ11', '코스닥', 2], ['^GSPC', 'S&P 500', 2], ['KRW=X', '원/달러', 2],
];

function marketCard(snap, summ) {
  const idx = (snap && snap._idx) || new Map();
  const cell = ([y, label, dec]) => {
    const i = idx.get(y);
    if (!i) return '';
    const sp = (i.spark || []).slice(-30);
    return `<a class="v4-ind" href="#/s/${encodeURIComponent(y)}">
      <span class="k">${esc(label)}</span>
      <span class="v">${n(i.last, dec)}</span>
      <span class="d ${cls(i.chg1d)}">${pctS(i.chg1d)}</span>
      ${sp.length > 4 ? spark(sp, { w: 64, h: 18, fill: false, dot: false, cls: 'v4-ind-spk' }) : ''}
    </a>`;
  };
  const gold = idx.get('GOLD_KRW_DON');
  /* 서울 평당가 3개월 전년비 — 거래 수로 가중. '지수'가 아니라 실거래 중위 평당가의 전년 대비다. */
  const seoul = ((summ && summ.regions) || []).filter((r) => /서울/.test(r.group_label || '') && Number.isFinite(r.ppy3_yoy) && r.n3);
  const wsum = seoul.reduce((s, r) => s + r.n3, 0);
  const seoulYoy = wsum ? seoul.reduce((s, r) => s + r.ppy3_yoy * r.n3, 0) / wsum : null;
  const body = INDICATORS.map(cell).join('');
  return `<aside class="v4-card v4-market" aria-label="주요 금융·시장 지표">
    <div class="v4-ch"><h2>주요 금융·시장 지표</h2><a class="v4-more" href="#/today">시장 전체 ${icon.arrow}</a></div>
    <div class="v4-indgrid">${body}</div>
    ${gold ? `<a class="v4-ind wide" href="#/s/${encodeURIComponent(gold.y)}"><span class="k">금 1돈 <small>(선물 기준 원화 환산)</small></span><span class="v">${n(gold.last)}원</span><span class="d ${cls(gold.chg1d)}">${pctS(gold.chg1d)}</span>${(gold.spark || []).length > 4 ? spark(gold.spark.slice(-40), { w: 120, h: 28, fill: true, dot: true }) : ''}</a>` : ''}
    ${seoulYoy !== null ? `<div class="v4-ind wide"><span class="k">서울 아파트 평당가 <small>3개월 중위 · 전년 대비</small></span><span class="v ${cls(seoulYoy)}">${pctS(seoulYoy, 1)}</span><span class="d dim">25개 구 거래 가중</span></div>` : ''}
    <a class="v4-btn ghost" href="compare.html">자산 비교 · CSV 내려받기 ${icon.arrow}</a>
  </aside>`;
}

/* ---------------------------------------------------------------- 내 자산 */
function gateCard() {
  return `<section class="v4-card v4-hero v4-gate">
    <div class="v4-ch"><h2>내 통합 자산</h2></div>
    <p class="v4-lead">로그인하면 <b>총자산·순자산·자산 구성·주거 이력</b>이 이 자리에 열립니다.</p>
    <p class="v4-fine">값은 렛츠 계정에만(비공개) 저장되고, 이 공개 페이지에는 어떤 개인 값도 실리지 않습니다.</p>
    <div class="v4-cta">
      <button type="button" class="v4-btn primary" data-lauth="login">로그인 · 회원가입</button>
      <a class="v4-btn ghost" href="#/me?tab=watch">좋아요 종목·단지 보기</a>
    </div>
    <div class="v4-skel" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
  </section>`;
}

/* 주거 이력 타임라인 — 부동산 자산(meta.role: past|current|candidate) + 좋아요한 단지(이사 후보지). */
function lifecycle(assets) {
  const homes = (assets || []).filter((a) => a.category === 'realestate').map((a) => {
    const m = a.meta || {};
    const role = ['past', 'current', 'candidate'].includes(m.role) ? m.role : 'current';
    return { kind: 'asset', role, name: a.name, apt: m.apt_name || '', code: m.apt_code || '', umd: m.umd || '', book: Number(a.manual_value_krw) || 0, from: m.moved_in || m.acquired || '', to: m.moved_out || '' };
  });
  const have = new Set(homes.map((h) => `${h.code}|${h.apt}`));
  const likes = (watch.apts || []).filter((w) => !have.has(`${w.code}|${w.apt}`)).slice(0, 3)
    .map((w) => ({ kind: 'like', role: 'candidate', name: w.apt, apt: w.apt, code: w.code, umd: w.umd || '', book: 0, from: '', to: '' }));
  const order = { past: 0, current: 1, candidate: 2 };
  return [...homes, ...likes].sort((a, b) => order[a.role] - order[b.role] || String(a.from).localeCompare(String(b.from)));
}

const ROLE = { past: '이전 거주', current: '현재 우리집', candidate: '이사 후보지' };

function lifeCard(h, trades) {
  const t = trades.get(`${h.code}|${h.apt}`);
  const last = t && t.latest;
  const period = h.from ? `${h.from.slice(0, 4)}${h.role === 'current' ? '~현재' : h.to ? `~${h.to.slice(0, 4)}` : '~'}` : '';
  return `<a class="v4-life ${h.role}" href="${h.code && h.apt ? `#/hood/a/${esc(h.code)}/${encodeURIComponent(h.apt)}?u=${encodeURIComponent(h.umd)}` : '#/me'}">
    ${h.role === 'current' ? '<span class="v4-badge">우리집</span>' : ''}
    <div class="v4-life-img">${h.code && h.apt ? aptThumb(h.code, h.apt, 'lead', null) : ''}</div>
    <small>${esc(ROLE[h.role])}${period ? ` · ${esc(period)}` : ''}</small>
    <b>${esc(h.apt || h.name)}</b>
    <span class="v4-life-v">${last ? `최근 실거래 ${wonShort(last.price * 1e4)} <i>${esc(last.area)}㎡</i>` : h.book ? `장부 ${won(h.book)}` : '실거래 자료 없음'}</span>
  </a>`;
}

function monthlyMedian(rows) {
  const by = new Map();
  for (const r of rows) {
    const ym = r.date.slice(0, 7);
    if (!by.has(ym)) by.set(ym, []);
    by.get(ym).push(r.price);
  }
  return [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([ym, v]) => {
    v.sort((a, b) => a - b);
    const m = Math.floor(v.length / 2);
    return { ym, v: v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2, n: v.length };
  });
}

function areaChart(series, { w = 760, h = 150 } = {}) {
  if (series.length < 3) return '';
  const vals = series.map((s) => s.v);
  const lo = Math.min(...vals), hi = Math.max(...vals), sp = hi - lo || 1;
  const px = (i) => (i / (series.length - 1)) * (w - 8) + 4;
  const py = (v) => h - 18 - ((v - lo) / sp) * (h - 36);
  const d = series.map((s, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(s.v).toFixed(1)}`).join('');
  const y0 = series[0].ym.slice(0, 4), y1 = series[series.length - 1].ym.slice(0, 4);
  return `<svg class="v4-area" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="내 집 실거래 중위가 추이">
    <defs><linearGradient id="v4g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--v4-blue)" stop-opacity=".22"/><stop offset="1" stop-color="var(--v4-blue)" stop-opacity="0"/></linearGradient></defs>
    <path d="${d}L${px(series.length - 1)},${h - 18}L${px(0)},${h - 18}Z" fill="url(#v4g)"/>
    <path d="${d}" fill="none" stroke="var(--v4-blue)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <text x="4" y="${h - 3}" class="v4-axis">${y0}</text><text x="${w - 4}" y="${h - 3}" class="v4-axis" text-anchor="end">${y1}</text>
    <text x="4" y="12" class="v4-axis">${wonShort(hi * 1e4)}</text>
  </svg>`;
}

async function loadTrades(list) {
  const out = new Map();
  const codes = [...new Set(list.filter((h) => h.code && h.apt).map((h) => h.code))];
  const data = {};
  await Promise.all(codes.map(async (c) => { data[c] = await reApt(c).catch(() => null); }));
  for (const h of list) {
    if (!h.code || !h.apt || !data[h.code]) continue;
    out.set(`${h.code}|${h.apt}`, P.aptTrades(data[h.code][h.apt] || [], 80, 95));
  }
  return out;
}

async function heroCard() {
  const A = auth();
  if (!A || !A.token) return { html: gateCard(), assets: null };
  let res;
  try { res = await A.api('/me/assets'); } catch (e) {
    if (e && (e.status === 401 || e.code === 'bad_token' || e.code === 'expired' || e.code === 'no_token')) return { html: gateCard(), assets: null };
    return { html: `<section class="v4-card v4-hero">${errBox(e)}</section>`, assets: null };
  }
  const assets = (res && res.items) || [];
  const snap = await snapshot().catch(() => null);
  const fx = snap && snap._idx ? (snap._idx.get('KRW=X') || {}).last || null : null;
  const rows = P.holdingRows(assets, snap, null, fx);
  const s = P.summarize(assets, rows);
  const parts = P.allocation(s);
  const life = lifecycle(assets);
  const trades = await loadTrades(life);
  const cur = life.find((h) => h.role === 'current' && h.code && h.apt);
  const t = cur && trades.get(`${cur.code}|${cur.apt}`);
  const series = t ? monthlyMedian(t.band) : [];
  const tones = ['k0', 'k1', 'k2', 'k3'];
  const bar = parts.map((p, i) => `<span class="v4-seg ${tones[i % 4]}" style="width:${Math.max(p.share, 0.8).toFixed(2)}%" title="${esc(p.label)} ${n(p.share, 1)}%"></span>`).join('');
  const legend = parts.map((p, i) => `<span><i class="v4-dot ${tones[i % 4]}"></i>${esc(p.label)} ${n(p.share, 0)}%</span>`).join('') + (s.pension ? `<span><i class="v4-dot k4"></i>퇴직연금 ${won(s.pension)} <small>(별도)</small></span>` : '');
  const html = `<section class="v4-card v4-hero">
    <div class="v4-ch"><h2>내 통합 자산</h2><a class="v4-more" href="#/me">내 자산관리 ${icon.arrow}</a></div>
    <div class="v4-big"><span class="v4-bigv">${won(s.net)}</span><span class="v4-bigl">순자산 <small>(퇴직연금 제외)</small></span></div>
    <p class="v4-sub">총자산 <b>${won(s.totalAssets)}</b> − 부채 <b>${won(s.debt)}</b>${s.pension ? ` · 퇴직연금 포함 <b>${won(s.netWithPension)}</b>` : ''}</p>
    ${parts.length ? `<div class="v4-alloc" role="img" aria-label="자산 구성">${bar}</div><div class="v4-legend">${legend}</div>` : '<p class="v4-fine">아직 적어 둔 자산이 없습니다. 내 자산관리에서 추가해 주세요.</p>'}
    <h3 class="v4-h3">나의 부동산 생애 주기 이력 <small>이전 거주 → 현재 → 이사 후보지</small></h3>
    ${life.length ? `<div class="v4-lifeline">${life.map((h) => lifeCard(h, trades)).join('')}</div>` : '<p class="v4-fine">부동산 자산을 등록하면 거주 이력이 여기에 이어집니다. 단지에 ♥를 누르면 이사 후보지로 들어옵니다.</p>'}
    ${series.length > 2 ? `<h3 class="v4-h3">${esc(cur.apt)} 실거래 중위가 추이 <small>전용 80~95㎡ · 월별</small></h3>${areaChart(series)}` : ''}
  </section>`;
  return { html, assets, life, trades };
}

/* ---------------------------------------------------------------- 내 동네 시세 */
function hoodSection(summ, life, trades) {
  const regions = (summ && summ.regions) || [];
  const hood = prefs.hood && prefs.hood.set ? regions.find((r) => String(r.code) === String(prefs.hood.code)) : null;
  const cards = (life || []).filter((h) => h.code && h.apt).slice(0, 3).map((h) => {
    const t = trades.get(`${h.code}|${h.apt}`);
    const last = t && t.latest;
    return `<a class="v4-card v4-apt" href="#/hood/a/${esc(h.code)}/${encodeURIComponent(h.apt)}?u=${encodeURIComponent(h.umd)}">
      <div class="v4-apt-img">${aptThumb(h.code, h.apt, 'lead', null)}</div>
      <div><small class="v4-role ${h.role}">${esc(ROLE[h.role])}</small><b>${esc(h.apt)}</b>
      <span class="v4-apt-p">${last ? `최근 ${wonShort(last.price * 1e4)} <i>${esc(last.area)}㎡ · ${esc(last.date)}</i>` : '실거래 자료 없음'}</span>
      ${t && t.median ? `<span class="v4-apt-s">80~95㎡ 중위 ${wonShort(t.median * 1e4)} · ${n(t.count)}건</span>` : ''}</div></a>`;
  }).join('');
  const side = hood
    ? `<div class="v4-card v4-hoodsum"><small>내 동네</small><b>${esc(hood.name)}</b>
        <dl><div><dt>84㎡ 중위(3개월)</dt><dd>${hood.p84_3 ? wonShort(hood.p84_3 * 1e4) : '—'}</dd></div>
        <div><dt>평당 전년비</dt><dd class="${cls(hood.ppy3_yoy)}">${pctS(hood.ppy3_yoy, 1)}</dd></div>
        <div><dt>3개월 거래</dt><dd>${n(hood.n3 || 0)}건</dd></div></dl>
        <a class="v4-btn primary" href="#/hood/r/${esc(hood.code)}">${esc(hood.name)} 시세 지도 열기 ${icon.arrow}</a></div>`
    : `<div class="v4-card v4-hoodsum"><small>내 동네</small><b>동네를 고르면 시세가 열립니다</b>
        <p class="v4-fine">상단 [내 동네]에서 시·군·구를 고르세요. 시세·인구·개발호재 지도와 단지 실거래가 이어집니다.</p>
        <a class="v4-btn primary" href="#/hood">부동산 시세 지도 ${icon.arrow}</a></div>`;
  return `<section class="v4-sec"><div class="v4-sh"><h2>부동산 자산 관리 <small>실거래 · 호가 · 지도</small></h2>
      <div class="v4-chips"><a href="#/hood?v=complex">단지</a><a href="#/hood?v=rent">전월세</a><a href="#/hood?v=dev">개발·인구</a></div></div>
    <div class="v4-split">${side}<div class="v4-apts">${cards || '<div class="v4-card v4-empty">단지에 ♥를 누르거나 부동산 자산을 등록하면 이곳에 우리집·후보지 시세가 나란히 놓입니다.</div>'}</div></div>
  </section>`;
}

/* ---------------------------------------------------------------- 시세 지도(내 집·후보지 핀) */
const TAG = { past: ['past', '이전'], current: ['home', '우리집'], candidate: ['candidate', '후보'] };
function mapSection(summ, life) {
  const regs = (summ && summ.regions) || [];
  const nameOf = (c) => (regs.find((r) => String(r.code) === String(c)) || {}).name || c;
  const marks = (life || []).filter((h) => h.code && h.apt).map((h) => ({ code: String(h.code), apt: h.apt, umd: h.umd, tag: TAG[h.role][0], tagLabel: TAG[h.role][1] }));
  const codes = [...new Set(marks.map((m) => m.code))];
  const first = marks.find((m) => m.tag === 'home') || marks[0];
  const code = first ? first.code : (prefs.hood && prefs.hood.set ? String(prefs.hood.code) : '11530');
  const chips = codes.length > 1 ? `<div class="v4-chips" id="v4-mapregs">${codes.map((c) => `<button type="button" data-code="${esc(c)}" class="${c === code ? 'on' : ''}">${esc(nameOf(c))}</button>`).join('')}</div>` : '';
  return { html: `<section class="v4-sec"><div class="v4-sh"><h2>시세 지도 <small>${marks.length ? '우리집 · 이사 후보지 위치' : '내 동네 단지 실거래'}</small></h2>${chips}</div>
    <div class="v4-mapbox" id="v4-homemap"></div>
    <div class="v4-maplg"><span><i style="background:var(--v4-red)"></i>우리집</span><span><i style="background:var(--v4-blue)"></i>이사 후보지</span><span><i style="background:#94A3B8"></i>이전 거주</span><span>동 색 = 84㎡ 6개월 중위 시세 · 확대하면 단지별 가격</span></div>
  </section>`, marks, code };
}
function paintHomeMap(root, ms, code) {
  const box = root.querySelector('#v4-homemap');
  if (!box) return;
  mountMarkedMap(box, { code, marks: ms.marks.filter((m) => m.code === code) })
    .catch((e) => { console.warn('[home-map]', e); box.innerHTML = '<div class="v4-card v4-empty">지도를 열지 못했습니다. <a href="#/hood">부동산 화면에서 열기</a></div>'; });
  root.querySelectorAll('#v4-mapregs button').forEach((b) => b.classList.toggle('on', b.dataset.code === code));
}

/* ---------------------------------------------------------------- 렛츠로 연동 법안 */
async function lawSection() {
  let idx, al;
  try { [idx, al] = await Promise.all([lawIndex(), lawAlerts().catch(() => null)]); } catch (e) { return ''; }
  const items = ((al && al.items) || []).filter((i) => i && i.name).slice(0, 3);
  const live = idx.rows.filter((r) => r.status === '공포·시행').length;
  const hold = idx.rows.filter((r) => r.status === '계류').length;
  const stageTone = { '시행': 'live', '시행 예정': 'live', '가결': 'pass', '공포': 'pass', '발의': 'hold' };
  const card = (i) => `<a class="v4-law" href="#/hood/laws?no=${encodeURIComponent(i.no)}">
      <span class="v4-stage ${stageTone[i.stage] || 'hold'}">${esc(i.stage || '')}</span>
      <b>${esc(i.full || i.name)}</b>
      <dl><div><dt>${i.stage === '발의' ? '발의' : '일자'}</dt><dd>${esc(krDate(i.when))}</dd></div><div><dt>분야</dt><dd>${esc(i.cat || '')}</dd></div><div><dt>소관</dt><dd>${esc(i.ministry || '')}</dd></div></dl>
      ${i.why ? `<p>${esc(String(i.why).slice(0, 96))}${String(i.why).length > 96 ? '…' : ''}</p>` : ''}
    </a>`;
  return `<section class="v4-sec v4-lawsec"><div class="v4-sh"><h2><span class="v4-new">NEW</span> 렛츠로(Let's Law) 연동 부동산 법안 &amp; 특별법 탐색기</h2>
      <span class="v4-badge2">렛츠로 수집 법안 ${n(idx.count)}건 연동</span></div>
    <div class="v4-lawgrid">
      ${items.map(card).join('') || '<div class="v4-card v4-empty">최근 시행·가결·발의된 부동산 법안이 아직 없습니다.</div>'}
      <aside class="v4-card v4-lawside"><b>법안 원장</b>
        <p>공포·시행 <b>${n(live)}</b>건 · 계류 <b>${n(hold)}</b>건</p>
        <a class="v4-btn primary" href="#/hood/laws">법안 탐색기 열기 ${icon.arrow}</a>
        <a class="v4-btn ghost" href="#/hood/laws?cat=${encodeURIComponent('임대차·전세사기')}">임대차 법안</a>
        <a class="v4-btn ghost" href="#/hood/laws?cat=${encodeURIComponent('재건축·정비')}">재건축·정비 법안</a></aside>
    </div></section>`;
}

/* ---------------------------------------------------------------- 금융 자산(내 원장) */
function financeSection(assets) {
  if (!assets) return '';
  const pen = assets.filter((a) => a.category === 'pension');
  const stocks = assets.filter((a) => a.category === 'stock' || a.category === 'etf');
  const cash = assets.filter((a) => a.category === 'cash');
  if (!pen.length && !stocks.length && !cash.length) return '';
  const tile = (a) => {
    const m = a.meta || {};
    const v = Number(a.manual_value_krw);
    return `<a class="v4-card v4-fin" href="#/me"><small>${esc(P.CAT[a.category] || '')}${m.institution ? ` · ${esc(m.institution)}` : ''}</small><b>${esc(a.name)}</b>
      <span class="v4-fin-v">${Number.isFinite(v) && v ? won(v) : a.quantity ? `${n(a.quantity)}주` : '—'}</span>${m.as_of ? `<span class="v4-fine">기준 ${esc(m.as_of)}</span>` : ''}</a>`;
  };
  const rows = [...pen, ...cash, ...stocks].slice(0, 8);
  return `<section class="v4-sec"><div class="v4-sh"><h2>연금 · 금융 자산 <small>ISA · IRP · 퇴직연금 · 주식·ETF</small></h2><a class="v4-more" href="#/me">전체 보기 ${icon.arrow}</a></div>
    <div class="v4-fingrid">${rows.map(tile).join('')}</div></section>`;
}

export async function render(root) {
  const [snap, summ, hero] = await Promise.all([
    snapshot().catch(() => null), reSummary().catch(() => null), heroCard(),
  ]);
  try { setImgIndex(await imageIndex()); } catch (e) { /* 이미지 색인이 없으면 도식 */ }
  const life = hero.life || lifecycle([]);
  const trades = hero.trades || (await loadTrades(life));
  const asof = snap && snap.updated_at ? `${snap.updated_at.slice(0, 10).replace(/-/g, '.')} ${snap.updated_at.slice(11, 16)}` : '';
  const ms = mapSection(summ, life);
  root.innerHTML = `
  <div class="v4-top"><h1>내 통합 자산 &amp; 생애 주기 이력</h1>
    <span class="v4-asof">${asof ? `시세 기준 ${esc(asof)}` : ''} ${tip('시세는 Yahoo Finance 일봉·네이버 증권, 부동산은 국토교통부 실거래가, 법안은 국회 의안정보·법령정보센터에서 모은 자료입니다. 내 자산 값은 렛츠 계정에만 저장됩니다.', 'tip-r', '기준일과 출처')}</span></div>
  <div class="v4-grid">${hero.html}${marketCard(snap, summ)}</div>
  ${hoodSection(summ, life, trades)}
  ${ms.html}
  <div id="v4-law"></div>
  ${financeSection(hero.assets)}`;
  paintHomeMap(root, ms, ms.code);
  const regsEl = root.querySelector('#v4-mapregs');
  if (regsEl) regsEl.addEventListener('click', (e) => { const b = e.target.closest('button[data-code]'); if (b) paintHomeMap(root, ms, b.dataset.code); });
  lawSection().then((h) => { const el = root.querySelector('#v4-law'); if (el) el.outerHTML = h; }).catch(() => {});
}
