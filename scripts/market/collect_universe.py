#!/usr/bin/env python3
"""
렛츠에셋 — 전 종목 목록·시세 (검색·전체 목록용)

  python3 scripts/market/collect_universe.py

출처: 네이버 증권
  - 국내: m.stock.naver.com/api/stocks/marketValue/{KOSPI|KOSDAQ} (코스피 목록에 ETF·ETN 포함)
  - 국내 ETF 보강(NAV·3개월 수익률): finance.naver.com/api/sise/etfItemList.nhn
  - 미국: api.stock.naver.com/stock/exchange/{NASDAQ|NYSE|AMEX}/marketValue
결과
  data/market/universe.json
    items: [키, 이름, 시장, 종류, 현재가, 등락률(%), 시가총액, 거래대금, 영문명/업종, NAV, 3개월 수익률]
      키 = 국내 6자리 코드 · 미국 reutersCode(네이버 주소에 그대로 쓰임)
      시가총액 = 국내 억원 · 미국 백만 달러 / 거래대금 = 국내 백만원 · 미국 천 달러
  data/observability/universe.json  실제 호출·성공·종목 수 (RULE #75)
일봉 기록(차트)은 collect_market.py 가 고른 종목만 받는다. 여기서는 하루치 시세만.
"""
from __future__ import annotations

import json
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "market" / "universe.json"
OBS = ROOT / "data" / "observability" / "universe.json"
KST = timezone(timedelta(hours=9))
UA = {"User-Agent": "Mozilla/5.0 (LetsAsset universe collector)"}
stats = {"calls": 0, "ok": 0, "failed": 0}
errors: list[str] = []


def get(url: str, probe: bool = False):
    stats["calls"] += 1
    last = None
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                body = r.read()
            stats["ok"] += 1
            return body
        except Exception as e:  # noqa: BLE001
            last = e
            if probe or ("/basic" in url and hasattr(e, "code")):  # 주소 코드 탐색 중 없는 코드(HTTP 4xx·5xx)는 바로 다음 후보로
                stats["probe_miss"] = stats.get("probe_miss", 0) + 1
                return None
            time.sleep(1.5 * (i + 1))
    stats["failed"] += 1
    errors.append(f"{url[:90]} {last}")
    return None


def num(v):
    if v is None:
        return None
    try:
        s = str(v).replace(",", "").strip()
        return None if s in ("", "N/A", "-") else float(s)
    except ValueError:
        return None


def r2(v, d=2):
    return None if v is None else round(v, d)


def paged(base: str, size: int = 100):
    out, page, total = [], 1, None
    while True:
        b = get(f"{base}?page={page}&pageSize={size}")
        if b is None:
            break
        d = json.loads(b)
        st = d.get("stocks") or []
        out += st
        total = d.get("totalCount") or total or 0
        if not st or page * size >= total:
            break
        page += 1
        time.sleep(0.2)
    return out, total


def main():
    started = datetime.now(timezone.utc)
    items, counts = [], {}
    # 국내 ETF 보강 자료
    etf = {}
    b = get("https://finance.naver.com/api/sise/etfItemList.nhn")
    if b:
        try:
            for e in json.loads(b.decode("euc-kr", "ignore"))["result"]["etfItemList"]:
                etf[e["itemcode"]] = e
        except Exception as e:  # noqa: BLE001
            errors.append(f"etf parse {e}")
    for mk in ("KOSPI", "KOSDAQ"):
        rows, total = paged(f"https://m.stock.naver.com/api/stocks/marketValue/{mk}")
        counts[mk] = {"listed": total, "got": len(rows)}
        for s in rows:
            code = s.get("itemCode")
            if not code:
                continue
            t = s.get("stockEndType") or "stock"
            e = etf.get(code, {})
            items.append([code, s.get("stockName"), mk, t, num(s.get("closePrice")), num(s.get("fluctuationsRatio")),
                          num(s.get("marketValue")), num(s.get("accumulatedTradingValue")), None,
                          num(e.get("nav")), r2(num(e.get("threeMonthEarnRate")))])
    for ex in ("NASDAQ", "NYSE", "AMEX"):
        rows, total = paged(f"https://api.stock.naver.com/stock/exchange/{ex}/marketValue")
        counts[ex] = {"listed": total, "got": len(rows)}
        for s in rows:
            key = s.get("reutersCode") or s.get("symbolCode")
            if not key:
                continue
            mv = num(s.get("marketValue"))
            tv = num(s.get("accumulatedTradingValue"))
            ind = (s.get("industryCodeType") or {}).get("industryGroupKor") or ""
            items.append([key, s.get("stockName"), ex, s.get("stockEndType") or "stock", num(s.get("closePrice")), num(s.get("fluctuationsRatio")),
                          r2(mv / 1000 if mv else None, 1), r2(tv, 0), f"{s.get('symbolCode') or ''}|{s.get('stockNameEng') or ''}|{ind}", None, None])
    # 미국 ETF — 목록 API에 없어 심볼별로 받는다 (SPY / QQQ.O / SCHD.K 중 맞는 주소 코드를 찾는다)
    cfg = json.loads((ROOT / "config" / "us_etfs.json").read_text(encoding="utf-8"))
    got = 0
    for sym in cfg["symbols"]:
        for key in (sym, f"{sym}.O", f"{sym}.K"):
            b = get(f"https://api.stock.naver.com/stock/{key}/basic")
            d = None
            if b:
                try:
                    d = json.loads(b)
                except ValueError:
                    d = None
            if d and d.get("reutersCode") and d.get("closePrice"):
                ex = (d.get("stockExchangeType") or {}).get("name") or "US"
                items.append([d["reutersCode"], d.get("stockName"), ex if ex in ("NASDAQ", "NYSE", "AMEX") else "AMEX", "etf",
                              num(d.get("closePrice")), num(d.get("fluctuationsRatio")), None, None, f"{sym}|{d.get('stockNameEng') or ''}|ETF", None, None])
                got += 1
                break
            time.sleep(0.1)
    counts["US_ETF"] = {"listed": len(cfg["symbols"]), "got": got}
    if len(items) < 1000:
        # 목록이 거의 비었으면 지난 자료를 지키고 실패로 남긴다
        print(f"[universe] 종목 {len(items)}개 — 너무 적어 저장하지 않습니다. {errors[:3]}", file=sys.stderr)
    else:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(json.dumps({
            "updated_at": datetime.now(KST).isoformat(timespec="seconds"),
            "source": "네이버 증권 (국내·미국 상장 종목 시세)",
            "fields": ["key", "name", "market", "type", "price", "chg1d", "cap", "tvalue", "extra", "nav", "chg3m"],
            "units": {"cap": {"KR": "억원", "US": "백만 달러"}, "tvalue": {"KR": "백만원", "US": "천 달러"}},
            "counts": counts, "items": items,
        }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    OBS.parent.mkdir(parents=True, exist_ok=True)
    OBS.write_text(json.dumps({
        "schema": "lets_observability_v1", "service_id": "asset", "source": "naver_stock_universe",
        "observed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "duration_s": round((datetime.now(timezone.utc) - started).total_seconds(), 1),
        "counts": {**stats, "items": len(items), "markets": counts, "etf_enriched": sum(1 for x in items if x[9] is not None)},
        "errors": errors[:20],
    }, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[universe] 호출 {stats['calls']} · 성공 {stats['ok']} · 실패 {stats['failed']} · 종목 {len(items)} {counts}")


if __name__ == "__main__":
    main()
