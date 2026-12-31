"""렛츠에셋(asset) Wave 2 원장 인덱스 · stock/apt 샤드 · 교차 매핑 테스트."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import build_asset_ledger as ba  # noqa: E402


def test_asset_ledger_index_and_shards():
    idx = json.loads((ROOT / "ledger" / "index.json").read_text(encoding="utf-8"))
    assert idx["schema"] == "lets.ledger_index.v1"
    assert idx["owner"] == "asset"
    for kind in ("stock", "apt"):
        assert idx["kinds"][kind]["count"] > 0
        assert idx["kinds"][kind]["buckets"] == 256
        assert len(list((ROOT / "ledger" / "name-shards" / kind).glob("*.json"))) == 256

    # 삼성전자 종목 샤드 조회 확인
    sh = ba.shard_of("삼성전자")
    table = json.loads((ROOT / "ledger" / "name-shards" / "stock" / f"{sh}.json").read_text(encoding="utf-8"))
    hits = table.get(ba.search_text("삼성전자"), [])
    assert any(h["id"] == "005930.KS" for h in hits)


def test_cross_map_has_insurers_and_dart_codes():
    cm = json.loads((ROOT / "data" / "ledger_cross_map.json").read_text(encoding="utf-8"))
    assert cm["schema"] == "lets.asset_cross_map.v1"
    assert len(cm["insurers"]) >= 10
    assert any(i["insurer"] == "삼성화재" and i["ticker"] == "000810.KS" and i["dart_corp_code"] for i in cm["insurers"])
