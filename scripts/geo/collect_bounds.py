#!/usr/bin/env python3
"""행정구역 경계 — 최신 행정동 경계(전국)를 화면용으로 줄인다.

  pip install shapely && python3 scripts/geo/collect_bounds.py [--force]

- 원천: vuski/admdongkor(통계청 SGIS 경계에 행정구역 변경을 반영한 파일, CC BY 4.0). 아래 VERSION 한 판을 고정해 쓴다.
  행정구역이 바뀌면 https://github.com/vuski/admdongkor 의 새 판 날짜로 VERSION 을 올린다.
- 결과
    data/geo/bounds.json       시군구 {code, name, center, bbox, rings} — code 는 실거래와 같은 시군구 5자리
    data/geo/dong/<code>.json  행정동 {name, legal(법정동 이름 후보), center, bbox, rings} — 지도에서 그 구를 볼 때만 읽는다
- 이미 같은 판으로 만들었으면 바로 끝낸다(수집 작업이 매번 불러도 34MB 를 다시 받지 않는다).
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from dongs import legal_names  # noqa: E402

VERSION = "20261001"
URL = f"https://raw.githubusercontent.com/vuski/admdongkor/master/ver{VERSION}/HangJeongDong_ver{VERSION}.geojson"
OUT = ROOT / "data/geo/bounds.json"
DONG = ROOT / "data/geo/dong"
TOL_SGG, TOL_DONG = 0.002, 0.0004    # 도 단위 — 약 200m · 40m
MIN_ISLAND = 2e-5                    # 이보다 작은 섬(약 0.2㎢)은 가장 큰 조각이 아니면 그리지 않는다


def shape_out(geom, tol: float, min_island: float = MIN_ISLAND) -> dict:
    polys = sorted(getattr(geom, "geoms", [geom]), key=lambda p: -p.area)
    main = polys[0]
    c = main.centroid if main.contains(main.centroid) else main.representative_point()
    rings = []
    for p in polys:
        if p is not main and p.area < min_island:
            continue
        s = p.simplify(tol)
        rings.append([[round(x, 4), round(y, 4)] for x, y in s.exterior.coords])
    xs, ys = [x for r in rings for x, _ in r], [y for r in rings for _, y in r]
    return {"center": [round(c.x, 4), round(c.y, 4)], "bbox": [min(xs), min(ys), max(xs), max(ys)], "rings": rings}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--src", help="받아 둔 GeoJSON 경로")
    a = ap.parse_args()
    if OUT.exists() and not a.force and json.loads(OUT.read_text(encoding="utf-8")).get("version") == VERSION:
        print(f"bounds: {VERSION} 판이 이미 있어 건너뜀")
        return 0
    from shapely.geometry import shape
    from shapely.ops import unary_union

    names = {str(c): n for g in json.loads((ROOT / "config/realestate_regions.json").read_text(encoding="utf-8"))["groups"] for c, n in g["regions"]}
    raw = Path(a.src).read_bytes() if a.src else urllib.request.urlopen(URL, timeout=180).read()
    by = defaultdict(list)
    for f in json.loads(raw)["features"]:
        p = f["properties"]
        by[p["sgg"]].append((p["adm_nm"].split()[-1], shape(f["geometry"]).buffer(0)))
    gap = set(names) ^ set(by)
    if gap:   # 코드가 어긋나면 실거래도 0건이 된다 — 조용히 넘어가지 않는다
        print("bounds: 경계와 config/realestate_regions.json 의 시군구 코드가 다릅니다:", sorted(gap), file=sys.stderr)
        return 1
    DONG.mkdir(parents=True, exist_ok=True)
    sgg = []
    for code, dongs in sorted(by.items()):
        sgg.append({"code": code, "name": names[code], **shape_out(unary_union([g.buffer(1e-6) for _, g in dongs]), TOL_SGG, MIN_ISLAND * 5)})
        rows = [{"name": n, "legal": legal_names(n), **shape_out(g, TOL_DONG)} for n, g in sorted(dongs, key=lambda x: x[0])]
        (DONG / f"{code}.json").write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    OUT.write_text(json.dumps({
        "version": VERSION,
        "source": {"name": "통계청 SGIS 행정동 경계(공공누리 1유형) · vuski/admdongkor(CC BY 4.0)", "url": "https://github.com/vuski/admdongkor",
                   "note": "행정구역 변경을 반영한 판을 시군구로 합치고 단순화했다."},
        "sgg": sgg}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"bounds: 시군구 {len(sgg)} · {OUT.stat().st_size / 1024:.0f}KB / 행정동 {sum(map(len, by.values()))} · {sum(p.stat().st_size for p in DONG.glob('*.json')) / 1024:.0f}KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
