// 단지 비교 — 두 단지를 나란히: 실거래·최고가 대비·전세가율·노후도·호가·정비구역.
// 부동산지인식 단지 비교표를 우리 원장(국토부 실거래 · 직방 호가 · K-apt · 건축물대장 · 정비사업)으로 다시 만든다.
import {
  reSummary, reApt, reRecent, reRentApt, aptInfo, aptBldg, devProjects, median, shiftMonths,
} from '../data.js';
import { sec, empty, aptThumb, star } from '../ui.js?v=20261220a';
import { n, pct, eok, dDot, esc, tip } from '../fmt.js';
import { watch, sameApt, prefs } from '../store.js';
import * as RT from '../realty.js?v=20261216b';

const BAND = '84';

const parseSlot = (s) => {
  if (!s) return null;
  const [code, apt, umd] = String(s).split('|');
  return code && apt ? { code: String(code), apt, umd: umd || '' } : null;
};
const slotKey = (s) => (s ? `${s.code}|${s.apt}|${s.umd || ''}` : '');

/** 단지 실거래 행 — apt/<code>.json 의 [날짜, 전용, 층, 가격, 해제, '', 동] 을 화면용으로. */
function rowsOf(aptData, name, directMap) {
  const rows = (aptData && aptData[name]) || [];
  return rows.map(([date, area, floor, price, cancel, , umd]) => ({
    date, area: +area, floor: +floor || null, price: +price, cancel: +cancel || 0, umd,
    direct: directMap ? (directMap.get(`${date}|${+area}|${+floor || 0}|${+price}`) ?? null) : null,
  })).sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** 최근 6개월에 직거래였는지 — recent/<code>.json 의 10번째 항목(1=직거래). */
function directIndex(recent) {
  const m = new Map();
  if (!Array.isArray(recent)) return m;
  for (const r of recent) {
    const [date, , , area, floor, price, , , , direct] = r;
    if (!date) continue;
    m.set(`${date}|${+area}|${+floor || 0}|${+price}`, +direct ? 1 : 0);
  }
  return m;
}

/** 단지 한 곳의 비교용 요약 — 값이 없는 항목은 null 로 두고 화면에서 '—'. */
function summarize({ code, apt, umd, aptData, recent, rentApt, info, spec, bldg, ask, detail, regionName, group, projects }) {
  const rows = rowsOf(aptData, apt, directIndex(recent));
  const valid = rows.filter((t) => !t.cancel);
  // 면적대 — 84㎡ 거래가 없으면 이 단지에서 가장 많이 거래된 평형으로 내려간다.
  // 최고가 대비 현재처럼 '같은 평형끼리' 견주는 지표가 다른 평형과 섞이지 않게 하기 위해서다.
  const has84 = valid.some((t) => t.area >= 80 && t.area <= 95);
  const cnt = new Map();
  for (const t of valid) cnt.set(Math.round(t.area), (cnt.get(Math.round(t.area)) || 0) + 1);
  const dom = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
  const band = has84 ? BAND : (dom ? dom[0] : 'all');
  const pay = summarizeRent(rentApt, apt, band);
  const st = RT.tradeStats(valid, band);
  const age = RT.buildAge({ info, spec, bldg, zinfo: detail?.info });
  const dev = RT.devNear(projects, { region: code, umd, lat: info?.lat || detail?.info?.lat || null, lon: info?.lon || detail?.info?.lon || null });
  const cues = RT.rebuildCues({ age, dev, units: age.units });
  const askSt = ask && ask.t ? (ask.t[BAND] || ask.t.all || null) : null;
  const delta = RT.listingDelta(detail);
  return {
    code, apt, umd, regionName, group, rows: valid.length, age, dev, cues, ask: askSt, askZ: ask?.z || null,
    trade: st, pay, delta,
    lat: info?.lat || detail?.info?.lat || ask?.lat || null,
    lon: info?.lon || detail?.info?.lon || ask?.lon || null,
    info,
  };
}

/** 단지 전세 시세 — rent_apt/<code>.json 의 [날짜, 전용, 층, 보증금, 동]. 최근 6개월 84㎡ 중위. */
function summarizeRent(rentApt, apt, band = BAND) {
  const rows = (rentApt && rentApt[apt]) || [];
  if (!rows.length) return null;
  const last = rows.reduce((m, r) => (r[0] > m ? r[0] : m), rows[0][0]);
  const cut = shiftMonths(last, -6);
  const inB = (a) => (band === 'all' ? true : typeof band === 'number' ? Math.round(a) === band : a >= 80 && a <= 95);
  const b = rows.filter((r) => r[0] > cut && inB(+r[1])).map((r) => +r[3]);
  const all = rows.filter((r) => r[0] > cut).map((r) => +r[3]);
  return {
    jeonse84: b.length >= 2 ? Math.round(median(b)) : null,
    jeonseAll: all.length >= 2 ? Math.round(median(all)) : null,
    n: b.length, last, band,
  };
}

const diff = (a, b, fmtv) => {
  if (a == null || b == null) return '';
  const d = a - b;
  return `<span class="${d > 0 ? 'up' : d < 0 ? 'down' : 'dimt'}">${d > 0 ? '+' : d < 0 ? '−' : ''}${fmtv(Math.abs(d))}</span>`;
};
const diffPct = (a, b) => {
  if (a == null || b == null || !b) return '';
  const d = (a / b - 1) * 100;
  return `<span class="${d > 0 ? 'up' : d < 0 ? 'down' : 'dimt'}">${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)}%</span>`;
};

/** 비교표 한 줄 — 라벨 / A / B / (A−B). */
function row(label, a, b, d = '', note = '') {
  return `<tr><th scope="row">${label}${note ? `<small>${note}</small>` : ''}</th><td>${a ?? '—'}</td><td>${b ?? '—'}</td><td class="rt-cmp-d">${d || ''}</td></tr>`;
}

export async function render(root, route) {
  const [sum, lsIdx, infoAll, bldgAll, dev] = await Promise.all([
    reSummary(),
    RT.listingIndex().catch(() => null),
    aptInfo().catch(() => null),
    aptBldg().catch(() => null),
    devProjects().catch(() => null),
  ]);
  const regions = sum.regions.filter((r) => r.months && r.n3);
  const regionOf = (code) => regions.find((r) => String(r.code) === String(code)) || null;
  const infoOf = (code, apt, umd) => infoAll?.items?.[`${code}|${apt}|${umd}`] || null;
  const specOf = (code, apt, umd) => infoAll?.spec?.items?.[`${code}|${apt}|${umd}`] || null;
  const bldgOf = (code, apt, umd) => bldgAll?.items?.[`${code}|${apt}|${umd}`] || null;

  let A = parseSlot(route.a);
  let B = parseSlot(route.b);
  const home = prefs.hood?.set ? { code: String(prefs.hood.code), umd: prefs.hood.umd || '' } : null;

  // 슬롯 자료 — 지역 단위로 한 번만 받아 둔다(두 단지가 같은 구면 한 번).
  const cache = new Map();
  const loadRegion = async (code) => {
    if (!cache.has(code)) {
      cache.set(code, await Promise.all([
        reApt(code).catch(() => null), reRecent(code).catch(() => null), reRentApt(code).catch(() => null),
      ]));
    }
    const [aptData, recent, rentApt] = cache.get(code);
    return { aptData, recent, rentApt };
  };
  // 단지 목록(지역 안) — 실거래 단지 + 직방에만 있는 단지.
  const aptsOf = async (code) => {
    const { aptData } = await loadRegion(code);
    const seen = new Map();
    for (const [apt, rows] of Object.entries(aptData || {})) {
      const umd = (rows.find((r) => r[6]) || [])[6] || '';
      seen.set(`${apt}|${umd}`, { apt, umd, n: rows.length });
    }
    for (const [key, v] of Object.entries((lsIdx && lsIdx.items) || {})) {
      const [c, apt, umd] = key.split('|');
      if (String(c) !== String(code)) continue;
      const k = `${apt}|${umd}`;
      if (!seen.has(k)) seen.set(k, { apt, umd, n: 0 });
    }
    return [...seen.values()].sort((a, b) => b.n - a.n);
  };

  // 기본값 — 내 동네(없으면 지역 목록 첫 곳)에서 거래가 가장 많은 단지 둘.
  if (!A) {
    const code = home?.code || (regions.some((r) => String(r.code) === '11530') ? '11530' : regions[0]?.code);
    const list = code ? await aptsOf(code) : [];
    if (list.length) A = { code, apt: list[0].apt, umd: list[0].umd || home?.umd || '' };
    if (!B && list.length > 1) B = { code, apt: list[1].apt, umd: list[1].umd || home?.umd || '' };
  }
  const pick = async (slot) => {
    if (!slot) return null;
    const { aptData, recent, rentApt } = await loadRegion(slot.code);
    const umd = slot.umd || ((aptData?.[slot.apt] || []).find((r) => r[6]) || [])[6] || '';
    const ask = await RT.askOf({ code: slot.code, apt: slot.apt, umd, z: null }).catch(() => null);
    const detail = ask?.z ? await RT.listingDetail(ask.z).catch(() => null) : null;
    const reg = regionOf(slot.code);
    return summarize({
      code: slot.code, apt: slot.apt, umd, aptData, recent, rentApt,
      info: infoOf(slot.code, slot.apt, umd), spec: specOf(slot.code, slot.apt, umd), bldg: bldgOf(slot.code, slot.apt, umd),
      ask, detail, regionName: reg?.name || '', group: reg?.group || '', projects: dev?.projects || [],
    });
  };
  const [sa, sb] = await Promise.all([pick(A), pick(B)]);

  // 화면 — 고른 단지는 해시에 남겨 링크로 공유할 수 있게 한다.
  const regionOpts = (sel) => regions.map((r) => `<option value="${r.code}"${String(r.code) === String(sel) ? ' selected' : ''}>${esc(r.group_label)} ${esc(r.name)}</option>`).join('');
  const aptOpts = async (slot) => {
    if (!slot) return '<option value="">단지를 고르세요</option>';
    const list = await aptsOf(slot.code);
    // 해시로 들어온 단지가 그 지역 목록에 없으면(자료 없는 단지·지역 코드 불일치) 맨 앞에 그대로 세운다 —
    // 표 머리와 고른 값이 어긋나 보이지 않게.
    if (!list.some((a) => a.apt === slot.apt && String(a.umd || '') === String(slot.umd || ''))) {
      list.unshift({ apt: slot.apt, umd: slot.umd || '', n: 0 });
    }
    return list.map((a) => {
      const k = `${slot.code}|${a.apt}|${a.umd}`;
      const on = String(slot.apt) === a.apt && String(slot.umd || '') === String(a.umd || '');
      return `<option value="${encodeURIComponent(k)}"${on ? ' selected' : ''}>${esc(a.apt)}${a.umd ? ` (${esc(a.umd)})` : ''}${a.n ? ` · ${a.n}건` : ''}</option>`;
    }).join('');
  };
  const slotHtml = async (slot, side) => `<div class="rt-cmp-pick" data-side="${side}">
    <label class="field"><span>지역</span><select class="rt-cmp-region" aria-label="${side === 'a' ? '첫 번째' : '두 번째'} 단지 지역">${regionOpts(slot?.code || home?.code || regions[0]?.code)}</select></label>
    <label class="field"><span>단지</span><select class="rt-cmp-apt" aria-label="${side === 'a' ? '첫 번째' : '두 번째'} 단지">${await aptOpts(slot)}</select></label>
  </div>`;

  const head = (s) => (s ? `<a href="#/hood/a/${s.code}/${encodeURIComponent(s.apt)}?u=${encodeURIComponent(s.umd || '')}"><span class="nm">${esc(s.apt)}</span></a><div class="sub">${esc(s.regionName)} ${esc(s.umd || '')}</div>` : '<span class="dimt">단지를 고르세요</span>');

  const t = (s) => s?.trade || null;
  const bl = (s) => (s?.trade?.band === 'all' ? '전체' : `${s.trade.band}㎡`);
  const cell = (v, note) => (v ? `${v}${note ? `<small>${note}</small>` : ''}` : null);
  const jeonseRatio = (s) => (s?.pay?.jeonse84 && s?.trade?.cur ? (s.pay.jeonse84 / s.trade.cur) * 100 : null);
  const ageTxt = (s) => {
    if (!s) return null;
    const a = s.age;
    if (a.years == null) return a.year ? `${a.year}년 준공` : null;
    return `${a.year}년 준공 · <b>${a.seq}년차</b>${a.over30 ? ' <em class="rt-flag">30년 경과</em>' : ''}`;
  };

  const body = `
  <div class="crumb" style="margin-top:12px"><a href="#/hood">${esc(home ? regionOf(home.code)?.group_label || '부동산' : '부동산')}</a><span class="csep">›</span><span>단지 비교</span></div>
  <section class="hero" style="padding-top:22px">
    <div class="kick"><span>내 동네 · 단지 비교</span>${tip('국토교통부 아파트 매매·전월세 실거래, 직방 매물 호가, K-apt 기본정보, 건축물대장(용적률·건폐율), 정비사업 추진현황을 그대로 견줍니다. 두 단지의 면적대는 전용 84㎡(80~95㎡)를 기준으로 하고, 거래가 부족하면 값을 비웁니다.', 'tip-r', '비교 기준')}</div>
    <div class="dtitle" style="margin-top:12px"><h1>단지 비교</h1>
      <span class="tick">두 단지를 고르면 실거래·전세가율·노후도·호가를 나란히 봅니다</span></div>
    <div class="rt-cmp-picks">${await slotHtml(A, 'a')}${await slotHtml(B, 'b')}</div>
  </section>
  ${sec('01', '나란히 비교', sa && sb ? `${esc(sa.apt)} · ${esc(sb.apt)}` : '두 단지를 고르세요',
    sa && sb ? `<div class="rt-tblwrap"><table class="tbl rt-cmp">
      <thead><tr><th scope="col">항목</th><th scope="col">A · ${esc(sa.apt)}</th><th scope="col">B · ${esc(sb.apt)}</th><th scope="col" class="rt-cmp-d">A − B</th></tr></thead>
      <tbody>
        ${row('최근 6개월 실거래 중위', cell(t(sa)?.cur && eok(t(sa).cur), t(sa) ? `${bl(sa)} · ${t(sa).med6n}건` : ''),
          cell(t(sb)?.cur && eok(t(sb).cur), t(sb) ? `${bl(sb)} · ${t(sb).med6n}건` : ''),
          diff(t(sa)?.cur, t(sb)?.cur, (v) => eok(Math.round(v))), '국토부 실거래')}
        ${row('최고가', t(sa)?.high ? cell(eok(t(sa).high.price), dDot(t(sa).high.date)) : null,
          t(sb)?.high ? cell(eok(t(sb).high.price), dDot(t(sb).high.date)) : null,
          diff(t(sa)?.high?.price, t(sb)?.high?.price, (v) => eok(Math.round(v))), '전체 기간')}
        ${row('최고가 대비 현재', t(sa)?.fromHigh == null ? null : pct(t(sa).fromHigh, 1), t(sb)?.fromHigh == null ? null : pct(t(sb).fromHigh, 1), '')}
        ${row('6개월 변동', t(sa)?.chg6 == null ? null : pct(t(sa).chg6, 1), t(sb)?.chg6 == null ? null : pct(t(sb).chg6, 1), '')}
        ${row('평당가', t(sa)?.ppyNow ? `${n(t(sa).ppyNow)}만` : null, t(sb)?.ppyNow ? `${n(t(sb).ppyNow)}만` : null, diff(t(sa)?.ppyNow, t(sb)?.ppyNow, (v) => n(v) + '만'), '전용 3.3㎡')}
        ${row('전세 시세', cell(sa?.pay?.jeonse84 && eok(sa.pay.jeonse84), sa?.pay ? bl(sa) : ''),
          cell(sb?.pay?.jeonse84 && eok(sb.pay.jeonse84), sb?.pay ? bl(sb) : ''),
          diff(sa?.pay?.jeonse84, sb?.pay?.jeonse84, (v) => eok(Math.round(v))), '최근 6개월')}
        ${row('전세가율', jeonseRatio(sa) == null ? null : pct(jeonseRatio(sa), 1, false), jeonseRatio(sb) == null ? null : pct(jeonseRatio(sb), 1, false), diff(jeonseRatio(sa), jeonseRatio(sb), (v) => v.toFixed(1) + '%p'))}
        ${row('호가 중위', cell(sa?.ask?.med && eok(sa.ask.med), sa?.ask ? `매물 ${sa.ask.n}건` : ''),
          cell(sb?.ask?.med && eok(sb.ask.med), sb?.ask ? `매물 ${sb.ask.n}건` : ''),
          diff(sa?.ask?.med, sb?.ask?.med, (v) => eok(Math.round(v))), '직방 매물')}
        ${row('매물 수 (어제 대비)', sa?.delta?.today == null ? null : `${n(sa.delta.today)}건${sa.delta.d1 ? ` <small>${sa.delta.d1 > 0 ? '+' : '−'}${Math.abs(sa.delta.d1)}</small>` : ''}`,
          sb?.delta?.today == null ? null : `${n(sb.delta.today)}건${sb.delta.d1 ? ` <small>${sb.delta.d1 > 0 ? '+' : '−'}${Math.abs(sb.delta.d1)}</small>` : ''}`, '', '우리 기록 기준')}
        ${row('최근 6개월 거래', t(sa) ? cell(`${n(t(sa).med6n)}건`, bl(sa)) : null, t(sb) ? cell(`${n(t(sb).med6n)}건`, bl(sb)) : null, '', '')}
        ${row('세대수', sa?.age?.units ? `${n(sa.age.units)}세대` : null, sb?.age?.units ? `${n(sb.age.units)}세대` : null, '', 'K-apt')}
        ${row('준공 · 노후도', ageTxt(sa), ageTxt(sb), '')}
        ${row('용적률 · 건폐율', sa?.age?.far || sa?.age?.bcr ? `${sa.age.far == null ? '—' : n(sa.age.far, 1) + '%'} · ${sa.age.bcr == null ? '—' : n(sa.age.bcr, 1) + '%'}` : null,
          sb?.age?.far || sb?.age?.bcr ? `${sb.age.far == null ? '—' : n(sb.age.far, 1) + '%'} · ${sb.age.bcr == null ? '—' : n(sb.age.bcr, 1) + '%'}` : null, '', '건축물대장·직방')}
        ${row('정비 참고', sa ? `${esc(sa.cues.label)}<small>${sa.cues.known ? `${sa.cues.hits}/${sa.cues.known} 요건` : ''}</small>` : null, sb ? `${esc(sb.cues.label)}<small>${sb.cues.known ? `${sb.cues.hits}/${sb.cues.known} 요건` : ''}</small>` : null, '')}
        ${row('같은 동 정비구역', sa ? (sa.dev.sameDong.length ? `${sa.dev.sameDong.length}곳` : '없음') : null, sb ? (sb.dev.sameDong.length ? `${sb.dev.sameDong.length}곳` : '없음') : null, '')}
      </tbody></table></div>
      <div class="rt-fine" style="margin-top:10px">${tip('최고가 대비 현재는 84㎡ 최근 6개월 중위가를 전체 기간 최고가와 견준 값입니다. 전세가율은 같은 기준의 전세 중위가 ÷ 매매 중위가입니다. 거래가 6개월에 2건 미만이면 중위가를 계산하지 않고 —로 둡니다. A−B는 두 값이 모두 있을 때만 표시합니다.', 'tip-d', '계산 기준')}</div>`
    : empty(A || B ? '두 단지를 모두 고르면 비교표가 나타납니다.' : '내 동네에서 단지를 고르면 두 단지를 나란히 비교합니다.'))}
  ${sa && sb ? sec('02', '각 단지 요약', '외부에서 더 보기', `<div class="rt-cmp-cards">
    ${[sa, sb].map((s, i) => `<div class="rt-cmp-card">
      <div class="rt-cmp-thumb">${aptThumb(s.code, s.apt, 'cmp', s.info)}</div>
      <div class="rt-cmp-h"><span class="no">${i === 0 ? 'A' : 'B'}</span>${head(s)}
        ${star(watch.apts.some((x) => sameApt(x, { code: s.code, apt: s.apt, umd: s.umd })), `data-star="apt" data-code="${s.code}" data-region="${esc(s.regionName)}" data-apt="${esc(s.apt)}" data-umd="${esc(s.umd || '')}"`, '이 단지')}</div>
      <div class="rt-cmp-facts">
        <div><span>84㎡ 실거래</span><b>${s.trade?.cur ? eok(s.trade.cur) : '—'}</b></div>
        <div><span>최고가 대비</span><b>${s.trade?.fromHigh == null ? '—' : pct(s.trade.fromHigh, 1)}</b></div>
        <div><span>전세가율</span><b>${jeonseRatio(s) == null ? '—' : pct(jeonseRatio(s), 1, false)}</b></div>
        <div><span>노후도</span><b>${s.age.years == null ? '—' : `${s.age.seq}년차`}</b></div>
      </div>
      ${RT.extLinks({ name: s.apt, umd: s.umd, regionName: s.regionName, group: s.group, lat: s.lat, lon: s.lon, z: s.askZ, addr: s.info?.road || s.info?.addr })}
    </div>`).join('')}</div>`) : ''}`;

  root.innerHTML = body;

  // 지역·단지 고르기 — 바꾸면 해시를 갱신하고 다시 그린다(뒤로 가기로 돌아온다).
  const go = (a, b) => {
    location.hash = `#/hood/cmp?a=${encodeURIComponent(slotKey(a))}&b=${encodeURIComponent(slotKey(b))}`;
  };
  root.querySelectorAll('.rt-cmp-pick').forEach((box) => {
    const side = box.dataset.side;
    box.querySelector('.rt-cmp-region').addEventListener('change', async (e) => {
      const code = e.target.value;
      const list = await aptsOf(code);
      const cur = side === 'a' ? A : B;
      const next = list.length ? { code, apt: list[0].apt, umd: list[0].umd || '' } : null;
      go(side === 'a' ? next : A, side === 'b' ? next : B);
      void cur;
    });
    box.querySelector('.rt-cmp-apt').addEventListener('change', (e) => {
      let slot = null;
      try { slot = parseSlot(decodeURIComponent(e.target.value)); } catch { slot = null; }
      go(side === 'a' ? slot : A, side === 'b' ? slot : B);
    });
  });
  // 단지 요약 카드의 '상대 단지와 바꾸기'
  root.querySelectorAll('[data-swap]').forEach((b) => b.addEventListener('click', () => go(B, A)));
}
