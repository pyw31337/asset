#!/usr/bin/env python3
"""아파트 단지 좌표 수집기 — OpenStreetMap(Overpass)의 단지 폴리곤·건물 이름으로 위치를 찾는다.

K-apt 목록에는 좌표가 없다. OSM 에는 `landuse=residential`·`building=apartments` 로 이름이 붙은
단지가 많아(예: '한마을아파트') 그 중심점을 쓴다.  같은 이름이 여럿이면 그 동의 중심에 가까운 것을
고르고, 이름이 비슷해도 한 곳으로 특정할 수 없으면 좌표를 비워 둔다(추정 금지).

  python3 scripts/realestate/collect_apt_coords.py [--regions 11530]
결과: data/realestate/apt_info.json 의 각 항목에 lat·lon·geo("osm") 추가. (data/raw/apt_osm.json 캐시)
출처: © OpenStreetMap contributors (ODbL)
"""

from __future__ import annotations

import argparse
import json
import math
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "geo"))
from dongs import dongs_of  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
INFO = ROOT / "data/realestate/apt_info.json"
BOUNDS = ROOT / "data/geo/bounds.json"
DONG = ROOT / "data/geo/dong"
CACHE = ROOT / "data/raw/apt_osm.json"
ENDPOINTS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
UA = "LetsAsset/1.0 (osm coordinates; contact pyw213@naver.com)"


def norm(name: str) -> str:
    s = re.sub(r"\([^)]*\)", "", str(name))
    s = re.sub(r"\s+", "", s).replace(",", "")
    changed = True
    while changed:
        changed = False
        for suf in ("아파트", "주상복합", "단지", "차"):
            if s.endswith(suf) and len(s) > len(suf) + 1:
                s = s[: -len(suf)]
                changed = True
    return s.lower()


def overpass(query: str) -> list[dict] | None:
    data = urllib.parse.urlencode({"data": query}).encode()
    for url in ENDPOINTS:
        for _ in range(2):
            try:
                req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=120) as r:
                    d = json.loads(r.read().decode())
                return d.get("elements", [])
            except Exception:  # noqa: BLE001
                time.sleep(3)
    return None


def fetch_region(bbox: list[float]) -> list[dict] | None:
    w, s, e, n = bbox
    box = f"{s},{w},{n},{e}"
    q = f"""[out:json][timeout:120];
(
  nwr["landuse"="residential"]["name"]({box});
  nwr["building"="apartments"]["name"]({box});
  nwr["building"="residential"]["name"]({box});
  nwr["name"~"아파트"]["building"]({box});
);
out center tags;"""
    els = overpass(q)
    if els is None:
        return None
    out = []
    for el in els:
        t = el.get("tags") or {}
        name = t.get("name")
        c = el.get("center") or ({"lat": el.get("lat"), "lon": el.get("lon")} if el.get("lat") else None)
        if not name or not c or not c.get("lat"):
            continue
        out.append({"n": name, "lat": float(c["lat"]), "lon": float(c["lon"]),
                    "id": f"{el.get('type')}/{el.get('id')}"})
    return out


def dist(a_lat, a_lon, b_lat, b_lon) -> float:
    return math.hypot((a_lat - b_lat) * 111_000, (a_lon - b_lon) * 88_000)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--regions", default="")
    ap.add_argument("--budget-min", type=float, default=12.0, help="OSM 을 새로 받는 시간 한도 — 남은 시군구는 다음 실행에서 이어 받는다")
    args = ap.parse_args()

    info = json.loads(INFO.read_text())
    bounds = json.loads(BOUNDS.read_text())
    sgg = {s["code"]: s for s in bounds.get("sgg", [])}
    t0 = time.time()
    waiting = 0
    cache = {}
    if CACHE.exists():
        try:
            cache = json.loads(CACHE.read_text())
        except Exception:
            cache = {}

    codes = sorted({k.split("|")[0] for k in info["items"]})
    if args.regions:
        codes = [c for c in codes if c in args.regions.split(",")]
    # 수도권 우선: 서울·인천·경기 단지의 좌표부터 채운다
    try:
        _cfg = json.loads((ROOT / "config/realestate_regions.json").read_text())
        _prio = {g: i for i, g in enumerate(_cfg.get("priority_groups", ["seoul", "incheon", "gyeonggi"]))}
        _group_of = {str(c): g["id"] for g in _cfg.get("groups", []) for c, _n in g.get("regions", [])}
        codes.sort(key=lambda c: _prio.get(_group_of.get(c, ""), len(_prio)))
    except Exception:
        pass
    found = total = 0
    for code in codes:
        region = sgg.get(code)
        if not region or not (DONG / f"{code}.json").exists():
            continue
        dongs = json.loads((DONG / f"{code}.json").read_text())
        if code not in cache:
            if (time.time() - t0) / 60 > args.budget_min:
                waiting += 1
                continue
            got = fetch_region(region["bbox"])
            if got is None:   # 서버 오류는 '단지 없음'으로 굳히지 않고 다음 실행에서 다시 받는다
                waiting += 1
                continue
            cache[code] = got
            CACHE.parent.mkdir(parents=True, exist_ok=True)
            CACHE.write_text(json.dumps(cache, ensure_ascii=False, separators=(",", ":")))   # 중간에 끊겨도 받은 만큼 남긴다
            time.sleep(2)
        cands = cache[code]
        by_norm: dict[str, list[dict]] = {}
        for c in cands:
            by_norm.setdefault(norm(c["n"]), []).append(c)

        for key, item in info["items"].items():
            if not key.startswith(code + "|"):
                continue
            total += 1
            for f in ("lat", "lon", "geo", "osm"):
                item.pop(f, None)
            center = None
            dbox = None
            umd = item.get("umd") or ""
            near = dongs_of(dongs, umd)
            if near:
                lons = [d["center"][0] for d in near if d.get("center")]
                lats = [d["center"][1] for d in near if d.get("center")]
                center = [sum(lons) / len(lons), sum(lats) / len(lats)] if lons else None
                xs = [d["bbox"] for d in near if d.get("bbox")]
                if xs:
                    dbox = [min(x[0] for x in xs), min(x[1] for x in xs),
                            max(x[2] for x in xs), max(x[3] for x in xs)]
            if dbox:
                m = 0.004  # 약 400m — 같은 법정동 밖의 동명 단지를 끌어오지 않는다
                w, s_, e, n = dbox
                dbox = [w - m, s_ - m, e + m, n + m]
            target = norm(item["name"])
            # '현대'·'대우' 같은 짧은 이름(2자 이하)은 같은 법정동 bbox 안에서 정확한 이름 후보가
            # 정확히 하나일 때만 쓴다(동을 특정하지 못하면 쓰지 않는다). 넓은 범위의 접두 일치는 막는다.
            short_name = len(target) <= 2
            pool = by_norm.get(target) or []
            if not pool and not short_name:
                # 이름이 더 긴 쪽(예: '한마을' ↔ '한마을아파트')만, 한 곳으로 특정될 때
                pool = [c for c in cands if norm(c["n"]) == target or
                        (norm(c["n"]).startswith(target) and len(norm(c["n"])) - len(target) <= 4)]
                if len({norm(c["n"]) for c in pool}) > 1:
                    pool = [c for c in pool if norm(c["n"]) == target]
            if dbox:
                pool = [c for c in pool if dbox[0] <= c["lon"] <= dbox[2] and dbox[1] <= c["lat"] <= dbox[3]]
            if not pool:
                continue
            if short_name and (not dbox or len(pool) != 1):
                continue
            if len(pool) > 1 and center:
                pool.sort(key=lambda c: dist(c["lat"], c["lon"], center[1], center[0]))
            elif len(pool) > 1:   # 동을 특정하지 못했는데 후보가 여럿이면 고르지 않는다
                continue
            # 여러 후보가 서로 멀리 떨어져 있고 동 중심과의 거리 차가 작으면 특정하지 않는다
            if len(pool) > 1 and center:
                d0 = dist(pool[0]["lat"], pool[0]["lon"], center[1], center[0])
                d1 = dist(pool[1]["lat"], pool[1]["lon"], center[1], center[0])
                if abs(d0 - d1) < 150:
                    continue
            pick = pool[0]
            item.update({"lat": round(pick["lat"], 6), "lon": round(pick["lon"], 6),
                         "geo": "osm", "osm": pick["id"]})
            found += 1

    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, separators=(",", ":")))
    info["coords_updated_at"] = time.strftime("%Y-%m-%d")
    info["coords_source"] = "© OpenStreetMap contributors (ODbL) — 단지 폴리곤·건물 이름 중심점"
    INFO.write_text(json.dumps(info, ensure_ascii=False, separators=(",", ":")))
    print(f"apt_coords: {len(codes)}개 시군구 · {found}/{total}곳 좌표 확보 · 다음에 받을 시군구 {waiting} · OSM 후보 {sum(len(v) for v in cache.values())}개")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
