#!/usr/bin/env python3
"""Validate the public data snapshot using measured file and row statistics."""
from __future__ import annotations

import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

REQUIRED_HISTORY = ("^KS11", "^GSPC", "GC=F", "BTC-USD", "KRW=X")


def history_path(root: Path, symbol: str) -> Path:
    safe = "".join(c if c.isalnum() or c in "._-" else "_" for c in symbol)
    return root / "data" / "market" / "hist" / f"{safe}.json"


def load_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise ValueError(f"{path}: invalid JSON ({exc})") from exc


def validate(root: Path, max_age_hours: float = 72) -> dict:
    snapshot_path = root / "data" / "market" / "snapshot.json"
    snapshot = load_json(snapshot_path)
    items = snapshot.get("items") if isinstance(snapshot, dict) else None
    if not isinstance(items, list) or not items:
        raise ValueError("market snapshot has no items")
    updated_at = snapshot.get("updated_at")
    if not isinstance(updated_at, str):
        raise ValueError("market snapshot has no updated_at")
    try:
        updated = datetime.fromisoformat(updated_at.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"market snapshot updated_at is not ISO-8601: {updated_at}") from exc
    if updated.tzinfo is None:
        updated = updated.replace(tzinfo=timezone.utc)
    age_hours = (datetime.now(timezone.utc) - updated.astimezone(timezone.utc)).total_seconds() / 3600
    if age_hours > max_age_hours:
        raise ValueError(f"market snapshot is stale ({age_hours:.1f}h > {max_age_hours:.1f}h)")
    symbols = {row.get("y") for row in items if isinstance(row, dict)}
    missing = sorted(set(REQUIRED_HISTORY) - symbols)
    if missing:
        raise ValueError("market snapshot missing required symbols: " + ", ".join(missing))

    history_counts = {}
    for symbol in REQUIRED_HISTORY:
        path = history_path(root, symbol)
        payload = load_json(path)
        rows = payload.get("d") if isinstance(payload, dict) else None
        if not isinstance(rows, list) or len(rows) < 2:
            raise ValueError(f"{path}: fewer than two history rows")
        if any(not isinstance(row, list) or len(row) < 2 for row in rows):
            raise ValueError(f"{path}: malformed history row")
        dates = [row[0] for row in rows]
        values = [row[1] for row in rows]
        if dates != sorted(dates) or len(set(dates)) != len(dates):
            raise ValueError(f"{path}: dates are not strictly ordered")
        if any(not isinstance(value, (int, float)) for value in values):
            raise ValueError(f"{path}: non-numeric price")
        history_counts[symbol] = len(rows)

    measured_files = [snapshot_path, *(history_path(root, symbol) for symbol in REQUIRED_HISTORY)]
    digest = hashlib.sha256()
    bytes_total = 0
    for path in measured_files:
        raw = path.read_bytes()
        digest.update(raw)
        bytes_total += len(raw)
    return {
        "schema": "lets_asset_quality_v1",
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "snapshot_updated_at": updated.isoformat(),
        "snapshot_age_hours": round(age_hours, 2),
        "market_item_count": len(items),
        "history_row_counts": history_counts,
        "checked_file_count": len(measured_files),
        "checked_bytes": bytes_total,
        "checked_sha256": digest.hexdigest(),
        "status": "ok",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--directory", required=True, type=Path)
    parser.add_argument("--max-age-hours", type=float, default=72)
    parser.add_argument("--report")
    args = parser.parse_args()
    report = validate(args.directory, args.max_age_hours)
    if args.report:
        report_path = Path(args.report)
        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, sort_keys=True))
