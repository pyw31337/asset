// 하루 한 번(알람 30분마다 점검) 내 크롬이 관심단지 화면을 열어 호가를 기록하고,
// 이 컴퓨터(다운로드/lets_listings)와 비공개 서버에 저장한다. 차단(429/403)되면 그날은 멈춘다.
import { kstDay, normalizeArticles, complexNoFromUrl, coveredFromUrl, extractComplexes, shape, extractMeta, mergeMeta } from './parse.js';

const CFG = {
  urlTemplate: 'https://new.land.naver.com/complexes/{no}',
  searchTemplate: 'https://new.land.naver.com/search?sk={q}',
  startHour: 8, discovery: true, enabled: true,
};
const MAX_RUNS_PER_DAY = 3;
const COMPLEX_TIMEOUT_MS = 150000;
const NOARTICLE_MS = 45000;

const sget = async (k) => (await chrome.storage.local.get(k))[k];
const sset = (o) => chrome.storage.local.set(o);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 서버 주소·수집 토큰은 설치 때 확장 폴더에 함께 놓은 config.local.json 에서 읽는다(직접 입력 없음).
let _srv = null;
async function server() {
  if (_srv) return _srv;
  try { const j = await (await fetch(chrome.runtime.getURL('config.local.json'))).json(); if (j.url && j.token) _srv = { url: j.url.replace(/\/+$/, ''), token: j.token }; } catch { /* 없음 */ }
  return _srv;
}
async function srv(path, opt = {}) {
  const c = await server();
  if (!c) throw new Error('config.local.json 이 없습니다');
  const r = await fetch(c.url + path, { ...opt, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.token } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
// 렛츠에셋에서 ★ 한 아파트 목록(서버가 보관). 네이버 단지 번호가 있는 것만 수집 대상.
async function getTargets() {
  try { const j = await srv('/api/targets'); await sset({ targets: j.items }); return j.items; }
  catch { return (await sget('targets')) || []; }
}
const getCfg = async () => ({ ...CFG, complexes: ((await sget('targets')) || []).filter((t) => t.complex_no).map((t) => ({ no: t.complex_no, name: t.apt })) });
const kstHour = () => +new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', hour12: false }).format(new Date());

let cur = null;        // 진행 중인 단지 수집 {tabId, no, arts, covered, gotList, resolve}
let running = false;
let lastDiag = 0;

async function badge(text, color) {
  await chrome.action.setBadgeText({ text });
  if (color) await chrome.action.setBadgeBackgroundColor({ color });
}

// ---------- 진단 로그 ----------
const redactUrl = (u) => {
  try {
    const x = new URL(u);
    const q = [...x.searchParams].map(([k, v]) => `${k}=${/user|member|token|email|auth|id$/i.test(k) ? '(생략)' : v.slice(0, 30)}`).join('&');
    return x.origin + x.pathname + (q ? '?' + q : '');
  } catch { return String(u).slice(0, 120); }
};
async function logDiscovery(url, status, body) {
  const cfg = await getCfg();
  if (!cfg.discovery) return;
  let path; try { path = new URL(url).pathname.replace(/\d{3,}/g, '#'); } catch { return; }
  const key = new URL(url).host + path;
  const disc = (await sget('disc')) || {};
  const e = disc[key] || { key, count: 0 };
  e.count += 1; e.status = status; e.last = redactUrl(url); e.at = new Date().toISOString();
  if (!e.shape) e.shape = shape(body);
  disc[key] = e;
  const keys = Object.keys(disc);
  if (keys.length > 150) delete disc[keys[0]];
  await sset({ disc });
  if (Date.now() - lastDiag > 60000) { lastDiag = Date.now(); srv('/api/diag', { method: 'POST', body: JSON.stringify({ entries: Object.values(disc) }) }).catch(() => {}); }
}

// ---------- 저장 ----------
async function upload(payload) {
  try { await srv('/api/ingest', { method: 'POST', body: JSON.stringify(payload) }); return { ok: true }; }
  catch (e) { return { ok: false, why: String(e.message || e).slice(0, 80) }; }
}
async function flushOutbox() {
  const box = (await sget('outbox')) || [];
  const left = [];
  for (const p of box) { const r = await upload(p); if (!r.ok) left.push(p); }
  await sset({ outbox: left.slice(-200) });
  return left.length;
}
const b64 = (s) => { const bytes = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(bin); };
async function writeArchive(day) {
  const arch = (await sget('arch:' + day)) || {};
  await chrome.downloads.download({
    url: 'data:application/json;base64,' + b64(JSON.stringify({ day, complexes: arch }, null, 1)),
    filename: `lets_listings/${day}.json`, conflictAction: 'overwrite', saveAs: false,
  }).catch(() => {});
}

// ---------- 수집 ----------
function openAndWait(url, ms) {
  return new Promise((resolve) => {
    chrome.tabs.create({ url, active: false }, (tab) => {
      const timer = setTimeout(() => finish('timeout'), ms);
      const finish = (reason) => { clearTimeout(timer); const c = cur; cur = null; chrome.tabs.remove(tab.id).catch(() => {}); resolve({ reason, c }); };
      cur.tabId = tab.id; cur.finish = finish;
      cur.watch = setTimeout(() => { if (cur && !cur.gotList) finish('noarticles'); }, NOARTICLE_MS);
    });
  });
}

async function crawlOne(c, cfg, day) {
  // 진단으로 확인: '/complexes/번호' 만 열면 단지 화면이 매물 목록을 부르지 않는 경우가 있었다(이름 검색 화면은 불렀다).
  // 지도 위치가 붙은 주소로 먼저 열고, 목록이 안 오면 이름 검색 화면으로 한 번 더 연다.
  const urls = [
    cfg.urlTemplate.replace('{no}', c.no) + '?ms=37.5,127.0,16&a=APT:ABYG:JGC&e=RETAIL#lets-crawl',
    cfg.searchTemplate.replace('{q}', encodeURIComponent(c.name || c.no)) + '#lets-crawl',
  ];
  let reason = 'noarticles', st = null, tried = 0;
  for (const url of urls) {
    cur = { no: c.no, arts: new Map(), covered: new Set(), gotList: false, tabId: null, name: c.name, meta: st?.meta || null };
    ({ reason, c: st } = await openAndWait(url, COMPLEX_TIMEOUT_MS)); tried += 1;
    if (reason !== 'noarticles' && reason !== 'timeout') break;
    if (st?.gotList) break;
    await sleep(6000 + Math.random() * 6000);
  }
  const articles = st ? [...st.arts.values()].map(({ complexNo, ...a }) => a) : [];
  const payload = {
    day, complexNo: c.no, name: c.name || c.no, complete: reason === 'end' && !!st?.gotList,
    covered: st ? [...st.covered] : [], articles, meta: st?.meta || null, tried,
  };
  return { reason, payload };
}

const normName = (x) => String(x || '').replace(/\s|아파트|\(.*?\)/g, '').toLowerCase();
async function resolveOne(t) {
  cur = { resolve: true, found: [], urls: [], arts: new Map(), covered: new Set(), gotList: true, tabId: null };
  const { c } = await openAndWait(CFG.searchTemplate.replace('{q}', encodeURIComponent(t.q || t.apt)), 22000);
  const want = normName(t.q || t.apt);
  const found = (c?.found || []).filter((f, i, a) => a.findIndex((g) => g.no === f.no) === i);
  const score = (f) => (normName(f.name) === want ? 3 : normName(f.name).includes(want) || want.includes(normName(f.name)) ? 1 : 0);
  const best = found.map((f) => ({ f, s: score(f) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)[0];
  let no = best?.f.no;
  if (!no) for (const u of c?.urls || []) { const n = complexNoFromUrl(u); if (n) { no = n; break; } }
  if (no) await srv('/api/targets/map', { method: 'POST', body: JSON.stringify({ key: t.key, complex_no: no }) }).catch(() => {});
}

async function runCrawl(manual = false) {
  if (running) return;
  running = true;
  const ka = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
  try {
    const cfg = await getCfg();
    const day = kstDay();
    let st = (await sget('run')) || {};
    if (st.day !== day) st = { day, done: {}, runs: 0, errors: {} };
    st.runs += 1; st.lastRunAt = Date.now(); st.status = 'running';
    await sset({ run: st }); await badge('…', '#1d4ed8');

    const targets = await getTargets();
    st.tried ||= {};
    for (const t of targets.filter((x) => !x.complex_no && st.tried[x.key] !== day).slice(0, 8)) {
      await resolveOne(t); st.tried[t.key] = day; await sset({ run: st }); await sleep(8000 + Math.random() * 8000);
    }
    await getTargets();
    const list = (await getCfg()).complexes.filter((c) => !st.done[c.no]);
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const { reason, payload } = await crawlOne(c, cfg, day);
      if (reason === 'blocked') {
        st.status = 'blocked'; st.blockedUntil = Date.now() + 6 * 3600 * 1000; st.errors[c.no] = 'blocked';
        await sset({ run: st }); await badge('!', '#dc2626'); break;
      }
      // 실행 결과를 서버 진단에 남긴다(왜 안 모였는지 원격으로 확인하기 위함 — 값이 아닌 상태만)
      srv('/api/diag', { method: 'POST', body: JSON.stringify({ entries: [{ key: 'run:' + c.no, reason, tried: payload.tried, complete: payload.complete, articles: payload.articles.length, covered: payload.covered, meta: !!payload.meta, day }] }) }).catch(() => {});
      if (payload.complete) {
        const up = await upload(payload);
        if (!up.ok) { const box = (await sget('outbox')) || []; box.push(payload); await sset({ outbox: box.slice(-200) }); }
        const arch = (await sget('arch:' + day)) || {}; arch[c.no] = payload; await sset({ ['arch:' + day]: arch });
        st.done[c.no] = { n: payload.articles.length, at: new Date().toISOString(), uploaded: up.ok };
        delete st.errors[c.no];
      } else {
        st.errors[c.no] = reason;
      }
      await sset({ run: st });
      if (i < list.length - 1) await sleep(20000 + Math.random() * 25000);
    }
    await writeArchive(day);
    if (st.status !== 'blocked') {
      const fails = (await getCfg()).complexes.filter((c) => !st.done[c.no]).length;
      st.status = fails ? 'partial' : 'ok';
      await sset({ run: st });
      await badge(fails ? '!' : '', fails ? '#d97706' : undefined);
    }
    await flushOutbox();
  } finally { clearInterval(ka); running = false; cur = null; }
}

async function tick() {
  if (running) return;
  const cfg = await getCfg();
  if (!cfg.enabled) return;
  await flushOutbox();
  await getTargets();
  const day = kstDay();
  let st = (await sget('run')) || {};
  if (st.day !== day) st = { day, done: {}, runs: 0, errors: {} };
  if (st.blockedUntil && st.blockedUntil > Date.now()) return;
  if (kstHour() < cfg.startHour) return;
  const cfg2 = await getCfg();
  const unresolved = ((await sget('targets')) || []).some((t) => !t.complex_no && (st.tried || {})[t.key] !== day);
  if (cfg2.complexes.every((c) => st.done[c.no]) && !unresolved) return;
  if (st.runs >= MAX_RUNS_PER_DAY) { await badge('!', '#d97706'); return; }
  if (st.runs > 0 && Date.now() - (st.lastRunAt || 0) < 2 * 3600 * 1000) return;
  await runCrawl();
}

// ---------- 메시지 ----------
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  (async () => {
    if (m.kind === 'page') {
      if (m.type === 'cap') {
        // ⚠️ 진단 기록(await)보다 먼저 동기로 처리한다. 'done' 메시지가 바로 뒤따라 와서 cur 를 비우면
        // 방금 받은 매물이 버려졌다(진단: reason=end, articles=0).
        const logP = logDiscovery(m.url, m.status, m.body);
        if (cur?.resolve && sender.tab?.id === cur.tabId) { cur.found.push(...extractComplexes(m.body)); cur.urls.push(m.page); }
        else if (cur && sender.tab?.id === cur.tabId) {
          cur.meta = mergeMeta(cur.meta, extractMeta(m.body));
          const list = normalizeArticles(m.body, cur.no);
          if (list.length || /articles|article\/list/.test(m.url)) {
            cur.gotList = true; clearTimeout(cur.watch);
            coveredFromUrl(m.url).forEach((t) => cur.covered.add(t));
            for (const a of list) cur.arts.set(a.no, a);
          }
        }
        await logP;
      } else if (m.type === 'done' && cur && sender.tab?.id === cur.tabId) {
        cur.finish(m.reason === 'end' || m.reason === 'maxpages' ? 'end' : m.reason);
      }
      return reply({ ok: true });
    }
    if (m.kind === 'refresh') { await getTargets(); return reply({ ok: true }); }
    if (m.kind === 'runNow') { runCrawl(true); return reply({ ok: true }); }
    if (m.kind === 'resetToday') { await sset({ run: { day: kstDay(), done: {}, runs: 0, errors: {} } }); return reply({ ok: true }); }
    if (m.kind === 'saveDiscovery') {
      const disc = (await sget('disc')) || {};
      await chrome.downloads.download({
        url: 'data:application/json;base64,' + b64(JSON.stringify({ at: new Date().toISOString(), entries: Object.values(disc) }, null, 1)),
        filename: 'lets_listings/discovery.json', conflictAction: 'overwrite', saveAs: false,
      });
      return reply({ ok: true, n: Object.keys(disc).length });
    }
    if (m.kind === 'status') {
      const t = (await sget('targets')) || []; const run = (await sget('run')) || {};
      return reply({ ok: true, srv: !!(await server()), targets: t, run, outbox: ((await sget('outbox')) || []).length });
    }
    reply({ ok: false });
  })();
  return true;
});

chrome.alarms.create('tick', { periodInMinutes: 30 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'tick') tick(); });
chrome.runtime.onStartup.addListener(() => setTimeout(tick, 60000));
chrome.runtime.onInstalled.addListener(() => setTimeout(tick, 5000));
