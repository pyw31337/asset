import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../src/index.js';
import { parsePrice, summarize, cleanIngest, signToken, verifyToken } from '../src/lib.js';

// node:sqlite 를 D1 처럼 보이게 하는 얇은 껍데기
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const wrap = (sql) => {
    let args = [];
    const st = {
      bind: (...a) => { args = a; return st; },
      run: async () => { db.prepare(sql).run(...args); return { success: true }; },
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      first: async () => db.prepare(sql).get(...args) ?? null,
      _exec: () => db.prepare(sql).run(...args),
    };
    return st;
  };
  return { prepare: wrap, batch: async (ss) => { db.exec('BEGIN'); try { ss.forEach((s) => s._exec()); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } return []; }, _db: db };
}
const env = () => ({ DB: d1(), ALLOW_ORIGIN: 'https://pyw31337.github.io', VIEW_PASSWORD: 'pw-test', INGEST_TOKEN: 'ing-token', SESSION_SECRET: 'sess-secret' });
const call = (e, path, { method = 'GET', body, token } = {}) => worker.fetch(new Request('https://w.example' + path, {
  method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), Origin: 'https://pyw31337.github.io' },
  body: body ? JSON.stringify(body) : undefined }), e);
const art = (no, price, extra = {}) => ({ no, trade: 'A1', price, area: 84.97, area_sup: 112, floor: 10, floor_total: 25, dong: '103동', ...extra });

test('가격 문자열', () => {
  assert.equal(parsePrice('10억 5,000'), 105000);
  assert.equal(parsePrice('9억'), 90000);
  assert.equal(parsePrice('5,000'), 5000);
  assert.equal(parsePrice('11억2,500'), 112500);
  assert.equal(parsePrice(''), null);
  assert.equal(parsePrice('abc'), null);
});

test('요약: 면적 반올림 그룹별 최저·중위·최고', () => {
  const s = summarize([art('1001', 100000), art('1002', 110000), art('1003', 120000, { area: 59.9 })]);
  const a = s.find((x) => x.area_key === 85);
  assert.deepEqual([a.n, a.min, a.median, a.max], [2, 100000, 105000, 110000]);
  assert.equal(s.find((x) => x.area_key === 60).n, 1);
});

test('토큰 서명·만료', async () => {
  const t = await signToken('k', 60, 1000);
  assert.equal(await verifyToken('k', t, 2000), true);
  assert.equal(await verifyToken('k', t, 100000), false);
  assert.equal(await verifyToken('other', t, 2000), false);
  assert.equal(await verifyToken('k', t.slice(0, -2) + 'xx', 2000), false);
});

test('인증: 수집 토큰 없이는 쓰기 거부, 로그인 없이는 읽기 거부', async () => {
  const e = env();
  assert.equal((await call(e, '/api/ingest', { method: 'POST', body: {} })).status, 401);
  assert.equal((await call(e, '/api/overview')).status, 401);
  assert.equal((await call(e, '/api/overview', { token: 'ing-token' })).status, 401); // 수집 토큰은 열람에 못 씀
  const bad = await call(e, '/api/login', { method: 'POST', body: { password: 'nope' } });
  assert.equal(bad.status, 401);
  const ok = await call(e, '/api/login', { method: 'POST', body: { password: 'pw-test' } });
  assert.equal(ok.status, 200);
  const { token } = await ok.json();
  assert.equal((await call(e, '/api/overview', { token })).status, 200);
  assert.equal((await call(e, '/api/ingest', { method: 'POST', token, body: {} })).status, 401); // 열람 토큰은 수집에 못 씀
});

test('로그인 시도 제한', async () => {
  const e = env();
  for (let i = 0; i < 8; i++) await call(e, '/api/login', { method: 'POST', body: { password: 'x' } });
  assert.equal((await call(e, '/api/login', { method: 'POST', body: { password: 'pw-test' } })).status, 429);
});

test('수집 → 호가 추이 · 사라진 매물 · 재등장', async () => {
  const e = env();
  const ing = (day, arts, complete = true) => call(e, '/api/ingest', { method: 'POST', token: 'ing-token',
    body: { day, complexNo: '12345', name: '천왕역모아엘가', complete, covered: ['A1'], articles: arts } });
  assert.equal((await ing('2026-12-01', [art('1001', 100000), art('1002', 110000)])).status, 200);
  assert.equal((await ing('2026-12-02', [art('1001', 98000), art('1002', 110000), art('1003', 105000)])).status, 200);
  assert.equal((await ing('2026-12-03', [art('1001', 98000), art('1003', 105000)])).status, 200); // 1002 사라짐
  const { token } = await (await call(e, '/api/login', { method: 'POST', body: { password: 'pw-test' } })).json();
  const L = await (await call(e, '/api/listings?complex=12345', { token })).json();
  const by = Object.fromEntries(L.listings.map((x) => [x.no, x]));
  assert.equal(by['1002'].status, 'gone');
  assert.equal(by['1002'].gone_day, '2026-12-03');
  assert.equal(by['1001'].status, 'active');
  assert.equal(by['1001'].first_price, 100000);
  assert.equal(by['1001'].last_price, 98000);
  assert.equal(by['1001'].min_price, 98000);
  assert.equal(by['1001'].max_price, 100000);
  assert.deepEqual(L.history['1001'].map((r) => r[1]), [100000, 98000, 98000]);
  const S = await (await call(e, '/api/series?complex=12345', { token })).json();
  assert.equal(S.rows.length, 3);
  assert.equal(S.rows[0].n, 2);
  assert.equal(S.rows[2].median, 101500);
  // 불완전 수집은 사라짐 처리·요약을 하지 않는다
  await ing('2026-12-04', [art('1001', 97000)], false);
  const L2 = await (await call(e, '/api/listings?complex=12345', { token })).json();
  assert.equal(L2.listings.find((x) => x.no === '1003').status, 'active');
  assert.equal((await (await call(e, '/api/series?complex=12345', { token })).json()).rows.length, 3);
  // 같은 날 두 번 올려도 중복 없음, 다시 나타나면 active
  await ing('2026-12-05', [art('1001', 97000), art('1002', 111000)]);
  await ing('2026-12-05', [art('1001', 97000), art('1002', 111000)]);
  const L3 = await (await call(e, '/api/listings?complex=12345', { token })).json();
  assert.equal(L3.listings.find((x) => x.no === '1002').status, 'active');
  assert.equal(L3.listings.find((x) => x.no === '1002').gone_day, null);
  assert.equal(L3.history['1001'].filter((r) => r[0] === '2026-12-05').length, 1);
});

test('잘못된 본문 거부 · 개요', async () => {
  const e = env();
  assert.equal(cleanIngest({ complexNo: 'abc', day: '2026-12-01', articles: [] }), null);
  assert.equal((await call(e, '/api/ingest', { method: 'POST', token: 'ing-token', body: { complexNo: '1', day: 'x', articles: [] } })).status, 400);
  await call(e, '/api/ingest', { method: 'POST', token: 'ing-token', body: { day: '2026-12-01', complexNo: '9', name: 'A', complete: true, covered: ['A1'], articles: [art('2001', 50000)] } });
  const { token } = await (await call(e, '/api/login', { method: 'POST', body: { password: 'pw-test' } })).json();
  const O = await (await call(e, '/api/overview', { token })).json();
  assert.equal(O.complexes.length, 1);
  assert.equal(O.latest[0].min, 50000);
  assert.equal(O.last_crawl, '2026-12-01');
});

test('즐겨찾기 동기화 → 확장이 목록을 받아 단지 번호를 채우면 실거래 키가 자동 연결', async () => {
  const e = env();
  const { token } = await (await call(e, '/api/login', { method: 'POST', body: { password: 'pw-test' } })).json();
  const put = (items) => call(e, '/api/targets', { method: 'PUT', token, body: { items } });
  assert.equal((await call(e, '/api/targets', { method: 'PUT', body: { items: [] } })).status, 401);
  await put([{ code: '11530', apt: '천왕역모아엘가', umd: '오류동', region: '구로구' }, { code: '11530', apt: '다른단지', umd: '고척동', region: '구로구' }, { code: 'x', apt: '잘못' }]);
  let T = await (await call(e, '/api/targets', { token: 'ing-token' })).json();
  assert.equal(T.items.length, 2);
  assert.equal((await call(e, '/api/targets/map', { method: 'POST', token: 'ing-token', body: { key: '11530|천왕역모아엘가|오류동', complex_no: '12345' } })).status, 200);
  await put([{ code: '11530', apt: '천왕역모아엘가', umd: '오류동', region: '구로구' }]); // 하나 빼도 찾은 번호는 유지
  T = await (await call(e, '/api/targets', { token })).json();
  assert.deepEqual(T.items.map((x) => [x.apt, x.complex_no]), [['천왕역모아엘가', '12345']]);
  await call(e, '/api/ingest', { method: 'POST', token: 'ing-token', body: { day: '2026-12-01', complexNo: '12345', name: '천왕', complete: true, covered: ['A1'], articles: [art('3001', 90000)] } });
  const O = await (await call(e, '/api/overview', { token })).json();
  assert.equal(O.complexes[0].molit_key, '11530|천왕역모아엘가|오류동');
  assert.equal(O.targets.length, 1);
  assert.equal((await call(e, '/api/diag', { method: 'POST', token: 'ing-token', body: { entries: [{ key: 'a/b', shape: {} }] } })).status, 200);
  assert.equal((await call(e, '/api/diag', { method: 'POST', token, body: { entries: [] } })).status, 401);
});

test('저장소가 막혀도 로그인은 된다(시도 제한은 보조)', async () => {
  const e = env();
  const real = e.DB.prepare;
  e.DB.prepare = (sql) => (/login_fail/.test(sql) ? { bind: () => ({ first: async () => { throw new Error('D1 limit'); }, run: async () => { throw new Error('D1 limit'); } }) } : real(sql));
  assert.equal((await call(e, '/api/login', { method: 'POST', body: { password: 'pw-test' } })).status, 200);
  assert.equal((await call(e, '/api/login', { method: 'POST', body: { password: 'bad' } })).status, 401);
});
