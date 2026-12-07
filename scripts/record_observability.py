#!/usr/bin/env python3
"""렛츠에셋 실행 관측 원장 — 허브·관리 화면이 읽는 data/observability/latest.json 을 실제 원장 전체로 기록한다.

이전에는 세계은행 한국 GDP 66건만 counts.records 로 적어, 허브가 렛츠에셋을 "0건" 처럼 보았다.
이제 admin/service.json 의 자료 정의대로 저장소 안의 원장을 직접 열어 세고, analyze 단계(scripts/analyze_ledgers.py)의
지표·품질 경고를 같은 원장에 담는다. 읽지 못한 자료는 null 로 남기고 0으로 채우지 않는다(RULE #75).
"""
from __future__ import annotations

import hashlib
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS))

import admin_status  # noqa: E402  — 공통 키트의 건수 측정 함수를 그대로 쓴다
import analyze_ledgers  # noqa: E402

OUT = ROOT / "data" / "observability" / "latest.json"
WORLD_BANK = "https://api.worldbank.org/v2/country/KR/indicator/NY.GDP.MKTP.CD?format=json&per_page=100"


def collect_world_bank():
    """거시 지표 한 줄 — 네트워크가 막히면 지난 원자료 파일로 대체한다(수집 실패가 전체 원장을 막지 않게)."""
    raw_path = ROOT / "data" / "raw" / "world_bank_kr_gdp.json"
    try:
        request = Request(WORLD_BANK, headers={"Accept": "application/json", "User-Agent": "LetsAsset observability"})
        with urlopen(request, timeout=30) as response:
            source = json.loads(response.read().decode("utf-8"))
        rows = source[1] if isinstance(source, list) and len(source) > 1 and isinstance(source[1], list) else []
        records = [{"date": r.get("date"), "value": r.get("value"), "country": (r.get("country") or {}).get("value")} for r in rows if r.get("date")]
        if not records:
            raise RuntimeError("응답에 날짜가 있는 관측치가 없음")
        raw = {"source": "World Bank Open Data", "source_url": WORLD_BANK, "observed_at": datetime.now(timezone.utc).isoformat(),
               "indicator": "NY.GDP.MKTP.CD", "records": records}
        raw_bytes = json.dumps(raw, ensure_ascii=False, sort_keys=True).encode("utf-8")
        raw_path.parent.mkdir(parents=True, exist_ok=True)
        raw_path.write_bytes(raw_bytes + b"\n")
        return {"status": "success", "records": len(records), "sha256": hashlib.sha256(raw_bytes).hexdigest()}
    except Exception as exc:  # 외부 API 장애 — 편입된 원장 수치는 그대로 낸다
        cached = 0
        if raw_path.exists():
            try:
                cached = len(json.loads(raw_path.read_text(encoding="utf-8")).get("records") or [])
            except ValueError:
                cached = 0
        return {"status": "degraded", "records": cached, "error": f"{type(exc).__name__}: {exc}"}


def main() -> int:
    started = time.time()
    now = datetime.now(timezone.utc)
    cfg = json.loads((ROOT / "admin" / "service.json").read_text(encoding="utf-8"))
    prev = {}
    try:
        prev = json.loads(OUT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    prev_by = ((prev.get("counts") or {}).get("by_dataset") or {})

    datasets = []
    total = 0
    for spec in cfg.get("datasets", []):
        row = admin_status.measure_dataset(spec)
        datasets.append({
            "id": row["id"], "label": row["label"], "records": row["records"], "files": row["files"],
            "bytes": row["bytes"], "last_at": row["last_at"], "age_hours": row["age_hours"],
            "stale": row["stale"], "error": row["error"],
        })
        if isinstance(row["records"], int):
            total += row["records"]

    by_dataset = {d["id"]: d["records"] for d in datasets}
    prev_total = prev_by and sum(v for v in prev_by.values() if isinstance(v, int))
    increment = max(0, total - int(prev_total)) if isinstance(prev_total, int) else 0

    wb_started = time.time()
    world_bank = collect_world_bank()
    wb_seconds = round(time.time() - wb_started, 1)

    analysis = analyze_ledgers.build()
    metrics = analysis["sections"]
    qualities = analysis["quality"]

    empty = [d["id"] for d in datasets if d["records"] == 0]
    unreadable = [d["id"] for d in datasets if d["error"]]
    stale = [d["id"] for d in datasets if d["stale"]]
    measured = sum(1 for d in datasets if isinstance(d["records"], int))

    stages = {
        "collect": {
            "status": "success" if not unreadable else "degraded",
            "ok": total, "datasets": measured, "empty": empty, "unreadable": unreadable,
            "detail": f"원장 {measured}개 · {total:,}건 (캐시로 복원한 시세·실거래는 건수 미측정)",
            "seconds": round(time.time() - started, 1),
        },
        "analyze": {
            "status": "success" if analysis["ok"] else "degraded",
            "ok": total, "sections": analysis["metrics_count"],
            "quality_issue_count": qualities["issue_count"],
            "detail": " · ".join(f"{k}:{'ok' if 'error' not in v else 'error'}" for k, v in metrics.items()),
            "seconds": round(time.time() - started, 1),
        },
        "quality": {
            "status": "success" if not qualities["issues"] else "attention",
            "quality_issue_count": qualities["issue_count"],
            "detail": "; ".join(i["title"] for i in qualities["issues"][:4]) or "품질 경고 없음",
        },
        "publish": {"status": "success", "artifact": True, "detail": "data/observability/latest.json · data/admin/status.json(배포 시 계산)"},
        "macro": {"status": world_bank["status"], "ok": world_bank["records"], "detail": "World Bank 한국 GDP", "seconds": wb_seconds},
    }

    counts = {
        "records": total,
        "increment": increment,
        "datasets": measured,
        "disclosures": (metrics.get("disclosures") or {}).get("records"),
        "listed_companies": (metrics.get("fundamentals") or {}).get("records"),
        "insider_reports": (metrics.get("insider") or {}).get("records"),
        "rich_people": (metrics.get("rich") or {}).get("records"),
        "apartment_complexes": (metrics.get("apt_info") or {}).get("records"),
        "apartment_coords": (metrics.get("apt_info") or {}).get("with_coords"),
        "rent_regions": (metrics.get("rent") or {}).get("regions"),
        "jeonse_over_100": (metrics.get("rent") or {}).get("over_100_count"),
        "lawyers": (metrics.get("people_ledgers") or {}).get("lawyers"),
        "ethics_review": (metrics.get("people_ledgers") or {}).get("ethics_review"),
        "stories": (metrics.get("people_ledgers") or {}).get("stories"),
        "market_cap_krw": (metrics.get("fundamentals") or {}).get("cap_total_krw"),
        "insider_net_krw": (metrics.get("insider") or {}).get("net_value_krw"),
        "world_bank_rows": world_bank["records"],
        "quality_issues": qualities["issue_count"],
        "by_dataset": by_dataset,
    }

    payload = {
        "schema": "lets_observability_v1",
        "run_id": f"asset-{now.strftime('%Y%m%dT%H%M%SZ')}",
        "observed_at": now.isoformat(),
        "service_id": "asset",
        "source": "ledgers+analysis",
        "stages": stages,
        "counts": counts,
        "datasets": datasets,
        "analysis": {
            "generated_at": analysis["generated_at"],
            "quality": qualities,
            "sections": {k: v for k, v in metrics.items()},
        },
        "artifacts": {"latest": "data/observability/latest.json"},
        "note": "원장 전체(공시·상장사·지분·부호·실거래·전세가율·단지·인물)를 실제로 열어 센 건수와 analyze 단계 지표를 함께 기록한다.",
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    print(f"렛츠에셋 관측 원장: 원장 {measured}개 · {total:,}건 · 증분 {increment:,} · 분석 지표 {analysis['metrics_count']}묶음"
          f" · 품질 경고 {qualities['issue_count']}건 · 세계은행 {world_bank['status']}({world_bank['records']}건)")
    if empty:
        print(f"  빈 자료: {', '.join(empty)}")
    if unreadable:
        print(f"  읽지 못함: {', '.join(unreadable)}")
    if stale:
        print(f"  갱신 지연: {', '.join(stale)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
