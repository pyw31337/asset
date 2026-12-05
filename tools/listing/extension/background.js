// 하루 한 번(알람 30분마다 점검) 내 크롬이 관심단지 화면을 열어 호가를 기록하고,
// 이 컴퓨터(다운로드/lets_listings)와 비공개 서버에 저장한다. 차단(429/403)되면 그날은 멈춘다.
import { kstDay, normalizeArticles, complexNoFromUrl, coveredFromUrl, extractComplexes, shape } from './parse.js';

const DEFAULTS = {
  enabled: true, ingestUrl: '', ingestToken: '', complexes: [],
  urlTemplate: 'https://new.land.naver.com/complexes/{no}', favoritesUrl: '',
  startHour: 8, discovery: true,
};
const MAX_RUNS_PER_DAY = 3;
const COMPLEX_TIMEOUT_MS = 150000;
const NOARTICLE_MS = 45000;

const sget = async (k) => (await chrome.storage.local.get(k))[k];
const sset = (o) => chrome.storage.local.set(o);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const getCfg = async () => ({ ...DEFAULTS, ...(await sget('cfg') || {}) });
const kstHour = () => +new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', hour12: false }).format(new Date());

let cur = null;        // 진행 중인 단지 수집 {tabId, no, arts, covered, gotList, resolve}
let running = false;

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
}

// ---------- 저장 ----------
async function upload(payload) {
  const cfg = await getCfg();
  if (!cfg.ingestUrl || !cfg.ingestToken) return { ok: false, why: '서버 주소·수집 토큰이 비었습니다' };
  try {
    const r = await fetch(cfg.ingestUrl.replace(/\/+$/, '') + '/api/ingest', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.ingestToken }, body: JSON.stringify(payload),
    });
    if (!r.ok) return { ok: false, why: 'HTTP ' + r.status };
    return { ok: true };
  } catch (e) { return { ok: false, why: String(e).slice(0, 80) }; }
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
async function mergeComplexes(found, auto = true) {
  if (!found.length) return;
  const cfg = await getCfg();
  const have = new Map(cfg.complexes.map((c) => [c.no, c]));
  let changed = false;
  for (const c of found) if (!have.has(c.no)) { have.set(c.no, { ...c, auto }); changed = true; }
  if (changed) await sset({ cfg: { ...cfg, complexes: [...have.values()] } });
}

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
  cur = { no: c.no, arts: new Map(), covered: new Set(), gotList: false, tabId: null, name: c.name };
  const url = cfg.urlTemplate.replace('{no}', c.no) + '#lets-crawl';
  const { reason, c: st } = await openAndWait(url, COMPLEX_TIMEOUT_MS);
  const articles = st ? [...st.arts.values()].map(({ complexNo, ...a }) => a) : [];
  const payload = {
    day, complexNo: c.no, name: c.name || c.no, complete: reason === 'end' && !!st?.gotList,
    covered: st ? [...st.covered] : [], articles,
  };
  return { reason, payload };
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

    if (cfg.favoritesUrl && st.favDay !== day) {
      cur = { favorites: true, arts: new Map(), covered: new Set(), gotList: true };
      await openAndWait(cfg.favoritesUrl, 25000);
      st.favDay = day; await sset({ run: st });
    }
    const list = (await getCfg()).complexes.filter((c) => !st.done[c.no]);
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const { reason, payload } = await crawlOne(c, cfg, day);
      if (reason === 'blocked') {
        st.status = 'blocked'; st.blockedUntil = Date.now() + 6 * 3600 * 1000; st.errors[c.no] = 'blocked';
        await sset({ run: st }); await badge('!', '#dc2626'); break;
      }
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
  if (!cfg.enabled || !cfg.complexes.length) return;
  await flushOutbox();
  const day = kstDay();
  let st = (await sget('run')) || {};
  if (st.day !== day) st = { day, done: {}, runs: 0, errors: {} };
  if (st.blockedUntil && st.blockedUntil > Date.now()) return;
  if (kstHour() < cfg.startHour) return;
  if (cfg.complexes.every((c) => st.done[c.no])) return;
  if (st.runs >= MAX_RUNS_PER_DAY) { await badge('!', '#d97706'); return; }
  if (st.runs > 0 && Date.now() - (st.lastRunAt || 0) < 2 * 3600 * 1000) return;
  await runCrawl();
}

// ---------- 메시지 ----------
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  (async () => {
    if (m.kind === 'page') {
      if (m.type === 'cap') {
        await logDiscovery(m.url, m.status, m.body);
        if (/favorite|interest|bookmark|wish|like/i.test(m.url)) await mergeComplexes(extractComplexes(m.body));
        if (cur && sender.tab?.id === cur.tabId && !cur.favorites) {
          const list = normalizeArticles(m.body, cur.no);
          if (list.length || /articles|article\/list/.test(m.url)) {
            cur.gotList = true; clearTimeout(cur.watch);
            coveredFromUrl(m.url).forEach((t) => cur.covered.add(t));
            for (const a of list) cur.arts.set(a.no, a);
          }
        }
      } else if (m.type === 'done' && cur && sender.tab?.id === cur.tabId) {
        cur.finish(m.reason === 'end' || m.reason === 'maxpages' ? 'end' : m.reason);
      }
      return reply({ ok: true });
    }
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
    if (m.kind === 'testUpload') {
      const r = await upload({ day: kstDay(), complexNo: '1', name: '연결 확인', complete: false, covered: [], articles: [] });
      return reply(r);
    }
    reply({ ok: false });
  })();
  return true;
});

chrome.alarms.create('tick', { periodInMinutes: 30 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'tick') tick(); });
chrome.runtime.onStartup.addListener(() => setTimeout(tick, 60000));
chrome.runtime.onInstalled.addListener(() => setTimeout(tick, 5000));
