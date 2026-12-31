#!/usr/bin/env python3
"""전관 변호사 원장(data/intel/lawyers.json)을 렛츠피플 정적 이름 샤드와 병렬 참조 연결한다.

- collect_lawyers.py 를 제거하지 않고 병행 운영하면서, 렛츠피플 정적 샤드
  (https://pyw31337.github.io/people/data/search/exact/{shard}.json) 를 읽어
  정확히 1건 일치하는 인물에 people_id(wd-Q...) · people_url 을 부여한다.
- 미해결 인물은 data/missing-queue.json (lets.missing_queue.v1) 에 기록한다.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
import unicodedata
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parents[2]
LAWYERS_PATH = ROOT / "data" / "intel" / "lawyers.json"
MISSING_PATH = ROOT / "data" / "missing-queue.json"
PEOPLE_SHARD_TPL = "https://pyw31337.github.io/people/data/search/exact/{shard}.json"


def search_text(value: str) -> str:
    s = unicodedata.normalize("NFKC", str(value or "")).lower().strip()
    return " ".join(s.split())


def standardize_missing_item(item: dict[str, Any]) -> dict[str, Any]:
    """lets.missing_queue.v1 표준 형식으로 누락 항목을 발행한다."""
    result = dict(item)
    ext = dict(result.get("ext") or {})
    reason = result.get("reason") or "not_found"
    if reason not in ("not_found", "ambiguous", "stale", "invalid"):
        ext.setdefault("cause", reason)
        reason = "not_found"
    allowed = {
        "id", "name", "entity_kind", "owner", "source_service", "context_url",
        "context_snippet", "count", "status", "reason", "first_seen", "last_seen",
        "raw_id", "candidates", "ext",
    }
    for key in list(result):
        if key not in allowed:
            ext.setdefault(key, result[key])
            del result[key]
    whitespace = re.compile("[\t\n\u000b\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+")
    normalized = unicodedata.normalize("NFKC", str(result["name"])).lower()
    normalized = whitespace.sub(" ", normalized).strip(" ")
    kind = str(result["entity_kind"])
    if kind == "metro_station" and len(normalized) > 1 and normalized.endswith("역"):
        normalized = normalized[:-1].strip(" ")
    key_text = f"{result['source_service']}|{kind}|{normalized}"
    result["id"] = hashlib.sha1(key_text.encode("utf-8")).hexdigest()[:12]
    result["status"] = "open"
    result["reason"] = reason
    if reason == "ambiguous":
        result.setdefault("candidates", [])
    result["ext"] = ext
    ordered = {"id": result.pop("id")}
    ordered.update(result)
    return ordered


def shard_of(value: str) -> str:
    s = search_text(value)
    h = 0
    for ch in s:
        h = (h * 31 + ord(ch)) % 256
    return f"{h:02x}"


def fetch_shard(shard: str, cache: dict[str, dict[str, Any]]) -> dict[str, Any]:
    if shard in cache:
        return cache[shard]
    url = PEOPLE_SHARD_TPL.format(shard=shard)
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "LetsAsset-PeopleRef/1.0"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace")) if resp.status == 200 else {}
    except Exception:
        data = {}
    cache[shard] = data if isinstance(data, dict) else {}
    return cache[shard]


def main() -> int:
    if not LAWYERS_PATH.exists():
        print(json.dumps({"status": "no_lawyers_file"}))
        return 0

    now = datetime.now(KST)
    today = now.strftime("%Y-%m-%d")
    doc = json.loads(LAWYERS_PATH.read_text(encoding="utf-8"))
    people_list = doc.get("people") or []
    cache: dict[str, dict[str, Any]] = {}
    linked = 0
    ambiguous = 0
    missing_items: list[dict[str, Any]] = []

    for row in people_list:
        if not isinstance(row, dict):
            continue
        name = str(row.get("name") or "").strip()
        if not name:
            continue
        key = search_text(name)
        table = fetch_shard(shard_of(name), cache)
        cands = table.get(key) or []
        if len(cands) == 1 and isinstance(cands[0], list) and cands[0]:
            pid = str(cands[0][0])
            row["people_id"] = pid
            row["people_url"] = f"https://pyw31337.github.io/people/person.html?id={pid}"
            linked += 1
        elif len(cands) > 1:
            ambiguous += 1
            row["people_url"] = f"https://pyw31337.github.io/people/people.html?q={name}"
        else:
            missing_items.append({
                "name": name,
                "entity_kind": "person",
                "owner": "people",
                "source_service": "asset",
                "context_url": "https://pyw31337.github.io/asset/#lawyers",
                "context_snippet": f"{row.get('top_post') or ''} · {row.get('firm') or ''}".strip(" ·")[:120],
                "count": 1,
                "reason": "not_found",
                "first_seen": today,
                "last_seen": today,
            })

    doc.setdefault("counts", {})["people_linked"] = linked
    doc["counts"]["people_ambiguous"] = ambiguous
    doc["counts"]["people_missing"] = len(missing_items)
    doc["people_ref_updated_at"] = now.isoformat(timespec="seconds")
    LAWYERS_PATH.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    mq = {
        "schema": "lets.missing_queue.v1",
        "service": "asset",
        "updated_at": now.isoformat(timespec="seconds"),
        "items": [standardize_missing_item(item) for item in missing_items[:500]],
    }
    MISSING_PATH.write_text(json.dumps(mq, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"total": len(people_list), "linked": linked, "ambiguous": ambiguous, "missing": len(missing_items)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
