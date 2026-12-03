#!/usr/bin/env python3
"""행정구역 경계 수집기 — 공개 GeoJSON(KOSTAT 2013, southkorea-maps)을 받아
화면용 경량 GeoJSON 한 파일로 줄인다.

- 대상: 서울 25개 구(전체 동), 인천·경기 시군구(지도 맥락), 그리고 실거래 자료가 있는
  비서울 시군구의 행정동.
- 줄이기: Douglas–Peucker 단순화 + 좌표 4자리 반올림. 원본 좌표계는 WGS84(경위도).
- 결과: data/geo/bounds.json  (화면은 이 파일만 읽는다)

출처: 통계청 SGIS 기준 2013 행정구역 경계 (southkorea/southkorea-maps, 공개 저장소)
사용: python3 scripts/geo/collect_bounds.py [--cache tmp/geo]
"""

from __future__ import annotations

import argparse
import json
import math
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = "https://raw.githubusercontent.com/southkorea/southkorea-maps/master/kostat/2013/json"
FILES = {
    "sgg": "skorea_municipalities_geo_simple.json",
    "dong": "skorea_submunicipalities_geo_simple.json",
}
# 서울 11, 인천 23, 경기 31 — 지도에 함께 그리는 광역
WANT_SIDO = ("11", "23", "31")


def fetch(name: str, cache: Path) -> dict:
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / name
    if not path.exists() or path.stat().st_size < 1000:
        url = f"{BASE}/{name}"
        with urllib.request.urlopen(url, timeout=60) as r:
            path.write_bytes(r.read())
    return json.loads(path.read_text())


def perp(p, a, b) -> float:
    (x, y), (x1, y1), (x2, y2) = p, a, b
    dx, dy = x2 - x1, y2 - y1
    if dx == 0 and dy == 0:
        return math.hypot(x - x1, y - y1)
    t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
    return math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))


def simplify(pts: list, tol: float) -> list:
    """Douglas–Peucker (반복 구현) — 링의 닫힘은 유지한다."""
    if len(pts) <= 4:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        best, idx = -1.0, -1
        for k in range(i + 1, j):
            d = perp(pts[k], pts[i], pts[j])
            if d > best:
                best, idx = d, k
        if best > tol:
            keep[idx] = True
            stack.append((i, idx))
            stack.append((idx, j))
    out = [p for p, k in zip(pts, keep) if k]
    return out if len(out) >= 4 else pts


def rings_of(geom: dict) -> list:
    if geom["type"] == "Polygon":
        return geom["coordinates"]
    if geom["type"] == "MultiPolygon":
        return [r for poly in geom["coordinates"] for r in poly]
    return []


def clean(geom: dict, tol: float) -> list:
    out = []
    for ring in rings_of(geom):
        pts = [(round(float(x), 4), round(float(y), 4)) for x, y in ring]
        pts = simplify(pts, tol)
        if pts[0] != pts[-1]:
            pts.append(pts[0])
        if len(pts) >= 4:
            out.append(pts)
    return out


def centroid(rings: list) -> tuple:
    """면적 가중 무게중심(간단한 다각형 공식, 첫 링 기준)."""
    ring = rings[0] if rings else []
    a = cx = cy = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        cross = x1 * y2 - x2 * y1
        a += cross
        cx += (x1 + x2) * cross
        cy += (y1 + y2) * cross
    if abs(a) < 1e-12:
        xs = [p[0] for p in ring] or [0]
        ys = [p[1] for p in ring] or [0]
        return [round(sum(xs) / len(xs), 4), round(sum(ys) / len(ys), 4)]
    a *= 0.5
    return [round(cx / (6 * a), 4), round(cy / (6 * a), 4)]


def bbox(rings: list) -> list:
    xs = [p[0] for r in rings for p in r]
    ys = [p[1] for r in rings for p in r]
    return [min(xs), min(ys), max(xs), max(ys)]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default="tmp/geo")
    ap.add_argument("--out", default="data/geo/bounds.json")
    ap.add_argument("--tol-sgg", type=float, default=0.0006)
    ap.add_argument("--tol-dong", type=float, default=0.00035)
    args = ap.parse_args()

    sgg_src = fetch(FILES["sgg"], ROOT / args.cache)
    dong_src = fetch(FILES["dong"], ROOT / args.cache)

    # 실거래 자료가 있는 비서울 시군구 — 그 구의 행정동까지 그린다
    summary_path = ROOT / "data/realestate/summary.json"
    data_codes = set()
    if summary_path.exists():
        for r in json.loads(summary_path.read_text())["regions"]:
            if r.get("months") and r.get("n3"):
                data_codes.add(r["code"])
    extra_names = {"성남시분당구"}  # 법정동 코드 41135

    sgg = []
    name_to_code = {}
    for f in sgg_src["features"]:
        p = f["properties"]
        code = str(p.get("code", ""))
        if code[:2] not in WANT_SIDO:
            continue
        rings = clean(f["geometry"], args.tol_sgg)
        if not rings:
            continue
        item = {
            "code": code,
            "name": p["name"],
            "center": centroid(rings),
            "bbox": bbox(rings),
            "rings": rings,
        }
        sgg.append(item)
        name_to_code.setdefault(p["name"], code)

    # KOSTAT 코드(11010…)와 법정동 코드(11110…)는 다르다 — 이름으로 잇는다
    legal_by_name = {}
    if summary_path.exists():
        for r in json.loads(summary_path.read_text())["regions"]:
            if r["group"] in ("seoul", "gyeonggi", "incheon") or r["code"][:2] in ("11", "23", "31"):
                legal_by_name.setdefault(r["name"].replace(" ", ""), r["code"])

    for item in sgg:
        legal = legal_by_name.get(item["name"].replace(" ", ""))
        item["legal"] = legal
        if legal:
            item["has_dong"] = legal in data_codes or legal in ("11530", "11560", "11680", "11710") or True

    # 서울 전체 + 실거래 있는 비서울 구의 행정동
    sgg_of_kostat = {item["code"]: item for item in sgg}
    dongs = {}
    for f in dong_src["features"]:
        p = f["properties"]
        code = str(p.get("code", ""))
        parent = code[:5]
        if parent not in sgg_of_kostat:
            continue
        if not parent.startswith("11") and sgg_of_kostat[parent].get("legal") not in data_codes:
            continue
        rings = clean(f["geometry"], args.tol_dong)
        if not rings:
            continue
        legal = sgg_of_kostat[parent].get("legal")
        if not legal:
            continue
        dongs.setdefault(legal, []).append({
            "name": p["name"],
            "center": centroid(rings),
            "bbox": bbox(rings),
            "rings": rings,
        })

    for d in dongs.values():
        d.sort(key=lambda x: x["name"])

    out = {
        "updated_at": "2026-12-04",
        "source": {
            "name": "통계청 SGIS 기준 2013 행정구역 경계",
            "url": "https://github.com/southkorea/southkorea-maps",
            "note": "구 경계는 서울·인천·경기, 동 경계는 서울 전체와 실거래 자료가 있는 구. 좌표 단순화(≈60m)·반올림.",
        },
        "sgg": sgg,
        "dong": dongs,
    }
    path = ROOT / args.out
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    size = path.stat().st_size
    print(f"bounds: 구 {len(sgg)} · 동 {sum(len(v) for v in dongs.values())}개 / {size/1024:.0f}KB")
    print("동 포함 구:", {k: len(v) for k, v in dongs.items()})
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
