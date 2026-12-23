#!/usr/bin/env python3
"""
렛츠에셋 부동산 — 국토교통부 아파트 전월세 실거래가(공공데이터포털) 수집 · 매매와 맞춘 전세가율

  DATA_GO_KR_SERVICE_KEY=... python3 scripts/realestate/collect_apt_rent.py
  python3 scripts/realestate/collect_apt_rent.py --summarize-only

출처: https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent (매매와 같은 키 · 공공데이터포털에서 '전월세' 활용 신청이 따로 필요할 수 있음)
대상: config/realestate_regions.json (매매와 같은 전국 시군구) · rent_backfill_months(기본 24)개월
규칙 (RULE #76): 한 번에 rent_max_calls_per_run(기본 2000)까지, 최근 달부터, 최근 3개월은 매번 다시 받는다.
결과
  data/realestate/rent/<코드>/<YYYYMM>.json  [일, 단지, 법정동, 전용㎡, 층, 보증금(만원), 월세(만원), 계약 구분(신규/갱신), 갱신요구권, 종전 보증금, 종전 월세, 건축년도]
  data/realestate/rent_apt/<코드>.json       단지별 전세 거래 {단지: [[일, 전용㎡, 층, 보증금(만원), 법정동]]} (단지 화면의 매매·전세 통합 차트용, 커밋하지 않고 배포 때 만든다)
  data/intel/rent_summary.json               지역별 최근 6개월 전세 중위가·월세 비중·갱신 비중 + 매매 중위가와 맞춘 전세가율, 전세가율 높은 단지
  data/observability/rent.json               실제 호출·성공·실패
교차검증: 같은 단지·같은 면적대의 매매 중위가 대비 전세 중위가(전세가율)가 100%를 넘으면 표시(입력 오류나 깡통전세 위험 신호).
"""
from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fetch_order import fetch_order

sys.path.insert(0, str(Path(__file__).resolve().parent))
from collect_apt_trades import key_param, month_list, txt  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
CFG = ROOT / "config" / "realestate_regions.json"
OUT = ROOT / "data" / "realestate" / "rent"
KST = timezone(timedelta(hours=9))
API = "https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent"


def num(s):
    s = (s or "").replace(",", "").strip()
    try:
        return int(float(s)) if s else 0
    except ValueError:
        return 0


def fetch_month(key: str, lawd: str, ym: str) -> list[list]:
    rows, page = [], 1
    while True:
        url = f"{API}?serviceKey={key_param(key)}&LAWD_CD={lawd}&DEAL_YMD={ym}&numOfRows=1000&pageNo={page}"
        last = None
        for i in range(3):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "LetsAsset rent collector"}), timeout=40) as r:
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
                day = f"{int(txt(it, 'dealYear')):04d}-{int(txt(it, 'dealMonth')):02d}-{int(txt(it, 'dealDay')):02d}"
            except ValueError:
                continue
            fl = txt(it, "floor")
            rows.append([day, txt(it, "aptNm"), txt(it, "umdNm"), round(float(txt(it, "excluUseAr") or 0), 2), int(fl) if fl.lstrip("-").isdigit() else 0,
                         num(txt(it, "deposit")), num(txt(it, "monthlyRent")), txt(it, "contractType"), txt(it, "useRRRight"),
                         num(txt(it, "preDeposit")), num(txt(it, "preMonthlyRent")), num(txt(it, "buildYear"))])
        total = int(root.findtext(".//totalCount") or 0)
        if page * 1000 >= total or not items:
            break
        page += 1
    rows.sort()
    return rows


def med(xs):
    return round(statistics.median(xs)) if xs else None


def cls(a):
    return "59" if 55 <= a < 65 else "84" if 80 <= a < 90 else None


def summarize(cfg) -> dict:
    since = (date.today() - timedelta(days=183)).isoformat()
    apt_dir = ROOT / "data" / "realestate" / "apt"
    regions, complexes = [], []
    for g in cfg["groups"]:
        for code, name in g["regions"]:
            d = OUT / code
            rows = []
            for p in sorted(d.glob("*.json")) if d.exists() else []:
                rows += [r for r in json.loads(p.read_text(encoding="utf-8")) if r[0] >= since]
            if not rows:
                continue
            jeonse = [r for r in rows if r[6] == 0 and r[5] > 0]
            wolse = [r for r in rows if r[6] > 0]
            renew = [r for r in rows if "갱신" in (r[7] or "")]
            sales = json.loads((apt_dir / f"{code}.json").read_text(encoding="utf-8")) if (apt_dir / f"{code}.json").exists() else {}
            sale6 = {k: [r for r in v if r[0] >= since and not r[4]] for k, v in sales.items()}
            reg = {"code": code, "name": name, "group": g["id"], "group_label": g["label"], "n": len(rows), "n_jeonse": len(jeonse), "n_wolse": len(wolse),
                   "wolse_share": round(len(wolse) / len(rows) * 100, 1), "renewal_share": round(len(renew) / len(rows) * 100, 1) if rows else None}
            for c in ("59", "84"):
                j = [r[5] for r in jeonse if cls(r[3]) == c]
                s = [r[3] for v in sale6.values() for r in v if cls(r[1]) == c]
                reg[f"jeonse{c}"] = med(j)
                reg[f"sale{c}"] = med(s)
                _ratio = round(med(j) / med(s) * 100, 1) if j and s else None; reg[f"ratio{c}"] = _ratio if _ratio is None or _ratio <= 100 else None; reg.update({"guard": "확인 필요"}) if _ratio is not None and _ratio > 100 else None  # 전세가율 가드: 100% 초과는 정상 수치로 표시·집계하지 않는다 (원본 거래는 그대로 둔다)
            regions.append(reg)
            # 단지별 전세가율: 같은 단지·같은 면적대에서 전세 3건 이상, 매매 2건 이상
            by = {}
            for r in jeonse:
                c = cls(r[3])
                if c:
                    by.setdefault((r[1], c), []).append(r[5])
            for (apt, c), js in by.items():
                ss = [r[3] for r in sale6.get(apt, []) if cls(r[1]) == c]
                if len(js) >= 3 and len(ss) >= 2:
                    complexes.append({"code": code, "region": f"{g['label']} {name}", "apt": apt, "size": f"{c}㎡대", "jeonse_man": med(js), "sale_man": med(ss),
                                      "ratio": round(med(js) / med(ss) * 100, 1), "n_jeonse": len(js), "n_sale": len(ss)})
    over_100 = [{**x, "ratio": None, "guard": "확인 필요"} for x in complexes if x["ratio"] > 100]; complexes = [x for x in complexes if x["ratio"] <= 100]; complexes.sort(key=lambda x: -x["ratio"]); over_100.sort(key=lambda x: x["apt"])  # 전세가율 가드: 100% 초과 단지는 정상 순위·통계에서 빼고 '확인 필요'로만 남긴다 (원본 거래는 그대로 둔다)
    return {"updated_at": datetime.now(KST).isoformat(timespec="seconds"), "source": "국토교통부 아파트 전월세·매매 실거래가 (공공데이터포털)",
            "note": "최근 6개월 · 금액 단위 만원 · 전세 = 월세 0원 · 전세가율 = 같은 지역(단지)·같은 면적대 전세 중위가 ÷ 매매 중위가. 100% 초과는 입력 오류 또는 깡통전세 위험 신호.",
            "regions": regions, "high_ratio_complexes": complexes[:300], "over_100": over_100[:200], "over_100_count": len(over_100)}


def build_apt_rent(cfg) -> dict:
    """월별 전월세 원본(rent/<코드>/<YYYYMM>.json)에서 지역별 '단지 → 전세 거래' 파일을 만든다.
    월세(월세 > 0)는 보증금과 월세를 하나의 값으로 합칠 수 없어 뺀다. 최근 backfill 개월 전체를 담는다."""
    out_dir = ROOT / "data" / "realestate" / "rent_apt"
    stats = {"regions": 0, "apts": 0, "rows": 0}
    for g in cfg["groups"]:
        for code, _name in g["regions"]:
            d = OUT / code
            if not d.exists():
                continue
            by: dict[str, list] = {}
            for p in sorted(d.glob("*.json")):
                for r in json.loads(p.read_text(encoding="utf-8")):
                    # [일, 단지, 법정동, 전용㎡, 층, 보증금, 월세, 계약 구분, ...]
                    if len(r) < 7 or r[6] != 0 or not r[5] or not r[0] or not r[1]:
                        continue
                    by.setdefault(r[1], []).append([r[0], r[3], r[4], r[5], r[2]])
            if not by:
                continue
            for rows in by.values():
                rows.sort(key=lambda x: x[0])
            out_dir.mkdir(parents=True, exist_ok=True)
            (out_dir / f"{code}.json").write_text(json.dumps(by, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            stats["regions"] += 1
            stats["apts"] += len(by)
            stats["rows"] += sum(len(v) for v in by.values())
    return stats


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--summarize-only", action="store_true")
    ap.add_argument("--apt-only", action="store_true", help="수집·요약 없이 단지별 전세 파일(rent_apt)만 만든다 — 배포 단계용")
    a = ap.parse_args()
    cfg = json.loads(CFG.read_text(encoding="utf-8"))
    if a.apt_only:
        print("[rent_apt]", build_apt_rent(cfg))
        return
    started = datetime.now(timezone.utc)
    stats = {"calls": 0, "ok": 0, "failed": 0, "rows": 0, "skipped_existing": 0}
    errors = []
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "").strip()
    if not a.summarize_only and key:
        months = month_list(int(cfg.get("rent_backfill_months", 24)))
        cap = int(cfg.get("rent_max_calls_per_run", 2000))
        # 수도권 우선: 호출 한도·마감에 걸려도 서울·인천·경기부터 채워진다
        prio = {g: i for i, g in enumerate(cfg.get("priority_groups", ["seoul", "incheon", "gyeonggi"]))}
        ordered_groups = sorted(cfg["groups"], key=lambda g: prio.get(g["id"], len(prio)))
        targets = [(c, n) for g in ordered_groups for c, n in g["regions"]]
        consec = 0
        pending = fetch_order(months, targets, lambda c, ym: OUT / c / f"{ym}.json", time.time())
        stats["skipped_existing"] = len(months) * len(targets) - len(pending)
        limit_s = float(os.environ.get("RENT_DEADLINE_MIN", "45")) * 60
        for ym, code, _name in pending:
            if stats["calls"] >= cap or consec >= 5:  # 연속 실패 = 활용 신청 안 됨·한도 초과 → 다음 실행에서
                break
            if (datetime.now(timezone.utc) - started).total_seconds() > limit_s:
                stats["stopped_by_deadline"] = True  # 시간 안에 요약까지 마치려고 멈춤 → 다음 실행에서 이어 받음
                break
            p = OUT / code / f"{ym}.json"
            stats["calls"] += 1
            try:
                rows = fetch_month(key, code, ym)
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
                stats["ok"] += 1
                stats["rows"] += len(rows)
                consec = 0
            except Exception as e:  # noqa: BLE001
                stats["failed"] += 1
                consec += 1
                errors.append({"code": code, "ym": ym, "error": str(e).replace(key, "[redacted]")[:200]})
            time.sleep(0.15)
        stats["pending_left"] = max(0, len(pending) - stats["calls"])
    summ = summarize(cfg)
    stats["rent_apt"] = build_apt_rent(cfg)
    (ROOT / "data" / "intel").mkdir(parents=True, exist_ok=True)
    (ROOT / "data" / "intel" / "rent_summary.json").write_text(json.dumps(summ, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (ROOT / "data" / "observability").mkdir(parents=True, exist_ok=True)
    (ROOT / "data" / "observability" / "rent.json").write_text(json.dumps({
        "schema": "lets_observability_v1", "service_id": "asset", "source": "molit_rtms_apt_rent", "observed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "duration_s": round((datetime.now(timezone.utc) - started).total_seconds(), 1), "key_present": bool(key),
        "counts": {**stats, "regions_with_data": len(summ["regions"]), "month_files": len(list(OUT.glob("*/*.json"))) if OUT.exists() else 0, "complexes_ratio": len(summ["high_ratio_complexes"])},
        "errors": errors[:20]}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[rent] 호출 {stats['calls']} · 성공 {stats['ok']} · 실패 {stats['failed']} · 거래 {stats['rows']}건 · 지역 {len(summ['regions'])} · {errors[:1]}")


if __name__ == "__main__":
    main()
