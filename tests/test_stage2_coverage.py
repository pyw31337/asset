"""빈 곳 메우기 회귀 테스트 — 수집 순서 · 시군구 코드 · 행정동/법정동 연결 · 일봉 대상."""
import importlib.util
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
for d in ("scripts/realestate", "scripts/geo", "scripts/market"):
    sys.path.insert(0, str(ROOT / d))


def load(name, rel):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_fetch_order(tmp_path):
    from fetch_order import fetch_order
    now, months, targets = 2_000_000_000, ["202612", "202611", "202610", "202609", "202608"], [("A", "가"), ("B", "나")]

    def path(c, ym):
        return tmp_path / f"{c}-{ym}"
    ages = {("A", "202612"): 7, ("B", "202612"): 1, ("A", "202611"): 30, ("B", "202611"): 5, ("A", "202610"): 1, ("A", "202609"): 999}
    for (c, ym), h in ages.items():
        path(c, ym).write_text("[]")
        os.utime(path(c, ym), (now - h * 3600,) * 2)
    got = [(ym, c) for ym, c, _ in fetch_order(months, targets, path, now)]
    # 비어 있는 최근 달 → 오래된 최근 달 → 비어 있는 지난 달. 방금 받은 것과 이미 있는 지난 달은 받지 않는다
    assert got == [("202610", "B"), ("202611", "A"), ("202612", "A"), ("202609", "B"), ("202608", "A"), ("202608", "B")]
    assert len(fetch_order(months, targets, path, now, force=True)) == 9


def test_region_codes_match_bounds():
    codes = {str(c) for g in json.loads((ROOT / "config/realestate_regions.json").read_text())["groups"] for c, _ in g["regions"]}
    bounds = {s["code"] for s in json.loads((ROOT / "data/geo/bounds.json").read_text())["sgg"]}
    assert codes == bounds == {p.stem for p in (ROOT / "data/geo/dong").glob("*.json")}


def test_dong_names():
    from dongs import dongs_of, legal_names
    assert "구로동" in legal_names("구로1동") and "제기동" in legal_names("제기동")
    assert {"종로1가", "종로3가", "종로4가"} <= set(legal_names("종로1·2·3·4가동"))
    assert "성수동1가" in legal_names("성수1가제2동") and {"도화동", "숭의동"} <= set(legal_names("도화·숭의동"))
    rows = [{"name": n, "legal": legal_names(n)} for n in ("봉담읍", "효자1동", "효자2동", "행운동")]
    assert [d["name"] for d in dongs_of(rows, "봉담읍 상리")] == ["봉담읍"]
    assert [d["name"] for d in dongs_of(rows, "효자동1가")] == ["효자1동", "효자2동"]
    assert dongs_of(rows, "봉천동") == []   # 이름이 바뀐 동은 짐작하지 않는다


def test_hist_ext_symbols():
    m = load("collect_hist_ext", "scripts/market/collect_hist_ext.py")
    items = [["005930", "삼성전자", "KOSPI", "stock", 1, 0, 9, 1, None, None, None], ["247540", "에코프로비엠", "KOSDAQ", "stock", 1, 0, 5, 1, None, None, None],
             ["BRKb", "버크셔", "NYSE", "stock", 1, 0, 9, None, "BRK B|Berkshire|x", None, None], ["AAPL.O", "애플", "NASDAQ", "stock", 1, 0, 10, None, "AAPL|Apple|x", None, None]]
    assert m.select(items) == ["005930.KS", "247540.KQ", "AAPL", "BRK-B"]
