// 교차 환산 — 기준 자산(구·동·단지) 한 채를 다른 자산으로 나눠 본다.
// 모든 계산의 기준가와 가정을 화면에 적는다. 기준은 상단 선택기에서 바꾼다(OS 기본 select 금지).
import {
  snapshot, hist, fxSeries, reSummary, rentSummary, reApt, shiftMonths, median,
} from '../data.js';
import { sec, dbar, empty, logo } from '../ui.js';
import { ic, monogram } from '../icons.js';
import { n, pct, pctS, eok, money, dDot, esc, icon, tip } from '../fmt.js';
import { prefs, savePrefs, watch } from '../store.js';

const SALARY = 300;               // 만원 — 사용자가 밝힌 월급(가정)
const MORTGAGE = { principal: 60000, rate: 4.05 };  // 만원, % — 사용자가 밝힌 주담대 조건(가정)

export async function render(root) {
  const [snap, fx, re, rent] = await Promise.all([snapshot(), fxSeries(), reSummary(), rentSummary().catch(() => null)]);
  const S = snap._idx;
  const regions = re.regions.filter((r) => r.months && r.n3);

  const basis = await resolveBasis(prefs.cross?.basis, regions, re);
  const rr = rent?.regions.find((r) => r.code === basis.code) || null;
  const aptNow = basis.price;                       // 만원
  const yoy = basis.yoy ?? 0;
  const aptThen = aptNow / (1 + yoy / 100);

  const assets = [
    { key: 'ss', sym: '005930.KS', name: '삼성전자', unit: '주', cur: 'KRW' },
    { key: 'spy', sym: 'SPY', name: 'S&P 500 (SPY)', unit: '주', cur: 'USD' },
    { key: 'gold', sym: 'GOLD_KRW_DON', name: '금', unit: '돈', cur: 'KRW' },
  ];
  const rows = [];
  for (const a of assets) {
    const h = await hist(a.sym);
    if (!h) continue;
    const then = valueAt(h.rows, shiftMonths(h.rows[h.rows.length - 1].d, -12));
    const now = h.rows[h.rows.length - 1].v;
    if (!then || !now) continue;
    const fxThen = valueAt(fx.rows, shiftMonths(h.rows[h.rows.length - 1].d, -12)) || fx.rows[fx.rows.length - 1].v;
    const fxNow = fx.rows[fx.rows.length - 1].v;
    const p0 = a.cur === 'USD' ? then * fxThen : then;
    const p1 = a.cur === 'USD' ? now * fxNow : now;
    rows.push({
      ...a, p0, p1, then: aptThen * 1e4 / p0, now: aptNow * 1e4 / p1,
      ret: (p1 / p0 - 1) * 100, rel: (p1 / p0 - 1) * 100 - yoy,
      note: a.cur === 'USD' ? `1주 $${n(now, 2)} · ${n(fxNow, 0)}원` : `1${a.unit} ${n(now, 0)}원`,
    });
  }
  rows.push({
    key: 'salary', sym: null, name: '월급 300만', unit: '개월', cur: 'KRW',
    then: aptThen / SALARY, now: aptNow / SALARY, ret: 0, rel: -yoy, note: '월 300만원(가정)', p0: SALARY * 1e4, p1: SALARY * 1e4,
  });

  const maxAbs = Math.max(...rows.map((r) => Math.abs(r.rel)), 1);
  const monthly = (MORTGAGE.principal * 1e4) * (MORTGAGE.rate / 100) / 12;
  const i = MORTGAGE.rate / 100 / 12;
  const equal = (MORTGAGE.principal * 1e4) * i / (1 - Math.pow(1 + i, -360));

  const quad = rows.slice(0, 3);
  const salaryRow = rows[3];
  const basisLabel = basis.label;

  root.innerHTML = `
  <section class="hero">
    <div class="kick"><span>교차 환산</span>${tip(`실거래 ${dDot(basis.last || '')} 기준 · ${esc(basis.sub)}`, 'tip-r', '자료 기준일')}</div>
    <div class="basisrow">
      <div class="basis" id="basis">
        <button class="basis-btn" type="button" aria-expanded="false" id="basis-btn">
          ${ic.scale()}${esc(basisLabel)} <small>${basis.detail || ''}</small>${icon.chev}
        </button>
        <div class="basis-pop" id="basis-pop" hidden></div>
      </div>
      <span class="basis-note">기준을 동·단지·좋아요 종목까지 바꿀 수 있습니다</span>
    </div>
    <h1 class="big">${esc(basisLabel)} 한 채로, 오늘 무엇을 살 수 있나.</h1>
    <p class="lede">${esc(basisLabel)} 매매가 <b>${eok(aptNow)}</b>. 같은 돈을 다른 자산으로 바꾸면 몇 개가 되는지,
      1년 전과 비교하면 얼마나 달라졌는지 셉니다. 집값이 오른 게 아니라 <b>다른 자산이 더 크게 움직인 해</b>인지가 이 화면의 질문입니다.</p>
    <div class="quad">
      ${quad.map((r) => `<div><span class="k">${logo(r.sym, r.name)} ${esc(r.name)}</span>
        <div class="v" data-count="${Math.round(r.now)}">${n(r.now, 0)}<small>${r.unit}</small></div>
        <div class="d">1년 전 ${n(r.then, 0)}${r.unit} · <b>${pct((r.now / r.then - 1) * 100, 1)}</b></div></div>`).join('')}
      <div><span class="k">월급 300만</span><div class="v" data-count="${Math.round(salaryRow.now)}">${n(salaryRow.now, 0)}<small>개월</small></div>
        <div class="d">${Math.floor(salaryRow.now / 12)}년 ${Math.round(salaryRow.now % 12)}개월 · 1년 전 ${n(salaryRow.then, 0)}개월</div></div>
    </div>
    ${scaleBar(rows)}
  </section>

  ${sec('01', '같은 집, 다른 자산', `${esc(basisLabel)} ${eok(aptNow)} → 자산 수량`,
    `<div class="tw"><table class="tbl flow">
      <thead><tr><th>자산</th><th class="r">1년 전</th><th class="r">오늘</th><th class="r">수량 변화</th><th class="r">자산 1년</th><th class="r">집값 대비</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td><div class="cellico">${r.sym ? logo(r.sym, r.name, 'lg-l') : `<span class="lgimg lg-l" data-ph="1">${monogram(r.name)}</span>`}
          <div class="tx"><span class="nm">${esc(r.name)}</span><div class="sub">${r.note}</div></div></div></td>
        <td class="n r" data-l="1년 전">${n(r.then, 0)}${r.unit}</td>
        <td class="n r" data-l="오늘">${n(r.now, 0)}${r.unit}</td>
        <td class="n r" data-l="수량 변화">${pctS((r.now / r.then - 1) * 100, 1)}</td>
        <td class="n r" data-l="자산 1년">${r.key === 'salary' ? '—' : pctS(r.ret, 1)}</td>
        <td class="n r" data-l="집값 대비">${r.key === 'salary' ? '—' : pctS(r.rel, 1) + 'p'}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="note" style="margin-top:12px">‘집값 대비’는 자산의 1년 수익률에서 ${esc(basisLabel)} 상승률 ${pct(yoy, 1)}를 뺀 값입니다. 같은 돈으로 살 수 있는 수량이 늘었으면 +, 줄었으면 −입니다.</p>`)}

  ${sec('02', '집보다 빨리 오른 것은', `1년 수익률 − 집값 상승률 · %p`,
    `<div class="tw"><table class="tbl">
      ${rows.filter((r) => r.key !== 'salary').map((r) => `<tr>
        <td style="width:170px"><div class="cellico">${logo(r.sym, r.name)}<span class="nm">${esc(r.name)}</span></div></td>
        <td style="width:50%">${dbar(r.rel, maxAbs)}</td>
        <td class="n r">${pct(r.rel, 1)}p</td></tr>`).join('')}
      <tr><td><span class="nm">${esc(basisLabel)}</span></td><td>${dbar(0, maxAbs)}</td><td class="n r">기준</td></tr>
    </table></div>
    <p class="lead" style="margin-top:18px">${interpret(rows, yoy, basisLabel)}</p>`)}

  ${sec('03', '내 동네 기준', basis.umdMedian ? `${esc(basis.umd)} 84㎡ 실거래 중위 ${eok(basis.umdMedian)}` : '실거래 자료 없음',
    basis.umdMedian ? `<div class="quad">
      ${['005930.KS', 'SPY', 'GOLD_KRW_DON'].map((sym) => rows.find((x) => x.sym === sym)).filter(Boolean).map((r) => `
      <div><span class="k">${logo(r.sym, r.name)} ${esc(r.name)}</span><div class="v">${n(basis.umdMedian * 1e4 / r.p1, 0)}<small>${r.unit}</small></div>
        <div class="d">${r.note}</div></div>`).join('')}
      <div><span class="k">월급 300만</span><div class="v">${n(basis.umdMedian / SALARY, 0)}<small>개월</small></div>
        <div class="d">${Math.floor(basis.umdMedian / SALARY / 12)}년 ${Math.round(basis.umdMedian / SALARY % 12)}개월</div></div>
    </div><p class="note" style="margin-top:12px">${tip(`${basis.umd} 최근 실거래 84㎡(전용 80~95㎡) 중위값. 표본이 적은 동은 하루 이틀 거래에 흔들립니다.`, 'tip-d', '중위값 기준')}</p>`
      : `<div class="empty">${esc(basis.umd || basis.label)}의 단지별 실거래 자료가 아직 없습니다. <b>내 동네</b>에서 다른 지역을 골라 보세요.</div>`)}

  ${sec('04', '무엇으로 계산했나', '기준가와 가정',
    `<div class="tw"><table class="tbl mini">
      <thead><tr><th>항목</th><th class="r">1년 전</th><th class="r">오늘</th><th class="r hide-m">출처</th></tr></thead>
      <tbody>
        ${rows.filter((r) => r.sym).map((r) => `<tr><td>${esc(r.name)}</td><td class="n r">${r.cur === 'KRW' ? money(r.p0, 'KRW') : n(r.p0, 0) + '원'}</td><td class="n r">${r.cur === 'KRW' ? money(r.p1, 'KRW') : n(r.p1, 0) + '원'}</td><td class="dim r hide-m">시세</td></tr>`).join('')}
        <tr><td>${esc(basisLabel)}</td><td class="n r">${eok(aptThen)}</td><td class="n r">${eok(aptNow)}</td><td class="dim r hide-m">${esc(basis.src)}</td></tr>
        <tr><td>월급</td><td class="n r">300만</td><td class="n r">300만</td><td class="dim r hide-m">가정</td></tr>
        <tr><td>전세 84㎡</td><td class="n r">—</td><td class="n r">${rr ? eok(rr.jeonse84) : '—'}</td><td class="dim r hide-m">국토부 전월세</td></tr>
      </tbody>
    </table></div>
    <div class="cols3" style="margin-top:24px">
      <div><h3 class="h3">기준가 1년 전</h3><p class="note">${tip((basis.type === 'gu' ? `오늘 중위가에서 평당가 상승률 ${pct(yoy, 1)}를 역산했습니다.` : `최근 6개월 84㎡ 중위를 1년 전 6개월 중위와 비교해 ${pct(yoy, 1)}로 잡았습니다.`) + ' 표본 시점 차이로 ±1% 안팎 오차가 있을 수 있고, 수량 변화는 이 값에 민감합니다.', 'tip-d', '기준가 계산 방법')}</p></div>
      <div><h3 class="h3">월급 300만원</h3><p class="note">${tip('세후 실수령 기준으로 단가를 고정한 가정입니다. 소득이 바뀌면 ‘몇 개월’도 바뀝니다.', 'tip-d', '월급 가정')}</p></div>
      <div><h3 class="h3">주담대 조건 <span class="tag">가정</span></h3><p class="note">6억 · 4.05% (6개월 변동·1년 거치)로 계산하면 거치 기간 이자 <b>월 ${n(monthly / 1e4, 1)}만원</b>(월급의 ${pct(monthly / 1e4 / SALARY * 100, 1, false)}), 30년 원리금 균등 <b>월 ${n(equal / 1e4, 1)}만원</b>입니다. 실제 금리·상환 방식에 따라 달라지는 가정입니다.</p></div>
    </div>`)}

  <p class="note" style="padding:20px 0 30px">배당·세금·수수료 제외. ${tip(`시세 ${dDot(snap.updated_at.slice(0, 10))} · 실거래 ${dDot(basis.last || '')} · 전월세 ${rent ? dDot(rent.updated_at.slice(0, 10)) : '—'}`, 'tip-d', '자료 기준일')}</p>`;

  mountBasis(root, { regions, re, current: basis });
}

// ---------- 기준 선택 ----------
async function resolveBasis(b, regions, re) {
  const dong = prefs.hood.umd;
  const fallback = (() => {
    const r = re.regions.find((x) => x.code === prefs.hood.code) || re.regions.find((x) => x.code === '11530');
    return { type: 'gu', code: r.code, label: `${r.name} 84㎡`, sub: `${r.group_label} ${r.name} · 국토부 실거래`, detail: '구 중위', price: r.p84_3, yoy: r.ppy3_yoy ?? 0, src: '국토부 실거래', last: r.last_trade };
  })();
  if (!b) return fallback;

  if (b.type === 'gu') {
    const r = re.regions.find((x) => x.code === b.code);
    if (!r) return fallback;
    return { type: 'gu', code: r.code, label: `${r.name} 84㎡`, sub: `${r.group_label} ${r.name} · 국토부 실거래`, detail: '구 중위', price: r.p84_3, yoy: r.ppy3_yoy ?? 0, src: '국토부 실거래', last: r.last_trade, umd: dong };
  }
  const apt = await reApt(b.code).catch(() => null);
  if (!apt) return fallback;
  const rows = collect(apt, b.type === 'apt' ? b.apt : null, b.type === 'dong' ? b.umd : null);
  const cur = median(rows.filter((r) => r.date >= shiftMonths(lastDate(rows), -6) && r.area >= 80 && r.area <= 95).map((r) => r.price));
  const prev = median(rows.filter((r) => r.date < shiftMonths(lastDate(rows), -6) && r.date >= shiftMonths(lastDate(rows), -18) && r.area >= 80 && r.area <= 95).map((r) => r.price));
  if (!cur) return fallback;
  const label = b.type === 'apt' ? `${b.apt} 84㎡` : `${b.umd} 84㎡`;
  return {
    type: b.type, code: b.code, umd: b.umd, apt: b.apt, label,
    sub: `${b.regionName || ''} ${b.umd || ''} · 국토부 실거래`.trim(),
    detail: b.type === 'apt' ? '단지 중위' : '동 중위',
    price: Math.round(cur), yoy: prev ? (cur / prev - 1) * 100 : 0,
    src: '국토부 실거래(6개월)', last: lastDate(rows), umdMedian: cur,
  };
}

function lastDate(rows) {
  return rows.length ? rows.reduce((a, b) => (a.date > b.date ? a : b)).date : '2026-01-01';
}

function collect(apt, aptName, umd) {
  const out = [];
  for (const [name, rows] of Object.entries(apt)) {
    if (aptName && name !== aptName) continue;
    for (const r of rows) {
      const [date, area, , price, cancel, , u] = r;
      if (cancel || !price) continue;
      if (umd && u !== umd) continue;
      out.push({ date, area: +area, price: +price });
    }
  }
  return out;
}

function mountBasis(root, { regions, re, current }) {
  const wrap = root.querySelector('#basis');
  const btn = root.querySelector('#basis-btn');
  const pop = root.querySelector('#basis-pop');
  const curCode = current.code;

  const dongsOf = async (code) => {
    const apt = await reApt(code).catch(() => null);
    if (!apt) return [];
    const m = new Map();
    for (const rows of Object.values(apt)) {
      for (const r of rows) {
        const [, area, , price, cancel, , umd] = r;
        if (cancel || !price || !umd) continue;
        if (area < 80 || area > 95) continue;
        if (!m.has(umd)) m.set(umd, { umd, p: [], last: r[0] });
        const x = m.get(umd); x.p.push(+price); if (r[0] > x.last) x.last = r[0];
      }
    }
    return [...m.values()].map((x) => ({ umd: x.umd, med: x.p.length >= 5 ? Math.round(median(x.p)) : null }))
      .filter((x) => x.med).sort((a, b) => b.med - a.med);
  };

  const paint = async (q = '') => {
    const norm = q.trim();
    const curRegion = re.regions.find((r) => r.code === curCode);
    const dongs = curRegion ? await dongsOf(curCode) : [];
    const regionsHit = regions.filter((r) => !norm || r.name.includes(norm) || r.group_label.includes(norm)).slice(0, 12);
    const watchApts = watch.apts.filter((a) => !norm || a.apt.includes(norm));
    const watchHoods = watch.hoods.filter((h) => !norm || (h.umd || h.name).includes(norm));

    const group = (title, items) => items.length ? `<div class="grp">${title}</div>${items.join('')}` : '';
    pop.innerHTML = `<input class="q" id="basis-q" placeholder="동·단지·구 찾기" value="${esc(norm)}" aria-label="기준 찾기">
      ${group('이 구의 동', dongs.slice(0, 8).map((d) => `<button class="opt ${current.type === 'dong' && current.umd === d.umd ? 'on' : ''}" type="button"
        data-type="dong" data-code="${curCode}" data-umd="${esc(d.umd)}" data-region="${esc(curRegion?.name || '')}">
        <span>${esc(d.umd)} 84㎡</span><small>${eok(d.med)}</small></button>`))}
      ${group('좋아요 단지', watchApts.slice(0, 8).map((a) => `<button class="opt ${current.type === 'apt' && current.apt === a.apt ? 'on' : ''}" type="button"
        data-type="apt" data-code="${a.code}" data-apt="${esc(a.apt)}" data-umd="${esc(a.umd || '')}" data-region="${esc(a.region || '')}">
        <span>${esc(a.apt)} 84㎡</span><small>${esc(a.umd || '')}</small></button>`))}
      ${group('좋아요 동네', watchHoods.slice(0, 6).map((h) => `<button class="opt ${current.type === 'gu' && current.code === h.code ? 'on' : ''}" type="button"
        data-type="gu" data-code="${h.code}"><span>${esc(h.name)}</span><small>구 중위</small></button>`))}
      ${group('구', regionsHit.map((r) => `<button class="opt ${current.type === 'gu' && current.code === r.code ? 'on' : ''}" type="button"
        data-type="gu" data-code="${r.code}"><span>${esc(r.name)}</span><small>${eok(r.p84_3)}</small></button>`))}
      ${!dongs.length && !regionsHit.length && !watchApts.length ? '<div class="none">맞는 기준이 없습니다.</div>' : ''}`;
    pop.querySelector('#basis-q').addEventListener('input', (e) => paint(e.target.value));
    pop.querySelector('#basis-q').focus();
  };

  btn.addEventListener('click', () => {
    pop.hidden = !pop.hidden;
    btn.setAttribute('aria-expanded', String(!pop.hidden));
    if (!pop.hidden) paint('');
  });
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]');
    if (!b) return;
    const next = b.dataset.type === 'gu'
      ? { type: 'gu', code: b.dataset.code }
      : b.dataset.type === 'dong'
        ? { type: 'dong', code: b.dataset.code, umd: b.dataset.umd, regionName: b.dataset.region }
        : { type: 'apt', code: b.dataset.code, apt: b.dataset.apt, umd: b.dataset.umd, regionName: b.dataset.region };
    prefs.cross = { basis: next };
    savePrefs();
    render(root);
  });
  document.addEventListener('pointerdown', function off(ev) {
    if (pop.hidden) return;
    if (!wrap.contains(ev.target)) { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', off); }
  });
}

// ---------- 도우미 ----------
function valueAt(rows, d) {
  let lo = 0, hi = rows.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].d <= d) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return best >= 0 ? rows[best].v : null;
}

function interpret(rows, yoy, label) {
  const best = [...rows].filter((r) => r.key !== 'salary').sort((a, b) => b.rel - a.rel)[0];
  if (!best) return '';
  if (best.rel > 0) {
    return `1년 동안 ${esc(best.name)}가 집값보다 <b>${pct(best.rel, 1)}p</b> 더 올랐습니다. 같은 돈으로 살 수 있는 수량이 그만큼 줄었다는 뜻입니다. 반대로 ${esc(label)}은 ${pct(yoy, 1)} 올라 다른 자산의 움직임에 비하면 작은 편입니다.`;
  }
  return `1년 동안 ${esc(label)}이 ${pct(yoy, 1)} 움직이는 사이, ${esc(best.name)}는 집값보다도 ${pct(-best.rel, 1)}p 더 내렸습니다. 현금을 들고 있었다면 살 수 있는 것이 늘었지만, 그만큼 다른 자산의 손실도 컸다는 뜻입니다.`;
}

// 자산 수량 비교 — 세로 막대(값이 가장 큰 자산을 100으로 둔 상대 높이)
function scaleBar(rows) {
  const max = Math.max(...rows.map((r) => r.now));
  return `<div class="cols">${rows.map((r) => {
    const h = Math.max(4, Math.round((r.now / max) * 64));
    return `<div class="col"><b>${n(r.now, 0)}<i>${r.unit}</i></b>
      <span class="cbar" style="height:${h}px"></span>
      <span class="clb">${esc(r.name)}</span></div>`;
  }).join('')}</div>
    <p class="note" style="margin-top:10px">막대 높이는 <b>오늘 기준 자산 수량</b>을 가장 큰 값(100)에 견준 비율입니다. 1년 전과의 변화는 위 표의 ‘수량 변화’입니다.</p>`;
}
