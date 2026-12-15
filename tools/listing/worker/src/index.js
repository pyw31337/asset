// 렛츠에셋 · 관심단지 호가 추적 서버 (Cloudflare Worker + R2)
// 저장소를 D1 이 아닌 R2(JSON 파일)로 쓴다 — 같은 계정의 다른 서비스가 D1 무료 한도를 다 써도 영향받지 않는다.
// 수집 확장 → POST /api/ingest (수집 토큰) · 열람 화면 → 로그인 후 GET /api/* (세션 토큰). 둘 다 서버가 검증한다.
import { cleanIngest, summarize, signToken, verifyToken, safeEqual } from './lib.js';

const SESSION_TTL = 30 * 24 * 3600;
const MAX_FAILS = 8;
const FAIL_WINDOW = 15 * 60;

const cors = (env, req) => {
  const o = req.headers.get('Origin');
  const ok = o && (o === env.ALLOW_ORIGIN || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o));
  return {
    'Access-Control-Allow-Origin': ok ? o : env.ALLOW_ORIGIN,
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
};
const json = (env, req, data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(env, req) } });
const bearer = (req) => (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
const viewerOk = (env, req) => verifyToken(env.SESSION_SECRET, bearer(req));
const ingestOk = async (env, req) => { const t = bearer(req); return Boolean(env.INGEST_TOKEN && t && await safeEqual(t, env.INGEST_TOKEN)); };

// ---------- R2 JSON 도우미 (낙관적 잠금: etag 가 바뀌었으면 다시 읽어 합친다) ----------
async function getJ(env, key) {
  const o = await env.BUCKET.get(key);
  return o ? { data: await o.json(), etag: o.etag } : { data: null, etag: null };
}
async function update(env, key, init, fn) {
  for (let i = 0; i < 6; i++) {
    const { data, etag } = await getJ(env, key);
    const next = fn(data ?? init()) ?? data;
    const r = await env.BUCKET.put(key, JSON.stringify(next), { httpMetadata: { contentType: 'application/json' }, ...(etag ? { onlyIf: { etagMatches: etag } } : {}) });
    if (r) return next;
  }
  throw new Error('저장 충돌: ' + key);
}
const dayAdd = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// ---------- 로그인 ----------
async function login(env, req) {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  const now = Math.floor(Date.now() / 1000);
  // 시도 제한은 보조 장치 — 저장소 장애여도 비밀번호 검증 자체는 한다.
  const fails = (await getJ(env, 'auth/fails.json').catch(() => ({ data: null }))).data || {};
  const row = fails[ip];
  if (row && now - row.at < FAIL_WINDOW && row.n >= MAX_FAILS) return json(env, req, { error: '시도가 너무 많습니다. 잠시 후 다시 해 주세요.' }, 429);
  let pw = '';
  try { pw = String((await req.json()).password || ''); } catch { /* 빈 값 */ }
  if (!env.VIEW_PASSWORD || !pw || !(await safeEqual(pw, env.VIEW_PASSWORD))) {
    const fresh = !row || now - row.at >= FAIL_WINDOW;
    await update(env, 'auth/fails.json', () => ({}), (f) => {
      for (const k of Object.keys(f)) if (now - f[k].at >= FAIL_WINDOW) delete f[k];
      f[ip] = { n: fresh ? 1 : (f[ip]?.n || 0) + 1, at: now };
      return f;
    }).catch(() => {});
    return json(env, req, { error: '비밀번호가 맞지 않습니다.' }, 401);
  }
  if (row) await update(env, 'auth/fails.json', () => ({}), (f) => { delete f[ip]; return f; }).catch(() => {});
  return json(env, req, { token: await signToken(env.SESSION_SECRET, SESSION_TTL) });
}

// ---------- 수집 ----------
const newComplex = (no) => ({ no, name: no, addr: null, molit_key: null, first_day: null, last_day: null, listings: {}, summary: [] });

function applyIngest(cx, c) {
  const { day } = c;
  cx.name = c.name; if (c.addr) cx.addr = c.addr;
  if (c.meta) cx.meta = { photos: c.meta.photos.length ? c.meta.photos : cx.meta?.photos || [], plans: c.meta.plans.length ? c.meta.plans : cx.meta?.plans || [], facts: { ...(cx.meta?.facts || {}), ...c.meta.facts }, at: day };
  cx.first_day = !cx.first_day || day < cx.first_day ? day : cx.first_day;
  cx.last_day = !cx.last_day || day > cx.last_day ? day : cx.last_day;
  const seen = new Set();
  for (const a of c.articles) {
    seen.add(a.no);
    let l = cx.listings[a.no];
    if (!l) {
      l = cx.listings[a.no] = { no: a.no, complex_no: cx.no, trade: a.trade, area: a.area, area_sup: a.area_sup, area_name: a.area_name, dong: a.dong,
        floor: a.floor, floor_total: a.floor_total, dir: a.dir, desc: a.desc, realtor: a.realtor, confirm_ymd: a.confirm_ymd, rent: a.rent,
        first_day: day, last_day: day, status: 'active', gone_day: null, first_price: a.price, last_price: a.price, min_price: a.price, max_price: a.price, h: [[day, a.price, a.rent]] };
      continue;
    }
    l.status = 'active'; l.gone_day = null;
    l.first_day = day < l.first_day ? day : l.first_day;
    if (day >= l.last_day) {
      l.last_day = day; l.last_price = a.price; l.rent = a.rent;
      l.desc = a.desc ?? l.desc; l.realtor = a.realtor ?? l.realtor; l.floor = a.floor ?? l.floor; l.dong = a.dong ?? l.dong;
      const lastH = l.h[l.h.length - 1];
      if (!lastH || lastH[1] !== a.price || lastH[2] !== a.rent) l.h.push([day, a.price, a.rent]);
    }
    l.min_price = Math.min(l.min_price, a.price); l.max_price = Math.max(l.max_price, a.price);
  }
  if (c.complete) {
    cx.summary = cx.summary.filter((r) => r.day !== day);
    for (const r of summarize(c.articles)) cx.summary.push({ day, ...r });
    cx.summary.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    for (const l of Object.values(cx.listings)) {
      if (c.covered.includes(l.trade) && l.status === 'active' && l.last_day < day && !seen.has(l.no)) { l.status = 'gone'; l.gone_day = day; }
    }
  }
  return cx;
}

function indexEntry(cx) {
  const days = cx.summary.map((r) => r.day);
  const maxDay = days.length ? days.reduce((a, b) => (a > b ? a : b)) : null;
  const latest = maxDay ? cx.summary.filter((r) => r.day === maxDay) : [];
  const cut = maxDay ? dayAdd(maxDay, -7) : null;
  const week = [];
  for (const r of latest) {
    const prev = cx.summary.filter((x) => x.trade === r.trade && x.area_key === r.area_key && x.day <= cut).pop();
    if (prev) week.push(prev);
  }
  const counts = { active: 0, gone: 0 };
  for (const l of Object.values(cx.listings)) counts[l.status] += 1;
  return { no: cx.no, name: cx.name, addr: cx.addr, molit_key: cx.molit_key, first_day: cx.first_day, last_day: cx.last_day, latest, week_ago: week, counts };
}

async function ingest(env, req) {
  let body;
  try { body = await req.json(); } catch { return json(env, req, { error: 'bad json' }, 400); }
  const c = cleanIngest(body);
  if (!c) return json(env, req, { error: 'bad payload' }, 400);
  const targets = (await getJ(env, 'targets.json')).data?.items || [];
  const tg = targets.find((t) => t.complex_no === c.complexNo);
  const cx = await update(env, `complex/${c.complexNo}.json`, () => newComplex(c.complexNo), (x) => {
    applyIngest(x, c);
    if (tg) x.molit_key = tg.key;
    return x;
  });
  await update(env, 'index.json', () => ({ complexes: {}, crawl: [] }), (ix) => {
    ix.complexes[cx.no] = indexEntry(cx);
    ix.crawl = ix.crawl.filter((r) => !(r.day === c.day && r.complex_no === cx.no));
    ix.crawl.push({ day: c.day, complex_no: cx.no, n: c.articles.length, complete: c.complete ? 1 : 0, at: new Date().toISOString(), note: c.covered.join(',') });
    const cut = dayAdd(c.day, -14);
    ix.crawl = ix.crawl.filter((r) => r.day >= cut);
    return ix;
  });
  return json(env, req, { ok: true, n: c.articles.length });
}

// ---------- 열람 ----------
async function overview(env, req) {
  const ix = (await getJ(env, 'index.json')).data || { complexes: {}, crawl: [] };
  const targets = (await getJ(env, 'targets.json')).data?.items || [];
  const es = Object.values(ix.complexes).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const last = ix.crawl.reduce((m, r) => (r.day > m ? r.day : m), '');
  return json(env, req, {
    targets, last_crawl: last || null,
    complexes: es.map(({ no, name, addr, molit_key, first_day, last_day }) => ({ no, name, addr, molit_key, first_day, last_day })),
    latest: es.flatMap((e) => e.latest.map((r) => ({ complex_no: e.no, ...r }))),
    week_ago: es.flatMap((e) => e.week_ago.map((r) => ({ complex_no: e.no, ...r }))),
    counts: es.flatMap((e) => ['active', 'gone'].map((s) => ({ complex_no: e.no, status: s, n: e.counts[s] }))),
  });
}
async function loadComplex(env, no) { return /^\d{1,12}$/.test(no || '') ? (await getJ(env, `complex/${no}.json`)).data : null; }
async function series(env, req, url) {
  const cx = await loadComplex(env, url.searchParams.get('complex'));
  return json(env, req, { rows: cx ? cx.summary : [] });
}
async function listings(env, req, url) {
  const cx = await loadComplex(env, url.searchParams.get('complex'));
  const ls = cx ? Object.values(cx.listings) : [];
  const history = {};
  const out = ls.map(({ h, ...l }) => {
    const pts = h.map((p) => [p[0], p[1], p[2]]);
    const end = l.status === 'gone' ? l.last_day : l.last_day; // 마지막으로 본 날까지 계단을 이어 그린다
    if (pts.length && pts[pts.length - 1][0] < end) pts.push([end, pts[pts.length - 1][1], pts[pts.length - 1][2]]);
    history[l.no] = pts;
    return l;
  }).sort((a, b) => (a.status < b.status ? -1 : a.status > b.status ? 1 : (a.area || 0) - (b.area || 0) || (a.floor || 0) - (b.floor || 0)));
  return json(env, req, { listings: out, history, meta: cx?.meta || null });
}
async function status(env, req) {
  const ix = (await getJ(env, 'index.json')).data || { crawl: [] };
  return json(env, req, { rows: [...ix.crawl].sort((a, b) => (a.day < b.day ? 1 : -1)) });
}

// ---------- 수집 대상(렛츠에셋 ★) ----------
async function putTargets(env, req) {
  let b; try { b = await req.json(); } catch { return json(env, req, { error: 'bad json' }, 400); }
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 200).map((x) => ({
    key: `${x.code}|${x.apt}|${x.umd || ''}`.slice(0, 120), code: String(x.code || '').slice(0, 10),
    apt: String(x.apt || '').slice(0, 60), umd: String(x.umd || '').slice(0, 30), region: String(x.region || '').slice(0, 30), q: String(x.q || '').slice(0, 60),
  })).filter((x) => /^\d{4,6}$/.test(x.code) && x.apt);
  await update(env, 'targets.json', () => ({ items: [] }), (t) => {
    const had = new Map(t.items.map((x) => [x.key, x.complex_no]));
    return { items: items.map((x) => ({ ...x, complex_no: had.get(x.key) || null })) };
  });
  return json(env, req, { ok: true, n: items.length });
}
async function getTargets(env, req) {
  const items = (await getJ(env, 'targets.json')).data?.items || [];
  return json(env, req, { items: [...items].sort((a, b) => a.apt.localeCompare(b.apt, 'ko')) });
}
async function mapTarget(env, req) {
  let b; try { b = await req.json(); } catch { return json(env, req, { error: 'bad json' }, 400); }
  const no = String(b.complex_no || '');
  if (!/^\d{3,12}$/.test(no)) return json(env, req, { error: 'bad complex_no' }, 400);
  await update(env, 'targets.json', () => ({ items: [] }), (t) => { const x = t.items.find((i) => i.key === String(b.key || '')); if (x) x.complex_no = no; return t; });
  return json(env, req, { ok: true });
}
async function putDiag(env, req) {
  let b; try { b = await req.json(); } catch { return json(env, req, { error: 'bad json' }, 400); }
  const at = new Date().toISOString();
  const entries = (Array.isArray(b.entries) ? b.entries : []).slice(0, 150);
  await update(env, 'diag.json', () => ({}), (d) => { for (const e of entries) d[String(e.key || '').slice(0, 200)] = { at, ...e }; return d; });
  return json(env, req, { ok: true, n: entries.length });
}
async function setMolit(env, req, no) {
  let b; try { b = await req.json(); } catch { return json(env, req, { error: 'bad json' }, 400); }
  const key = b.molit_key == null ? null : String(b.molit_key).slice(0, 120);
  if (!(await loadComplex(env, no))) return json(env, req, { error: 'not found' }, 404);
  const cx = await update(env, `complex/${no}.json`, () => newComplex(no), (x) => { x.molit_key = key; return x; });
  await update(env, 'index.json', () => ({ complexes: {}, crawl: [] }), (ix) => { ix.complexes[no] = indexEntry(cx); return ix; });
  return json(env, req, { ok: true });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) });
    try {
      if (url.pathname === '/api/health') return json(env, req, { ok: true });
      if (url.pathname === '/api/login' && req.method === 'POST') return await login(env, req);
      if (url.pathname === '/api/ingest' && req.method === 'POST') {
        return (await ingestOk(env, req)) ? await ingest(env, req) : json(env, req, { error: 'unauthorized' }, 401);
      }
      if (url.pathname === '/api/targets' && req.method === 'GET' && (await ingestOk(env, req))) return await getTargets(env, req);
      if ((url.pathname === '/api/targets/map' || url.pathname === '/api/diag') && req.method === 'POST') {
        if (!(await ingestOk(env, req))) return json(env, req, { error: 'unauthorized' }, 401);
        return url.pathname === '/api/diag' ? await putDiag(env, req) : await mapTarget(env, req);
      }
      if (!(await viewerOk(env, req))) return json(env, req, { error: 'unauthorized' }, 401);
      if (url.pathname === '/api/targets' && req.method === 'PUT') return await putTargets(env, req);
      if (url.pathname === '/api/targets' && req.method === 'GET') return await getTargets(env, req);
      if (url.pathname === '/api/overview') return await overview(env, req);
      if (url.pathname === '/api/series') return await series(env, req, url);
      if (url.pathname === '/api/listings') return await listings(env, req, url);
      if (url.pathname === '/api/status') return await status(env, req);
      const m = url.pathname.match(/^\/api\/complex\/(\d+)$/);
      if (m && req.method === 'PUT') return await setMolit(env, req, m[1]);
      return json(env, req, { error: 'not found' }, 404);
    } catch (e) {
      return json(env, req, { error: 'server', detail: String(e?.message || e).slice(0, 200) }, 500);
    }
  },
};
