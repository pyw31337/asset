import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "check_collection_contract.py"
spec = importlib.util.spec_from_file_location("check_collection_contract", SCRIPT)
contract = importlib.util.module_from_spec(spec)
spec.loader.exec_module(contract)


def write_json(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload), encoding="utf-8")


class CollectionContractTest(unittest.TestCase):
    def make_root(self, tmp, with_dataset=True, observability=None):
        root = Path(tmp)
        write_json(root / "admin" / "service.json", {
            "service_id": "asset",
            "datasets": [{"id": "sample", "paths": ["data/sample.json"], "cadence_hours": 24}],
        })
        if with_dataset:
            write_json(root / "data" / "sample.json", {"records": 1})
        write_json(
            root / "data" / "observability" / "latest.json",
            observability or {
                "schema": "lets_observability_v1",
                "service_id": "asset",
                "observed_at": "2026-12-16T00:00:00+00:00",
                "counts": {"records": 1},
            },
        )
        return root

    def test_ok_when_contract_holds(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.make_root(tmp)
            self.assertEqual(contract.main(["--root", str(root), "--shadow"]), 0)
            report = json.loads((root / "data" / "observability" / "contract.json").read_text(encoding="utf-8"))
            self.assertEqual(report["status"], "ok")
            self.assertEqual(report["mode"], "shadow")
            self.assertFalse(report["blocking"])

    def test_shadow_records_violation_without_blocking(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.make_root(tmp, with_dataset=False, observability={"service_id": "other", "at": "어제"})
            self.assertEqual(contract.main(["--root", str(root), "--shadow"]), 0)
            report = json.loads((root / "data" / "observability" / "contract.json").read_text(encoding="utf-8"))
            self.assertEqual(report["status"], "warn")
            codes = {item["code"] for item in report["violations"]}
            self.assertIn("dataset_missing", codes)
            self.assertIn("observability_service_mismatch", codes)
            self.assertIn("observability_time_invalid", codes)

    def test_enforce_blocks_on_violation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = self.make_root(tmp, with_dataset=False)
            self.assertEqual(contract.main(["--root", str(root), "--enforce"]), 1)


if __name__ == "__main__":
    unittest.main()
