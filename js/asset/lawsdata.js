// 부동산 법안 원장(렛츠로 원장의 요약본) 접근 — 목록 색인은 한 번, 법안 상세는 조각 파일로 나중에.
// 자료: data/law/re_laws.json (색인) · data/law/re_laws/d<0..19>.json (상세) · data/law/re_laws_alerts.json (상단 알림)
// 만드는 곳: scripts/law/build_law_digest.py — 렛츠로(https://pyw31337.github.io/law)의 부동산 법안 원장을 읽는다.
const ROOT = new URL('../../', import.meta.url).href;
const INDEX_PATH = 'data/law/re_laws.json';
const ALERT_PATH = 'data/law/re_laws_alerts.json';
const SHARD_DIR = 'data/law/re_laws/';
const VOTE_PATH = 'data/law/re_votes.json';

const cache = new Map();

function grab(path, ms = 25000) {
  if (cache.has(path)) return cache.get(path);
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ac ? setTimeout(() => ac.abort(), ms) : 0;
  const p = fetch(ROOT + path, { cache: 'no-cache', signal: ac ? ac.signal : undefined }).then(async (r) => {
    if (!r.ok) throw Object.assign(new Error(`${path} ${r.status}`), { status: r.status });
    return r.json();
  }).catch((e) => {
    cache.delete(path);
    if (e && e.name === 'AbortError') e.timeout = true;
    throw e;
  }).finally(() => clearTimeout(timer));
  cache.set(path, p);
  return p;
}

export const STATUS = {
  '계류': '계류', '가결·공포 대기': '가결', '공포·시행': '공포·시행', '종료(폐기·철회)': '종료',
};
export const STATUS_TONE = {
  '계류': 'hold', '가결·공포 대기': 'pass', '공포·시행': 'live', '종료(폐기·철회)': 'end',
};

// 분야가 닿는 범위 — 법 내용을 지어내지 않고, 이 분야 법안이 손대는 곳만 말한다.
export const CAT_HINT = {
  '임대차·전세사기': '전월세 계약·보증금·갱신',
  '재건축·정비': '재건축·재개발 추진, 정비구역, 이주·보상',
  '세제': '보유세·거래세·상속·증여',
  '대출·금융': '주택담보대출·전세대출의 한도와 조건',
  '청약·분양': '청약 자격·당첨·분양 조건',
  '토지·허가': '토지 이용·개발행위 허가',
  '주택·주거': '주거 지원·주택 공급',
  '건축·시설': '건축 허가·안전·시설 기준',
  '기타 부동산': '부동산 거래·등기·관리',
};

const COLS = ['no', 'short', 'name', 'cat', 'gov', 'ministry', 'minister', 'status',
  'propose', 'proc', 'prom', 'eff', 'special', 'lawClass', 'cases', 'statuteEff', 'result'];

let pending = null;
let shardN = 20;   // build_law_digest.py 의 SHARDS 와 같아야 한다(색인을 읽으면 그 값으로 맞춘다)

export function lawIndex() {
  if (pending) return pending;
  pending = grab(INDEX_PATH).then((raw) => {
    const cols = raw.cols || COLS;
    const rows = (raw.bills || []).map((arr) => {
      const r = {};
      cols.forEach((k, i) => { r[k] = arr[i]; });
      r.special = !!r.special;
      r.cases = Number(r.cases) || 0;
      r.statusLabel = STATUS[r.status] || r.status || '—';
      // 최근 활동 = 발의·본회의·공포 중 가장 늦은 날짜. 시행일은 법이 된 뒤의 날짜라 따로 둔다
      // (20년 전 법이 내년 시행이라는 이유로 목록 맨 위에 오지 않게).
      r.recent = [r.proc, r.prom, r.propose].filter(Boolean).sort().pop() || '';
      r.hay = [r.name, r.short, r.cat, r.gov, r.ministry, r.minister, r.result].join(' ').toLowerCase();
      return r;
    });
    const byNo = new Map(rows.map((r) => [r.no, r]));
    const countBy = (key) => {
      const m = new Map();
      rows.forEach((r) => { const v = r[key] || ''; if (v) m.set(v, (m.get(v) || 0) + 1); });
      return [...m.entries()].sort((a, b) => b[1] - a[1]);
    };
    const shards = Math.max(1, Number(raw.shards) || 20);
    shardN = shards;
    return {
      schema: raw.schema, generatedAt: raw.generated_at, source: raw.source,
      count: rows.length, rows, byNo, shards,
      cats: countBy('cat'), govs: countBy('gov'), ministries: countBy('ministry'), ministers: countBy('minister'),
    };
  }).catch((e) => { pending = null; throw e; });
  return pending;
}

function shardOf(no) {
  const digits = String(no || '').replace(/\D/g, '');
  return (digits ? Number(digits) : 0) % shardN;
}

// 법안 상세 — 요약문·처벌·계도·관련 판례. 조각 한 개를 받아 두고 같은 조각의 다른 법안은 바로 쓴다.
const shardCache = new Map();
export function lawDetail(no) {
  const key = String(no || '');
  if (!key) return Promise.resolve(null);
  const shardKey = shardOf(key);
  if (!shardCache.has(shardKey)) {
    const p = grab(`${SHARD_DIR}d${shardKey}.json`, 20000).catch((e) => { shardCache.delete(shardKey); throw e; });
    shardCache.set(shardKey, p);
  }
  return shardCache.get(shardKey).then((shard) => {
    const rec = (shard && shard.bills && shard.bills[key]) || null;
    if (!rec) return null;
    const cols = shard.cols || [];
    const out = {};
    cols.forEach((k, i) => { out[k] = rec[i]; });
    return out;
  });
}

// 본회의 표결(의원별 표결을 의안별로 집계) — scripts/law/collect_votes.py 가 국내 기기에서 만든다.
// 파일이 아직 없거나 못 읽으면 null(표결 칸만 빠진다).
let votePending = null;
export function lawVotes() {
  if (!votePending) votePending = grab(VOTE_PATH, 15000).then((j) => (j && j.votes) || null).catch(() => null);
  return votePending;
}

let alertPending = null;
export function lawAlerts() {
  if (alertPending) return alertPending;
  alertPending = grab(ALERT_PATH, 12000).catch((e) => { alertPending = null; throw e; });
  return alertPending;
}

// ---------- 표기 도우미 ----------
export function stageLabel(it) {
  return { '시행 예정': '시행 예정', '시행': '시행', '가결': '가결', '공포': '공포', '발의': '발의' }[it.stage] || it.stage || '';
}

// LDS §27 — 날짜는 2026.12.17 (목). 요일은 실제 날짜에서 계산한다.
const DOW7 = ['일', '월', '화', '수', '목', '금', '토'];
export function krDate(iso) {
  if (!iso) return '—';
  const m = String(iso).match(/^(\d{4})[-.]?(\d{2})[-.]?(\d{2})/);
  if (!m) return String(iso);
  const w = DOW7[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  return `${m[1]}.${m[2]}.${m[3]} (${w})`;
}

export function lawUrl(no) { return `https://pyw31337.github.io/law/bills.html?no=${encodeURIComponent(no)}`; }
export function newsUrl(q) { return `https://pyw31337.github.io/news/?q=${encodeURIComponent(q || '부동산')}`; }
