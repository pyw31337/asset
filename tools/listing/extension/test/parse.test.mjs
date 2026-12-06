import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePrice, normalizeArticles, complexNoFromUrl, coveredFromUrl, extractComplexes, shape } from '../parse.js';

test('가격', () => { assert.equal(parsePrice('10억 5,000'), 105000); assert.equal(parsePrice('2억'), 20000); assert.equal(parsePrice('3,500'), 3500); });

test('구 new.land 목록', () => {
  const body = { isMoreData: true, articleList: [
    { articleNo: '2412345678', tradeTypeCode: 'A1', dealOrWarrantPrc: '10억 5,000', areaName: '84A', area1: 112, area2: 84.97, floorInfo: '12/25', direction: '남향', buildingName: '103동', articleFeatureDesc: '로얄층', realtorName: 'OO부동산', articleConfirmYmd: '20261203' },
    { articleNo: '2412345679', tradeTypeCode: 'B2', dealOrWarrantPrc: '5,000', rentPrc: '120', area2: 59.9, floorInfo: '저/25' },
    { articleNo: '2412345680', tradeTypeCode: 'A1' }] };
  const r = normalizeArticles(body, '999');
  assert.equal(r.length, 2); // 가격 없는 매물은 건너뜀
  assert.deepEqual([r[0].price, r[0].floor, r[0].floor_total, r[0].dong, r[0].confirm_ymd], [105000, 12, 25, '103동', '2026-12-03']);
  assert.deepEqual([r[1].trade, r[1].rent, r[1].floor, r[1].complexNo], ['B2', 120, null, '999']);
});

test('신 fin.land 모양(추정)', () => {
  const body = { result: { hasNextPage: false, list: [{ representativeArticleInfo: { articleNumber: '2500000001', tradeType: 'A1', complexNumber: 12345,
    priceInfo: { dealPrice: 98000 }, spaceInfo: { exclusiveSpace: 84.9, supplySpace: 110, nameType: '84A' }, dongName: '103동', articleDetail: { direction: '남향', floorInfo: { targetFloor: 7, totalFloor: 20 } } } }] } };
  const r = normalizeArticles(body);
  assert.equal(r[0].price, 98000); assert.equal(r[0].floor, 7); assert.equal(r[0].complexNo, '12345'); assert.equal(r[0].area, 84.9);
});

test('URL 해석', () => {
  assert.equal(complexNoFromUrl('https://new.land.naver.com/api/articles/complex/12345?page=1'), '12345');
  assert.deepEqual(coveredFromUrl('https://x/api?tradeType=A1:B1&page=1'), ['A1', 'B1']);
  assert.deepEqual(coveredFromUrl('https://x/api?page=1'), ['A1', 'B1', 'B2']);
});

test('관심목록 단지 추출 · 모양 로그에 민감키 가림', () => {
  const body = { result: { items: [{ complexNo: 12345, complexName: '천왕역모아엘가', userId: 'abc' }, { complexNo: 777777, complexName: '다른단지' }] } };
  assert.deepEqual(extractComplexes(body).map((c) => c.no), ['12345', '777777']);
  assert.equal(shape({ userId: 'secret', n: 1 }).userId, '(생략)');
});

// ---- 단지 사진·정보 ----
{
  const { extractMeta, mergeMeta } = await import('../parse.js');
  const m = extractMeta({ result: { complexDetail: { totalHouseholdNumber: 440, useApprovalDate: '20250808', photos: [{ imageUrl: 'https://landthumb-phinf.pstatic.net/a/b.jpg' }, { imageUrl: 'https://evil.example/x.jpg' }] } } });
  assert.equal(m.facts.units, 440); assert.equal(m.facts.use_date, '20250808');
  assert.deepEqual(m.photos, ['https://landthumb-phinf.pstatic.net/a/b.jpg']);
  assert.equal(extractMeta({ a: 1 }), null);
  assert.equal(mergeMeta(m, m).photos.length, 1);
  console.log('OK meta');
}

// ---- 실제 진단으로 확인한 모양 ----
{
  const { extractMeta } = await import('../parse.js');
  const m = extractMeta({ totalHouseHoldCount: 440, totalDongCount: 4, useApproveYmd: '20250808',
    pyeongs: [{ grandPlanUrl: '/20261015_183/1792047162' }], articleList: [{ representativeImgUrl: '/20261119_176/1795091341' }] });
  assert.equal(m.facts.units, 440); assert.equal(m.facts.dongs, 4); assert.equal(m.facts.use_date, '20250808');
  assert.equal(m.plans[0], 'https://landthumb-phinf.pstatic.net/20261015_183/1792047162?type=w640');
  assert.equal(m.photos[0], 'https://landthumb-phinf.pstatic.net/20261119_176/1795091341?type=m562_374');
  console.log('OK real-shape meta');
}
