#!/usr/bin/env python3
"""
지하철역 좌표 — 지도 위에 역명이 항상 보이게 하는 보조 레이어.

  python3 scripts/geo/collect_metro_stations.py

출처: 위키데이터의 지하철역 항목(Q928830) 좌표(P625). 공개·CC0. 타일(OpenStreetMap)이
역 이름을 그려 주지만 줌·지역에 따라 빠지므로, 같은 이름을 우리 손으로 한 번 더 얹는다.
결과: data/geo/metro_stations.json  (한국 영역, 37.0~38.3 / 126.3~128.5)
"""
from __future__ import annotations

import json
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "geo" / "metro_stations.json"
KST = timezone(timedelta(hours=9))
UA = "LetsAsset/1.0 (public data collector; +https://pyw31337.github.io/asset/)"

QUERY = """SELECT ?item ?itemLabel ?coord WHERE {
  ?item wdt:P31/wdt:P279* wd:Q928830; wdt:P625 ?coord; wdt:P17 wd:Q884.
  SERVICE wikibase:label { bd:serviceParam wikibase:language "ko,en". }
}"""


def main() -> None:
    url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": QUERY, "format": "json"})
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r:
        rows = json.loads(r.read())["results"]["bindings"]
    seen = set()
    stations = []
    for b in rows:
        point = b["coord"]["value"].replace("Point(", "").replace(")", "").split()
        lon, lat = float(point[0]), float(point[1])
        if not (36.9 <= lat <= 38.4 and 126.2 <= lon <= 128.6):
            continue
        name = b["itemLabel"]["value"]
        key = (name, round(lat, 4), round(lon, 4))
        if key in seen:
            continue
        seen.add(key)
        stations.append({"n": name, "lat": round(lat, 5), "lon": round(lon, 5),
                         "q": b["item"]["value"].rsplit("/", 1)[1]})
    stations.sort(key=lambda s: s["n"])
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "updated_at": datetime.now(KST).isoformat(timespec="seconds"),
        "source": {"name": "위키데이터 지하철역 좌표(P625)", "url": "https://query.wikidata.org",
                   "license": "CC0", "note": "OpenStreetMap 타일의 역명을 보완하는 보조 레이어"},
        "count": len(stations), "stations": stations,
    }, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"[metro] 역 {len(stations)}곳 → {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
