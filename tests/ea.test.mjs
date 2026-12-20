import test from 'node:test';
import assert from 'node:assert/strict';
import { trade, replay, tradesOf, rowPayload } from '../js/ea/ledger.js';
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
