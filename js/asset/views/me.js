// 내 자산관리 — 통합 로그인(lets-account) 본인만 여는 화면(#/me).
// 개인 값은 서버(D1 user_assets)에서만 받는다. 이 파일에는 어떤 개인 값도 적지 않는다.
import { snapshot, universe, reApt, disclosures, recordEvents, devProjects, imageIndex, reSummary } from '../data.js';
import { sec, errBox, logo, aptThumb, setImgIndex, btnDone, btnLoading, shakeEl, skel } from '../ui.js?v=20261220a';
import { liveThumb } from '../map.js';
import { n, eok, pctS, esc, dDot, pct, tip, moneyKr, eokKr } from '../fmt.js';
import * as P from '../portfolio.js';
import * as RT from '../realty.js?v=20261215c';
import { watch, toggleApt, sameApt } from '../store.js';

const auth = () => window.LetsAuth;
// 화면 상태(입력 중인 폼·추천) — 다시 그려도 유지한다. 개인 값은 여기 오래 두지 않는다.
const S = { mode: null, editId: null, f: { sym: '', name: '', category: 'etf', currency: 'KRW', qty: '', avg: '' }, sug: [], err: '', busy: false, confirmId: null, numEdit: null };
let CTX = null;          // 이번 렌더의 계산 결과·데이터
let SCEN = {};           // 맞춤 계산 입력값(서버 settings.asset_scenario)
let hooked = false;
let UNI = null;

// 내 자산관리 합계·순자산은 원화 기준 값이다. 헤더 통화 토글이 달러면 여기서도 달러로
// 보여야 한다 — 예전에는 이 파일만의 money()/won()이 토글을 무시하고 항상 '원'이었다.
// (개별 종목의 현재가 칸은 원래 통화 그대로 두는 것이 맞아 손대지 않는다.)
const won = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? '—' : eokKr(Math.round(Number(v) / 1e4)));
const money = (v) => {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  if (Math.abs(v) >= 1e8) return eokKr(Math.round(Number(v) / 1e4));
  return moneyKr(Math.round(Number(v)));
};
const share = (v, total) => (total ? (v / total) * 100 : null);
const amt = (v) => (v === null || v === undefined ? '—' : (Math.abs(Number(v)) >= 1e6 ? won(v) : moneyKr(Math.round(Number(v)))));

/** 로그인 전 — 기능만 소개하고 개인 값은 한 글자도 그리지 않는다. */
function gate(root, note) {
  root.innerHTML = `
  <section class="hero me-hero">
    <div class="kick"><span>내 자산관리</span>${tip(`통합 로그인 · 본인만`, 'tip-r', '자료 기준일')}</div>
    <h1 class="big">로그인하면 내 자산이 열립니다.</h1>
    <p class="lede">값은 <b>렛츠 계정에만(비공개)</b> 저장되고, 이 공개 페이지에는 <b>어떤 개인 값도 실리지 않습니다</b>.</p>
    ${note ? `<p class="me-note">${esc(note)}</p>` : ''}
    <div class="me-gate">
      <button type="button" class="me-bt" data-lauth="login">로그인 · 회원가입</button>
      <a class="me-bt ghost" href="#/me?tab=watch">좋아요 종목 보기</a>
    </div>
    <div class="sig">
      <div><span class="k">순자산</span><span class="v">—</span><span class="d">자산 − 부채</span></div>
      <div><span class="k">주식·ETF</span><span class="v">—</span><span class="d">수량·평단가로 평가</span></div>
      <div><span class="k">우리집</span><span class="v">—</span><span class="d">실거래·LTV</span></div>
    </div>
  </section>
`;
}

/* ---------------------------------------------------------------- 데이터 */
async function loadUni() {
  if (!UNI) UNI = await universe();
  return UNI;
}

function searchUni(uni, q) {
  const s = String(q || '').trim().toLowerCase();
  if (!s) return [];
  const out = [];
  for (const r of uni._rows) {
    const k = String(r.k).toLowerCase();
    const nm = String(r.n).toLowerCase();
    if (k === s || k.indexOf(s) === 0 || nm.indexOf(s) >= 0) out.push(r);
    if (out.length >= 8) break;
  }
  return out;
}

export async function render(root) {
  const A = auth();
  if (!A || !A.token) { gate(root); return; }

  root.innerHTML = skel(4, { block: true }); // §32-6 뼈대 먼저 보이기
  let res, st;
  try {
    [res, st] = await Promise.all([
      A.api('/me/assets'),
      A.api('/me/settings').catch(() => null),
    ]);
  } catch (e) {
    if (e && (e.status === 401 || e.code === 'bad_token' || e.code === 'expired' || e.code === 'no_token')) {
      gate(root, '로그인이 만료되었습니다. 다시 로그인해 주세요.'); return;
    }
    root.innerHTML = errBox(e); return;
  }
  const assets = (res && res.items) || [];
  SCEN = (st && st.settings && st.settings.asset_scenario) || SCEN || {};

  const [snap, apt, discl, events, dev, sumRe] = await Promise.all([
    snapshot().catch(() => null),
    reApt('11530').catch(() => null),
    disclosures().catch(() => null),
    recordEvents().catch(() => null),
    devProjects().catch(() => null),
    reSummary().catch(() => null),
  ]);
  // 내 활동 — 이 서비스(에셋) 범위만. all을 넘기지 않으면 SDK가 scope=app&app=asset으로 가져온다.
  let act = { likes: [], views: [], memos: [] };
  try {
    const [likes, views, memos] = await Promise.all([
      A.myLikes({ limit: 12 }),
      A.myViews({ limit: 12 }),
      A.comments({ limit: 12 }),
    ]);
    act = { likes, views, memos };
  } catch (e) { /* 활동이 없어도 자산 화면은 그대로 보여 준다 */ }
  const fx = snap && snap._idx ? (snap._idx.get('KRW=X') || {}).last || null : null;
  const rows = P.holdingRows(assets, snap, UNI, fx);
  const s = P.summarize(assets, rows);
  const parts = P.allocation(s);
  const pen = P.pensionRisk(assets.filter((a) => a.category === 'pension'));
  const mix = P.fxMix(rows);
  const loan = assets.find((a) => a.category === 'debt' && (a.meta || {}).kind === 'mortgage') || null;
  const home = assets.find((a) => a.category === 'realestate' && !P.isHistoryHome(a)) || null;
  const homeValue = home ? Number(home.manual_value_krw) || 0 : 0;
  const loanBal = loan ? Number(loan.manual_value_krw) || 0 : 0;
  const aptName = home ? (home.meta || {}).apt_name || '' : '';
  const trades = P.aptTrades(apt && aptName ? apt[aptName] : [], 80, 95);
  const staleList = P.stale(assets.filter((a) => ['cash', 'debt', 'pension', 'other'].includes(a.category)), todayStr(), 20);

  CTX = { regions: (sumRe && sumRe.regions) || [], A, assets, rows, s, snap, pen, mix, loan, home, homeValue, loanBal, trades, discl, events, dev, staleList };

  // 관심 아파트(내 집 + ♥)의 매물 호가 — 직방 원장과 실거래를 붙여서 본다.
  let tracks = [];
  try { tracks = await loadTracks(home); } catch (e) { tracks = []; }
  CTX.tracks = tracks;
  try { setImgIndex(await imageIndex()); } catch (e) { /* 이미지 색인이 없으면 도식으로 둔다 */ }

  root.innerHTML = `
  ${heroSection(s, loanBal, homeValue, assets)}
  ${allocSection(parts, s)}
  ${holdingsSection(rows, s, snap)}
  ${homeSection(home, loan, trades, dev)}
  ${trackSection(tracks)}
  ${planSection(s, rows, pen, mix, trades, loan)}
  ${manageSection(assets, staleList)}
  ${residenceSection()}
  ${activitySection(act)}
  <div class="me-fine3">${tip('값은 렛츠 계정(lets-account) 비공개 표에만 저장됩니다. 시세·실거래는 렛츠에셋이 모은 자료이며 기준일을 함께 적습니다. 이 화면은 계산을 도울 뿐 투자 권유가 아니고, 세금·수수료는 반영하지 않았습니다.', 'tip-d', '저장 위치와 계산 기준')}</div>`;

  wire(root);
  mountThumbs(root);
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ---------------------------------------------------------------- 01 히어로 */
function heroSection(s, loanBal, homeValue, assets) {
  const latest = (assets || []).map((a) => (a.meta || {}).as_of || '').filter(Boolean).sort().pop() || '';
  const ltv = P.ltv(loanBal, homeValue);
  return `<section class="hero me-hero">
    <div class="kick"><span>내 자산관리</span>${tip(`렛츠 계정(lets-account)에만 저장된 내 기록 · 기준일 ${latest ? dDot(latest) : '—'}`, 'tip-r', '저장 위치와 기준일')}</div>
    <h1 class="big">순자산 ${won(s.net)}</h1>
    <p class="lede">총자산 <b>${won(s.totalAssets)}</b> − 부채 <b>${won(s.debt)}</b>.
      퇴직연금 <b>${won(s.pension)}</b>은 퇴직할 때 받는 돈이라 따로 두었습니다(포함하면 <b>${won(s.netWithPension)}</b>).</p>
    <div class="sig q4">
      <div><span class="k">총자산</span><span class="v" data-roll="${won(s.totalAssets)}">0</span><span class="d">부동산 · 주식·ETF · 현금 · 기타</span></div>
      <div><span class="k">총부채</span><span class="v" data-roll="${won(s.debt)}">0</span><span class="d">주담대 ${won(loanBal)}${ltv !== null ? ` · LTV ${n(ltv, 1)}%` : ''}</span></div>
      <div><span class="k">순자산</span><span class="v" data-roll="${won(s.net)}">0</span><span class="d">퇴직연금 제외</span></div>
      <div><span class="k">퇴직연금 포함</span><span class="v" data-roll="${won(s.netWithPension)}">0</span><span class="d">DC 적립금 ${won(s.pension)}</span></div>
    </div>
  </section>`;
}

/* ---------------------------------------------------------------- 02 자산 구성 */
function allocSection(parts, s) {
  const tones = ['k0', 'k1', 'k2', 'k3'];
  const bar = parts.map((p, i) => `<span class="me-seg ${tones[i % 4]}" style="width:${Math.max(p.share, 0.6).toFixed(2)}%" title="${esc(p.label)} ${n(p.share, 1)}%"></span>`).join('');
  const rowsHtml = parts.map((p, i) => `<tr>
      <td><i class="me-dot ${tones[i % 4]}"></i><span class="nm">${esc(p.label)}</span></td>
      <td class="n r">${won(p.value)}</td>
      <td class="dim r">${n(p.share, 1)}%</td>
    </tr>`).join('');
  return sec('01', '자산 구성', `총자산 ${won(s.totalAssets)}`,
    `<div class="me-allocbar" role="img" aria-label="자산 비중">${bar || '<span class="me-seg k3" style="width:100%"></span>'}</div>
     <div class="tw"><table class="tbl me-tbl">
       <thead><tr><th>자산군</th><th class="r">금액</th><th class="r">비중</th></tr></thead>
       <tbody>${rowsHtml || '<tr><td colspan="3" class="dim">아직 적어 둔 자산이 없습니다.</td></tr>'}
         ${s.pension ? `<tr class="me-sub"><td><i class="me-dot k4"></i><span class="nm">퇴직연금</span></td><td class="n r">${won(s.pension)}</td><td class="dim r">별도</td></tr>` : ''}
         ${s.debt ? `<tr><td><i class="me-dot debt"></i><span class="nm">부채</span></td><td class="n r">−${won(s.debt)}</td><td class="dim r">${n(share(s.debt, s.totalAssets), 1)}%</td></tr>` : ''}
       </tbody></table></div>
     <p class="note">부동산은 <b>매입가(장부가)</b>, 주식·ETF는 <b>오늘 시세</b>로 평가했습니다. 퇴직연금은 퇴직할 때 받는 돈이라 순자산에서 빼고 따로 셉니다.</p>`);
}

/* ---------------------------------------------------------------- 03 주식·ETF */
function sugHtml() {
  if (!S.sug.length) return '';
  return `<div class="me-sug">${S.sug.map((r) => `<button type="button" data-sug-k="${esc(r.k)}" data-sug-n="${esc(r.n)}" data-sug-m="${esc(r.m)}" data-sug-t="${esc(r.t)}">
      <span class="nm">${esc(r.n)}</span><small>${esc(r.k)} · ${esc(r.m)}${r.t === 'etf' ? ' · ETF' : ''}</small></button>`).join('')}</div>`;
}

function formHtml() {
  const f = S.f;
  return `<div class="me-form">
    <div class="me-formh"><b>${S.mode === 'edit' ? '보유 종목 수정' : '보유 종목 추가'}</b>
      <button type="button" class="me-x" data-act="close" aria-label="닫기">×</button></div>
    <div class="me-fgrid">
      <label class="me-lf">종목
        <input class="me-in" data-f="sym" value="${esc(f.name || f.sym)}" placeholder="이름 또는 코드 — 삼성전자 · 005930 · SCHD" autocomplete="off" spellcheck="false">
        <div data-sughost>${sugHtml()}</div>
        <small class="me-fhint">${f.sym ? `코드 <b>${esc(f.sym)}</b> · ${f.currency === 'USD' ? '미국 달러' : '원화'}` : '목록에서 고르면 코드·통화가 채워집니다.'}</small>
      </label>
      <label class="me-lf">수량
        <input class="me-in" data-f="qty" type="number" inputmode="decimal" min="0" step="any" value="${esc(f.qty)}" placeholder="0">
      </label>
      <label class="me-lf">평단가 <small>원</small>
        <input class="me-in" data-f="avg" type="number" inputmode="numeric" min="0" step="1" value="${esc(f.avg)}" placeholder="0">
      </label>
    </div>
    ${S.err ? `<p class="me-err">${esc(S.err)}</p>` : ''}
    <div class="me-fbtns">
      <button type="button" class="me-bt" data-act="save" ${S.busy ? 'disabled' : ''}>저장</button>
      <button type="button" class="me-bt ghost" data-act="close">취소</button>
      <span class="me-fhint">평단가는 <b>원화 기준</b>입니다. 달러 종목은 매입 때 환율로 환산한 원화 평단을 넣습니다.</span>
    </div>
  </div>`;
}

function holdingsSection(rows, s, snap) {
  const totalEval = s.stocks || 1;
  const asofs = [...new Set(rows.map((r) => r.asof).filter(Boolean))].sort().pop() || '';
  const body = rows.length ? rows.map((r) => `<tr>
      <td><div class="cellico">${logo(r.symbol, r.name)}<div class="tx">
        <a href="#/s/${encodeURIComponent(r.symbol)}"><span class="nm">${esc(r.name)}</span></a>
        <div class="sub">${esc(r.symbol)} · ${esc(r.category === 'etf' ? 'ETF' : '주식')}</div></div></div></td>
      <td class="n r" data-l="수량">${r.qty === null ? '—' : n(r.qty)}</td>
      <td class="n r hide-s" data-l="평단(원)">${r.avg === null ? '—' : n(Math.round(r.avg))}</td>
      <td class="n r" data-l="현재">${r.price === null ? '—' : (r.cur === 'USD' ? `$${n(r.price, 2)}` : n(r.price))}</td>
      <td class="n r" data-l="평가금액">${won(r.evalKrw)}</td>
      <td class="n r" data-l="평가손익">${r.pnl === null ? '—' : `<span class="${r.pnl > 0 ? 'up' : r.pnl < 0 ? 'down' : 'flat'}">${r.pnl > 0 ? '+' : ''}${money(r.pnl)}</span>`}</td>
      <td class="n r" data-l="수익률">${r.pnlPct === null ? '—' : pctS(r.pnlPct)}</td>
      <td class="dim r hide-m">${n(share(r.evalKrw, totalEval), 1)}%</td>
      <td class="me-act">
        ${S.confirmId === r.id
          ? `<button type="button" class="me-lk danger" data-act="del-ok" data-id="${r.id}">빼기</button><button type="button" class="me-lk" data-act="del-cancel">취소</button>`
          : `<button type="button" class="me-lk" data-act="edit" data-id="${r.id}">수정</button><button type="button" class="me-lk" data-act="del" data-id="${r.id}">빼기</button>`}
      </td>
    </tr>`).join('') : `<tr><td colspan="9" class="dim">아직 등록한 종목이 없습니다. <b>+ 종목 추가</b>로 증권사 보유 종목을 넣어 주세요.</td></tr>`;

  return sec('02', '내 주식 · ETF', `${rows.length}종${asofs ? ` · ${dDot(asofs)} 시세` : ''}`,
    `${S.mode ? formHtml() : '<div class="me-actions"><button type="button" class="me-bt" data-act="add">+ 종목 추가</button><span class="me-fhint">렛츠에셋 11,550종에서 골라 수량·평단가를 넣습니다.</span></div>'}
     <div class="me-total only-m"><span>평가금액 <b>${won(s.stocks)}</b></span><span>평가손익 <b class="${(s.pnl || 0) > 0 ? 'up' : (s.pnl || 0) < 0 ? 'down' : 'flat'}">${s.pnl === null ? '—' : (s.pnl > 0 ? '+' : '') + money(s.pnl)}</b> (${s.pnlPct === null ? '—' : pct(s.pnlPct, 2)})</span></div>
     <div class="tw"><table class="tbl me-tbl flow">
       <thead><tr><th>종목</th><th class="r">수량</th><th class="r hide-s">평단(원)</th><th class="r">현재</th><th class="r">평가금액</th><th class="r">평가손익</th><th class="r">수익률</th><th class="r hide-m">비중</th><th></th></tr></thead>
       <tbody>${body}</tbody>
       ${rows.length ? `<tfoot class="me-foot"><tr><td><b>합계</b></td><td></td><td class="hide-s"></td><td></td><td class="n r"><b>${won(s.stocks)}</b></td>
         <td class="n r"><span class="${(s.pnl || 0) > 0 ? 'up' : (s.pnl || 0) < 0 ? 'down' : 'flat'}">${s.pnl === null ? '—' : (s.pnl > 0 ? '+' : '') + money(s.pnl)}</span></td>
         <td class="n r">${s.pnlPct === null ? '—' : pctS(s.pnlPct)}</td><td class="hide-m"></td><td></td></tr></tfoot>` : ''}
     </table></div>
     <div style="margin-top:8px">${tip(`현재가는 렛츠에셋 시세(기준일 표시)이고, 달러 종목은 원/달러 ${snap && snap._idx ? n((snap._idx.get('KRW=X') || {}).last || 0, 1) : '—'}원으로 환산했습니다. 평가손익은 증권사 화면의 매입원금을 기준으로 하며, 평단가만 넣었을 때는 수량×평단으로 계산합니다.`, 'tip-d', '평가 기준')}</div>`);
}

/* ---------------------------------------------------------------- 04 관심 아파트 · 매물 호가 */
const med = (a) => { const v = [...a].sort((x, y) => x - y); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
const date10 = (s) => (String(s).length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : String(s));

/** 추적 대상 — 내 집(자산 원장) + ♥ 단지. 같은 단지는 한 번만. */
async function loadTracks(home) {
  const meta = (home && home.meta) || {};
  const out = [];
  const seen = new Set();
  const push = (t) => {
    const k = `${t.code}|${t.apt}`;
    if (!t.apt || seen.has(k)) return;
    seen.add(k); out.push(t);
  };
  if (meta.apt_name) push({ code: meta.apt_code || '11530', apt: meta.apt_name, umd: meta.umd || '', book: Number(home.manual_value_krw) || 0, home: true });
  for (const w of watch.apts) push({ code: w.code, apt: w.apt, umd: w.umd || '', region: w.region || '', book: 0, home: false });
  if (!out.length) return [];
  const codes = [...new Set(out.map((t) => t.code))];
  const cache = {};
  for (const c of codes) cache[c] = await reApt(c).catch(() => null);
  const res = [];
  for (const t of out) {
    const raw = (cache[t.code] && cache[t.code][t.apt]) || [];
    const all = raw.filter((r) => !Number(r[4]) && Number(r[3])).map((r) => ({ date: date10(r[0]), area: +r[1], floor: +r[2] || null, price: +r[3] }));
    const p84 = all.filter((x) => x.area >= 80 && x.area <= 95).map((x) => x.price);
    const trades = { median: p84.length >= 2 ? Math.round(med(p84)) : (p84.length === 1 ? p84[0] : null), count: p84.length, latest: all.length ? all[all.length - 1] : null };
    const ask = await RT.askOf(t).catch(() => null);
    const detail = ask ? await RT.listingDetail(ask.z).catch(() => null) : null;
    res.push({ ...t, trades, ask, detail });
  }
  return res;
}

function seedBar() {
  return `<div class="rt-cta" style="margin:0 0 16px"><b>관심 단지 ${watch.apts.length}곳을 담았습니다.</b>
    <p>저장소의 관심 단지 목록(포천·동두천·양주·의정부·남양주 27곳 등)을 한 번에 ♥로 담습니다. 담으면 호가 수집 대상에도 자동으로 올라갑니다.</p>
    <p style="margin-top:10px"><button type="button" class="me-bt" data-act="seed-apts">관심 단지 목록 담기</button>
      <a href="listings/" class="me-lk" style="margin-left:12px">내 단지 호가 열기 →</a></p>
    <p class="note" style="margin-top:8px">매물 호가의 “지금 수집”은 이 화면이 아니라 <b>크롬 확장 아이콘</b>(주소창 옆 퍼즐 조각 메뉴)에 있습니다. 웹페이지에서는 확장을 대신 눌러 줄 수 없습니다.</p></div>`;
}

function trackSection(tracks) {
  if (!tracks.length) return sec('04', '관심 아파트 · 매물 호가', '아직 담은 단지 없음', seedBar());
  const withRec = tracks.filter((t) => t.detail);
  const events = [];
  for (const t of withRec) {
    for (const e of RT.changes(t.detail, 3)) events.push({ ...e, apt: t.apt });
  }
  events.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
  const lastDay = withRec.map((t) => t.detail.updated).sort().pop();
  return sec('04', '관심 아파트 · 매물 호가', `${tracks.length}곳 · ${lastDay ? dDot(lastDay) + ' 기록' : '기록 준비'}`,
    `${seedBar()}<div class="rt-tracks">${tracks.map((t) => RT.trackCard({
      code: t.code, apt: t.apt, umd: t.umd, z: t.ask && t.ask.z, book: t.book,
      trades: t.trades, detail: t.detail, ask: t.ask,
      thumb: `<span class="rt-tt" data-live="${esc(`${t.region || ''} ${t.umd || ''} ${t.apt}`.replace(/\s+/g, ' ').trim())}" data-umd="${esc(t.umd || '')}">${aptThumb(t.code, t.apt, 'trk', null)}</span>`,
    })).join('')}</div>
    ${!withRec.length ? `<div class="rt-cta" style="margin-top:16px"><b>아직 호가 기록이 없습니다.</b><p>내일 아침 첫 수집이 끝나면 이 자리에 단지별 매물 호가와 변동이 쌓입니다. 관심 단지는 <a href="#/hood" style="border-bottom:1px solid var(--line-2)">부동산 화면</a>에서 ♥를 눌러 담습니다.</p></div>` : ''}
    ${events.length ? `<h3 class="rt-h3">최근 매물 변동</h3><ul class="rt-ev">${events.slice(0, 8).map((e) => `<li class="${e.kind}"><span>${dDot(e.d)}</span><b>${esc(e.apt)} · ${esc(e.text)}</b></li>`).join('')}</ul>` : ''}
    <div class="rt-fine">${tip('내 집은 자산 원장의 주소(단지·동·호)로, 관심 단지는 ♥로 찾습니다. 실거래는 국토교통부, 호가는 직방에서 매일 한 번 모으며 사진·설명은 복제하지 않습니다.', 'tip-d', '추적 기준')}</div>`);
}

/* ---------------------------------------------------------------- 05 우리집·대출 */
function homeSection(home, loan, trades, dev) {
  if (!home) return '';
  const meta = home.meta || {};
  const book = Number(home.manual_value_krw) || 0;
  const latest = trades.latest;
  const diff = latest ? latest.price * 10000 - book : null;
  const diffPct = latest && book ? (diff / book) * 100 : null;
  const loanBal = loan ? Number(loan.manual_value_krw) || 0 : 0;
  const ltv = P.ltv(loanBal, book);
  const lm = (loan && loan.meta) || {};
  const rate = Number(lm.rate_pct) || null;
  const monthly = Number(lm.monthly_payment_krw) || null;
  const interest = Number(lm.monthly_interest_krw) || null;
  const principal = monthly !== null && interest !== null ? monthly - interest : null;
  const principal0 = Number(lm.principal_krw) || null;

  const recent = trades.all.slice(0, 6);
  const rowsHtml = recent.map((t) => `<tr><td class="dim">${dDot(t.date)}</td><td class="dim r">${n(t.area, 2)}㎡</td>
      <td class="dim r">${t.floor ? t.floor + '층' : '—'}</td><td class="n r">${eok(t.price)}</td>
      <td class="dim r hide-m">${n(trades.perPyeong(t))}만</td></tr>`).join('');

  const nearby = (dev && dev.projects ? dev.projects.filter((p) => p.gu === '구로구' && (p.dong === '오류동' || p.dong === '천왕동')) : [])
    .sort((a, b) => (b.stage_index || 0) - (a.stage_index || 0)).slice(0, 2);
  const rail = (dev && dev.rail ? dev.rail.filter((r) => String(r.status || '').indexOf('공사') >= 0) : []).slice(0, 1);

  return sec('03', '우리집 · 주담대', meta.ho ? `${meta.dong || ''} ${meta.ho}` : '내 집',
    `<div class="me-split">
      <div class="me-col">
        <div class="me-hd"><b>${esc(home.name)}</b><span>${esc(meta.type || '')}</span></div>
        <p class="me-addr">${esc(meta.address || '')}</p>
        <div class="me-kv">
          <div><span>장부가(매입가)</span><b>${won(book)}</b></div>
          <div><span>같은 면적 최근 실거래</span><b>${latest ? eok(latest.price) : '—'}</b><small>${latest ? `${dDot(latest.date)} · ${n(latest.area, 2)}㎡ · ${latest.floor ? latest.floor + '층' : ''}` : '거래 없음'}</small></div>
          <div><span>같은 면적 중위</span><b>${trades.median ? eok(trades.median) : '—'}</b><small>${trades.count}건</small></div>
          <div><span>최근 실거래 − 장부가</span><b class="${diff !== null && diff < 0 ? 'down' : 'up'}">${diff === null ? '—' : (diff < 0 ? '−' : '+') + won(Math.abs(diff))}</b><small>${diffPct === null ? '' : pct(diffPct, 1) + ' · 장부가 대비'}</small></div>
        </div>
        <div class="tw"><table class="tbl mini">
          <thead><tr><th>최근 실거래</th><th class="r">전용</th><th class="r">층</th><th class="r">거래가</th><th class="r hide-m">평당</th></tr></thead>
          <tbody>${rowsHtml || '<tr><td colspan="5" class="dim">실거래 자료가 없습니다.</td></tr>'}</tbody></table></div>
        <ul class="me-facts">
          ${nearby.map((p) => `<li><b>${esc(p.name)}</b> ${esc(p.dong || '')} · ${esc(p.stage)}${p.units ? ` · ${n(p.units)}세대` : ''}</li>`).join('')}
          ${rail.map((r) => `<li><b>${esc(r.name)}</b> ${esc(r.dong || '')} · ${esc(r.status)}</li>`).join('')}
          <li class="dim">실거래는 국토교통부 신고 기준(계약 후 30일) · 해제 거래 제외</li>
        </ul>
      </div>
      <div class="me-col">
        <div class="me-hd"><b>${loan ? esc(loan.name) : '주택담보대출 없음'}</b><span>${loan && lm.balance_as_of ? dDot(lm.balance_as_of) + ' 잔액' : ''}</span></div>
        <div class="me-kv">
          <div><span>남은 잔액</span><b>${won(loanBal)}</b></div>
          <div><span>금리</span><b>${rate === null ? '—' : n(rate, 2) + '%'}</b><small>${esc(lm.term || '')}</small></div>
          <div><span>월 원리금</span><b>${monthly === null ? '—' : money(monthly)}</b><small>${principal !== null ? `원금 ${n(principal)} + 이자 ${n(interest)}` : ''}</small></div>
          <div><span>LTV (장부가 대비)</span><b>${ltv === null ? '—' : n(ltv, 1) + '%'}</b><small>${ltv !== null && ltv <= 70 ? '규제 한도 70% 이내' : '한도 확인 필요'}</small></div>
        </div>
        ${principal0 !== null && principal0 > 0 ? `<div class="me-prog">
          <div class="me-prog-h"><span>원금 상환 진척</span><b>${n((1 - loanBal / principal0) * 100, 2)}%</b></div>
          <div class="me-progbar"><i style="width:${Math.max((1 - loanBal / principal0) * 100, 0.6).toFixed(2)}%"></i></div>
          <p class="note">${won(principal0)} 중 <b>${amt(principal0 - loanBal)}</b> 상환${interest !== null && monthly ? ` · 월 원리금의 ${n((interest / monthly) * 100, 0)}%가 이자` : ''}.</p>
        </div>` : ''}
        ${loanBal && rate !== null ? `<ul class="me-rows me-rows-tight">
          <li><span>잔액 기준 연 이자</span><b>${won(loanBal * rate / 100)}</b></li>
          <li><span>금리 +0.5%p면 월 이자</span><b>+${money(loanBal * 0.005 / 12)}</b></li>
          <li><span>금리 −0.5%p면 월 이자</span><b>−${money(loanBal * 0.005 / 12)}</b></li>
        </ul>` : ''}
        <p class="note">${esc(lm.basis || lm.note || '')}${monthly !== null ? ` · 연 원리금 <b>${won(monthly * 12)}</b>.` : ''}</p>
      </div>
    </div>`);
}

/* ---------------------------------------------------------------- 05 맞춤 재산관리 */
function planSection(s, rows, pen, mix, trades, loan) {
  const cash = s.cash;
  const out = Number(SCEN.monthly_out) || 0;
  const loanMonthly = loan && loan.meta ? Number(loan.meta.monthly_payment_krw) || 0 : 0;
  const outNoLoan = out > 0 ? Math.max(out - loanMonthly, 0) : 0;
  const months = P.runway(cash, out);
  const monthsNoLoan = P.runway(cash, outNoLoan);
  const monthsPen = P.runway(cash + s.pension, out);
  const goal = Number(SCEN.goal_months) || 6;

  const ltv = P.ltv(loan ? Number(loan.manual_value_krw) || 0 : 0, s.realestate);
  const reShare = share(s.realestate, s.totalAssets);
  const stockShare = share(s.stocks, s.totalAssets);
  const cashShare = share(s.cash, s.totalAssets);

  const checks = [];
  if (pen.total && pen.riskShare > P.PENSION_RISK_LIMIT) checks.push({
    k: '퇴직연금 위험자산', v: `${n(pen.riskShare, 1)}%`, bad: true,
    t: `DC·IRP 위험자산 투자한도는 70%입니다. 지금 ${won(pen.risk)}이 주식형·주식혼합형이라 한도를 넘습니다. 퇴직연금 앱에서 상품 구성을 확인해 보세요.`,
  });
  if (reShare !== null && reShare > 80) checks.push({
    k: '부동산 편중', v: `${n(reShare, 1)}%`, bad: true,
    t: `총자산의 ${n(reShare, 1)}%가 우리집 한 채입니다. 집값이 흔들리면 순자산이 그대로 흔들립니다.`,
  });
  if (mix.total && mix.usdShare > 50) checks.push({
    k: '달러 노출', v: `${n(mix.usdShare, 1)}%`, bad: false,
    t: `주식·ETF 안에서 달러 자산이 ${n(mix.usdShare, 1)}%입니다. 원/달러가 오르면 평가액이 늘고 내리면 줄어듭니다.`,
  });
  if (months !== null && months < goal) checks.push({
    k: '비상자금', v: `${n(months, 1)}개월`, bad: true,
    t: `목표 ${goal}개월에 ${n(goal - months, 1)}개월 모자랍니다.`,
  });
  if (s.pnl !== null && s.pnl < 0) checks.push({
    k: '보유 종목 손익', v: `${n(s.pnlPct, 1)}%`, bad: false,
    t: `주식·ETF 평가손익 ${money(s.pnl)}. 평단가를 실제 매입가로 넣으면 더 정확해집니다.`,
  });

  // 오늘 실제로 걸린 신호만 적는다(없으면 아무 말도 하지 않는다).
  const signals = [];
  const chg = rows.filter((r) => r.chg1d !== null && Math.abs(r.chg1d) >= 3);
  if (chg.length) signals.push(`오늘 <b>${chg.map((r) => esc(r.name)).join(', ')}</b>이(가) 3% 넘게 움직였습니다.`);
  if (trades.latest) signals.push(`우리집 같은 면적 마지막 실거래 <b>${dDot(trades.latest.date)}</b> · ${eok(trades.latest.price)}.`);

  return sec('05', '맞춤 재산관리', '퇴직(2026-12) 준비 · 리스크 진단',
    `<div class="me-plan">
      <div class="me-panel">
        <h3>현금흐름 · 비상자금</h3>
        <div class="me-inputs">
          <label class="me-lf">월 고정지출 <small>원</small>
            <input class="me-in" data-sc="out" type="text" inputmode="numeric" autocomplete="off" value="${out ? n(out) : ''}" placeholder="예: 3,000,000">
          </label>
          <div class="chips" data-goal>${[3, 6, 12].map((m) => `<button type="button" data-goal-m="${m}" class="${m === goal ? 'on' : ''}">${m}개월</button>`).join('')}</div>
        </div>
        <div class="me-big"><b>${months === null ? '—' : n(months, 1)}</b><span>개월</span>
          <small>${out ? `현금 ${won(cash)} ÷ 월 지출 ${won(out)}` : '월 고정지출을 넣으면 버틸 수 있는 개월을 계산합니다'}</small></div>
        <ul class="me-rows">
          <li><span>대출 원리금을 빼면</span><b>${monthsNoLoan === null ? '—' : n(monthsNoLoan, 1)}개월</b></li>
          <li><span>퇴직연금까지 더하면</span><b>${monthsPen === null ? '—' : n(monthsPen, 1)}개월</b></li>
          <li><span>${goal}개월 목표액</span><b>${out ? won(out * goal) : '—'}</b></li>
          <li><span>목표 대비</span><b class="${!out ? '' : cash >= out * goal ? 'up' : 'down'}">${!out ? '—' : cash >= out * goal ? '충족' : won(out * goal - cash) + ' 부족'}</b></li>
        </ul>
        <p class="note">퇴직 뒤에는 소득이 끊기므로 <b>현금성 자산</b>(예적금·입출금)만 셉니다. 주식·ETF는 팔아야 현금이 되니 넣지 않았습니다.</p>
      </div>

      <div class="me-panel">
        <h3>리밸런싱 · 집중도</h3>
        <ul class="me-rows">
          <li><span>부동산 비중</span><b>${reShare === null ? '—' : n(reShare, 1) + '%'}</b></li>
          <li><span>주식·ETF 비중</span><b>${stockShare === null ? '—' : n(stockShare, 1) + '%'}</b></li>
          <li><span>현금 비중</span><b>${cashShare === null ? '—' : n(cashShare, 1) + '%'}</b></li>
          <li><span>LTV</span><b>${ltv === null ? '—' : n(ltv, 1) + '%'}</b></li>
          <li><span>주식 안 달러 노출</span><b>${mix.total ? n(mix.usdShare, 1) + '%' : '—'}</b></li>
          <li><span>연금 위험자산</span><b class="${pen.total && pen.riskShare > P.PENSION_RISK_LIMIT ? 'me-bad' : ''}">${pen.total ? n(pen.riskShare, 1) + '%' : '—'}</b><small>한도 ${P.PENSION_RISK_LIMIT}%</small></li>
        </ul>
        <div class="me-mini">
          <span class="me-mini-k">현금이 지금 사는 것</span>
          <span class="me-mini-v">월 고정지출 ${months === null ? '—' : n(months, 1)}개월 · 연 원리금의 ${loanMonthly ? n(cash / (loanMonthly * 12), 1) : '—'}배</span>
        </div>
      </div>
    </div>
    ${checks.length ? `<div class="me-checks">${checks.map((c) => `<div class="me-check ${c.bad ? 'bad' : ''}">
        <span class="me-check-k">${esc(c.k)}</span><b>${c.v}</b><p>${c.t}</p></div>`).join('')}</div>` : ''}
    ${signals.length ? `<ul class="me-signals">${signals.map((t) => `<li>${t}</li>`).join('')}</ul>` : ''}
    <div class="me-actions">
      <a class="me-bt ghost" href="#/me?tab=watch">좋아요에 담기</a>
      <span class="me-fhint">좋아요에 담으면 머리말 알림(하루 ±5%)과 내 좋아요 목록에 함께 걸립니다.</span>
    </div>`);
}

/* ---------------------------------------------------------------- 06 값 갱신 */
/* ---------------------------------------------------------------- 06 내 활동 — 이 서비스(에셋) 범위만 */
function activitySection(act) {
  const likes = (act.likes || []).slice(0, 8);
  const views = (act.views || []).slice(0, 8);
  const memos = (act.memos || []).slice(0, 8);
  const itemRow = (x, kind) => `<tr>
      <td><span class="me-cat">${kind}</span></td>
      <td><a class="nm" href="${esc(x.target_url || '#')}">${esc(x.title || x.item || '제목 없음')}</a>${x.subtitle ? `<div class="sub">${esc(x.subtitle)}</div>` : ''}</td>
      <td class="r"><a class="me-lk" href="${esc(x.target_url || '#')}">열기</a></td></tr>`;
  const memoRow = (c) => `<tr>
      <td><span class="me-cat">메모</span></td>
      <td><span class="nm">${esc(c.title || c.item || '제목 없음')}</span><div class="sub">${esc((c.body || '').replace(/\n/g, ' '))}</div></td>
      <td class="r"></td></tr>`;
  const rows = [
    ...likes.map((x) => itemRow(x, '좋아요')),
    ...views.map((x) => itemRow(x, '최근 본')),
    ...memos.map(memoRow),
  ].join('');
  return sec('07', '내 활동', '에셋만',
    `<div class="tw"><table class="tbl me-tbl">
      <thead><tr><th>종류</th><th>내용</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="3" class="dim">아직 렛츠에셋에서 좋아요·최근 본·메모가 없습니다.</td></tr>'}</tbody></table></div>
     <p class="note">여기는 렛츠에셋에서 한 활동만 보입니다. 다른 서비스의 활동은 그 서비스의 마이페이지에서 봅니다.</p>
     <div class="me-actions">
       <a class="me-bt ghost" href="#/me?tab=watch">좋아요 종목 보기</a>
       <button type="button" class="me-bt ghost" data-act="settings">알림·화면 설정</button>
     </div>`);
}

function manageSection(assets, staleList) {
  const manual = assets.filter((a) => a.category !== 'stock' && a.category !== 'etf');
  const rowsHtml = manual.map((a) => {
    const m = a.meta || {};
    const editing = S.numEdit === a.id;
    const sub = [m.institution, m.kind === 'mortgage' ? `금리 ${m.rate_pct}%` : '', m.as_of ? `기준일 ${dDot(m.as_of)}` : ''].filter(Boolean).join(' · ');
    return `<tr>
      <td><span class="me-cat ${esc(a.category)}">${esc(P.CAT[a.category] || a.category)}</span></td>
      <td><span class="nm">${esc(a.name)}</span>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</td>
      <td class="n r">${editing
        ? `<input class="me-in sm" data-num="${a.id}" type="number" inputmode="numeric" min="0" step="1" value="${Number(a.manual_value_krw) || 0}">`
        : amt(a.manual_value_krw)}</td>
      <td class="me-act">${editing
        ? `<button type="button" class="me-lk" data-act="num-ok" data-id="${a.id}">저장</button><button type="button" class="me-lk" data-act="num-cancel">취소</button>`
        : `<button type="button" class="me-lk" data-act="num" data-id="${a.id}">금액 고치기</button>`}</td>
    </tr>`;
  }).join('');
  const staleHtml = staleList.length
    ? `<p class="me-note">기준일이 <b>20일</b> 넘은 값: ${staleList.map((x) => `${esc(x.name)}(${x.days}일)`).join(' · ')} — 통장·대출 앱에서 확인해 고쳐 주세요.</p>`
    : '';
  return sec('06', '적어 둔 값', `${manual.length}건`,
    `<div class="tw"><table class="tbl me-tbl">
      <thead><tr><th>종류</th><th>이름</th><th class="r">금액</th><th></th></tr></thead>
      <tbody>${rowsHtml || '<tr><td colspan="4" class="dim">없습니다.</td></tr>'}</tbody></table></div>
     <div style="margin-top:8px">${tip('부동산·현금·연금·부채는 자동으로 갱신되지 않습니다. 계좌에서 확인한 값을 직접 넣습니다. 이 화면의 값은 렛츠 계정 비공개 표(user_assets)에만 있고, 공개 페이지 소스에는 개인 값이 한 줄도 없습니다.', 'tip-d', '적어 둔 값')}</div>
     ${staleHtml}`);
}

/* ---------------------------------------------------------------- 거주 이력 입력(v4 홈 타임라인) */
const ROLE_OPT = [['past', '이전 거주'], ['current', '현재 우리집'], ['candidate', '이사 후보지']];
function residenceSection() {
  const regs = CTX.regions.filter((r) => r.months);
  return sec('07', '주거 이력 추가', '이전 거주 · 현재 · 이사 후보지',
    `<div class="me-form" id="resForm">
      <div class="me-fgrid">
        <label class="me-fl"><span>구분</span><select class="me-in" data-r="role">${ROLE_OPT.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
        <label class="me-fl"><span>지역(시·군·구)</span><select class="me-in" data-r="code"><option value="">직접 입력 안 함</option>${regs.map((r) => `<option value="${esc(r.code)}">${esc(r.name)}</option>`).join('')}</select></label>
        <label class="me-fl"><span>단지 이름(실거래 표기와 같게)</span><input class="me-in" data-r="apt" type="text" placeholder="예: 개봉한마을" autocomplete="off"></label>
        <label class="me-fl"><span>법정동</span><input class="me-in" data-r="umd" type="text" placeholder="예: 개봉동" autocomplete="off"></label>
        <label class="me-fl"><span>입주일</span><input class="me-in" data-r="from" type="date"></label>
        <label class="me-fl"><span>퇴거일(거주 중이면 비움)</span><input class="me-in" data-r="to" type="date"></label>
        <label class="me-fl"><span>장부가(원, 선택)</span><input class="me-in" data-r="val" type="number" inputmode="numeric" min="0" step="1"></label>
      </div>
      <p class="me-note">단지 이름이 실거래 자료와 같으면 홈 타임라인에 최근 실거래가가 붙습니다. 값은 렛츠 계정 비공개 표에만 저장됩니다.</p>
      ${S.err ? `<p class="me-err">${esc(S.err)}</p>` : ''}
      <button type="button" class="me-bt" data-act="res-save">거주지 저장</button>
    </div>`);
}

/* ---------------------------------------------------------------- 동작 */
async function refresh() {
  const root = document.getElementById('mePane') || document.getElementById('app');
  const y = window.scrollY;
  await render(root);
  window.scrollTo(0, y);
}

/** 미리 만든 지도·사진이 없는 단지 썸네일은 화면에 들어올 때 카카오 지도로 채운다(못 찾으면 도식 그대로). */
export function mountThumbs(root) {
  const boxes = [...root.querySelectorAll('.rt-tt[data-live]')].filter((b) => !b.querySelector('img'));
  if (!boxes.length) return;
  const fill = (b) => {
    const q = b.dataset.live;
    const holder = document.createElement('span');
    holder.className = 'at map trk';
    liveThumb(holder, { query: q, umd: b.dataset.umd }).then((ok) => { if (ok && b.isConnected) b.replaceChildren(holder); });
  };
  if (!('IntersectionObserver' in window)) { boxes.forEach(fill); return; }
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); fill(e.target); } }), { rootMargin: '200px' });
  boxes.forEach((b) => io.observe(b));
}

let wired = false;
function wire(root) {
  const A = auth();
  if (!hooked && A) {
    hooked = true;
    A.on('auth', () => { if (String(location.hash).indexOf('#/me') === 0) render(document.getElementById('mePane') || document.getElementById('app')); });
  }
  // 클릭 위임은 #app 에 한 번만 단다(다시 그릴 때마다 달면 같은 클릭이 여러 번 처리된다).
  if (!wired) { wired = true; (document.getElementById('app') || root).addEventListener('click', onClick); }

  // 종목 검색 — 입력할 때만 유니버스를 받고, 결과만 다시 그린다(화면 전체를 다시 그리지 않는다).
  const sym = root.querySelector('[data-f="sym"]');
  if (sym) {
    let timer = 0;
    sym.addEventListener('input', () => {
      S.f.name = sym.value;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const q = sym.value.trim();
        const host = root.querySelector('[data-sughost]');
        if (!q) { S.sug = []; if (host) host.innerHTML = ''; return; }
        try { S.sug = searchUni(await loadUni(), q); } catch { S.sug = []; }
        if (host) host.innerHTML = sugHtml();
      }, 200);
    });
  }
  root.querySelectorAll('[data-f="qty"],[data-f="avg"]').forEach((el) => {
    el.addEventListener('input', () => { S.f[el.dataset.f] = el.value; });
  });

  const outIn = root.querySelector('[data-sc="out"]');
  if (outIn) {
    let t2 = 0;
    outIn.addEventListener('input', () => {
      clearTimeout(t2);
      t2 = setTimeout(async () => {
        SCEN.monthly_out = Number(String(outIn.value).replace(/[^\d]/g, '')) || 0;
        const A2 = auth();
        if (A2) A2.api('/me/settings', { method: 'PUT', body: { extra: { asset_scenario: SCEN } } }).catch(() => {});
        await refresh();
      }, 600);
    });
  }
}

async function onClick(e) {
  const root = document.getElementById('app');
  {
    const sug = e.target.closest('[data-sug-k]');
    if (sug) {
      const k = sug.dataset.sugK;
      S.f.sym = String(k).replace(/\.(KS|KQ)$/, '');
      S.f.name = sug.dataset.sugN;
      S.f.category = sug.dataset.sugT === 'etf' ? 'etf' : 'stock';
      S.f.currency = (sug.dataset.sugM === 'KOSPI' || sug.dataset.sugM === 'KOSDAQ') ? 'KRW' : 'USD';
      S.sug = [];
      if (!S.f.avg && CTX && CTX.snap && CTX.snap._idx) {
        const item = CTX.snap._idx.get(k) || CTX.snap._idx.get(String(k).replace(/\.(KS|KQ)$/, ''));
        if (item && item.last) {
          const rate = (CTX.snap._idx.get('KRW=X') || {}).last || 1;
          S.f.avg = String(Math.round(S.f.currency === 'USD' ? item.last * rate : item.last));
        }
      }
      await refresh(); return;
    }
    const goal = e.target.closest('[data-goal-m]');
    if (goal) {
      SCEN.goal_months = Number(goal.dataset.goalM);
      const A2 = auth();
      if (A2) A2.api('/me/settings', { method: 'PUT', body: { extra: { asset_scenario: SCEN } } }).catch(() => {});
      await refresh(); return;
    }
    const go = e.target.closest('[data-act]');
    if (!go || !CTX) return;
    const act = go.dataset.act;
    const id = go.dataset.id;
    const A2 = auth();

    if (act === 'seed-apts') {
      btnLoading(go, true);
      try {
        const j = await (await fetch('config/watch_apts.json', { cache: 'no-cache' })).json();
        let c = 0;
        for (const a of j.apts || []) {
          if (watch.apts.some((x) => sameApt(x, a))) continue;
          toggleApt({ code: a.code, apt: a.apt, umd: a.umd || '', region: a.region || '', q: a.q || '' });
          c++;
        }
        btnLoading(go, false);
        btnDone(go, { resetAfter: 1400 }); // §32-9 체크로 끝내기
        (window.LDSC ? LDSC.toast : alert)(c ? `관심 단지 ${c}곳을 담았습니다.` : '이미 모두 담겨 있습니다.');
        setTimeout(() => refresh().catch(() => {}), 520);
      } catch (ex) { btnLoading(go, false); (window.LDSC ? LDSC.toast : alert)('관심 단지 목록을 읽지 못했습니다.'); }
      return;
    }
    if (act === 'settings') { const A3 = auth(); if (A3 && A3.openPanel) A3.openPanel('settings'); return; }
    if (act === 'add') { S.mode = 'add'; S.editId = null; S.err = ''; S.f = { sym: '', name: '', category: 'etf', currency: 'KRW', qty: '', avg: '' }; S.sug = []; await refresh(); return; }
    if (act === 'close') { S.mode = null; S.editId = null; S.err = ''; S.sug = []; await refresh(); return; }
    if (act === 'edit') {
      const a = CTX.assets.find((x) => x.id === id);
      if (!a) return;
      S.mode = 'edit'; S.editId = id; S.err = ''; S.sug = [];
      S.f = { sym: a.symbol_or_code || '', name: a.name, category: a.category, currency: a.currency || 'KRW', qty: a.quantity === null ? '' : String(a.quantity), avg: a.avg_price === null ? '' : String(Math.round(a.avg_price)) };
      await refresh(); return;
    }
    if (act === 'del') { S.confirmId = id; await refresh(); return; }
    if (act === 'del-cancel') { S.confirmId = null; await refresh(); return; }
    if (act === 'del-ok') {
      try { await A2.api('/me/assets/' + encodeURIComponent(id), { method: 'DELETE' }); } catch (ex) { S.err = ex.message; }
      S.confirmId = null; await refresh(); return;
    }
    if (act === 'save') {
      const f = S.f;
      const shakeNow = async () => { await refresh(); const form = root.querySelector('.me-form'); if (form) shakeEl(form); };
      if (!f.sym && !f.name) { S.err = '종목을 골라 주세요.'; await shakeNow(); return; }
      const qty = f.qty === '' ? null : Number(f.qty);
      const avg = f.avg === '' ? null : Number(f.avg);
      if (qty !== null && (!Number.isFinite(qty) || qty < 0)) { S.err = '수량을 확인해 주세요.'; await shakeNow(); return; }
      if (avg !== null && (!Number.isFinite(avg) || avg < 0)) { S.err = '평단가를 확인해 주세요.'; await shakeNow(); return; }
      S.busy = true;
      const payload = {
        category: f.category, symbol_or_code: f.sym, name: f.name || f.sym,
        quantity: qty, avg_price: avg, currency: f.currency,
        meta: { market: f.currency === 'USD' ? 'US' : 'KR' },
      };
      btnLoading(go, true); // §32-8 버튼 안 로딩 — 글자 대신 버튼 안 스피너
      let ok = false;
      try {
        if (S.editId) await A2.api('/me/assets/' + encodeURIComponent(S.editId), { method: 'PUT', body: payload });
        else await A2.api('/me/assets', { method: 'POST', body: payload });
        S.mode = null; S.editId = null; S.busy = false; S.err = ''; ok = true;
      } catch (ex) { S.busy = false; S.err = ex.message; }
      btnLoading(go, false);
      if (ok) {
        btnDone(go, { resetAfter: 1200 }); // §32-9
        await new Promise((resolve) => setTimeout(resolve, 460));
      }
      await refresh(); return;
    }
    if (act === 'res-save') {
      const g = (k) => { const el = root.querySelector(`[data-r="${k}"]`); return el ? el.value.trim() : ''; };
      const apt = g('apt');
      if (!apt) { S.err = '단지 이름을 입력해 주세요.'; await refresh(); const box = root.querySelector('.me-form'); if (box) shakeEl(box); return; }
      const val = g('val') === '' ? 0 : Number(g('val'));
      if (!Number.isFinite(val) || val < 0) { S.err = '장부가를 확인해 주세요.'; await refresh(); return; }
      const meta = { role: g('role'), apt_name: apt, apt_code: g('code'), umd: g('umd'), moved_in: g('from'), moved_out: g('to') };
      Object.keys(meta).forEach((k) => { if (!meta[k]) delete meta[k]; });
      btnLoading(go, true);
      let ok = false;
      try { await A2.api('/me/assets', { method: 'POST', body: { category: 'realestate', name: apt, manual_value_krw: val, currency: 'KRW', meta } }); S.err = ''; ok = true; } catch (ex) { S.err = ex.message; }
      btnLoading(go, false);
      if (ok) { btnDone(go, { resetAfter: 1200 }); await new Promise((resolve) => setTimeout(resolve, 460)); }
      await refresh(); return;
    }
    if (act === 'num') { S.numEdit = id; await refresh(); return; }
    if (act === 'num-cancel') { S.numEdit = null; await refresh(); return; }
    if (act === 'num-ok') {
      const inp = root.querySelector('[data-num="' + id + '"]');
      const v = inp ? Number(inp.value) : NaN;
      if (!Number.isFinite(v) || v < 0) { await refresh(); return; }
      btnLoading(go, true);
      let ok = false;
      try { await A2.api('/me/assets/' + encodeURIComponent(id), { method: 'PUT', body: { manual_value_krw: v } }); ok = true; } catch (ex) { S.err = ex.message; }
      btnLoading(go, false);
      if (ok) { btnDone(go, { resetAfter: 1200 }); await new Promise((resolve) => setTimeout(resolve, 460)); }
      S.numEdit = null; await refresh(); return;
    }
  }
}

