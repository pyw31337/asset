import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkTrades, dupGroups } from '../match.js';

const L = (no, o = {}) => ({ no, status: 'gone', area: 84.97, floor: 10, first_day: '2026-10-01', gone_day: '2026-11-20', last_price: 100000, ...o });
const T = (date, price, o = {}) => ({ date, price, area: 84.97, floor: 10, cancel: 0, ...o });

test('사라진 뒤 신고된 같은 층·면적·비슷한 가격 → 연결', () => {
  const m = linkTrades([L('1')], [T('2026-11-18', 97000)]);
  const r = m.get('1');
  assert.equal(r.trade.price, 97000);
  assert.equal(r.gapPct, -3);
  assert.equal(r.conf, 'high');
});
test('층·면적이 다르면 연결 안 함, 취소 거래 제외', () => {
  assert.equal(linkTrades([L('1')], [T('2026-11-18', 97000, { floor: 11 })]).size, 0);
  assert.equal(linkTrades([L('1')], [T('2026-11-18', 97000, { area: 59.9 })]).size, 0);
  assert.equal(linkTrades([L('1')], [T('2026-11-18', 97000, { cancel: 1 })]).size, 0);
});
test('가격이 호가와 너무 다르면 연결 안 함', () => {
  assert.equal(linkTrades([L('1')], [T('2026-11-18', 70000)]).size, 0);
  assert.equal(linkTrades([L('1')], [T('2026-11-18', 130000)]).size, 0);
});
test('거래 하나는 매물 하나에만(더 가까운 쪽)', () => {
  const m = linkTrades([L('1', { gone_day: '2026-11-20' }), L('2', { gone_day: '2026-11-25', last_price: 99000 })], [T('2026-11-24', 98500)]);
  assert.equal(m.size, 1);
  assert.ok(m.has('2'));
});
test('사라지지 않은 매물은 연결 대상이 아님, 중복 매물 묶기', () => {
  assert.equal(linkTrades([L('1', { status: 'active', gone_day: null })], [T('2026-11-18', 97000)]).size, 0);
  const d = dupGroups([{ no: 'a', trade: 'A1', dong: '103동', floor: 10, area: 84.9 }, { no: 'b', trade: 'A1', dong: '103동', floor: 10, area: 84.97 }, { no: 'c', trade: 'A1', dong: '104동', floor: 10, area: 84.9 }]);
  assert.equal(d.get('a'), 2); assert.equal(d.get('c'), undefined);
});
