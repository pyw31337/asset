#!/usr/bin/env python3
"""렛츠에셋(asset) Wave 2 정적 원장 인덱스(ledger/index.json) · 256-버킷 샤드(stock, apt) · 교차 매핑 생성기.

- stock: data/intel/fundamentals.json + disclosures.json + krx_top_universe.json + sec_tickers_index.json
- apt: data/realestate/apt_info.json (34,918 단지)
- cross-map: data/ledger_cross_map.json (상장사·보험사 DART/종목코드 ↔ insu · people 매핑)
- missing-queue: data/missing-queue.json (lets.missing_queue.v1)
"""

from __future__ import annotations

import argparse
import json
import sys
import unicodedata
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

KST = timezone(timedelta(hours=9))
ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"

INSURER_STOCK_MAP = [
    {"insurer": "삼성화재", "code": "000810", "market": "KOSPI", "dart_corp_code": "00126256", "listed_name": "삼성화재해상보험"},
    {"insurer": "현대해상", "code": "001450", "market": "KOSPI", "dart_corp_code": "00164478", "listed_name": "현대해상화재보험"},
    {"insurer": "DB손해보험", "code": "005830", "market": "KOSPI", "dart_corp_code": "00114613", "listed_name": "DB손해보험"},
    {"insurer": "한화손해보험", "code": "000370", "market": "KOSPI", "dart_corp_code": "00138312", "listed_name": "한화손해보험"},
    {"insurer": "롯데손해보험", "code": "000400", "market": "KOSPI", "dart_corp_code": "00113067", "listed_name": "롯데손해보험"},
    {"insurer": "흥국화재", "code": "000540", "market": "KOSPI", "dart_corp_code": "00138330", "listed_name": "흥국화재해상보험"},
    {"insurer": "삼성생명", "code": "032830", "market": "KOSPI", "dart_corp_code": "00126292", "listed_name": "삼성생명보험"},
    {"insurer": "한화생명", "code": "088350", "market": "KOSPI", "dart_corp_code": "00113058", "listed_name": "한화생명보험"},
    {"insurer": "동양생명", "code": "082640", "market": "KOSPI", "dart_corp_code": "00114978", "listed_name": "동양생명보험"},
    {"insurer": "미래에셋생명", "code": "085620", "market": "KOSPI", "dart_corp_code": "00113094", "listed_name": "미래에셋생명보험"},
    {"insurer": "코리안리", "code": "003690", "market": "KOSPI", "dart_corp_code": "00113526", "listed_name": "코리안리재보험"},
    {"insurer": "메리츠화재", "code": "138040", "market": "KOSPI", "dart_corp_code": "00858364", "listed_name": "메리츠금융지주"},
    {"insurer": "KB손해보험", "code": "105560", "market": "KOSPI", "dart_corp_code": "00688996", "listed_name": "KB금융"},
    {"insurer": "신한라이프", "code": "055550", "market": "KOSPI", "dart_corp_code": "00382199", "listed_name": "신한지주"},
]


def search_text(value: str) -> str:
    s = unicodedata.normalize("NFKC", str(value or "")).lower().strip()
    return " ".join(s.split())


def shard_of(value: str) -> str:
    s = search_text(value)
    h = 0
    for ch in s:
        h = (h * 31 + ord(ch)) % 256
    return f"{h:02x}"


def normalize_ticker(code: str, market: str = "") -> str:
    c = str(code or "").strip().upper()
    if not c:
        return ""
    if len(c) == 6 and c.isdigit():
        mk = str(market or "").upper()
        suffix = ".KQ" if "KOSDAQ" in mk or "코스닥" in mk else ".KS"
        return c + suffix
    return c


def add_entry(buckets: dict[str, dict[str, list[dict[str, Any]]]], key_raw: str, entry: dict[str, Any], cap: int = 8) -> None:
    k = search_text(key_raw)
    if not k:
        return
    sh = shard_of(k)
    arr = buckets[sh][k]
    if any(x.get("id") == entry.get("id") and x.get("gu") == entry.get("gu") and x.get("guName") == entry.get("guName") for x in arr):
        return
    if len(arr) < cap:
        arr.append(entry)


def build_stock_shards() -> tuple[dict[str, dict[str, list[dict[str, Any]]]], dict[str, dict[str, Any]]]:
    buckets: dict[str, dict[str, list[dict[str, Any]]]] = {f"{i:02x}": defaultdict(list) for i in range(256)}
    stocks: dict[str, dict[str, Any]] = {}

    def register(code: str, name: str, market: str = "", dart_corp_code: str = "") -> None:
        tid = normalize_ticker(code, market)
        nm = str(name or "").strip()
        if not tid or not nm:
            return
        cur = stocks.get(tid)
        if cur is None:
            stocks[tid] = {"id": tid, "code": str(code).strip(), "name": nm, "market": market, "dart_corp_code": dart_corp_code}
        else:
            if dart_corp_code and not cur.get("dart_corp_code"):
                cur["dart_corp_code"] = dart_corp_code
        entry = {"id": tid, "name": nm, "description": market}
        add_entry(buckets, nm, entry)
        add_entry(buckets, tid, entry)
        if code and str(code).strip() != tid:
            add_entry(buckets, str(code).strip(), entry)

    for row in INSURER_STOCK_MAP:
        register(row["code"], row["listed_name"], row["market"], row["dart_corp_code"])
        register(row["code"], row["insurer"], row["market"], row["dart_corp_code"])

    fund_p = DATA / "intel" / "fundamentals.json"
    if fund_p.exists():
        for it in json.loads(fund_p.read_text(encoding="utf-8")).get("items", []):
            register(it.get("code", ""), it.get("name", ""), it.get("market", ""), it.get("corp_code", ""))

    disc_p = DATA / "intel" / "disclosures.json"
    if disc_p.exists():
        for it in json.loads(disc_p.read_text(encoding="utf-8")).get("items", []):
            register(it.get("code", ""), it.get("corp", ""), it.get("market", ""), it.get("corp_code", ""))

    krx_p = DATA / "krx_top_universe.json"
    if krx_p.exists():
        for it in json.loads(krx_p.read_text(encoding="utf-8")).get("corps", []):
            register(it.get("ticker", ""), it.get("name", ""), it.get("exchange", ""))

    sec_p = DATA / "sec_tickers_index.json"
    if sec_p.exists():
        raw_t = json.loads(sec_p.read_text(encoding="utf-8")).get("tickers", [])
        if isinstance(raw_t, list):
            for it in raw_t:
                if isinstance(it, dict):
                    register(it.get("ticker", ""), it.get("name") or it.get("title") or it.get("ticker", ""), it.get("exchange", "US"))
        elif isinstance(raw_t, dict):
            for tk, it in raw_t.items():
                if isinstance(it, dict):
                    register(tk, it.get("name") or it.get("title") or tk, it.get("exchange", "US"))

    return buckets, stocks


def build_apt_shards() -> tuple[dict[str, dict[str, list[dict[str, Any]]]], int]:
    buckets: dict[str, dict[str, list[dict[str, Any]]]] = {f"{i:02x}": defaultdict(list) for i in range(256)}
    count = 0
    apt_p = DATA / "realestate" / "apt_info.json"
    if apt_p.exists():
        items = json.loads(apt_p.read_text(encoding="utf-8")).get("items", {})
        if isinstance(items, dict):
            for key, info in items.items():
                parts = str(key).split("|")
                if len(parts) < 3:
                    continue
                gu, name, gu_name = parts[0].strip(), parts[1].strip(), parts[2].strip()
                if not (len(gu) == 5 and gu.isdigit() and name and gu_name):
                    continue
                count += 1
                entry = {"id": key, "gu": gu, "name": name, "guName": gu_name}
                add_entry(buckets, name, entry, cap=8)
                add_entry(buckets, f"{gu_name} {name}", entry, cap=5)
    return buckets, count


def build_cross_map(stocks: dict[str, dict[str, Any]], now: datetime) -> dict[str, Any]:
    people_orgs_by_name: dict[str, str] = {}
    po_p = DATA / "intel" / "people_orgs.json"
    if po_p.exists():
        po = json.loads(po_p.read_text(encoding="utf-8"))
        for it in (po.get("items") or []):
            if isinstance(it, dict) and it.get("name") and it.get("id"):
                people_orgs_by_name[search_text(it["name"])] = str(it["id"])

    insurer_links = []
    for row in INSURER_STOCK_MAP:
        tid = normalize_ticker(row["code"], row["market"])
        p_org = people_orgs_by_name.get(search_text(row["insurer"])) or people_orgs_by_name.get(search_text(row["listed_name"]))
        insurer_links.append({
            "insurer": row["insurer"],
            "listed_name": row["listed_name"],
            "ticker": tid,
            "dart_corp_code": row["dart_corp_code"],
            "insu_url": f"https://pyw31337.github.io/insu/terms.html?insurer={row['insurer']}",
            "asset_url": f"https://pyw31337.github.io/asset/#/s/{tid}",
            "people_org_id": p_org,
            "people_url": f"https://pyw31337.github.io/people/org.html?id={p_org}" if p_org else f"https://pyw31337.github.io/people/orgs.html?q={row['insurer']}",
        })

    listed_people_links = []
    for tid, st in sorted(stocks.items()):
        p_org = people_orgs_by_name.get(search_text(st["name"]))
        if p_org or st.get("dart_corp_code"):
            listed_people_links.append({
                "ticker": tid,
                "name": st["name"],
                "market": st["market"],
                "dart_corp_code": st.get("dart_corp_code") or None,
                "people_org_id": p_org,
            })

    return {
        "schema": "lets.asset_cross_map.v1",
        "updated_at": now.isoformat(timespec="seconds"),
        "insurers": insurer_links,
        "listed_companies_mapped": len(listed_people_links),
        "listed_companies": listed_people_links[:2000],
    }


def write_shards(base_dir: Path, kind: str, buckets: dict[str, dict[str, list[dict[str, Any]]]]) -> int:
    target = base_dir / "name-shards" / kind
    target.mkdir(parents=True, exist_ok=True)
    keys_total = 0
    for hex_id, mapping in buckets.items():
        clean = {k: v for k, v in sorted(mapping.items())}
        keys_total += len(clean)
        (target / f"{hex_id}.json").write_text(
            json.dumps(clean, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
    return keys_total


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / "ledger"))
    args = ap.parse_args()

    now = datetime.now(KST)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    st_buckets, stocks = build_stock_shards()
    ap_buckets, apt_count = build_apt_shards()

    st_keys = write_shards(out_dir, "stock", st_buckets)
    ap_keys = write_shards(out_dir, "apt", ap_buckets)

    cross_map = build_cross_map(stocks, now)
    (DATA / "ledger_cross_map.json").write_text(json.dumps(cross_map, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    index_doc = {
        "schema": "lets.ledger_index.v1",
        "owner": "asset",
        "updated_at": now.isoformat(timespec="seconds"),
        "hash_rule": "NFKC -> lowercase -> collapse whitespace; h = (h * 31 + codePoint) % 256; 2-digit lowercase hex",
        "cross_map": "data/ledger_cross_map.json",
        "kinds": {
            "stock": {
                "count": len(stocks),
                "indexed_keys": st_keys,
                "buckets": 256,
                "shard_template": "ledger/name-shards/stock/{shard}.json",
                "landing_template": "asset/#/s/{id}",
            },
            "apt": {
                "count": apt_count,
                "indexed_keys": ap_keys,
                "buckets": 256,
                "shard_template": "ledger/name-shards/apt/{shard}.json",
                "landing_template": "asset/#/apt/{gu}/{name}/{guName}",
            },
        },
    }
    (out_dir / "index.json").write_text(json.dumps(index_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(json.dumps({
        "stock": {"count": len(stocks), "keys": st_keys},
        "apt": {"count": apt_count, "keys": ap_keys},
        "insurers_mapped": len(cross_map["insurers"]),
        "listed_mapped": cross_map["listed_companies_mapped"],
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
