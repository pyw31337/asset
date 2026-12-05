#!/usr/bin/env python3
"""즐겨찾기 단지 건축물대장 수집기 — 국토교통부 건축HUB 표제부(공공데이터포털).

대상은 `config/watch_apts.json` 의 ★ 단지뿐이다(전국 단지 전체가 아니다). K-apt 에 값이 비는 신축 단지의
건폐율·용적률·지상/지하 층수·주차대수·승강기를 건축물대장에서 채운다. 필지(법정동·번지)는
`data/realestate/apt_info.json` 의 `bjd`·`addr` 에서 얻는다(번지가 잘려 있으면 건너뛴다 — 추정하지 않는다).

  DATA_GO_KR_SERVICE_KEY=... python3 scripts/realestate/collect_apt_bldg.py
결과: data/realestate/apt_bldg.json  { items: { "11530|단지|오류동": {...} } }
키가 없거나 호출이 막히면 아무것도 쓰지 않고 정상 종료한다(0건도 정상 결과).
"""
from __future__ import annotations

import json
import os
import re
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data/realestate/apt_bldg.json"
API = "https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo"
KST = timezone(timedelta(hours=9))


def num(v):
    try:
        f = float(v)
        return f if f else None
    except (TypeError, ValueError):
        return None


def fetch(key: str, bjd: str, bun: str, ji: str) -> list[dict]:
    q = urllib.parse.urlencode({"serviceKey": key, "sigunguCd": bjd[:5], "bjdongCd": bjd[5:], "platGbCd": "0",
                                "bun": bun.zfill(4), "ji": ji.zfill(4), "numOfRows": "100", "pageNo": "1", "_type": "json"})
    with urllib.request.urlopen(urllib.request.Request(f"{API}?{q}", headers={"User-Agent": "letsasset/1.0"}), timeout=30) as r:
        body = json.loads(r.read().decode())
    items = (((body.get("response") or {}).get("body") or {}).get("items") or {}).get("item") or []
    return items if isinstance(items, list) else [items]


def summarize(rows: list[dict]) -> dict | None:
    rows = [r for r in rows if "주택" in str(r.get("mainPurpsCdNm", "")) or "아파트" in str(r.get("etcPurps", "")) or "공동" in str(r.get("mainPurpsCdNm", ""))] or rows
    if not rows:
        return None
    mx = lambda k: max([num(r.get(k)) or 0 for r in rows] or [0]) or None
    sm = lambda *ks: sum((num(r.get(k)) or 0) for r in rows for k in ks) or None
    return {"dong_n": len(rows), "bcr": mx("bcRat"), "far": mx("vlRat"), "floor_up": mx("grndFlrCnt"), "floor_down": mx("ugrndFlrCnt"),
            "households": sm("hhldCnt"), "parking": sm("indrAutoUtcnt", "outdrAutoUtcnt", "indrMechUtcnt", "oudrMechUtcnt"),
            "elevators": sm("rideUseElvtCnt"), "tot_area": sm("totArea"), "use_date": next((r.get("useAprDay") for r in rows if r.get("useAprDay")), None)}


def main() -> int:
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "")
    watch = json.loads((ROOT / "config/watch_apts.json").read_text()).get("apts", [])
    info = json.loads((ROOT / "data/realestate/apt_info.json").read_text()).get("items", {})
    prev = json.loads(OUT.read_text()) if OUT.exists() else {"items": {}}
    if not key:
        print("건축물대장: DATA_GO_KR_SERVICE_KEY 없음 — 건너뜀")
        return 0
    got = skipped = 0
    for a in watch:
        k = f"{a['code']}|{a['apt']}|{a.get('umd', '')}"
        v = info.get(k)
        m = re.search(r"(\d+)\s*-\s*(\d*)", (v or {}).get("addr", ""))
        if not v or not v.get("bjd") or not m:
            skipped += 1
            continue
        try:
            s = summarize(fetch(key, v["bjd"], m.group(1), m.group(2) or "0"))
        except Exception as e:  # 활용신청 전·한도 초과 등 — 있는 값은 유지
            print(f"건축물대장 {a['apt']}: {type(e).__name__}")
            continue
        if s:
            prev.setdefault("items", {})[k] = s
            got += 1
    prev.update({"updated_at": datetime.now(KST).strftime("%Y-%m-%d"), "source": "국토교통부 건축HUB 건축물대장 표제부 (공공데이터포털)"})
    OUT.write_text(json.dumps(prev, ensure_ascii=False, separators=(",", ":")))
    print(f"건축물대장: 수집 {got} · 건너뜀 {skipped}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
