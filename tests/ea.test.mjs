import test from 'node:test';
import assert from 'node:assert/strict';
import { trade, replay, tradesOf, rowPayload, valueRow, summarize, equityCurve } from '../js/ea/ledger.js';
import { aptStats, aptGroups, pickApt, mainArea } from '../js/ea/apts.js';
import { adjustTrades } from '../js/ea/splits.js';
import { quoteBasis } from '../js/ea/quote.js';
import { line, periodReturns } from '../js/ea/chart.js';
import { won, watch, hasApt, toggleApt, mergeAccountWatch } from '../js/ea/core.js';
import { correlation, drawdown } from '../js/ea/stats.js';

test('이동평균 평단과 실현손익', () => {
  const r = replay([trade('2025-01-02', 'B', 10, 100), trade('2025-02-01', 'B', 10, 200), trade('2025-03-01', 'S', 5, 300)]);
  assert.equal(r.qty, 15);
  assert.equal(r.avgKrw, 150);
  assert.equal(r.realized, 5 * (300 - 150));
  assert.equal(r.issues.length, 0);
});

test('보유보다 많이 판 거래는 경고하고 보유분만 반영', () => {
  const r = replay([trade('2025-01-02', 'B', 3, 100), trade('2025-01-03', 'S', 5, 120)]);
  assert.equal(r.qty, 0);
  assert.equal(r.issues.length, 1);
  assert.equal(r.realized, 3 * 20);
});

test('달러 종목은 거래일 환율로 원화 원가를 계산', () => {
  const r = replay([trade('2025-01-02', 'B', 2, 100, 1300, 1000)]);
  assert.equal(r.costKrw, 2 * 100 * 1300 + 1000);
});

test('같은 날 매수가 매도보다 먼저', () => {
  const r = replay([trade('2025-01-02', 'S', 1, 150), trade('2025-01-02', 'B', 1, 100)]);
  assert.equal(r.qty, 0);
  assert.equal(r.issues.length, 0);
});

test('기존 수량·평단 행은 한 건짜리 거래로 읽는다', () => {
  const t = tradesOf({ quantity: 4, avg_price: 1000, meta: {} });
  assert.equal(replay(t).qty, 4);
});

test('rowPayload 는 수량·평단을 거래와 맞춘다', () => {
  const p = rowPayload({ category: 'stock', symbol_or_code: 'X', name: 'X', currency: 'KRW', meta: {} }, [trade('2025-01-02', 'B', 2, 500)]);
  assert.equal(p.quantity, 2);
  assert.equal(p.avg_price, 500);
});

test('상관계수·낙폭', () => {
  const day = (i) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
  const a = Array.from({ length: 60 }, (_, i) => ({ d: day(i), v: 100 + ((i * 7) % 11) + i }));
  assert.ok(Math.abs(correlation(a, a, 250).r - 1) < 1e-9);
  assert.equal(correlation(a.slice(0, 10), a.slice(0, 10)), null);
  const d = drawdown([{ d: '1', v: 100 }, { d: '2', v: 50 }, { d: '3', v: 75 }]);
  assert.equal(d.mdd, -50);
  assert.equal(d.cur, -25);
});

/* ---- 단지 실거래 ---- */
const NOW = Date.parse('2026-12-22');
const deal = (d, area, price, umd = '개봉동') => [d, area, 5, price, 0, '', umd];

test('이름이 같은 다른 단지는 법정동으로 나눈다', () => {
  const data = { 현대: [deal('2026-12-01', 84.9, 60000), deal('2026-11-01', 84.9, 61000), deal('2026-12-02', 84.9, 90000, '구로동')] };
  assert.deepEqual(aptGroups(data).map((g) => [g.umd, g.rows.length]), [['개봉동', 2], ['구로동', 1]]);
  const g = pickApt(data, '현대', '구로동');
  assert.equal(g.rows.length, 1); assert.deepEqual(g.others, ['개봉동']); assert.equal(g.matched, true);
  assert.equal(pickApt(data, '현대').umd, '개봉동');
  assert.equal(pickApt(data, '현대', '없는동').matched, false);
  assert.equal(pickApt(data, '없는단지'), null);
});

test('등락률은 같은 면적끼리 비교한다 — 큰 평형이 많이 팔려도 상승으로 보이지 않는다', () => {
  const rows = [
    deal('2026-06-01', 59, 50000), deal('2026-06-02', 59, 50000), deal('2026-06-03', 59, 50000), deal('2026-06-04', 114, 100000),
    deal('2026-12-01', 59, 45000), deal('2026-12-02', 114, 90000), deal('2026-12-03', 114, 90000), deal('2026-12-04', 114, 90000),
  ];
  assert.ok(Math.abs(aptStats(rows, 'all', NOW).chg - -10) < 1e-9);
});

test('비교할 거래가 한쪽에 1건뿐이거나 최근 거래가 없으면 등락률을 내지 않는다', () => {
  assert.equal(aptStats([deal('2026-06-01', 84, 50000), deal('2026-12-01', 84, 60000), deal('2026-12-02', 84, 60000)], 'all', NOW).chg, null);
  const old = aptStats([deal('2026-06-01', 84, 50000), deal('2026-06-02', 84, 52000)], 'all', NOW);
  assert.equal(old.chg, null); assert.equal(old.nRecent, 0); assert.equal(old.med, 51000);
});

test('대표 면적은 84㎡ 우선', () => {
  assert.equal(mainArea([deal('2026-12-01', 59, 1), deal('2026-12-01', 59, 1), deal('2026-12-01', 84.2, 1)]), 84);
});

test('관심 단지는 법정동까지 구분하고, 옛 ♥ 기록도 이어받는다', () => {
  const sent = []; const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const likes = { 'asset:a:11530:현대': { target_url: 'https://x/#/apt/11530/' + encodeURIComponent('현대') + '/' + encodeURIComponent('개봉동') } };
  globalThis.window = { LetsAuth: { token: 't', user: { id: 'u1' }, likes, setLike: (id, on) => sent.push([id, on]) } };
  mergeAccountWatch();
  assert.equal(hasApt('11530', '현대', '개봉동'), true);
  assert.equal(hasApt('11530', '현대', '구로동'), false);
  assert.equal(toggleApt('11530', '현대', '구로동'), true);
  assert.deepEqual(sent.pop(), ['a:11530:현대|구로동', 1]);
  assert.equal(watch.a.length, 2);
  assert.equal(toggleApt('11530', '현대', '구로동'), false);
  assert.deepEqual(sent.splice(0), [['a:11530:현대|구로동', 0]]); // 개봉동의 옛 기록은 건드리지 않는다
  assert.equal(toggleApt('11530', '현대', '개봉동'), false);
  assert.deepEqual(sent, [['a:11530:현대', 0], ['a:11530:현대|개봉동', 0]]);
  delete globalThis.window; delete globalThis.localStorage;
});

/* ---- 액면분할 ---- */
const SPLIT = [['2024-06-10', 10]];
const NV = { id: '1', category: 'stock', symbol_or_code: 'NVDA', name: 'NVDA', currency: 'USD', meta: {} };

test('분할 전 거래는 지금 주식 수로 환산해 평가하고, 원금은 그대로다', () => {
  const raw = [trade('2024-01-02', 'B', 10, 500, 1300), trade('2024-07-01', 'B', 5, 120, 1400)];
  const adj = adjustTrades(raw, SPLIT, { closeAt: () => 50 });
  assert.equal(adj[1], raw[1]);
  const r = valueRow(NV, { find: () => ({ item: { last: 140 } }), fx: 1400 }, adj);
  assert.equal(r.qty, 105);
  assert.equal(r.costKrw, 10 * 500 * 1300 + 5 * 120 * 1400);
  assert.equal(r.evalKrw, 105 * 140 * 1400);
  const p = rowPayload(NV, raw, adj);
  assert.equal(p.quantity, 105); assert.deepEqual(p.meta.tr, raw);
});

test('이미 분할 후 수량으로 옮겨 적은 거래는 두 번 환산하지 않는다', () => {
  const raw = [trade('2024-01-02', 'B', 100, 50, 1300)];
  assert.equal(adjustTrades(raw, SPLIT, { closeAt: () => 48 })[0], raw[0]);
});

test('분할 뒤 늘어난 수량을 팔아도 초과 매도로 보지 않는다', () => {
  const raw = [trade('2024-01-02', 'B', 10, 500, 1300), trade('2024-07-01', 'S', 100, 120, 1400)];
  const r = replay(adjustTrades(raw, SPLIT));
  assert.equal(r.issues.length, 0); assert.equal(r.qty, 0);
});

test('날짜를 모르는 옛 기록은 환산하지 않고, 병합(1보다 작은 비율)도 처리한다', () => {
  const old = [['2000-01-01', 'B', 3, 100, 1, 0]];
  assert.equal(adjustTrades(old, SPLIT)[0], old[0]);
  assert.equal(adjustTrades([trade('2024-01-02', 'B', 10, 100)], [['2025-01-02', 0.2]])[0][2], 2);
});

/* ---- 순자산·추이 ---- */
test('연금은 총자산·순자산에서 빼고 따로 센다', () => {
  const s = summarize([{ category: 'pension', manual_value_krw: 100 }, { category: 'cash', manual_value_krw: 50 }, { category: 'debt', manual_value_krw: 20 }], []);
  assert.deepEqual([s.gross, s.net, s.pension, s.by.pension], [50, 30, 100, undefined]);
});

test('추이: 같은 날은 매수를 먼저 반영하고, 시세가 없는 날은 원금도 뺀다', () => {
  const hist = [{ d: '2025-01-02', v: 10 }, { d: '2025-01-03', v: 12 }];
  const same = equityCurve([{ trades: [trade('2025-01-02', 'S', 5, 10), trade('2025-01-02', 'B', 10, 10)], hist }], []);
  assert.equal(same.points[0].v, 50);
  const late = equityCurve([{ trades: [trade('2025-01-02', 'B', 1, 10)], hist }, { trades: [trade('2025-01-02', 'B', 1, 100)], hist: [{ d: '2025-01-03', v: 100 }] }], []);
  assert.deepEqual(late.points.map((p) => [p.v, p.c]), [[10, 10], [112, 110]]);
});

/* ---- 표시 ---- */
test('장중 값을 종가라고 적지 않는다', () => {
  const at = { asof: '2026-12-22', fetched_at: '2026-12-22T14:05:11+09:00' };
  assert.equal(quoteBasis({ ...at, quote_status: 'intraday' }), '2026.12.22 (화) 14:05 장중 시세');
  assert.equal(quoteBasis({ ...at, quote_status: 'closed' }), '2026.12.22 (화) 종가 기준');
  assert.ok(!quoteBasis({ ...at, quote_status: 'cached' }).includes('종가'));
});

test('시가총액 1.69조를 2조로 올리지 않는다', () => { assert.equal(won(16900 * 1e8), '1.7조'); });

test('차트 가로축은 날짜 간격에 비례한다', () => {
  const el = { querySelector: () => el, addEventListener() {} };
  const box = { clientWidth: 1066, innerHTML: '', querySelector: () => el };
  line(box, { series: [{ name: 'a', color: '#000', rows: [{ d: '2025-01-01', v: 1 }, { d: '2025-12-31', v: 2 }, { d: '2026-01-01', v: 3 }] }] });
  const xs = box.innerHTML.match(/<path d="M([^"]+)"/)[1].split('L').map((p) => +p.split(',')[0]);
  assert.ok((xs[1] - xs[0]) / (xs[2] - xs[0]) > 0.99);
});

test('올해 수익률은 지난해 마지막 종가 기준', () => {
  const r = periodReturns([{ d: '2025-12-30', v: 100 }, { d: '2026-01-02', v: 110 }, { d: '2026-12-22', v: 121 }]);
  assert.ok(Math.abs(r.find((x) => x[0] === '올해')[1] - 21) < 1e-9);
});

test('행정동 경계와 실거래 법정동을 잇는다', async () => {
  const { linkDongs, sggAt, spread } = await import('../js/ea/dongs.js');
  const D = [{ name: '구로1동', legal: ['구로1동', '구로동'], center: [1, 1] }, { name: '구로2동', legal: ['구로2동', '구로동'], center: [3, 1] }, { name: '행운동', legal: ['행운동'], center: [9, 9] }, { name: '봉담읍', legal: ['봉담읍'], center: [5, 5] }];
  const r = linkDongs(D, ['구로동', '봉천동', '봉담읍 상리', '봉담읍 와우리']);
  assert.deepEqual(r.loose, ['봉천동']);
  assert.deepEqual(r.groups.map((g) => [g.label, g.umds.length, g.parts.length]), [['구로동', 1, 2], ['봉담읍', 2, 1]]);
  const sq = (code, x) => ({ code, bbox: [x, 0, x + 1, 1], center: [x + 0.5, 0.5], rings: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 1], [x, 0]]] });
  assert.equal(sggAt([sq('a', 0), sq('b', 1)], 0.9, 1.05), 'b');
  assert.equal(sggAt([sq('a', 0), sq('b', 1)], 0.5, 9), 'b');
  assert.deepEqual(spread([[0, 0], [10, 10], [200, 0]], (p) => p), [[0, 0], [200, 0]]);
});

test('유니버스 행에서 일봉 파일 이름을 만든다', async () => {
  const { yahooSym } = await import('../js/ea/core.js');
  assert.equal(yahooSym({ k: '247540', m: 'KOSDAQ' }), '247540.KQ');
  assert.equal(yahooSym({ k: 'BRKb', m: 'NYSE', x: 'BRK B|Berkshire|금융' }), 'BRK-B');
});
