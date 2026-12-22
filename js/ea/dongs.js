// 행정동(지도 경계)과 법정동(실거래)을 잇고, 점이 어느 시군구 안인지 가립니다.
// 경계 파일의 legal 은 이름 규칙으로 만든 법정동 후보입니다(scripts/geo/dongs.py). 이름이 바뀐 동(봉천동→행운동 등)은 이을 수 없습니다.

/** 찾아볼 이름: '봉담읍 상리' → 봉담읍, '효자동1가' → 효자동1가·효자동 */
export function umdKeys(umd) {
  const first = String(umd || '').split(' ')[0]; const base = first.replace(/\d가$/, '');
  return base === first ? [first] : [first, base];
}

/** 실거래에 나온 법정동들을 지도에 놓을 묶음으로 만든다.
 *  → { groups: [{ label, umds, parts(행정동), center }], loose: [경계를 찾지 못한 법정동] }
 *  같은 행정동에 걸린 법정동(효자동1가·2가)은 한 묶음이 된다. */
export function linkDongs(dongs, umds) {
  const by = new Map(); const loose = [];
  for (const umd of umds) {
    let parts = [];
    for (const k of umdKeys(umd)) { parts = (dongs || []).filter((d) => (d.legal || []).includes(k)); if (parts.length) break; }
    if (!parts.length) { loose.push(umd); continue; }
    const key = parts.map((d) => d.name).join('|');
    const g = by.get(key) || by.set(key, { umds: [], parts }).get(key);
    g.umds.push(umd);
  }
  const groups = [...by.values()].map((g) => ({
    ...g, label: g.umds.length === 1 ? g.umds[0] : g.parts.length === 1 ? g.parts[0].name : g.umds[0].replace(/\d가$/, '').split(' ')[0],
    center: g.parts.length === 1 ? g.parts[0].center : middle(g.parts),
  }));
  return { groups, loose };
}
/** 여러 행정동에 걸친 법정동의 배지 자리 — 가운데에 가장 가까운 행정동의 중심(바깥에 찍히지 않게) */
function middle(parts) {
  const x = parts.reduce((s, d) => s + d.center[0], 0) / parts.length; const y = parts.reduce((s, d) => s + d.center[1], 0) / parts.length;
  return parts.reduce((a, d) => ((d.center[0] - x) ** 2 + (d.center[1] - y) ** 2 < (a[0] - x) ** 2 + (a[1] - y) ** 2 ? d.center : a), parts[0].center);
}

export function inside(rings, lat, lon) {
  let hit = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i, i += 1) {
    const [xi, yi] = r[i]; const [xj, yj] = r[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
/** 지도 중심이 들어 있는 시군구. 바다·경계 틈이면 중심이 가장 가까운 곳 */
export function sggAt(list, lat, lon) {
  for (const s of list) { const b = s.bbox; if (lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3] && inside(s.rings, lat, lon)) return s.code; }
  let best = null; let bd = Infinity;
  for (const s of list) { const d = (s.center[1] - lat) ** 2 + ((s.center[0] - lon) * 0.8) ** 2; if (d < bd) { bd = d; best = s.code; } }
  return best;
}
/** 전국 지도에서 배지가 겹치지 않게 앞에서부터 고른다. xy(it) → 화면 좌표(px) */
export function spread(items, xy, w = 74, h = 44) {
  const put = [];
  return items.filter((it) => { const [x, y] = xy(it); if (put.some((p) => Math.abs(p[0] - x) < w && Math.abs(p[1] - y) < h)) return false; put.push([x, y]); return true; });
}
