#!/usr/bin/env python3
"""
렛츠에셋 부동산 — 국토교통부 아파트 매매 실거래가(공공데이터포털) 수집·요약.

  DATA_GO_KR_SERVICE_KEY=... python3 scripts/realestate/collect_apt_trades.py
  python3 scripts/realestate/collect_apt_trades.py --summarize-only     # 받아 둔 자료로 요약만

출처: https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade (키: GitHub Secrets DATA_GO_KR_SERVICE_KEY)
대상: config/realestate_regions.json (시군구 LAWD_CD)
수집 규칙 (RULE #76 — 하루 한도 안에서 이어 받기)
  - 처음: 지역마다 backfill_months 개월치. 한 번에 max_calls_per_run 호출까지만 → 다음 실행에서 이어서(받아 둔 달은 건너뜀)
  - 최근 3개월은 받은 지 오래된 것부터 다시 받는다(신고 기한 30일 · 해제 신고 반영 — fetch_order.py)
결과
  data/realestate/trades/<코드>/<YYYYMM>.json   [일, 단지, 법정동, 전용㎡, 층, 거래가(만원), 건축년도, 해제(1/0), 동, 직거래(1/0)]
  data/realestate/summary.json                  지역×월 거래 수·평당 중위가·59/84㎡ 중위가 + 지역 요약
  data/realestate/recent/<코드>.json            최근 6개월 거래(목록·단지 검색용)
  data/realestate/apt/<코드>.json               단지별 전체 기간 거래(단지 실거래가 차트)
  data/realestate/apt_index.json                단지 찾기 색인
  data/observability/realestate.json            실제 호출·성공·실패 건수
"""
from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fetch_order import fetch_order

ROOT = Path(__file__).resolve().parents[2]
CFG = ROOT / "config" / "realestate_regions.json"
OUT = ROOT / "data" / "realestate"
KST = timezone(timedelta(hours=9))
API = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade"
PYEONG = 3.305785


def month_list(n: int) -> list[str]:
    d = date.today().replace(day=1)
    out = []
    for _ in range(n):
        out.append(d.strftime("%Y%m"))
        d = (d - timedelta(days=1)).replace(day=1)
    return out  # 최근 달부터


def key_param(key: str) -> str:
    # 공공데이터포털은 '인코딩 키'(%가 들어 있음)와 '디코딩 키'를 함께 준다 — 어느 쪽이 등록돼도 되게
    return key if "%" in key else urllib.parse.quote(key, safe="")


def txt(el, tag):
    v = el.findtext(tag)
    return v.strip() if v else ""


def fetch_month(key: str, lawd: str, ym: str) -> list[list]:
    rows, page = [], 1
    while True:
        url = f"{API}?serviceKey={key_param(key)}&LAWD_CD={lawd}&DEAL_YMD={ym}&numOfRows=1000&pageNo={page}"
        req = urllib.request.Request(url, headers={"User-Agent": "LetsAsset realestate collector"})
        last = None
        for i in range(3):
            try:
                with urllib.request.urlopen(req, timeout=40) as r:
                    body = r.read()
                break
            except Exception as e:  # noqa: BLE001
                last = e
                time.sleep(2 * (i + 1))
        else:
            raise RuntimeError(f"요청 실패: {last}")
        root = ET.fromstring(body)
        code = root.findtext(".//resultCode") or root.findtext(".//returnReasonCode") or ""
        if code not in ("000", "00"):
            msg = root.findtext(".//resultMsg") or root.findtext(".//returnAuthMsg") or body[:200].decode("utf-8", "ignore")
            raise RuntimeError(f"API 오류 {code}: {msg}")
        items = root.findall(".//item")
        for it in items:
            try:
                price = int(txt(it, "dealAmount").replace(",", ""))
                area = float(txt(it, "excluUseAr") or 0)
                day = f"{int(txt(it, 'dealYear')):04d}-{int(txt(it, 'dealMonth')):02d}-{int(txt(it, 'dealDay')):02d}"
            except ValueError:
                continue
            rows.append([day, txt(it, "aptNm"), txt(it, "umdNm"), round(area, 2), int(txt(it, "floor") or 0) if txt(it, "floor").lstrip("-").isdigit() else 0,
                         price, int(txt(it, "buildYear") or 0) if txt(it, "buildYear").isdigit() else 0,
                         1 if txt(it, "cdealType") else 0, txt(it, "aptDong"), 1 if "직거래" in txt(it, "dealingGbn") else 0])
        total = int(root.findtext(".//totalCount") or 0)
        if page * 1000 >= total or not items:
            break
        page += 1
    rows.sort()
    return rows


def med(xs):
    return round(statistics.median(xs)) if xs else None


def read_month(code: str, ym: str) -> list[list]:
    p = OUT / "trades" / code / f"{ym}.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else []


def legacy_split(cfg) -> dict:
    """개편 전 코드(예: 화성시 41590)의 거래를 법정동 이름으로 새 구(41591~41597)에 나눈다 → {새코드: {YYYYMM: [행]}}"""
    out = {}
    for old, v in cfg.get("legacy", {}).items():
        umd_to = {}
        for new in v["to"]:
            d = OUT / "trades" / new
            for p in (d.glob("*.json") if d.exists() else []):
                for r in json.loads(p.read_text(encoding="utf-8")):
                    umd_to.setdefault(r[2], new)
        d = OUT / "trades" / old
        for p in (d.glob("*.json") if d.exists() else []):
            for r in json.loads(p.read_text(encoding="utf-8")):
                new = umd_to.get(r[2])
                if new:
                    out.setdefault(new, {}).setdefault(p.stem, []).append(r)
    return out


def summarize(cfg) -> dict:
    regions = [(g["id"], g["label"], code, name) for g in cfg["groups"] for code, name in g["regions"]]
    out_regions, series, apt_index = [], {}, []
    extra = legacy_split(cfg)
    OUT.mkdir(parents=True, exist_ok=True)
    six_ago = (date.today().replace(day=1) - timedelta(days=183)).strftime("%Y-%m-%d")
    for gid, glabel, code, name in regions:
        d = OUT / "trades" / code
        ex = extra.get(code, {})
        months = sorted(({p.stem for p in d.glob("*.json")} if d.exists() else set()) | set(ex))

        def rows_for(ym, code=code, ex=ex):
            rows = read_month(code, ym)
            if ex.get(ym):  # 개편 전 코드로 잡힌 거래를 더한다(겹치는 행은 한 번만)
                seen = {tuple(r) for r in rows}
                rows = sorted(rows + [r for r in ex[ym] if tuple(r) not in seen])
            return rows
        s, recent, by_apt = [], [], {}
        for ym in months:
            rows = rows_for(ym)
            for r in rows:  # 단지별 전체 기간 거래 [일, 전용㎡, 층, 거래가, 해제, 동, 법정동]
                by_apt.setdefault(r[1], []).append([r[0], r[3], r[4], r[5], r[7], r[8], r[2]])
            ok = [r for r in rows if not r[7]]  # 해제된 거래 제외
            ppy = [r[5] / (r[3] / PYEONG) for r in ok if r[3] > 0]
            s.append({"ym": ym, "n": len(ok), "ppy": med(ppy),
                      "p59": med([r[5] for r in ok if 55 <= r[3] < 65]), "p84": med([r[5] for r in ok if 80 <= r[3] < 90]),
                      "cancel": sum(r[7] for r in rows)})
            recent += [r for r in rows if r[0] >= six_ago]
        series[code] = s
        if by_apt:
            (OUT / "apt").mkdir(parents=True, exist_ok=True)
            (OUT / "apt" / f"{code}.json").write_text(json.dumps({k: sorted(v) for k, v in by_apt.items()}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            for k, v in by_apt.items():
                by_umd = {}  # 같은 시군구에 이름이 같은 다른 단지가 있어 법정동별로 따로 싣는다
                for x in v:
                    if not x[4]:
                        by_umd.setdefault(x[6], []).append(x[0])
                for umd, days in by_umd.items():
                    apt_index.append([code, k, umd, len(days), max(days)])
        if recent:
            (OUT / "recent").mkdir(parents=True, exist_ok=True)
            (OUT / "recent" / f"{code}.json").write_text(json.dumps(sorted(recent, reverse=True), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        # 지역 요약: 최근 3개월 vs 1년 전 같은 3개월
        def win(off):
            seg = [x for x in s if x["ym"] in month_keys(off)]
            rows_ = []
            for ym in month_keys(off):
                rows_ += [r for r in rows_for(ym) if not r[7]]
            return seg, rows_
        now_months, now_rows = win(0)
        ago_months, ago_rows = win(12)
        ppy_now = med([r[5] / (r[3] / PYEONG) for r in now_rows if r[3] > 0])
        ppy_ago = med([r[5] / (r[3] / PYEONG) for r in ago_rows if r[3] > 0])
        out_regions.append({"code": code, "name": name, "group": gid, "group_label": glabel, "months": len(months), "total": sum(x["n"] for x in s),
                            "from": months[0] if months else None, "to": months[-1] if months else None,
                            "n3": len(now_rows), "n3_months": len(now_months), "ppy3": ppy_now,
                            "ppy3_yoy": round((ppy_now / ppy_ago - 1) * 100, 1) if ppy_now and ppy_ago and len(now_months) == len(ago_months) == 3 else None,
                            "p84_3": med([r[5] for r in now_rows if 80 <= r[3] < 90]), "p59_3": med([r[5] for r in now_rows if 55 <= r[3] < 65]),
                            "last_trade": max((r[0] for r in now_rows), default=None)})
    # 단지 찾기용 색인 [지역코드, 단지, 법정동, 거래 수, 마지막 거래일] — 거래 많은 순
    (OUT / "apt_index.json").write_text(json.dumps(sorted(apt_index, key=lambda x: -x[3]), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return {"updated_at": datetime.now(KST).isoformat(timespec="seconds"), "groups": [{"id": g["id"], "label": g["label"]} for g in cfg["groups"]],
            "regions": out_regions, "regions_target": len(regions), "series": series,
            "note": "최근 3개월 = 이번 달 포함 직전 3개 달(신고 기한 30일이라 이번 달은 덜 찼을 수 있음). 해제 거래 제외. 평당 = 전용면적 3.3㎡ 기준.",
            "source": "국토교통부 아파트 매매 실거래가 (공공데이터포털)"}


def month_keys(offset_months: int) -> list[str]:
    d = date.today().replace(day=1)
    for _ in range(offset_months):
        d = (d - timedelta(days=1)).replace(day=1)
    keys = []
    for _ in range(3):
        keys.append(d.strftime("%Y%m"))
        d = (d - timedelta(days=1)).replace(day=1)
    return keys


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--summarize-only", action="store_true")
    ap.add_argument("--regions", default="",
                    help="쉼표 구분 법정동 시군구 코드만 다시 받기(예: 28110,28140,28260,28720). "
                         "비우면 전체 순회. collect.yml 수동 실행 backfill_regions용.")
    a = ap.parse_args()
    cfg = json.loads(CFG.read_text(encoding="utf-8"))
    started = datetime.now(timezone.utc)
    stats = {"calls": 0, "ok": 0, "failed": 0, "rows": 0, "skipped_existing": 0}
    errors = []
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "").strip()
    errors_at_end = False
    if not a.summarize_only:
        if not key:
            print("[realestate] DATA_GO_KR_SERVICE_KEY 가 없어 수집을 건너뜁니다(요약만).", file=sys.stderr)
        else:
            months = month_list(int(cfg.get("backfill_months", 36)))
            cap = int(cfg.get("max_calls_per_run", 1200))
            consec = 0
            # 수도권 우선: 호출 한도·마감에 걸려도 서울·인천·경기부터 채워진다
            prio = {g: i for i, g in enumerate(cfg.get("priority_groups", ["seoul", "incheon", "gyeonggi"]))}
            ordered_groups = sorted(cfg["groups"], key=lambda g: prio.get(g["id"], len(prio)))
            targets = [(c, n) for g in ordered_groups for c, n in g["regions"]] + [(c, v["name"]) for c, v in cfg.get("legacy", {}).items()]
            if a.regions:
                want = {c.strip() for c in a.regions.split(",") if c.strip()}
                targets = [t for t in targets if str(t[0]) in want]
                print(f"[realestate] --regions 지정: {sorted(want)}만 받는다 ({len(targets)}곳)")
            deadline = started + timedelta(minutes=float(os.environ.get("RE_DEADLINE_MIN", "45")))
            pending = fetch_order(months, targets, lambda c, ym: OUT / "trades" / c / f"{ym}.json", time.time(), force=bool(a.regions))
            stats["skipped_existing"] = len(months) * len(targets) - len(pending)
            for ym, code, name in pending:
                if stats["calls"] >= cap or consec >= 5:
                    break
                if datetime.now(timezone.utc) >= deadline:
                    stats["stopped_by_deadline"] = True
                    break
                p = OUT / "trades" / code / f"{ym}.json"
                stats["calls"] += 1
                try:
                    rows = fetch_month(key, code, ym)
                    p.parent.mkdir(parents=True, exist_ok=True)
                    temp = p.with_suffix(".tmp")
                    temp.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
                    temp.replace(p)
                    stats["ok"] += 1
                    stats["rows"] += len(rows)
                    consec = 0
                except Exception as e:  # noqa: BLE001
                    stats["failed"] += 1
                    consec += 1
                    reason = str(e).replace(key, "[redacted]")[:200]
                    errors.append({"code": code, "ym": ym, "error": reason})
                    print("  ✗", name, ym, reason, file=sys.stderr)
                time.sleep(0.15)
            stats["pending_left"] = max(0, len(pending) - stats["calls"])
            if stats["calls"] and stats["ok"] == 0:
                errors_at_end = True
                print("[realestate] 모든 호출 실패 — 키·신청 상태를 확인해 주세요:", errors[:2], file=sys.stderr)
    previous_path = OUT / "summary.json"
    previous = json.loads(previous_path.read_text(encoding="utf-8")) if previous_path.exists() else {}
    summ = summarize(cfg)
    last_success = summ["updated_at"] if stats["ok"] else previous.get("last_success_at")
    summ["last_success_at"] = last_success
    summ["collection"] = previous.get("collection") if a.summarize_only else {
        "observed_at": datetime.now(KST).isoformat(timespec="seconds"),
        "counts": stats,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "summary.json").write_text(json.dumps(summ, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    obs = {"schema": "lets_observability_v1", "service_id": "asset", "source": "molit_rtms_apt_trade",
           "observed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "duration_s": round((datetime.now(timezone.utc) - started).total_seconds(), 1),
           "counts": {**stats, "regions": len(summ["regions"]), "month_files": len(list((OUT / "trades").glob("*/*.json"))) if (OUT / "trades").exists() else 0},
           # 1년 넘게 받았는데 거래가 한 건도 없는 곳 — 행정구역 코드가 바뀌었는지 확인할 단서(2026-07 광주·전남 사례)
           "zero_trade_regions": [f"{r['code']} {r['name']}" for r in summ["regions"] if r["months"] >= 12 and not r["total"]],
           "errors": errors[:20], "key_present": bool(key), "last_success_at": last_success}
    (ROOT / "data" / "observability").mkdir(parents=True, exist_ok=True)
    if not a.summarize_only:
        (ROOT / "data" / "observability" / "realestate.json").write_text(json.dumps(obs, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[realestate] 호출 {stats['calls']} · 성공 {stats['ok']} · 실패 {stats['failed']} · 거래 {stats['rows']}건 · 지역 {len(summ['regions'])}")
    if errors_at_end:
        sys.exit(1)


if __name__ == "__main__":
    main()
