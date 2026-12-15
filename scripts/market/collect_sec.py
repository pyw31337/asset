#!/usr/bin/env python3
"""
렛츠에셋 — 미국 상장사 SEC 공시 (최근 주요 서식)

  python3 scripts/market/collect_sec.py [--top 300] [--force]

출처: SEC EDGAR (data.sec.gov submissions · www.sec.gov company_tickers) — 인증 키 없음.
대상: data/market/universe.json 의 미국 일반주(ETF 제외) 시가총액 상위 N개.
서식: 10-K · 10-Q · 8-K · 20-F · 6-K · DEF 14A · S-1 · SC 13D/G
결과
  data/market/sec_filings.json
    items: [[티커, 회사명(영문), 종목키(reutersCode), CIK, [[접수일, 서식, 접수번호, 문서, 설명], …]], …]
    feed:  전체 최신순 [[접수일, 티커, 회사명, 서식, 접수번호, 문서, CIK, 설명, 종목키], …] (최대 400건)
  data/observability/sec.json  실제 호출·성공·건수 (RULE #75)

로컬 우선(RULE #79): 결과는 파일로 먼저 남긴다. SEC 는 초당 10건 이하를 요구하므로 0.15초 간격으로 부르고,
하루 한 번(20시간 이내 결과가 있으면 건너뜀)만 돌린다. 호출이 실패하면 직전 파일의 그 회사 기록을 그대로 둔다.
외부 의존 지점: sec.gov (읽기 전용, 쓰기 없음). 환경변수 SEC_USER_AGENT 필요 — 예: "LetsAsset 담당자이름 contact@도메인" (저장소 Secret 으로 등록).
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
UNI = ROOT / "data" / "market" / "universe.json"
OUT = ROOT / "data" / "market" / "sec_filings.json"
OBS = ROOT / "data" / "observability" / "sec.json"
import os

CONTACT = os.environ.get("SEC_USER_AGENT", "").strip()  # SEC 규정: 연락처(이메일)가 든 식별 문구가 필요. 저장소 비밀값으로만 넣는다
UA = {"User-Agent": CONTACT, "Accept-Encoding": "identity"}
FORMS = {"10-K", "10-Q", "8-K", "20-F", "6-K", "DEF 14A", "S-1", "SC 13D", "SC 13G", "SC 13D/A", "SC 13G/A"}
KEEP_PER_CO = 12
FEED_MAX = 400
WINDOW_DAYS = 150
stats = {"calls": 0, "ok": 0, "failed": 0, "companies": 0, "filings": 0, "unmatched": 0}
errors: list[str] = []


def get_json(url: str):
    stats["calls"] += 1
    last = None
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                body = json.loads(r.read())
            stats["ok"] += 1
            return body
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.5 * (i + 1))
    stats["failed"] += 1
    errors.append(f"{url[:80]} {last}")
    return None


def ticker_of(key: str) -> str:
    # reutersCode: AAPL.O · BRKb.N · BF.B 등 → 대문자 티커 (SEC 는 BRK-B 꼴)
    return key.split(".")[0].upper()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--top", type=int, default=300)
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    if not CONTACT or "@" not in CONTACT:
        print("[sec] SEC_USER_AGENT(연락처 이메일이 든 식별 문구)가 없어 건너뜁니다 — SEC 는 이것 없이는 요청을 거부합니다")
        return 0
    now = datetime.now(timezone.utc)
    prev = None
    if OUT.exists():
        try:
            prev = json.loads(OUT.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            prev = None
    if prev and not a.force:
        try:
            age = now - datetime.fromisoformat(prev["updated_at"])
            if age < timedelta(hours=20):
                print(f"[sec] {age} 전에 받았습니다 — 건너뜀")
                return 0
        except Exception:  # noqa: BLE001
            pass
    if not UNI.exists():
        print("[sec] universe.json 없음 — 건너뜀")
        return 0
    uni = json.loads(UNI.read_text(encoding="utf-8"))
    us = [r for r in uni["items"] if r[2] in ("NASDAQ", "NYSE", "AMEX") and r[3] == "stock" and r[6]]
    us.sort(key=lambda r: -(r[6] or 0))
    us = us[: a.top]
    tk = get_json("https://www.sec.gov/files/company_tickers.json")
    if not tk:
        print("[sec] 티커 표를 받지 못했습니다 — 직전 결과 유지")
        return 0
    by_tk = {v["ticker"].upper(): v["cik_str"] for v in tk.values()}
    old = {r[0]: r for r in (prev or {}).get("items", [])}
    cutoff = (now - timedelta(days=WINDOW_DAYS)).strftime("%Y-%m-%d")
    items = []
    for r in us:
        t = ticker_of(r[0])
        cik = by_tk.get(t) or by_tk.get(t.replace(".", "-"))
        eng = (r[8] or "").split("|")
        name = eng[1] if len(eng) > 1 and eng[1] else r[1]
        if not cik:
            stats["unmatched"] += 1
            continue
        time.sleep(0.15)
        d = get_json(f"https://data.sec.gov/submissions/CIK{int(cik):010d}.json")
        if not d:
            if t in old:
                items.append(old[t])  # 이번에 못 받으면 직전 기록 유지
            continue
        rec = d.get("filings", {}).get("recent", {})
        rows = []
        for i, f in enumerate(rec.get("form", [])):
            day = rec["filingDate"][i]
            if f in FORMS and day >= cutoff:
                rows.append([day, f, rec["accessionNumber"][i], rec["primaryDocument"][i], (rec.get("primaryDocDescription") or [""] * (i + 1))[i]])
            if len(rows) >= KEEP_PER_CO:
                break
        if rows:
            items.append([t, name, r[0], int(cik), rows])
            stats["companies"] += 1
            stats["filings"] += len(rows)
    feed = [[f[0], c[0], c[1], f[1], f[2], f[3], c[3], f[4], c[2]] for c in items for f in c[4]]
    feed.sort(key=lambda x: (x[0], x[4]), reverse=True)
    if not items:
        print("[sec] 받은 공시가 없어 직전 결과를 유지합니다")
        return 0
    out = {"updated_at": now.isoformat(timespec="seconds"), "source": "SEC EDGAR", "window_days": WINDOW_DAYS,
           "forms": sorted(FORMS), "universe": f"미국 일반주 시가총액 상위 {len(us)}개", "items": items, "feed": feed[:FEED_MAX]}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(OUT)
    OBS.parent.mkdir(parents=True, exist_ok=True)
    OBS.write_text(json.dumps({"at": now.isoformat(timespec="seconds"), **stats, "errors": errors[:10]}, ensure_ascii=False, indent=1), encoding="utf-8")
    print("[sec]", stats)
    return 0


if __name__ == "__main__":
    sys.exit(main())
