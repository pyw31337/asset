#!/usr/bin/env python3
"""렛츠에셋 — 내 취향 후보 색인(data/taste_pool.json)을 만든다.

시세 스냅숏·전 종목 유니버스·재무·실거래 요약을 한 파일로 줄여,
취향 화면이 모바일에서도 한 번에 받을 수 있게 한다(계산은 브라우저).
배포(pages.yml)에서 package_site.py 앞에 실행한다. 자료가 없으면 조용히 건너뛴다.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"

GROUP_KR = {
    "kr_stock": "국내주식", "us_stock": "미국주식", "kr_etf": "국내ETF", "etf": "미국ETF",
    "kr_index": "지수", "us_index": "지수", "world_index": "지수", "crypto": "가상자산",
    "commodity": "원자재", "fx": "환율", "rate": "금리", "ratio": "지표",
}


def load(name, default):
    try:
        with open(DATA / name, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return default


def band_cap(cap, market):
    if not cap:
        return None
    if market in ("NASDAQ", "NYSE", "AMEX", "US_ETF"):
        # 백만 달러
        if cap < 10000:
            return "시총 100억 달러 미만"
        if cap < 100000:
            return "시총 100~1,000억 달러"
        if cap < 500000:
            return "시총 1,000~5,000억 달러"
        return "시총 5,000억 달러 이상"
    # 억원
    if cap < 5000:
        return "시총 5,000억원 미만"
    if cap < 50000:
        return "시총 5,000억~5조원"
    if cap < 500000:
        return "시총 5조~50조원"
    return "시총 50조원 이상"


def band_price(price, market):
    if price is None:
        return None
    us = market in ("NASDAQ", "NYSE", "AMEX", "US_ETF")
    steps = [100, 300, 1000] if us else [10000, 50000, 100000, 500000]
    labels = (["$100 미만", "$100~300", "$300~1,000", "$1,000 이상"] if us
              else ["1만원 미만", "1~5만원", "5~10만원", "10~50만원", "50만원 이상"])
    for i, edge in enumerate(steps):
        if price < edge:
            return labels[i]
    return labels[-1]


def band_per(per):
    if per is None or per <= 0:
        return None
    if per < 10:
        return "PER 10 미만"
    if per < 20:
        return "PER 10~20"
    if per < 40:
        return "PER 20~40"
    return "PER 40 이상"


def band_roe(roe):
    if roe is None:
        return None
    if roe < 0:
        return "적자·ROE 마이너스"
    if roe < 10:
        return "ROE 10% 미만"
    if roe < 20:
        return "ROE 10~20%"
    return "ROE 20% 이상"


def main() -> int:
    snap = load("market/snapshot.json", {})
    uni = load("market/universe.json", {})
    fund = load("intel/fundamentals.json", {})
    summary = load("realestate/summary.json", {})
    apt_index = load("realestate/apt_index.json", [])
    if not snap and not uni:
        print("taste pool: 시세 자료가 없어 건너뜁니다")
        return 0

    fmap = {x.get("code"): x for x in (fund.get("items") or []) if x.get("code")}
    sniff = {i.get("y"): i for i in (snap.get("items") or []) if i.get("y")}

    symbols = {}

    def add(key, name, market, kind, price, cap, chg1d, chg1y, extra, per=None, pbr=None, roe=None):
        if not key or not name:
            return
        entry = {
            "k": key, "n": name, "m": market or "", "g": kind,
            "p": price, "cap": cap, "d1": chg1d, "y1": chg1y,
            "size": band_cap(cap, market), "band": band_price(price, market),
            "per": per, "pbr": pbr, "roe": roe,
            "perBand": band_per(per), "roeBand": band_roe(roe),
            "sector": (extra.split("|")[2] if extra and "|" in extra else ""),
        }
        symbols[key] = entry

    for key, it in sniff.items():
        kind = GROUP_KR.get(it.get("group"), it.get("group") or "기타")
        cap = None
        price = it.get("last")
        u = None
        for row in (uni.get("items") or []):
            if row and row[0] == key:
                u = row
                break
        if u:
            cap = u[6]
            price = u[4] if u[4] is not None else price
        f = fmap.get(str(key).replace(".KS", "").replace(".KQ", ""))
        add(key, it.get("name"), (u[2] if u else ""), kind, price, cap,
            it.get("chg1d"), it.get("chg1y"), (u[8] if u and len(u) > 8 else None),
            f.get("per") if f else None, f.get("pbr") if f else None, f.get("roe") if f else None)

    rows = list(uni.get("items") or [])

    def rank(row):
        return row[6] if len(row) > 6 and row[6] is not None else 0

    kr = [r for r in rows if r[2] in ("KOSPI", "KOSDAQ") and r[3] == "stock"]
    us = [r for r in rows if r[2] in ("NASDAQ", "NYSE", "AMEX") and r[3] == "stock"]
    etf = [r for r in rows if r[3] == "etf"]
    kr.sort(key=rank, reverse=True)
    us.sort(key=rank, reverse=True)
    etf.sort(key=rank, reverse=True)
    for r in kr[:320]:
        f = fmap.get(str(r[0]))
        add(r[0], r[1], r[2], "국내주식", r[4], r[6], r[5], None, r[8] if len(r) > 8 else None,
            f.get("per") if f else None, f.get("pbr") if f else None, f.get("roe") if f else None)
    for r in us[:180]:
        add(r[0], r[1], r[2], "미국주식", r[4], r[6], r[5], None, r[8] if len(r) > 8 else None)
    for r in etf[:140]:
        kind = "국내ETF" if r[2] in ("KOSPI", "KOSDAQ") else "미국ETF"
        add(r[0], r[1], r[2], kind, r[4], r[6], r[5], r[9] if len(r) > 9 else None, r[8] if len(r) > 8 else None)

    regions = {}
    for reg in (summary.get("regions") or []):
        if not reg.get("code"):
            continue
        regions[reg["code"]] = {
            "code": reg["code"], "name": reg.get("name", ""), "group": reg.get("group", ""),
            "groupLabel": reg.get("group_label", ""), "ppy3": reg.get("ppy3"),
            "p59": reg.get("p59_3"), "p84": reg.get("p84_3"), "n3": reg.get("n3"),
        }

    by_region = {}
    for row in apt_index or []:
        if not isinstance(row, (list, tuple)) or len(row) < 5:
            continue
        code, apt, umd, n, last = row[0], row[1], row[2], row[3], row[4]
        if not code or not apt:
            continue
        by_region.setdefault(str(code), []).append({"c": str(code), "a": apt, "u": umd or "", "n": n or 0, "l": last})
    apts = []
    for code, items in by_region.items():
        items.sort(key=lambda x: x["n"], reverse=True)
        apts.extend(items[:16])

    out = {
        "built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "symbols": list(symbols.values()),
        "regions": list(regions.values()),
        "apts": apts,
    }
    target = DATA / "taste_pool.json"
    with open(target, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(",", ":"))
    print(f"taste pool: {len(out['symbols'])} symbols · {len(regions)} regions · {len(apts)} apts "
          f"({target.stat().st_size / 1024:.0f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
