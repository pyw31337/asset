import test from 'node:test';
import assert from 'node:assert/strict';
import { splitInsiders, bigMovers, safeUrl, isHolderReport } from '../js/asset/calc.js';
import { n, pct, dDot, wonShort, MINUS } from '../js/asset/fmt.js';

test('임원 매매와 주주 보유 변동을 따로 센다', () => {
  const list = [
    { change: 100, value_krw: 3e8, major_holder: '-' },
    { change: -10, value_krw: -1e8, major_holder: '-' },
    { change: 999, value_krw: 5e12, major_holder: '10%이상주주' },
    { change: 5, value_krw: 0, major_holder: '-' },
  ];
  const r = splitInsiders(list);
  assert.equal(r.buys.length, 1);
  assert.equal(r.sells.length, 1);
  assert.equal(r.holders.length, 1);
  assert.equal(r.net, 3e8 - 1e8);
  assert.equal(r.holderNet, 5e12);
});

test('주주 보고 판별', () => {
  assert.equal(isHolderReport({ major_holder: '-' }), false);
  assert.equal(isHolderReport({ major_holder: '' }), false);
  assert.equal(isHolderReport({ major_holder: '사실상지배주주' }), true);
});

test('급변 종목은 기준 이상만', () => {
  const m = bigMovers([{ chg1d: 5 }, { chg1d: -6.2 }, { chg1d: 4.99 }, { chg1d: null }, null]);
  assert.equal(m.length, 2);
});

test('외부 링크는 http(s)만', () => {
  assert.equal(safeUrl('https://dart.fss.or.kr/x'), 'https://dart.fss.or.kr/x');
  assert.equal(safeUrl('javascript:alert(1)'), '#');
  assert.equal(safeUrl('data:text/html,x'), '#');
});

test('표기 형식', () => {
  assert.equal(n(1234.5, 1), '1,234.5');
  assert.equal(n(-3), MINUS + '3');
  assert.equal(pct(2.5), '+2.50%');
  assert.equal(pct(-0.4), MINUS + '0.40%');
  assert.equal(dDot('2026-12-04'), '2026.12.04 (금)');   // LDS §27 — 요일까지 붙인다
  assert.equal(n(null), '—');
  assert.ok(wonShort(3.4e11).includes('억'));
});

import * as PH from '../js/asset/portfolio.js';
import test2 from 'node:test';
import assert2 from 'node:assert/strict';
test2('이전 거주지·이사 후보지는 부동산 합계에서 빠진다', () => {
  const s = PH.summarize([
    { category: 'realestate', manual_value_krw: 100, meta: { role: 'current' } },
    { category: 'realestate', manual_value_krw: 50, meta: { role: 'past' } },
    { category: 'realestate', manual_value_krw: 70, meta: { role: 'candidate' } },
  ], []);
  assert2.equal(s.realestate, 100);
});
