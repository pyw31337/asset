const test = require('node:test');
const assert = require('node:assert/strict');
const { align, normalize, correlation, portfolio, drawdown, retirement } = require('../js/analysis');

test('aligns both assets to the same available dates and obeys a shared end date', () => {
  const a = [['2026-01-01', 8], ['2026-01-02', 10], ['2026-01-03', 12], ['2026-01-05', 15]];
  const b = [['2026-01-02', 20], ['2026-01-03', 18], ['2026-01-04', 21], ['2026-01-05', 25]];
  const rows = align([a, b], { through: '2026-01-04' });
  assert.deepEqual(normalize(rows), [['2026-01-02', 100, 100], ['2026-01-03', 120, 90]]);
  assert.deepEqual(align([a, []]), []);
});

test('uses common-date returns and reports a constant asset as unavailable', () => {
  const rows = [10, 14, 13, 16].map((value, i) => [`2026-01-0${i + 1}`, value, value * 2, 10]);
  assert.ok(Math.abs(correlation(rows)[0][1] - 1) < 1e-12);
  assert.equal(correlation(rows)[0][2], null);
});

test('rebalances at each new year and records only completed recovery periods', () => {
  const rows = [
    ['2024-12-30', 100, 100],
    ['2025-01-02', 200, 100],
    ['2025-01-03', 100, 100],
    ['2025-01-06', 240, 110],
  ];
  const modeled = portfolio(rows, [0.6, 0.4]);
  assert.deepEqual(modeled.slice(0, 3).map((row) => row[1]), [100, 160, 112]);
  assert.ok(Math.abs(drawdown(modeled).max + 0.3) < 1e-12);
  assert.equal(drawdown(modeled).recovery, 4);
});

test('delays withdrawals, adjusts for inflation, and identifies the first shortfall', () => {
  const result = retirement([0, 0, 0], 100, 60, 0.1, 1);
  assert.deepEqual(result.rows.map((r) => r.withdrawal), [0, 0, 60, 40]);
  assert.equal(result.failure, 3);
});
