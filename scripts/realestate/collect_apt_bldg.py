#!/usr/bin/env python3
"""단지 건축물대장 수집기 — 국토교통부 건축HUB 표제부(공공데이터포털).

무엇을 하나
  단지의 건축물대장 표제부에서 건폐율·용적률·지상/지하 층수·세대수·승강기·사용승인일을 받아
  `data/realestate/apt_bldg.json` 에 남긴다. 노후도(준공 연차)·재건축 참고 지표가 이 값을 쓴다.

무엇을 대상으로 하나 (2026-12-16 확대)
  ① `config/watch_apts.json` 의 ★ 단지 — 매일 갱신(기존 동작 그대로)
  ② `--region 11530` — 그 시군구의 `apt_info.json` 단지 중 필지(bjd)·번지가 있는 단지
  ③ `--keys "11530|한마을|개봉동,..."` — 화면에서 지금 보고 있는 단지처럼 지정한 단지
  ④ (기본) apt_info 전체에서 (번지가 있는) 단지를 거래 많은 순으로 — --limit 안에서만.
     `--watch-only` 를 주면 ①만 한다.
  한 번에 다 받지 않는다: `--limit`(기본 60건) · `--budget-min`(기본 4분) 안에서만 새로 조회하고,
  이미 받아 둔 값은 다시 부르지 않는다(멱등). 다음 실행이 이어 받는다.

  DATA_GO_KR_SERVICE_KEY=... python3 scripts/realestate/collect_apt_bldg.py
  #   ↑ 기본 실행 = ★ 단지(매일) +apt_info 단지를 거래 많은 순으로 --limit(60)곳까지.
  DATA_GO_KR_SERVICE_KEY=... python3 scripts/realestate/collect_apt_bldg.py --region 11530 --limit 20
  DATA_GO_KR_SERVICE_KEY=... python3 scripts/realestate/collect_apt_bldg.py --watch-only   # ★ 단지만

결과: data/realestate/apt_bldg.json
  { "items": { "11530|한마을|개봉동": {dong_n, bcr, far, floor_up, floor_down, households,
                                      parking, elevators, tot_area, use_date} },
    "stats": {targets, got, skipped, have, calls},
    "updated_at": "YYYY-MM-DD", "source": "..." }
키가 없거나 호출이 막히면(HTTP 403·한도·활용신청 전) 있는 값을 그대로 두고 정상 종료한다(0건도 정상 결과).
번지가 잘려 있으면 건너뛴다 — 추정해서 채우지 않는다.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data/realestate/apt_bldg.json"
INFO = ROOT / "data/realestate/apt_info.json"
WATCH = ROOT / "config/watch_apts.json"
API = "https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo"
KST = timezone(timedelta(hours=9))


def num(v):
    try:
        f = float(v)
        return f if f else None
    except (TypeError, ValueError):
        return None


def ymd(v):
    """20250808 · 2025-08-08 · 2025.08.08 → 2025-08-08 (형식이 다르면 None)."""
    s = re.sub(r"[^0-9]", "", str(v or ""))
    return f"{s[:4]}-{s[4:6]}-{s[6:8]}" if len(s) == 8 else None


def parcel(addr: str) -> tuple[str, str, str] | None:
    """K-apt 주소 → (본번, 부번, 대지/산 구분).

    '서울특별시 종로구 숭인동 766 종로청계힐스테이트' → ('766', '0', '0')
    '경기도 양주시 고읍동 451'                        → ('451', '0', '0')
    '… 평창동 108-'                                  → ('108', '0', '0')
    '… 신월동 산 12-3'                               → ('12', '3', '1')  (산번지)
    번지가 아예 없으면 None — 추정해서 채우지 않는다.
    """
    s = re.sub(r"\s+", " ", str(addr or ""))
    m = re.search(r"(동|가|리)\s*(산)?\s*(\d+)(?:\s*-\s*(\d*))?", s)
    if not m:
        return None
    return m.group(3), m.group(4) or "0", "1" if m.group(2) else "0"


def fetch(key: str, bjd: str, bun: str, ji: str, plat: str = "0") -> list[dict]:
    kp = key if "%" in key else urllib.parse.quote(key, safe="")  # 인코딩 키·디코딩 키 모두 받는다
    q = urllib.parse.urlencode({"sigunguCd": bjd[:5], "bjdongCd": bjd[5:], "platGbCd": plat,
                                "bun": bun.zfill(4), "ji": ji.zfill(4), "numOfRows": "100", "pageNo": "1", "_type": "json"})
    q = f"serviceKey={kp}&{q}"
    with urllib.request.urlopen(urllib.request.Request(f"{API}?{q}", headers={"User-Agent": "letsasset/1.0"}), timeout=30) as r:
        raw = r.read().decode()
    try:
        body = json.loads(raw)
    except ValueError:  # 오류 응답은 XML — 사유를 그대로 보여 준다
        raise RuntimeError(re.sub(r"\s+", " ", raw)[:200])
    items = (((body.get("response") or {}).get("body") or {}).get("items") or {}).get("item") or []
    return items if isinstance(items, list) else [items]


def summarize(rows: list[dict]) -> dict | None:
    rows = [r for r in rows if "주택" in str(r.get("mainPurpsCdNm", "")) or "아파트" in str(r.get("etcPurps", "")) or "공동" in str(r.get("mainPurpsCdNm", ""))] or rows
    if not rows:
        return None
    mx = lambda k: max([num(r.get(k)) or 0 for r in rows] or [0]) or None
    sm = lambda *ks: sum((num(r.get(k)) or 0) for r in rows for k in ks) or None
    out = {"dong_n": len(rows), "bcr": mx("bcRat"), "far": mx("vlRat"), "floor_up": mx("grndFlrCnt"), "floor_down": mx("ugrndFlrCnt"),
           "households": sm("hhldCnt"), "parking": sm("indrAutoUtcnt", "outdrAutoUtcnt", "indrMechUtcnt", "oudrMechUtcnt"),
           "elevators": sm("rideUseElvtCnt"), "tot_area": sm("totArea"),
           "use_date": next((ymd(r.get("useAprDay")) for r in rows if ymd(r.get("useAprDay"))), None)}
    return {k: v for k, v in out.items() if v is not None}


def targets(args, info: dict) -> list[dict]:
    """수집 대상 — ★ 단지(매일) → 지정 단지 → 지역/전체 apt_info 순. 중복은 하나로."""
    out: list[dict] = []
    seen: set[str] = set()

    def add(code, apt, umd=""):
        k = f"{code}|{apt}|{umd}"
        if k in seen:
            return
        seen.add(k)
        out.append({"code": str(code), "apt": apt, "umd": umd})

    if WATCH.exists():
        for a in json.loads(WATCH.read_text()).get("apts", []):
            add(a.get("code"), a.get("apt"), a.get("umd", ""))
    for raw in (args.keys or []):
        for part in [p for p in re.split(r"[,\n;]", raw) if p.strip()]:
            bits = part.strip().split("|")
            if len(bits) >= 2:
                add(bits[0], bits[1], bits[2] if len(bits) > 2 else "")
    if args.region or args.from_info or not args.watch_only:
        regions = {str(r) for r in (args.region or [])}
        # 거래가 많은(화면에서 자주 열리는) 단지부터 — 한 번 실행의 한도 안에서 쓸모 있는 곳을 채운다
        picked = [(k, v) for k, v in info.items()
                  if (not regions or k.split("|")[0] in regions) and parcel(v.get("addr", ""))]
        picked.sort(key=lambda kv: (-(kv[1].get("trades") or 0), kv[0]))
        for k, _v in picked:
            bits = k.split("|")
            add(bits[0], bits[1], bits[2] if len(bits) > 2 else "")
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description="단지 건축물대장(건축HUB 표제부) 수집")
    ap.add_argument("--keys", action="append", help='단지 키 "시군구코드|단지명|법정동" (쉼표 구분, 여러 번 가능)')
    ap.add_argument("--region", action="append", help="시군구 코드 (apt_info 단지를 대상으로)")
    ap.add_argument("--from-info", action="store_true", help="apt_info 전체에서 번지가 있는 단지를 차례로(기본값)")
    ap.add_argument("--watch-only", action="store_true", help="★ 단지(config/watch_apts.json)만 — 예전 동작")
    ap.add_argument("--limit", type=int, default=60, help="이번 실행에서 새로 조회할 최대 건수 (기본 60)")
    ap.add_argument("--budget-min", type=float, default=4.0, help="새 조회에 쓸 시간 예산(분, 기본 4)")
    ap.add_argument("--refresh-days", type=int, default=0, help="이 일수가 지난 값만 다시 조회 (0=이미 있으면 건너뜀)")
    args = ap.parse_args()

    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "")
    info = json.loads(INFO.read_text()).get("items", {}) if INFO.exists() else {}
    prev = json.loads(OUT.read_text()) if OUT.exists() else {"items": {}}
    prev.setdefault("items", {})
    today = datetime.now(KST).date()
    todo = targets(args, info)
    if not key:
        print("건축물대장: DATA_GO_KR_SERVICE_KEY 없음 — 건너뜀(있는 값 유지)")
        return 0

    got = skipped = calls = 0
    started = time.monotonic()
    for a in todo:
        if got >= args.limit or (time.monotonic() - started) / 60 > args.budget_min:
            break
        k = f"{a['code']}|{a['apt']}|{a.get('umd', '')}"
        old = prev["items"].get(k)
        if old and not args.refresh_days:
            skipped += 1
            continue
        if old and args.refresh_days:
            try:  # 받은 날짜를 따로 남기지 않으므로, 파일 갱신일 기준으로 다시 받는다
                if (today - datetime.fromisoformat(prev.get("updated_at", "1970-01-01")).date()).days < args.refresh_days:
                    skipped += 1
                    continue
            except ValueError:
                pass
        v = info.get(k)
        pc = parcel((v or {}).get("addr", ""))
        if not v or not v.get("bjd") or not pc:
            skipped += 1
            continue
        calls += 1
        try:
            s = summarize(fetch(key, v["bjd"], pc[0], pc[1], pc[2]))
        except urllib.error.HTTPError as e:  # 활용신청 전·키 불일치·한도 초과 — 있는 값은 유지
            print(f"건축물대장 {a['apt']}: HTTP {e.code} {e.read().decode(errors='replace')[:160]!r}")
            if e.code in (401, 403):
                break  # 키 문제면 나머지도 같다 — 오늘은 멈춘다
            continue
        except Exception as e:
            print(f"건축물대장 {a['apt']}: {type(e).__name__} {str(e)[:160]}")
            continue
        if s:
            prev["items"][k] = s
            got += 1

    prev["stats"] = {"targets": len(todo), "got": got, "skipped": skipped, "have": len(prev["items"]), "calls": calls}
    prev["targets_with_parcel"] = sum(1 for k in todo if parcel((info.get(f"{k['code']}|{k['apt']}|{k.get('umd', '')}") or {}).get("addr", "")))
    prev["updated_at"] = today.isoformat()
    prev["source"] = "국토교통부 건축HUB 건축물대장 표제부 (공공데이터포털)"
    OUT.write_text(json.dumps(prev, ensure_ascii=False, separators=(",", ":")))
    print(f"건축물대장: 대상 {len(todo)} · 새로 받음 {got} · 건너뜀 {skipped} · 보유 {len(prev['items'])} · 호출 {calls}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
