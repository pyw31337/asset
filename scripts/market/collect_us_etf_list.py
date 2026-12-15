#!/usr/bin/env python3
"""
렛츠에셋 — 미국 ETF·ETN 전체 목록 (나스닥 스크리너)

  python3 scripts/market/collect_us_etf_list.py [--force]

출처: api.nasdaq.com/api/screener/etf (키 없음). 미국에 상장된 ETF·ETN 이름·종가·등락률·1년 수익률.
결과
  data/market/us_etf_list.json
    items: [[심볼, 이름, 종가($), 등락률(%), 1년 수익률(%)], …]   as_of: 나스닥이 알려 준 기준 시각
  data/observability/us_etf_list.json  실제 호출·성공·건수 (RULE #75)
config/us_etfs.json 의 선별 종목(상세·일봉이 있는 것)은 universe 쪽이 따로 갖고, 화면에서 심볼로 겹침을 걸러 낸다.
로컬 우선(RULE #79): 하루 한 번(20시간 이내 결과가 있으면 건너뜀), 실패하면 직전 파일을 그대로 둔다.
외부 의존 지점: api.nasdaq.com (읽기 전용).
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "market" / "us_etf_list.json"
OBS = ROOT / "data" / "observability" / "us_etf_list.json"
URL = "https://api.nasdaq.com/api/screener/etf?download=true"
UA = {"User-Agent": "Mozilla/5.0 (LetsAsset ETF list collector)", "Accept": "application/json"}


def num(s):
    try:
        return float(str(s).replace("$", "").replace("%", "").replace(",", "").strip())
    except (TypeError, ValueError):
        return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    now = datetime.now(timezone.utc)
    if OUT.exists() and not a.force:
        try:
            if now - datetime.fromisoformat(json.loads(OUT.read_text(encoding="utf-8"))["updated_at"]) < timedelta(hours=20):
                print("[us_etf_list] 20시간 이내에 받았습니다 — 건너뜀")
                return 0
        except Exception:  # noqa: BLE001
            pass
    stats = {"calls": 1, "ok": 0, "failed": 0, "items": 0}
    try:
        with urllib.request.urlopen(urllib.request.Request(URL, headers=UA), timeout=40) as r:
            d = json.loads(r.read())
        rows = d["data"]["data"]["rows"]
        as_of = d["data"].get("dataAsOf")
    except Exception as e:  # noqa: BLE001
        stats["failed"] = 1
        print(f"[us_etf_list] 받지 못했습니다({e}) — 직전 결과 유지")
        OBS.parent.mkdir(parents=True, exist_ok=True)
        OBS.write_text(json.dumps({"at": now.isoformat(timespec="seconds"), **stats, "error": str(e)[:160]}, ensure_ascii=False, indent=1), encoding="utf-8")
        return 0
    stats["ok"] = 1
    items, seen = [], set()
    for x in rows:
        sym = (x.get("symbol") or "").strip()
        if not sym or sym in seen:
            continue
        seen.add(sym)
        items.append([sym, (x.get("companyName") or "").strip(), num(x.get("lastSalePrice")), num(x.get("percentageChange")), num(x.get("oneYearPercentage"))])
    if not items:
        print("[us_etf_list] 빈 목록 — 직전 결과 유지")
        return 0
    stats["items"] = len(items)
    out = {"updated_at": now.isoformat(timespec="seconds"), "as_of": as_of, "source": "Nasdaq ETF screener", "items": items}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(OUT)
    OBS.parent.mkdir(parents=True, exist_ok=True)
    OBS.write_text(json.dumps({"at": now.isoformat(timespec="seconds"), **stats}, ensure_ascii=False, indent=1), encoding="utf-8")
    print("[us_etf_list]", stats, as_of)
    return 0


if __name__ == "__main__":
    sys.exit(main())
