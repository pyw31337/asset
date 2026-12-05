// 렛츠에셋 · 관심단지 호가 추적 서버 (Cloudflare Worker + D1)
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

async function viewerOk(env, req) { return verifyToken(env.SESSION_SECRET, bearer(req)); }
async function ingestOk(env, req) { const t = bearer(req); return Boolean(env.INGEST_TOKEN && t && await safeEqual(t, env.INGEST_TOKEN)); }

async function login(env, req) {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  const now = Math.floor(Date.now() / 1000);
  // 시도 제한은 보조 장치 — 저장소(D1)가 한도·장애로 막혀도 로그인 자체는 돼야 한다.
  const row = await env.DB.prepare('SELECT n, at FROM login_fail WHERE ip=?1').bind(ip).first().catch(() => null);
  if (row && now - row.at < FAIL_WINDOW && row.n >= MAX_FAILS) return json(env, req, { error: '시도가 너무 많습니다. 잠시 후 다시 해 주세요.' }, 429);
  let pw = '';
  try { pw = String((await req.json()).password || ''); } catch { /* 빈 값 */ }
  if (!env.VIEW_PASSWORD || !pw || !(await safeEqual(pw, env.VIEW_PASSWORD))) {
    const fresh = !row || now - row.at >= FAIL_WINDOW;
    await env.DB.prepare('INSERT INTO login_fail(ip,n,at) VALUES(?1,1,?2) ON CONFLICT(ip) DO UPDATE SET n=?3, at=?2')
      .bind(ip, now, fresh ? 1 : row.n + 1).run().catch(() => {});
    return json(env, req, { error: '비밀번호가 맞지 않습니다.' }, 401);
  }
  await env.DB.prepare('DELETE FROM login_fail WHERE ip=?1').bind(ip).run().catch(() => {});
  return json(env, req, { token: await signToken(env.SESSION_SECRET, SESSION_TTL) });
}

async function ingest(env, req) {
  let body;
  try { body = await req.json(); } catch { return json(env, req, { error: 'bad json' }, 400); }
  const c = cleanIngest(body);
  if (!c) return json(env, req, { error: 'bad payload' }, 400);
  const { day, complexNo: no, articles } = c;
  const aj = JSON.stringify(articles);
  const sj = JSON.stringify(summarize(articles));
  const stmts = [
    env.DB.prepare(`INSERT INTO complex(no,name,addr,first_day,last_day) VALUES(?1,?2,?3,?4,?4)
      ON CONFLICT(no) DO UPDATE SET name=?2, addr=COALESCE(?3,addr), last_day=MAX(COALESCE(last_day,''),?4)`).bind(no, c.name, c.addr, day),
    env.DB.prepare(`INSERT INTO listing(no,complex_no,trade,area,area_sup,area_name,dong,floor,floor_total,dir,desc,realtor,confirm_ymd,
        first_day,last_day,status,first_price,last_price,min_price,max_price,rent)
      SELECT json_extract(value,'$.no'), ?2, json_extract(value,'$.trade'), json_extract(value,'$.area'), json_extract(value,'$.area_sup'),
        json_extract(value,'$.area_name'), json_extract(value,'$.dong'), json_extract(value,'$.floor'), json_extract(value,'$.floor_total'),
        json_extract(value,'$.dir'), json_extract(value,'$.desc'), json_extract(value,'$.realtor'), json_extract(value,'$.confirm_ymd'),
        ?3, ?3, 'active', json_extract(value,'$.price'), json_extract(value,'$.price'), json_extract(value,'$.price'), json_extract(value,'$.price'),
        json_extract(value,'$.rent')
      FROM json_each(?1) WHERE true
      ON CONFLICT(no) DO UPDATE SET status='active', gone_day=NULL,
        last_day=MAX(listing.last_day, excluded.last_day), first_day=MIN(listing.first_day, excluded.first_day),
        last_price=excluded.last_price, rent=excluded.rent,
        min_price=MIN(listing.min_price, excluded.last_price), max_price=MAX(listing.max_price, excluded.last_price),
        desc=COALESCE(excluded.desc, listing.desc), realtor=COALESCE(excluded.realtor, listing.realtor),
        floor=COALESCE(excluded.floor, listing.floor), dong=COALESCE(excluded.dong, listing.dong)`).bind(aj, no, day),
    env.DB.prepare(`INSERT OR REPLACE INTO obs(article_no,day,price,rent)
      SELECT json_extract(value,'$.no'), ?2, json_extract(value,'$.price'), json_extract(value,'$.rent') FROM json_each(?1)`).bind(aj, day),
    env.DB.prepare(`UPDATE complex SET molit_key=(SELECT key FROM target WHERE complex_no=?1)
      WHERE no=?1 AND EXISTS (SELECT 1 FROM target WHERE complex_no=?1)`).bind(no),
    env.DB.prepare('INSERT OR REPLACE INTO crawl_log(day,complex_no,n,complete,at,note) VALUES(?1,?2,?3,?4,?5,?6)')
      .bind(day, no, articles.length, c.complete ? 1 : 0, new Date().toISOString(), c.covered.join(',')),
  ];
  if (c.complete) {
    stmts.push(
      env.DB.prepare('DELETE FROM day_summary WHERE complex_no=?1 AND day=?2').bind(no, day),
      env.DB.prepare(`INSERT INTO day_summary(complex_no,day,trade,area_key,n,min,median,max)
        SELECT ?2, ?3, json_extract(value,'$.trade'), json_extract(value,'$.area_key'), json_extract(value,'$.n'),
          json_extract(value,'$.min'), json_extract(value,'$.median'), json_extract(value,'$.max') FROM json_each(?1)`).bind(sj, no, day),
    );
    // 이번 수집이 끝까지 돌았다면, 오늘 보이지 않는 매물은 사라진 것(수집한 거래유형만).
    for (const t of c.covered) {
      stmts.push(env.DB.prepare(`UPDATE listing SET status='gone', gone_day=?3 WHERE complex_no=?1 AND trade=?2 AND status='active' AND last_day<?3`).bind(no, t, day));
    }
  }
  await env.DB.batch(stmts);
  return json(env, req, { ok: true, n: articles.length });
}

// 렛츠에셋 ★ 목록을 통째로 맞춘다(없어진 것은 지우고, 이미 찾은 네이버 단지 번호는 유지)
async function putTargets(env, req) {
  let b; try { b = await req.json(); } catch { return json(env, req, { error: 'bad json' }, 400); }
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 200).map((x) => ({
    key: `${x.code}|${x.apt}|${x.umd || ''}`.slice(0, 120), code: String(x.code || '').slice(0, 10),
    apt: String(x.apt || '').slice(0, 60), umd: String(x.umd || '').slice(0, 30), region: String(x.region || '').slice(0, 30),
  })).filter((x) => /^\d{4,6}$/.test(x.code) && x.apt);
  const j = JSON.stringify(items);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM target WHERE key NOT IN (SELECT json_extract(value,\'$.key\') FROM json_each(?1))').bind(j),
    env.DB.prepare(`INSERT INTO target(key,code,apt,umd,region,updated)
      SELECT json_extract(value,'$.key'), json_extract(value,'$.code'), json_extract(value,'$.apt'), json_extract(value,'$.umd'), json_extract(value,'$.region'), ?2
      FROM json_each(?1) WHERE true
      ON CONFLICT(key) DO UPDATE SET region=excluded.region, updated=excluded.updated`).bind(j, new Date().toISOString()),
  ]);
  return json(env, req, { ok: true, n: items.length });
}
async function getTargets(env, req) {
  const r = await env.DB.prepare('SELECT key,code,apt,umd,region,complex_no FROM target ORDER BY apt').all();
  return json(env, req, { items: r.results });
}
async function mapTarget(env, req) {
  let b; try { b = await req.json(); } catch { return json(env, req, { error: 'bad json' }, 400); }
  if (!/^\d{3,12}$/.test(String(b.complex_no || ''))) return json(env, req, { error: 'bad complex_no' }, 400);
  await env.DB.prepare('UPDATE target SET complex_no=?2 WHERE key=?1').bind(String(b.key || ''), String(b.complex_no)).run();
  return json(env, req, { ok: true });
}
async function putDiag(env, req) {
  let b; try { b = await req.json(); } catch { return json(env, req, { error: 'bad json' }, 400); }
  const at = new Date().toISOString();
  const st = (Array.isArray(b.entries) ? b.entries : []).slice(0, 150).map((e) => env.DB.prepare('INSERT OR REPLACE INTO diag(key,at,body) VALUES(?1,?2,?3)')
    .bind(String(e.key || '').slice(0, 200), at, JSON.stringify(e).slice(0, 20000)));
  if (st.length) await env.DB.batch(st);
  return json(env, req, { ok: true, n: st.length });
}

async function overview(env, req) {
  const cx = await env.DB.prepare('SELECT no,name,addr,molit_key,first_day,last_day FROM complex ORDER BY name').all();
  const sum = await env.DB.prepare(`SELECT s.* FROM day_summary s JOIN (SELECT complex_no, MAX(day) d FROM day_summary GROUP BY complex_no) m
    ON s.complex_no=m.complex_no AND s.day=m.d`).all();
  const prev = await env.DB.prepare(`SELECT s.complex_no,s.trade,s.area_key,s.median,s.min,s.day FROM day_summary s
    WHERE s.day = (SELECT MAX(day) FROM day_summary x WHERE x.complex_no=s.complex_no AND x.trade=s.trade AND x.area_key=s.area_key AND x.day <= date((SELECT MAX(day) FROM day_summary y WHERE y.complex_no=s.complex_no),'-7 day'))`).all();
  const counts = await env.DB.prepare(`SELECT complex_no, status, COUNT(*) n FROM listing GROUP BY complex_no, status`).all();
  const log = await env.DB.prepare('SELECT MAX(day) day FROM crawl_log').first();
  const tg = await env.DB.prepare('SELECT key,apt,umd,region,complex_no FROM target ORDER BY apt').all();
  return json(env, req, { targets: tg.results, complexes: cx.results, latest: sum.results, week_ago: prev.results, counts: counts.results, last_crawl: log?.day || null });
}

async function series(env, req, url) {
  const q = url.searchParams;
  const r = await env.DB.prepare(`SELECT day,trade,area_key,n,min,median,max FROM day_summary WHERE complex_no=?1 ORDER BY day`).bind(q.get('complex') || '').all();
  return json(env, req, { rows: r.results });
}

async function listings(env, req, url) {
  const no = url.searchParams.get('complex') || '';
  const l = await env.DB.prepare('SELECT * FROM listing WHERE complex_no=?1 ORDER BY status, area, floor').bind(no).all();
  const o = await env.DB.prepare(`SELECT article_no, day, price, rent FROM obs WHERE article_no IN (SELECT no FROM listing WHERE complex_no=?1) ORDER BY article_no, day`).bind(no).all();
  const hist = {};
  for (const x of o.results) (hist[x.article_no] ||= []).push([x.day, x.price, x.rent]);
  return json(env, req, { listings: l.results, history: hist });
}

async function setMolit(env, req, no) {
  let b; try { b = await req.json(); } catch { return json(env, req, { error: 'bad json' }, 400); }
  const key = b.molit_key == null ? null : String(b.molit_key).slice(0, 120);
  await env.DB.prepare('UPDATE complex SET molit_key=?2 WHERE no=?1').bind(no, key).run();
  return json(env, req, { ok: true });
}

async function status(env, req) {
  const r = await env.DB.prepare('SELECT day,complex_no,n,complete,at,note FROM crawl_log WHERE day >= date(\'now\',\'-14 day\') ORDER BY day DESC, complex_no').all();
  return json(env, req, { rows: r.results });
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
