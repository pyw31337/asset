#!/usr/bin/env python3
"""수집 계약을 관측 파일과 연결해 shadow 모드로 검사한다.

계약의 단일 출처는 admin/service.json 의 datasets 목록이다. 각 수집 결과물이
존재하고 비어 있지 않으며 오래되지 않았는지, data/observability/*.json 관측
파일이 읽을 수 있는 형태인지 확인해 data/observability/contract.json 에 남긴다.

shadow 모드(기본)에서는 위반이 있어도 종료 코드 0 으로 끝나 수집·배포를
막지 않는다. 위반은 로그의 ::warning:: 과 보고서에만 드러난다. 계약이
안정된 뒤 --enforce 로 바꾸면 위반 시 종료 코드 1 이 된다.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TIMESTAMP_KEYS = ("observed_at", "checked_at", "generated_at", "updated_at", "at")
NUMERIC_KEYS = ("ok", "failed", "items", "calls", "records")


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _parse_time(value):
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip().replace("Z", "+00:00")
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def _violation(violations, code, target, detail):
    violations.append({"code": code, "target": str(target), "detail": str(detail)})


def check_datasets(root: Path, violations: list) -> list:
    service_path = root / "admin" / "service.json"
    try:
        service = json.loads(service_path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        _violation(violations, "service_unreadable", "admin/service.json", exc)
        return []
    specs = service.get("datasets")
    if not isinstance(specs, list) or not specs:
        _violation(violations, "datasets_missing", "admin/service.json", "datasets 목록이 비어 있다")
        return []
    seen = set()
    rows = []
    now = time.time()
    for spec in specs:
        if not isinstance(spec, dict):
            _violation(violations, "dataset_spec_invalid", "admin/service.json", repr(spec)[:120])
            continue
        dataset_id = spec.get("id")
        patterns = spec.get("paths") or spec.get("path") or spec.get("glob")
        if isinstance(patterns, str):
            patterns = [patterns]
        if not dataset_id or not patterns:
            _violation(violations, "dataset_spec_invalid", dataset_id or "?", "id 또는 paths 가 없다")
            continue
        if dataset_id in seen:
            _violation(violations, "dataset_id_duplicate", dataset_id, "같은 id 가 두 번 선언됐다")
        seen.add(dataset_id)
        files = sorted({p for pattern in patterns for p in root.glob(str(pattern)) if p.is_file()})
        total_bytes = 0
        newest = None
        for path in files:
            try:
                stat = path.stat()
            except OSError:
                continue
            total_bytes += stat.st_size
            newest = stat.st_mtime if newest is None else max(newest, stat.st_mtime)
        age_hours = round((now - newest) / 3600, 2) if newest is not None else None
        row = {
            "id": dataset_id,
            "paths": patterns,
            "files": len(files),
            "bytes": total_bytes,
            "age_hours": age_hours,
            "stale_hours": spec.get("cadence_hours", spec.get("stale_hours")),
        }
        rows.append(row)
        if not files:
            _violation(violations, "dataset_missing", dataset_id, ", ".join(map(str, patterns)))
        elif total_bytes == 0:
            _violation(violations, "dataset_empty", dataset_id, ", ".join(map(str, patterns)))
        stale_hours = spec.get("cadence_hours", spec.get("stale_hours"))
        if _is_number(stale_hours) and age_hours is not None and age_hours > stale_hours:
            _violation(violations, "dataset_stale", dataset_id, f"{age_hours}h > {stale_hours}h")
    return rows


def check_observability(root: Path, report_path: Path, violations: list) -> list:
    folder = root / "data" / "observability"
    rows = []
    if not folder.is_dir():
        _violation(violations, "observability_missing", "data/observability", "관측 폴더가 없다")
        return rows
    for path in sorted(folder.glob("*.json")):
        if path.resolve() == report_path.resolve():
            continue
        rel = f"data/observability/{path.name}"
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            _violation(violations, "observability_unreadable", rel, exc)
            rows.append({"file": path.name, "ok": False})
            continue
        if not isinstance(payload, dict):
            _violation(violations, "observability_not_object", rel, type(payload).__name__)
            rows.append({"file": path.name, "ok": False})
            continue
        before = len(violations)
        schema = payload.get("schema")
        if schema is not None and not (isinstance(schema, str) and schema.strip()):
            _violation(violations, "observability_schema_invalid", rel, repr(schema)[:80])
        service_id = payload.get("service_id")
        if service_id is not None and service_id != "asset":
            _violation(violations, "observability_service_mismatch", rel, service_id)
        stamps = [key for key in TIMESTAMP_KEYS if key in payload]
        if stamps and all(_parse_time(payload.get(key)) is None for key in stamps):
            _violation(violations, "observability_time_invalid", rel, ", ".join(stamps))
        for key in NUMERIC_KEYS:
            if key in payload and payload[key] is not None and not _is_number(payload[key]) and not isinstance(payload[key], (list, dict)):
                _violation(violations, "observability_count_invalid", rel, key)
        counts = payload.get("counts")
        if counts is not None:
            if not isinstance(counts, dict):
                _violation(violations, "observability_counts_invalid", rel, type(counts).__name__)
            else:
                bad = [k for k, v in counts.items() if v is not None and not _is_number(v) and not isinstance(v, (dict, bool))]
                if bad:
                    _violation(violations, "observability_counts_invalid", rel, ", ".join(sorted(bad)))
        rows.append({"file": path.name, "ok": len(violations) == before, "schema": schema})
    if not rows:
        _violation(violations, "observability_empty", "data/observability", "관측 파일이 없다")
    return rows


def build_report(root: Path, report_path: Path, mode: str) -> dict:
    violations: list = []
    try:
        datasets = check_datasets(root, violations)
        observability = check_observability(root, report_path, violations)
    except Exception as exc:  # shadow 검사가 수집·배포를 깨뜨리면 안 된다
        datasets, observability = [], []
        _violation(violations, "contract_check_error", "check_collection_contract", exc)
    return {
        "schema": "lets_collection_contract_v1",
        "service_id": "asset",
        "mode": mode,
        "blocking": mode == "enforce",
        "status": "ok" if not violations else "warn",
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "violation_count": len(violations),
        "violations": violations,
        "datasets": datasets,
        "observability": observability,
        "note": "shadow 모드에서는 위반을 기록만 하고 수집·배포를 막지 않는다.",
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="수집 계약 shadow 검사")
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--report", type=Path, default=None)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--shadow", action="store_true", help="위반을 기록만 한다 (기본)")
    group.add_argument("--enforce", action="store_true", help="위반 시 종료 코드 1")
    args = parser.parse_args(argv)
    root = args.root.resolve()
    mode = "enforce" if args.enforce else "shadow"
    report_path = (args.report or root / "data" / "observability" / "contract.json")
    if not report_path.is_absolute():
        report_path = (Path.cwd() / report_path).resolve()
    report = build_report(root, report_path, mode)
    try:
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    except OSError as exc:
        print(f"::warning title=수집 계약({mode})::보고서를 쓰지 못했다: {exc}")
        return 1 if mode == "enforce" else 0
    print(
        f"수집 계약({mode}): {report['status']} · 데이터셋 {len(report['datasets'])}개"
        f" · 관측 파일 {len(report['observability'])}개 · 위반 {report['violation_count']}건"
    )
    for item in report["violations"]:
        print(f"::warning title=수집 계약({mode})::{item['code']} {item['target']} — {item['detail']}")
    if mode == "enforce" and report["violations"]:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
