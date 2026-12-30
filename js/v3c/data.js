// 렛츠에셋 v3-C — 라이브 자료 로더.
// 수집 산출물(data/*.json)을 런타임에 그대로 읽어 화면이 쓰는 모양으로만 정리한다.
// 시안의 asset-data.js/build_data.py 가 하던 계산(중위·이동평균·상위 정렬)을 브라우저에서
// 같은 규칙으로 다시 한다 — 숫자는 언제나 저장소의 최신 JSON에서 나온다.
import { safeRatio } from './ratio.js';const ROOT = new URL('../../', import.meta.url).href;

/* 부팅 때 받지 않고 해당 화면(탭/블록)에서 필요한 때만 받는 무거운 자료들. */
export const LAZY_PARTS = ['universe', 'realestate', 'law', 'lawyers'];

/* 이미 받은 JSON 은 그대로 둔다 — 앞으로 더 필요한 조각만 더 받아 같은 D 를 다시 만들기 위해서다. */
const CACHE = new Map();
const MISSING = new Set();

async function fetchJson(path) {
  if (CACHE.has(path)) return CACHE.get(path);
  const r = await fetch(ROOT + path, { cache: 'no-cache' });
  if (!r.ok) throw Object.assign(new Error(`${path} ${r.status}`), { status: r.status });
  const j = await r.json();
  CACHE.set(path, j);
  return j;
}
async function opt(path) {
  if (MISSING.has(path)) return null;
  try { return await fetchJson(path); } catch (e) { if (e && e.status === 404) { MISSING.add(path); console.warn('[v3c] 선택 자료 없음', path, e && e.message); return null; } return null; }
}

export const median = (xs) => {
  const a = xs.filter((x) => x != null && Number.isFinite(Number(x))).map(Number).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const round = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10 ** d) / 10 ** d);
const shiftMonths = (d, months) => {
  const t = new Date(d + 'T00:00:00Z');
  const day = t.getUTCDate(); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() + months);
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(day, last));
  return t.toISOString().slice(0, 10);
};

const PACK_KEYS = ['y', 'name', 'unit', 'group', 'asof', 'last', 'prev', 'chg1d', 'chg1w', 'chg1m', 'chg3m', 'chg6m', 'chgytd', 'chg1y', 'chg3y', 'chg5y', 'hi52', 'lo52', 'offhi52', 'rsi14', 'vol20', 'mdd1y', 'streak', 'vratio', 'ma20', 'ma60', 'ma120', 'ma200', 'dma20', 'dma60', 'dma120', 'dma200', 'spark', 'currency'];
const pack = (it) => { const o = {}; for (const k of PACK_KEYS) if (it[k] !== undefined) o[k] = it[k]; return o; };

function histSeries(d, n = 270, ma = 40) {
  if (!d || !Array.isArray(d.d)) return null;
  const rows = d.d;
  const start = Math.max(0, rows.length - n);
  const out = { s: d.s || '', dates: [], close: [], ma: [], vol: [] };
  for (let i = start; i < rows.length; i++) {
    out.dates.push(rows[i][0]);
    out.close.push(rows[i][1]);
    out.vol.push(rows[i].length > 2 ? rows[i][2] : null);
    out.ma.push(i >= ma - 1 ? round(rows.slice(i - ma + 1, i + 1).reduce((s, r) => s + r[1], 0) / ma, 2) : null);
  }
  return out;
}

const SYM = {
  IND: ['^KS11', '^KQ11', '^GSPC', '^IXIC', '^NDX', '^DJI', '^SOX', '^VIX', '^N225', '^HSI', '^TWII', '^GDAXI'],
  COM: ['GC=F', 'SI=F', 'HG=F', 'CL=F', 'BZ=F', 'NG=F', 'PL=F', 'PA=F'],
  FX: ['KRW=X', 'JPYKRW=X', 'EURKRW=X', 'DX-Y.NYB', 'JPY=X'],
  RATE: ['^IRX', '^FVX', '^TNX', '^TYX'],
  CRY: ['BTC-USD', 'ETH-USD', 'SOL-USD', 'XRP-USD'],
  RATIO: ['GOLD_SILVER', 'COPPER_GOLD', 'KOSPI_USD', 'SPX_KOSPI', 'US_10Y_13W'],
  HIST: { kospi: '_KS11.json', samsung: '005930.KS.json', hynix: '000660.KS.json', gold: 'GC_F.json', usdkrw: 'KRW_X.json' },
};

async function build(parts = new Set(LAZY_PARTS)) {
  const has = (k) => parts.has(k);
  const load = (p) => opt(p);
  const [snap, uni, rs, rent, aptGuro, lsIndex, dong11530, dev, disc, ins, rich, lawyers, reLaws, alerts, events, storiesIdx, intIdx, imgIdx, peoplePhotos, prime, bldg] = await Promise.all([
    fetchJson('data/market/snapshot.json'),
    has('universe') ? fetchJson('data/market/universe.json').catch(() => null) : null,
    has('realestate') ? fetchJson('data/realestate/summary.json').catch(() => ({ regions: [] })) : { regions: [] },
    load('data/intel/rent_summary.json'),
    load('data/realestate/apt/11530.json'),
    load('data/realestate/ls/index.json'),
    load('data/geo/dong/11530.json'),
    load('data/dev/projects.json'),
    load('data/intel/disclosures.json'),
    load('data/intel/insider_trades.json'),
    load('data/intel/rich_list.json'),
    has('lawyers') ? load('data/intel/lawyers.json') : null,
    has('law') ? load('data/law/re_laws.json') : null,
    has('law') ? load('data/law/re_laws_alerts.json') : null,
    load('data/intel/events/index.json'),
    load('data/intel/stories/index.json'),
    load('data/intel/interests/index.json'),
    load('data/img/index.json'),
    load('data/intel/people_photos.json'),
    load('data/intel/prime_land.json'),
    load('data/realestate/apt_bldg.json'),
  ]);

  /* ---------------------------------------------------------------- market */
  const S = new Map((snap.items || []).map((i) => [i.y, i]));
  const itemsByY = (keys) => keys.map((k) => S.get(k)).filter(Boolean).map(pack);
  const U = new Map();
  if (uni && Array.isArray(uni.items)) {
    for (const row of uni.items) U.set(row[0], { k: row[0], n: row[1], m: row[2], t: row[3], p: row[4], c: row[5], cap: row[6], tv: row[7], x: row[8], nav: row[9], c3: row[10] });
  }
  const stockRow = (it) => {
    const code = it.y.split('.')[0]; const u = U.get(code); const d = pack(it);
    if (u) { d.cap_eok = u.cap; d.volume_eok = u.tv; }
    return d;
  };
  const kr_stocks = (snap.items || []).filter((i) => i.group === 'kr_stock').map(stockRow).sort((a, b) => (b.cap_eok || 0) - (a.cap_eok || 0)).slice(0, 28);
  const us_stocks = (snap.items || []).filter((i) => i.group === 'us_stock').map((i) => ({ ...pack(i), code: i.y })).slice(0, 14);
  const kr_etf = (snap.items || []).filter((i) => i.group === 'kr_etf').map(stockRow);
  const us_etf = (snap.items || []).filter((i) => i.group === 'etf').map(pack);

  const histEntries = await Promise.all(Object.entries(SYM.HIST).map(async ([k, fn]) => [k, histSeries(await opt('data/market/hist/' + fn), 270, 40)]));
  const hist = Object.fromEntries(histEntries.filter(([, v]) => v));
  const universeCount = !uni ? null : (uni.counts ? Object.values(uni.counts).reduce((s, v) => s + (v && v.got ? v.got : 0), 0) : (uni.items ? uni.items.length : 0));

  /* ---------------------------------------------------------------- real estate */
  const seoul = (rs.regions || []).filter((x) => x.group === 'seoul' && x.p84_3).map((x) => ({ ...x, p84_eok: round(x.p84_3 / 10000, 2) }));
  const seoulByCode = Object.fromEntries(seoul.map((x) => [x.code, x]));
  const seoulSorted = seoul.slice().sort((a, b) => b.p84_3 - a.p84_3);
  const seoul_p84_med = median(seoul.map((x) => x.p84_3));
  const seoul_p84_avg = seoul.length ? Math.round(seoul.reduce((s, x) => s + x.p84_3, 0) / seoul.length) : null;
  const seoul_yoy_med = round(median(seoul.map((x) => x.ppy3_yoy)), 1);
  const seoul_trades3 = seoul.reduce((s, x) => s + (x.n3 || 0), 0);
  const rentRegions = Object.fromEntries(((rent && rent.regions) || []).map((r) => [r.code, r]));
  const guro = seoulByCode['11530'] || null;
  const guro_rent = rentRegions['11530'] || null;
  const seoul_rent_ratio_med = round(median(seoul.map((x) => safeRatio((rentRegions[x.code] || {}).ratio84))), 1);

  // 수집된 구로구 실거래(apt/11530.json)에서 84㎡ 최근 3개월 중위·월별 추이·호가(ls)를 만든다.
  let complexes = [];
  const maxTradeDate = (() => {
    let mx = '';
    if (aptGuro) for (const tr of Object.values(aptGuro)) for (const t of tr) { if (t[4] === 0 && t[3] > 0 && t[0] > mx) mx = t[0]; }
    return mx;
  })();
  const cutoff3m = maxTradeDate ? shiftMonths(maxTradeDate, -3) : '0000-00-00';
  const cutoff15m = maxTradeDate ? shiftMonths(maxTradeDate, -15) : '0000-00-00';
  const lsItems = (lsIndex && lsIndex.items) || {};
  const lsByKey = new Map();
  for (const [key, v] of Object.entries(lsItems)) {
    const [code, name, umd] = key.split('|');
    if (code !== '11530') continue;
    lsByKey.set(name + '|' + (umd || ''), { key, ...v });
  }
  const findLs = (name, umd) => {
    if (lsByKey.has(name + '|' + umd)) return lsByKey.get(name + '|' + umd);
    const cands = [...lsByKey.values()].filter((v) => (v.umd || '') === umd && (v.n === name || v.n.startsWith(name) || v.n.includes(name)));
    return cands.sort((a, b) => (b.t && b.t.all ? b.t.all.n : 0) - (a.t && a.t.all ? a.t.all.n : 0))[0] || null;
  };
  const hogaOf = (lsd) => {
    if (!lsd || !lsd.t) return null;
    const a = lsd.t['84'] || lsd.t.all || null; const b = lsd.j ? (lsd.j['84'] || lsd.j.all || null) : null;
    if (!a || !a.med) return null;
    return { date: lsd.u || null, sale_med: a.med, sale_n: a.n, jeonse_med: b ? b.med : null, jeonse_n: b ? b.n : null };
  };
  if (aptGuro) {
    const names = Object.keys(aptGuro);
    const built = [];
    for (const name of names) {
      const tr = aptGuro[name] || [];
      const t84 = tr.filter((t) => t[1] >= 80 && t[1] <= 90 && t[4] === 0 && t[3] > 0);
      const recent = t84.filter((t) => t[0] >= cutoff3m);
      if (!recent.length) continue;
      const dong = recent[recent.length - 1][6] || (recent[0][6] || '');
      const bym = new Map();
      for (const t of t84) { if (t[0] >= cutoff15m) { const m = t[0].slice(0, 7); if (!bym.has(m)) bym.set(m, []); bym.get(m).push(t[3]); } }
      const series = [...bym.keys()].sort().slice(-15).map((m) => ({ m, med: Math.round(median(bym.get(m))), n: bym.get(m).length }));
      const last = recent.slice().sort((a, b) => (a[0] < b[0] ? 1 : -1))[0];
      const lsd = findLs(name, dong);
      const b = (bldg && bldg.items ? bldg.items[`11530|${name}|${dong}`] : null) || {};
      built.push({
        name, dong, n84: recent.length, med84: Math.round(median(recent.map((t) => t[3]))),
        last: { date: last[0], area: last[1], floor: last[2], price: last[3] },
        high: Math.max(...t84.map((t) => t[3])), low: Math.min(...t84.map((t) => t[3])),
        households: (lsd && lsd.hh) || b.households || null,
        useDate: (lsd && lsd.bd ? lsd.bd + '-01' : null) || b.use_date || null,
        floorUp: b.floor_up || null, dongN: (lsd && lsd.dn) || b.dong_n || null,
        parking: b.parking || null, elevators: b.elevators || null, builder: null, heat: null, addr: null,
        series, hoga: hogaOf(lsd),
        trades: tr.filter((t) => t[4] === 0).slice().sort((a, b2) => (a[0] < b2[0] ? 1 : -1)).slice(0, 6).map((t) => ({ d: t[0], a: t[1], f: t[2], p: t[3] })),
      });
    }
    built.sort((a, b2) => b2.n84 - a.n84 || b2.med84 - a.med84);
    complexes = built.slice(0, 18);
  }

  /* ---------------------------------------------------------------- dev (정비사업) */
  let devOut = null;
  if (dev && dev.stats) {
    const guroP = (dev.projects || []).filter((p) => p.gu === '구로구');
    devOut = {
      count: dev.stats.count, by_stage: dev.stats.by_stage, by_gu: dev.stats.by_gu,
      guro_count: dev.stats.by_gu ? dev.stats.by_gu['구로구'] : guroP.length,
      guro: guroP.map((p) => ({ name: p.name, dong: p.dong, kind: p.kind, stage: p.stage, old: p.old_households, units: p.units, dates: p.dates })),
      top_units: (dev.projects || []).filter((p) => p.units).sort((a, b) => b.units - a.units).slice(0, 8).map((p) => ({ name: p.name, gu: p.gu, dong: p.dong, stage: p.stage, units: p.units })),
      as_of: dev.as_of || dev.updated_at,
    };
  }

  /* ---------------------------------------------------------------- capital */
  const imgItems = (imgIdx && imgIdx.items) || {};
  const logoByCode = new Map(); const logoByName = new Map();
  for (const [k, v] of Object.entries(imgItems)) {
    const code = k.split('.')[0];
    if (!logoByCode.has(code)) logoByCode.set(code, v.f);
    if (v.n && !logoByName.has(v.n)) logoByName.set(v.n, v.f);
  }
  const logoForCode = (code) => (code ? logoByCode.get(String(code)) || null : null);
  const logoForName = (name) => (name ? logoByName.get(String(name)) || null : null);

  const discItems = (disc && disc.items) || [];
  const tagCounts = new Map();
  for (const it of discItems) tagCounts.set(it.tag, (tagCounts.get(it.tag) || 0) + 1);
  const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1]);
  const seenCorp = new Set(); const discMix = [];
  for (const it of discItems.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.cap_krw || 0) - (a.cap_krw || 0)))) {
    const key = it.corp + '|' + it.tag; if (seenCorp.has(key)) continue; seenCorp.add(key);
    discMix.push({ rcept: it.rcept_no, date: it.date, corp: it.corp, code: it.code, market: it.market, report: it.report, tag: it.tag, filer: it.filer, cap_eok: Math.round((it.cap_krw || 0) / 1e8), url: it.url, naver: it.naver, logo: logoForCode(it.code) });
    if (discMix.length >= 16) break;
  }
  const insiderAll = (ins && ins.insider) || [];
  const insider_top = insiderAll.slice().sort((a, b) => Math.abs(b.value_krw || 0) - Math.abs(a.value_krw || 0)).slice(0, 8).map((x) => ({ date: x.date, corp: x.corp, code: x.code, reporter: x.reporter, position: x.position, change: x.change, shares_after: x.shares_after, pct_after: x.pct_after, value_eok: round((x.value_krw || 0) / 1e8, 1), logo: logoForCode(x.code), url: x.url }));
  const majorAll = (ins && ins.major_5pct) || [];
  const major5 = majorAll.slice().sort((a, b) => Math.abs(b.change || 0) - Math.abs(a.change || 0)).slice(0, 6).map((x) => ({ date: x.date, corp: x.corp, code: x.code, reporter: x.reporter, type: x.type, shares: x.shares, change: x.change, pct: x.pct, pct_change: x.pct_change, reason: String(x.reason || '').slice(0, 60), logo: logoForCode(x.code), url: x.url }));

  const richPeople = (rich && rich.people) || [];
  const rich_top = richPeople.slice(0, 10).map((p) => {
    const h0 = (p.holdings && p.holdings[0]) || {};
    return { name: p.name, rank: p.rank, value_eok: Math.round((p.value_krw || 0) / 1e8), value_jo: round((p.value_krw || 0) / 1e12, 2), chg1d_pct: p.chg1d_pct, top_corp: p.top_corp, top_code: h0.code, pct: h0.pct, logo: logoForCode(h0.code), desc: p.desc, homonym_risk: p.homonym_risk, person_id: p.person_id || null, people_url: p.people_url || null };
  });

  /* ---------------------------------------------------------------- 인물 관계 그래프 (interests) */
  let graph = null;
  if (intIdx && Array.isArray(intIdx.days) && intIdx.days.length) {
    const recentDays = intIdx.days.slice(0, 14);
    const docs = (await Promise.all(recentDays.map((d) => opt('data/intel/interests/' + d.date + '.json')))).filter(Boolean);
    let best = null; let bestScore = -1;
    for (const g of docs) {
      const nodes = (g.graph && g.graph.nodes) || []; const edges = (g.graph && g.graph.edges) || [];
      if (!nodes.length) continue;
      const score = nodes.length + edges.length + (g.date >= recentDays[Math.min(3, recentDays.length - 1)].date ? 3 : 0);
      if (score > bestScore) { bestScore = score; best = g; }
    }
    if (best) {
      graph = {
        date: best.date, title: best.title, kicker: best.kicker, lede: best.lede, facts: best.facts || [], stats: best.stats || null,
        nodes: ((best.graph && best.graph.nodes) || []).map((n) => ({ ...n, logo: logoForCode(n.top_corp_code || '') || logoForName(n.top_corp || n.name || '') })),
        edges: (best.graph && best.graph.edges) || [],
        flows: (best.flows || []).slice(0, 8),
      };
    }
  }

  /* ---------------------------------------------------------------- 법안 (re_laws) */
  let laws = null;
  if (reLaws && Array.isArray(reLaws.bills)) {
    const cols = reLaws.cols || []; const ci = Object.fromEntries(cols.map((c, i) => [c, i]));
    const catMap = new Map();
    for (const b of reLaws.bills) { const c = b[ci.cat]; if (c) catMap.set(c, (catMap.get(c) || 0) + 1); }
    const cats = [...catMap.entries()].sort((a, b) => b[1] - a[1]).map(([cat, n]) => ({ cat, n }));
    const recent = reLaws.bills.slice().sort((a, b) => String(b[ci.propose] || '').localeCompare(String(a[ci.propose] || ''))).slice(0, 10).map((b) => ({ no: b[ci.no], short: b[ci.short], name: b[ci.name], cat: b[ci.cat], gov: b[ci.gov], ministry: b[ci.ministry], status: b[ci.status], propose: b[ci.propose], prom: b[ci.prom], eff: b[ci.eff], cases: b[ci.cases], link: `https://pyw31337.github.io/law/bills.html?no=${b[ci.no]}` }));
    const al = (alerts && alerts.items) || [];
    laws = {
      count: reLaws.count || reLaws.bills.length, cats, recent,
      alerts: { counts: (alerts && alerts.counts) || {}, items: al.map((x) => ({ no: x.no, name: x.name, full: x.full, cat: x.cat, stage: x.stage, when: x.when, status: x.status, apply: x.apply, why: String(x.why || '').slice(0, 110), ministry: x.ministry, link: x.link })) },
      updated_at: reLaws.generated_at || null,
    };
  }

  const lawyersOut = lawyers ? { counts: lawyers.counts || {}, top_firms: (lawyers.firms || []).slice(0, 6).map((f) => ({ firm: f.firm, count: f.count })), total_firms: (lawyers.firms || []).length, updated_at: lawyers.updated_at || null } : null;

  /* ---------------------------------------------------------------- 사건 원장 */
  let record = null;
  if (events && Array.isArray(events.events)) {
    const ev = events.events;
    const val = (e) => e.value || 0;
    const evSorted = ev.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : val(b) - val(a)));
    const seenKind = new Set(); const evRecent = [];
    for (const cat of ['부동산', '자본', '시장']) {
      let got = 0;
      for (const e of evSorted) {
        if (e.category !== cat) continue;
        const k = e.category + '|' + e.kind; if (seenKind.has(k)) continue;
        seenKind.add(k); evRecent.push(e); got += 1; if (got >= 2) break;
      }
    }
    for (const e of evSorted) {
      const k = e.category + '|' + e.kind; if (seenKind.has(k)) continue;
      seenKind.add(k); evRecent.push(e); if (evRecent.length >= 14) break;
    }
    evRecent.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : val(b) - val(a)));
    const byMonth = new Map();
    for (const e of ev) { const m = e.date.slice(0, 7); if (!byMonth.has(m)) byMonth.set(m, []); byMonth.get(m).push(e); }
    const timeline = [];
    for (const m of [...byMonth.keys()].sort()) {
      const lst = byMonth.get(m);
      for (const cat of ['시장', '자본', '부동산']) {
        const cs = lst.filter((e) => e.category === cat);
        if (cs.length) timeline.push(cs.reduce((a, b) => (val(b) > val(a) ? b : a)));
      }
    }
    timeline.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const kindMap = new Map(); for (const e of ev) kindMap.set(e.kind, (kindMap.get(e.kind) || 0) + 1);
    record = {
      count: events.count || ev.length, categories: events.categories || {}, range: events.range || {},
      recent: evRecent.map((e) => ({ date: e.date, category: e.category, kind: e.kind, title: e.title, sub: e.sub, value: e.value, url: e.url, src: e.src })),
      timeline: timeline.map((e) => ({ id: e.id, date: e.date, category: e.category, kind: e.kind, title: e.title, sub: e.sub, value: e.value, url: e.url, src: e.src })),
      kinds: [...kindMap.entries()].sort((a, b) => b[1] - a[1]),
      updated_at: events.updated_at || null,
      all: ev,
    };
  }

  /* ---------------------------------------------------------------- 오늘의 스토리 */
  let stories = [];
  let storyDate = null;
  if (storiesIdx && Array.isArray(storiesIdx.stories) && storiesIdx.stories.length) {
    storyDate = storiesIdx.stories.reduce((mx, s) => (s.date > mx ? s.date : mx), '');
    const dayFile = await opt('data/intel/stories/' + storyDate + '.json');
    const raw = Array.isArray(dayFile) && dayFile.length ? dayFile : storiesIdx.stories.filter((s) => s.date === storyDate);
    stories = raw.slice(0, 12).map((s) => ({ kind: s.kind, title: s.title, lede: s.lede || '', facts: (s.facts || []).slice(0, 3), entities: (s.entities || []).slice(0, 3), sources: (s.sources || []).map((x) => x.name).slice(0, 2), date: s.date }));
  }

  /* ---------------------------------------------------------------- prime_land */
  const primeOut = prime ? {
    updated_at: prime.updated_at,
    trades: (prime.top_trades_90d || []).filter((t) => String(t.code || '').startsWith('11')).slice(0, 10),
    highs: (prime.record_highs_30d || []).filter((t) => String(t.code || '').startsWith('11')).slice(0, 10),
    trades_all: prime.top_trades_90d || [], highs_all: prime.record_highs_30d || [],
  } : null;

  /* ---------------------------------------------------------------- people · aptmap · geo */
  const people = {};
  for (const [name, meta] of Object.entries((imgIdx && imgIdx.people) || {})) {
    const p = (peoplePhotos || {})[name] || {};
    people[name] = { f: meta.f, qid: meta.qid || null, desc: p.desc || '' };
  }
  const aptmap = (imgIdx && imgIdx.aptmap) || {};
  const guroDong = Array.isArray(dong11530) ? dong11530.map((d) => ({ n: d.name, cx: d.center[0], cy: d.center[1], rings: d.rings })) : [];

  /* ---------------------------------------------------------------- 검색 색인 */
  const search = [];
  const searcher = (t, n, s, v, u, c, href, logo) => search.push({ t, n, s, v, u, c, href, logo });
  for (const k of ['^KS11', '^KQ11', '^GSPC', '^IXIC', '^N225', '^HSI', 'GC=F', 'KRW=X', 'BTC-USD', '^TNX']) { const it = S.get(k); if (it) searcher('지표', it.name, it.y, it.last, it.unit, it.chg1d, '#/i/' + encodeURIComponent(it.y)); }
  for (const s of kr_stocks.slice(0, 18)) searcher('종목', s.name, s.y.split('.')[0], s.last, '원', s.chg1d, '#/s/' + encodeURIComponent(s.y), logoForCode(s.y.split('.')[0]));
  for (const s of us_stocks.slice(0, 10)) searcher('종목', s.name, s.y, s.last, '$', s.chg1d, '#/s/' + encodeURIComponent(s.y), s.logo);
  for (const c of complexes) searcher('단지', c.name, '구로구 ' + c.dong, c.med84, '만원/84㎡', null, '#/apt/11530/' + encodeURIComponent(c.name) + '/' + encodeURIComponent(c.dong));
  for (const x of seoulSorted.slice(0, 14)) searcher('지역', '서울 ' + x.name, x.code, x.p84_3, '만원/84㎡', x.ppy3_yoy, '#/hood');
  for (const d of discMix.slice(0, 8)) searcher('공시', d.corp, d.tag, d.cap_eok, '억원(시총)', null, '#/flow');
  for (const [name, p] of Object.entries(people)) searcher('인물', name, p.desc, null, '', null, '#/flow');

  return {
    meta: {
      market_asof: snap.updated_at, disclosure_asof: disc && disc.updated_at, trade_asof: rs.updated_at,
      rent_asof: rent && rent.updated_at, law_asof: reLaws && reLaws.generated_at, alerts_asof: alerts && alerts.generated_at,
      events_asof: events && events.updated_at, story_date: storyDate, ls_updated: lsIndex && lsIndex.updated,
      interest_date: graph && graph.date, dev_as_of: dev && (dev.as_of || dev.updated_at), lawyers_updated: lawyers && lawyers.updated_at,
    },
    market: {
      snap, S,
      indices: itemsByY(SYM.IND), commodities: itemsByY(SYM.COM), fx: itemsByY(SYM.FX), rates: itemsByY(SYM.RATE), crypto: itemsByY(SYM.CRY), ratios: itemsByY(SYM.RATIO),
      kr_stocks, us_stocks, kr_etf, us_etf, hist,
      counts: { universe: universeCount, snapshot_items: snap.count || (snap.items || []).length },
    },
    realestate: {
      seoul: seoulSorted, seoulByCode, stats: { seoul_p84_med, seoul_p84_avg, seoul_yoy_med, seoul_trades3, guro_trades3: guro ? guro.n3 : 0 },
      guro, guro_rent, seoul_rent_ratio_med, rent: rentRegions, complexes, guroDong, aptmap,
      cutoff3m, maxTradeDate, ls_updated: lsIndex && lsIndex.updated,
    },
    dev: devOut,
    capital: {
      disclosures: discMix, tags, disclosure_count: discItems.length, disclosure_updated: disc && disc.updated_at,
      insider_top, insider_count: insiderAll.length, major5, major5_count: majorAll.length,
      rich_top, rich_count: richPeople.length, rich_companies: rich && rich.companies_covered,
      lawyers: lawyersOut, graph,
      laws,
      logoForCode, logoForName,
    },
    record, stories, prime: primeOut, people, img: { items: imgItems, aptmap, people: (imgIdx && imgIdx.people) || {} },
    search,
  };
}

let dataPromise = null;
let currentParts = new Set();
let inflight = null;
const same = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

/**
 * 화면이 쓰는 자료를 읽는다. `need` 에 든 무거운 조각(universe·realestate·law·lawyers)만 더 받고,
 * 이미 받은 조각은 캐시에서 다시 만든다. 같은 D 객체를 제자리에서 갱신하므로 화면이 들고 있는 참조도 최신이 된다.
 * need 를 주지 않으면 전체(예전 동작과 같음).
 */
export function loadData(need) {
  const want = new Set([...currentParts, ...(need || LAZY_PARTS)]);
  if (dataPromise && same(want, currentParts)) return Promise.resolve(dataPromise);
  if (inflight) return inflight.then(() => loadData(need ? [...need] : undefined));
  inflight = (async () => {
    const nd = await build(want);
    if (dataPromise) Object.assign(dataPromise, nd); else dataPromise = nd;
    currentParts = want;
    return dataPromise;
  })();
  return inflight.finally(() => { inflight = null; });
}
