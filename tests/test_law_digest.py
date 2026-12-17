"""부동산 법안 요약본(렛츠로 원장 → 렛츠에셋)이 화면이 읽을 수 있는 모양인지 확인한다.

수집 뒤 바로 도는 검사 — 원장이 커지거나 스키마가 바뀌어도 화면이 빈 목록을 그리지 않게.
실행: python3 -m unittest tests.test_law_digest  (또는 python3 scripts/law/build_law_digest.py --check)
"""

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "law"))

import build_law_digest as digest  # noqa: E402


class LawDigestTest(unittest.TestCase):
    def setUp(self):
        self.out = ROOT / "data" / "law"
        if not (self.out / "re_laws.json").exists():
            self.skipTest("요약본이 아직 없습니다 — scripts/law/build_law_digest.py 로 만드세요")

    def test_digest_is_readable(self):
        self.assertEqual(digest.check(self.out), 0, "요약본 검증 실패")

    def test_index_rows_match_columns(self):
        import json
        index = json.loads((self.out / "re_laws.json").read_text(encoding="utf-8"))
        cols = index["cols"]
        self.assertTrue(cols)
        for row in index["bills"][:200]:
            self.assertEqual(len(row), len(cols))

    def test_alerts_have_stage_and_when(self):
        import json
        feed = json.loads((self.out / "re_laws_alerts.json").read_text(encoding="utf-8"))
        self.assertIn(feed["schema"], ("letsasset.re_laws_alerts.v1",))
        for item in feed["items"]:
            self.assertIn(item["stage"], digest.STAGE_ORDER)
            self.assertTrue(item["no"])
            self.assertTrue(item["name"])
            self.assertFalse(item["status"].startswith("종료"), "끝난 법안은 배너에 올리지 않는다")

    def test_law_short_strips_bill_tail(self):
        self.assertEqual(digest.law_short("주택법 일부개정법률안(대안)"), "주택법")
        self.assertEqual(digest.law_short("민간임대주택에 관한 특별법 전부개정법률안"), "민간임대주택에 관한 특별법")

    def test_first_sentence_trims_reason(self):
        text = "[일부개정] 위반 건축물의 증가를 억제한다. ◇ 주요내용 가. 조문"
        self.assertEqual(digest.first_sentence(text, 100), "위반 건축물의 증가를 억제한다.")


if __name__ == "__main__":
    unittest.main()
