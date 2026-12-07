#!/usr/bin/env python3
"""렛츠에셋 분석·관측 단계 자체 점검 — 저장소의 실제 원장으로 analyze 가 도는지, 원장 형식이 맞는지 확인한다.

  python3 tests/test_analyze_ledgers.py
"""
from __future__ import annotations

import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import analyze_ledgers  # noqa: E402


class AnalyzeLedgersTest(unittest.TestCase):
    def test_analyze_returns_every_section(self):
        result = analyze_ledgers.build()
        self.assertEqual(result["schema"], "lets_asset_analysis_v1")
        for name in ("disclosures", "fundamentals", "insider", "rich", "prime_land", "rent", "apt_info", "people_ledgers"):
            self.assertIn(name, result["sections"])
            self.assertNotIn("error", result["sections"][name], f"{name} 분석이 실패했어요")
        self.assertIsInstance(result["quality"]["issue_count"], int)

    def test_analyze_never_fills_missing_ledgers_with_zero(self):
        """원장 파일을 읽지 못하면 0건으로 채우지 않고 error 로 남긴다."""
        original = analyze_ledgers.ROOT
        try:
            analyze_ledgers.ROOT = Path("/nonexistent-asset-root")
            result = analyze_ledgers.build()
            self.assertFalse(result["ok"])
            self.assertNotIn("records", result["sections"]["disclosures"])
        finally:
            analyze_ledgers.ROOT = original

    def test_observability_ledger_reports_whole_store(self):
        out = ROOT / "data" / "observability" / "latest.json"
        self.assertTrue(out.exists(), "latest.json 이 없어요")
        data = json.loads(out.read_text(encoding="utf-8"))
        self.assertEqual(data["schema"], "lets_observability_v1")
        self.assertTrue(data["run_id"])
        counts = data["counts"]
        self.assertGreater(counts["records"], 1000, "원장 전체 건수가 세계은행 66건 수준이면 안 돼요")
        self.assertIn("by_dataset", counts)
        self.assertIn("analyze", data["stages"])
        self.assertEqual(data["stages"]["analyze"]["status"], "success")

    def test_cli_json_mode_is_machine_readable(self):
        proc = subprocess.run([sys.executable, str(ROOT / "scripts" / "analyze_ledgers.py"), "--json"],
                              capture_output=True, text=True, timeout=120)
        payload = json.loads(proc.stdout)
        self.assertIn("sections", payload)
        self.assertEqual(proc.returncode, 0 if payload["ok"] else 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
