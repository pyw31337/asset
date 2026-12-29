"""렛츠피플 연결 검사 — 부자 300명 프로필 ID 해석과 종목 ↔ 기업·단체(org) 링크 지도.

실행: python3 -m unittest tests.test_people_links
"""

import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "intel"))

import build_intel as BI  # noqa: E402
sys.path.insert(0, str(ROOT / "scripts"))

import check_site  # noqa: E402


def exact_row(person_id, name, category="business", description="대한민국의 기업인"):
    """렛츠피플 data/search/exact/<hh>.json 행 모양 (앞부분만)."""
    return [person_id, name, category, [], description, "", "", 100000, "", "", "", [], [], [], "", []]


class ResolvePeopleIdsTest(unittest.TestCase):
    def setUp(self):
        self._orig = BI.people_exact_rows

    def tearDown(self):
        BI.people_exact_rows = self._orig

    def rows_for(self, table):
        BI.people_exact_rows = lambda name, offline=False: table.get(name, [])

    def test_name_key_and_bucket_match_people_exact_index(self):
        self.assertEqual(BI.people_name_key("  이재용 "), "이재용")
        self.assertEqual(BI.people_name_key("ＬＧ"), "lg")
        self.assertEqual(BI.people_name_key("Lee  Jae-Yong"), "lee jae-yong")
        # 렛츠피플 공개 data/search/exact/<hh>.json 샤드 번호 (2026-12-30 라이브 확인)
        self.assertEqual(BI.people_exact_bucket("이재용"), "f1")
        self.assertEqual(BI.people_exact_bucket("정의선"), "9d")

    def test_wikidata_qid_is_used_only_when_people_has_that_profile(self):
        self.rows_for({"이재용": [exact_row("wd-Q624109", "이재용"), exact_row("wd-Q11266572", "이재용", "culture", "배우")]})
        ranked = [{"name": "이재용", "wikidata": "https://www.wikidata.org/wiki/Q624109"}]
        counts = BI.resolve_people_ids(ranked)
        self.assertEqual(ranked[0]["person_id"], "wd-Q624109")
        self.assertEqual(ranked[0]["people_url"], "https://pyw31337.github.io/people/person.html?id=wd-Q624109")
        self.assertEqual((counts["wikidata"], counts["resolved"], counts["fallback"]), (1, 1, 0))

    def test_missing_wikidata_profile_falls_back_to_people_search(self):
        # 위키데이터에는 있지만 렛츠피플 이름 색인에 그 프로필이 없으면 프로필을 고르지 않는다
        self.rows_for({"이동채": []})
        ranked = [{"name": "이동채", "wikidata": "https://www.wikidata.org/wiki/Q131480820"}]
        BI.resolve_people_ids(ranked)
        self.assertIsNone(ranked[0]["person_id"])
        self.assertEqual(ranked[0]["people_url"], "https://pyw31337.github.io/people/people.html?q=%EC%9D%B4%EB%8F%99%EC%B1%84")

    def test_single_business_match_is_linked(self):
        self.rows_for({"곽동신": [exact_row("wd-Q131463081", "곽동신", "business", "South Korean billionaire (born 1974)")]})
        ranked = [{"name": "곽동신", "wikidata": None}]
        counts = BI.resolve_people_ids(ranked)
        self.assertEqual(ranked[0]["person_id"], "wd-Q131463081")
        self.assertEqual(counts["exact"], 1)

    def test_single_match_with_other_occupation_is_not_linked(self):
        # 이름이 같아도 배우·가수·정치인이면 동명이인이다 — 프로필을 고르지 않고 검색으로
        self.rows_for({"이수": [exact_row("wd-Q16097622", "이수", "culture", "대한민국의 가수")]})
        ranked = [{"name": "이수", "wikidata": None}]
        counts = BI.resolve_people_ids(ranked)
        self.assertIsNone(ranked[0]["person_id"])
        self.assertTrue(ranked[0]["people_url"].startswith("https://pyw31337.github.io/people/people.html?q="))
        self.assertEqual(counts["role_mismatch"], 1)

    def test_homonyms_are_not_guessed(self):
        self.rows_for({"정의선": [exact_row("wd-Q5116286", "정의선"), exact_row("elite-a35d27c8715f", "정의선")]})
        ranked = [{"name": "정의선", "wikidata": None}]
        counts = BI.resolve_people_ids(ranked)
        self.assertIsNone(ranked[0]["person_id"])
        self.assertEqual(counts["ambiguous"], 1)

    def test_unknown_name_falls_back(self):
        self.rows_for({})
        ranked = [{"name": "없는사람", "wikidata": None}]
        counts = BI.resolve_people_ids(ranked)
        self.assertIsNone(ranked[0]["person_id"])
        self.assertEqual(counts["not_found"], 1)

    def test_homonym_risk_name_is_not_linked(self):
        self.rows_for({"김정돈": [exact_row("p-48e21e0471fa", "김정돈")]})
        ranked = [{"name": "김정돈", "wikidata": None, "homonym_risk": True}]
        BI.resolve_people_ids(ranked)
        self.assertIsNone(ranked[0]["person_id"])


class StockOrgLinksTest(unittest.TestCase):
    UNIVERSE = [
        ["005930", "삼성전자", "KOSPI", "stock"],
        ["032800", "판타지오", "KOSDAQ", "stock"],
        ["069500", "KODEX 200", "KOSPI", "etf"],
        ["AAPL", "Apple", "NASDAQ", "stock"],
    ]
    ORGS = {"orgs": [
        {"id": "org-bbb02cb4a0a1", "name": "삼성전자", "stock_code": "005930"},
        {"id": "org-289f0e862d9f", "name": "판타지오", "stock_code": "032800"},
        {"id": "org-000000000000", "name": "비상장사", "stock_code": ""},
        {"id": "org-111111111111", "name": "상장폐지사", "stock_code": "999999"},
    ]}

    def test_stock_symbols(self):
        self.assertEqual(BI.stock_symbols(self.UNIVERSE), {"005930": "005930.KS", "032800": "032800.KQ"})

    def test_org_links_match_by_stock_code_only(self):
        links = BI.people_org_links(universe_items=self.UNIVERSE, org_index=self.ORGS)
        self.assertEqual(links["count"], 2)
        self.assertEqual(set(links["items"]), {"005930", "032800"})
        self.assertEqual(links["items"]["005930"], {"id": "org-bbb02cb4a0a1", "name": "삼성전자", "symbol": "005930.KS"})
        self.assertEqual(links["items"]["032800"]["symbol"], "032800.KQ")

    def test_org_links_none_without_source(self):
        self.assertIsNone(BI.people_org_links(universe_items=[], org_index=self.ORGS))
        self.assertIsNone(BI.people_org_links(universe_items=self.UNIVERSE, org_index={}))


class CommittedDataTest(unittest.TestCase):
    """커밋한 data/intel/rich_list.json · people_orgs.json 이 화면이 읽는 규칙을 지키는지."""

    @classmethod
    def setUpClass(cls):
        cls.rich = json.loads((ROOT / "data" / "intel" / "rich_list.json").read_text(encoding="utf-8"))
        cls.orgs = json.loads((ROOT / "data" / "intel" / "people_orgs.json").read_text(encoding="utf-8"))

    def test_rich_list_has_person_id_and_people_url_for_all(self):
        people = self.rich["people"]
        self.assertEqual(len(people), 300)
        for row in people:
            self.assertIn("person_id", row)
            url = row.get("people_url") or ""
            if row["person_id"]:
                self.assertTrue(re.fullmatch(r"wd-Q[1-9]\d*|p-[0-9a-f]{12}|elite-[0-9a-f]{12}|dart-[0-9a-f]{10}", row["person_id"]), row["person_id"])
                self.assertEqual(url, BI.people_profile_url(row["person_id"]))
            else:
                self.assertTrue(url.startswith("https://pyw31337.github.io/people/people.html?q="), url)
        link = self.rich["people_link"]
        self.assertEqual(link["resolved"] + link["fallback"], 300)
        self.assertEqual(sum(1 for row in people if row["person_id"]), link["resolved"])

    def test_people_orgs_map_is_valid(self):
        self.assertEqual(self.orgs["schema"], "lets.asset_people_orgs.v1")
        items = self.orgs["items"]
        self.assertEqual(self.orgs["count"], len(items))
        self.assertGreater(len(items), 250)
        for code, row in items.items():
            self.assertRegex(code, r"^[0-9A-Z]{6}$")
            self.assertRegex(row["id"], r"^org-[0-9a-f]{12}$")
            self.assertRegex(row["symbol"], r"^[0-9A-Z]{6}\.(KS|KQ)$")
            self.assertEqual(row["symbol"][:6], code)
            self.assertTrue(row["name"])
        self.assertIn("005930", items)  # 삼성전자

    def test_check_site_knows_people_orgs_file(self):
        self.assertIn("data/intel/people_orgs.json", check_site.OPTIONAL_DATA)


if __name__ == "__main__":
    unittest.main()
