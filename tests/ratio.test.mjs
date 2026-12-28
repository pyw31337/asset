import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { safeRatio, ratioLabel, ratioCounts } from '../js/v3c/ratio.js';
import { median } from '../js/v3c/data.js';

test('safeRatio 경계값: 100 정상, 100 초과 null', () => {
  assert.equal(safeRatio(0), 0);
  assert.equal(safeRatio(99.999), 99.999);
  assert.equal(safeRatio(100), 100);
  assert.equal(safeRatio(100.0001), null);
  assert.equal(safeRatio(150), null);
  assert.equal(safeRatio(null), null);
  assert.equal(safeRatio(undefined), null);
  assert.equal(safeRatio(''), null);
  assert.equal(safeRatio(NaN), null);
  assert.equal(safeRatio(Infinity), null);
  assert.equal(safeRatio(-1), null);
});

test('표시: 100 초과는 확인 필요, 결측은 —', () => {
  assert.equal(ratioLabel(100), '100%');
  assert.equal(ratioLabel(100.1), '확인 필요');
  assert.equal(ratioLabel(null), '—');
});

test('건수 정합: 전체 = 정상 + 확인 필요 + 결측', () => {
  const c = ratioCounts([50, 100, 100.1, 200, null, NaN, -1, '']);
  assert.deepEqual(c, { total: 8, ok: 2, check: 2, missing: 4 });
  assert.equal(c.total, c.ok + c.check + c.missing);
  assert.deepEqual(ratioCounts([]), { total: 0, ok: 0, check: 0, missing: 0 });
});

test('중위에서 100 초과 제외', () => {
  assert.equal(median([50, 60, 100, 150].map(safeRatio)), 60);
  assert.equal(median([150, null].map(safeRatio)), null);
});

test('v3-C 경로가 단일 safeRatio 가드를 쓴다', () => {
  const data = readFileSync(new URL('../js/v3c/data.js', import.meta.url), 'utf8');
  const blocks = readFileSync(new URL('../js/v3c/blocks.js', import.meta.url), 'utf8');
  assert.match(data, /safeRatio\(\(rentRegions\[x\.code\] \|\| \{\}\)\.ratio84\)/);
  assert.match(blocks, /y: safeRatio\(r\.ratio84\)/);
  assert.match(blocks, /ratioLabel\([a-z]+\.ratio84\)/);
  assert.match(blocks, /ratioCounts\(/);
  assert.doesNotMatch(blocks, /\.ratio84\s*!=\s*null\s*\?[^:]*\.ratio84\s*\+\s*'%'\/);
});
