"""K-apt 단지 기본정보 수집기(scripts/realestate/collect_apt_info.py) 가드 검사.

  1. 목록 API 타임아웃·오류 → 그 구의 이전 값(regions·items·spec)을 0으로 덮지 않고 보존한다.
  2. 목록 API 빈 응답(0건)인데 이전 값이 있으면 마찬가지로 보존한다.
  3. api() 는 data.go.kr 오류 응답(resultCode≠00)을 성공으로 보지 않는다.
  4. 목록을 다시 받으면 _list_fail 기록을 지우고 정상 갱신한다.
  5. 최근 목록 실패 구는 처리 순서 맨 뒤로 미뤄 뒤 구들의 갱신을 막지 않는다.
  6. 연속 목록 실패가 한도에 닿으면 남은 구는 이전 값으로 두고 이번 실행을 멈춘다.

  실행: python3 -m unittest tests.test_collect_apt_info -v
"""
import contextlib
import importlib.util
import io
import json
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "scripts/realestate/collect_apt_info.py"
TODAY = date.today().isoformat()


def load_module():
    spec = importlib.util.spec_from_file_location("collect_apt_info", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class FakeResp:
    def __init__(self, payload):
        self.payload = payload

    def read(self):
        return json.dumps(self.payload).encode()

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class CollectAptInfoGuardTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.mod = load_module()
        m = self.mod
        m.ROOT = self.root
        m.OUT = self.root / "data/realestate/apt_info.json"
        m.CACHE = self.root / "data/raw/apt_basis.json"

        cfg = {"priority_groups": ["seoul", "incheon"],
               "groups": [{"id": "seoul", "regions": [["11110", "종로구"], ["11140", "중구"], ["11200", "성동구"]]},
                          {"id": "incheon", "regions": [["28125", "제물포구"]]}]}
        self.write("config/realestate_regions.json", cfg)
        for code, umd in (("11110", "내수동"), ("11140", "신당동"), ("11200", "성수동"), ("28125", "송림동")):
            self.write(f"data/realestate/apt/{code}.json",
                       {"단지A": [["2026-08-13", "단지A", "84", "90000", "5", None, umd]]})
            self.write(f"data/realestate/recent/{code}.json",
                       [["2026-08-13", "단지A", umd, "84", "90000", "5", "2004"]])

        self.kapt = "A11087101"
        self.write("data/raw/apt_basis.json", {
            self.kapt: {"_at": TODAY, "_detail_at": TODAY, "units": 90, "use_date": "2004-05-15",
                        "addr": "서울특별시 종로구 내수동 71 단지A", "road": "서울특별시 종로구 사직로8길 24",
                        "dongs": 1, "name": "단지A", "bjd": "1111011800", "spec": {"units": 90, "park_total": 100}},
        })
        prev_items = {}
        for code, umd, kapt in (("11110", "내수동", self.kapt), ("11140", "신당동", "A11010001"),
                                 ("11200", "성수동", "A11020001"), ("28125", "송림동", "A28000001")):
            prev_items[f"{code}|단지A|{umd}"] = {
                "name": "단지A", "umd": umd, "trades": 1, "last": "2026-08-13", "build": 2004,
                "kapt": "단지A", "code": kapt, "bjd": "1111011800",
                "addr": f"서울특별시 {umd} 71 단지A", "road": f"서울특별시 {umd}길 24",
                "units": 90, "use_date": "2004-05-15", "dongs": 1,
                "lat": 37.57, "lon": 126.97, "geo": "osm", "osm": "way/1",
            }
        prev = {"updated_at": "2026-12-28",
                "regions": {c: {"name": n, "kapt_count": 39, "matched": 1, "trades_complexes": 1}
                            for c, n in (("11110", "종로구"), ("11140", "중구"), ("11200", "성동구"), ("28125", "제물포구"))},
                "items": prev_items,
                "spec": {"count": 1, "items": {
                    "11110|단지A|내수동": {"kapt": "단지A", "code": self.kapt, "units": 90, "park_total": 100}}}}
        self.write("data/realestate/apt_info.json", prev)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, rel, data):
        p = self.root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(data, ensure_ascii=False))

    def read(self, rel):
        return json.loads((self.root / rel).read_text())

    def run_main(self, regions: str, extra=()):
        argv = ["collect_apt_info.py", "--regions", regions, "--budget-min", "5", "--workers", "1", *extra]
        out = io.StringIO()
        with mock.patch.object(sys, "argv", argv), \
                mock.patch.dict("os.environ", {"DATA_GO_KR_SERVICE_KEY": "TESTKEY"}), \
                contextlib.redirect_stdout(out):
            rc = self.mod.main()
        self.assertEqual(rc, 0)
        return out.getvalue()

    # ---- 1. 타임아웃·오류 → 이전 값 보존 ----
    def test_timeout_preserves_previous_district_data(self):
        self.mod.api = lambda *a, **k: None  # 목록 API 타임아웃
        out = self.run_main("11110")
        doc = self.read("data/realestate/apt_info.json")
        self.assertEqual(doc["regions"]["11110"], {"name": "종로구", "kapt_count": 39, "matched": 1, "trades_complexes": 1})
        it = doc["items"]["11110|단지A|내수동"]
        self.assertEqual(it["kapt"], "단지A")
        self.assertEqual(it["code"], self.kapt)
        self.assertEqual(it["units"], 90)
        self.assertEqual(it["addr"], "서울특별시 내수동 71 단지A")
        self.assertEqual(it["use_date"], "2004-05-15")
        self.assertEqual(it["dongs"], 1)
        self.assertEqual(it["lat"], 37.57)  # 좌표도 유지
        self.assertIn("11110|단지A|내수동", doc["spec"]["items"])  # 스펙도 유지
        self.assertIn("이전 값 보존", out)
        self.assertIn("⚠", out)
        cache = self.read("data/raw/apt_basis.json")
        self.assertEqual(cache["_list_fail"]["11110"]["fails"], 1)
        self.assertEqual(cache["_list_fail"]["11110"]["reason"], "타임아웃·오류")

    # ---- 2. 빈 응답(0건) → 이전 값 보존 ----
    def test_empty_list_response_preserves_previous_district_data(self):
        self.mod.api = lambda *a, **k: {"response": {"header": {"resultCode": "00", "resultMsg": "NORMAL SERVICE."},
                                                      "body": {"items": [], "totalCount": 0, "pageNo": 1, "numOfRows": 1000}}}
        out = self.run_main("11110")
        doc = self.read("data/realestate/apt_info.json")
        self.assertEqual(doc["regions"]["11110"]["kapt_count"], 39)
        self.assertEqual(doc["regions"]["11110"]["matched"], 1)
        self.assertEqual(doc["items"]["11110|단지A|내수동"]["code"], self.kapt)
        self.assertIn("빈 응답", out)
        self.assertEqual(self.read("data/raw/apt_basis.json")["_list_fail"]["11110"]["reason"], "빈 응답")

    # ---- 3. data.go.kr 오류 응답(resultCode≠00)은 실패로 본다 ----
    def test_api_treats_error_result_code_as_failure(self):
        payload = {"response": {"header": {"resultCode": "30", "resultMsg": "SERVICE_KEY_IS_NOT_REGISTERED_ERROR"}}}
        with mock.patch.object(self.mod.urllib.request, "urlopen", return_value=FakeResp(payload)):
            self.assertIsNone(self.mod.api("https://example.invalid", {}, "K", timeout=1, tries=1))

    # ---- 4. 목록을 다시 받으면 정상 갱신 + _list_fail 해제 ----
    def test_successful_list_clears_failure_mark_and_updates(self):
        rows = [{"kaptCode": self.kapt, "kaptName": "단지A", "bjdCode": "1111011800",
                 "as1": "서울특별시", "as2": "종로구", "as3": "내수동", "as4": None}]
        cache = self.read("data/raw/apt_basis.json")
        cache["_list_fail"] = {"11110": {"fails": 2, "at": "2026-12-29T13:00:00+09:00", "reason": "타임아웃·오류"}}
        self.write("data/raw/apt_basis.json", cache)
        self.mod.api = lambda *a, **k: {"response": {"header": {"resultCode": "00"},
                                                      "body": {"items": rows, "totalCount": len(rows)}}}
        out = self.run_main("11110")
        doc = self.read("data/realestate/apt_info.json")
        self.assertEqual(doc["regions"]["11110"]["kapt_count"], len(rows))
        self.assertEqual(doc["regions"]["11110"]["matched"], 1)
        self.assertEqual(doc["items"]["11110|단지A|내수동"]["code"], self.kapt)
        self.assertNotIn("11110", self.read("data/raw/apt_basis.json")["_list_fail"])
        self.assertNotIn("이전 값 보존", out)

    # ---- 5. 실패 구는 뒤로 미룬다 ----
    def test_order_codes_defers_recently_failed_districts(self):
        prio = {"seoul": 0, "incheon": 1}
        group_of = {"11110": "seoul", "11140": "seoul", "11200": "seoul", "28125": "incheon"}
        got = self.mod.order_codes(["11110", "11140", "11200", "28125"], prio, group_of, {"11110": {"fails": 1}})
        # 서울 정상 구 → 인천 정상 구 → 실패 구(우선순위와 무관하게 맨 뒤)
        self.assertEqual(got, ["11140", "11200", "28125", "11110"])

    # ---- 6. 연속 실패 한도에 닿으면 남은 구는 건너뛴다 ----
    def test_consecutive_list_failures_stop_run_and_preserve_rest(self):
        called = []

        def fake_api(url, params, key, **k):
            if "getSigunguAptList4" in url:
                called.append(params["sigunguCode"])
            return None

        self.mod.api = fake_api
        out = self.run_main("11110,11140,11200,28125", extra=("--max-list-fails", "2"))
        self.assertEqual(called, ["11110", "11140"])  # 세 번째 구는 시도하지 않는다
        doc = self.read("data/realestate/apt_info.json")
        for code, umd, kapt in (("11200", "성수동", "A11020001"), ("28125", "송림동", "A28000001")):
            self.assertEqual(doc["items"][f"{code}|단지A|{umd}"]["code"], kapt)
            self.assertEqual(doc["regions"][code]["kapt_count"], 39)
        self.assertIn("연속 실패", out)
        cache = self.read("data/raw/apt_basis.json")
        self.assertIn("11110", cache["_list_fail"])
        self.assertIn("11140", cache["_list_fail"])
        self.assertNotIn("11200", cache["_list_fail"])

    # ---- 이전 값이 없는 구가 실패해도 기록만 남기고 새 단지는 만든다 ----
    def test_failure_without_previous_metadata_records_zero_and_keeps_new_items(self):
        prev = self.read("data/realestate/apt_info.json")
        prev["regions"].pop("11110")
        prev["items"].pop("11110|단지A|내수동")
        self.write("data/realestate/apt_info.json", prev)
        self.mod.api = lambda *a, **k: None
        self.run_main("11110")
        doc = self.read("data/realestate/apt_info.json")
        self.assertEqual(doc["regions"]["11110"]["kapt_count"], 0)
        it = doc["items"]["11110|단지A|내수동"]
        self.assertEqual(it["name"], "단지A")
        self.assertNotIn("kapt", it)
        self.assertIn("11110", self.read("data/raw/apt_basis.json")["_list_fail"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
