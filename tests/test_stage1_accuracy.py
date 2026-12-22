"""분할 기록 수집 · 이름이 같은 단지 분리 회귀 테스트."""
import importlib.util
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(name, rel):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_parse_daily_splits():
    m = load("collect_market", "scripts/market/collect_market.py")
    ts = int(datetime(2024, 6, 10, 13, 30, tzinfo=timezone.utc).timestamp())
    rows, meta = m.parse_daily({
        "meta": {"exchangeTimezoneName": "America/New_York", "currency": "USD"}, "timestamp": [ts],
        "indicators": {"quote": [{"close": [121.79], "volume": [1]}]},
        "events": {"splits": {str(ts): {"date": ts, "numerator": 10.0, "denominator": 1.0}}},
    }, datetime(2024, 6, 12, tzinfo=timezone.utc))
    assert meta["splits"] == [["2024-06-10", 10.0]] and len(rows) == 1


def test_load_splits_unknown_vs_none(tmp_path, monkeypatch):
    m = load("collect_market", "scripts/market/collect_market.py")
    monkeypatch.setattr(m, "HIST", tmp_path)
    assert m.load_splits("A") is None
    (tmp_path / "A.json").write_text(json.dumps({"s": "A", "d": []}))
    assert m.load_splits("A") is None  # 아직 분할을 받은 적 없는 옛 파일 → 10년 치 다시 받기
    m.save_hist("A", [], {"splits": []})
    assert m.load_splits("A") == []


def test_apt_index_splits_same_name(tmp_path, monkeypatch):
    m = load("collect_apt_trades", "scripts/realestate/collect_apt_trades.py")
    monkeypatch.setattr(m, "OUT", tmp_path)
    d = tmp_path / "trades" / "11530"
    d.mkdir(parents=True)
    row = lambda day, umd, cancel=0: [day, "현대", umd, 84.9, 3, 60000, 1990, cancel, "", 0]  # noqa: E731
    (d / "202612.json").write_text(json.dumps([row("2026-12-01", "개봉동"), row("2026-12-02", "개봉동"), row("2026-12-03", "구로동"), row("2026-12-04", "구로동", 1)]))
    m.summarize({"groups": [{"id": "seoul", "label": "서울", "regions": [["11530", "구로구"]]}]})
    assert json.loads((tmp_path / "apt_index.json").read_text()) == [["11530", "현대", "개봉동", 2, "2026-12-02"], ["11530", "현대", "구로동", 1, "2026-12-03"]]


def test_likes_targets_reads_umd(monkeypatch):
    m = load("collect_apt_listings", "scripts/realestate/collect_apt_listings.py")
    rows = [{"item_id": "a:11530:현대|구로동"}, {"item_id": "a:11530:현대"}]

    class Res:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return json.dumps({"result": [{"results": rows}]}).encode()
    monkeypatch.setattr(m.urllib.request, "urlopen", lambda *a, **k: Res())
    out = m.likes_targets({("11530", "현대", "개봉동"): {}, ("11530", "현대", "구로동"): {}}, "tok", "u")
    assert [(x["apt"], x["umd"]) for x in out] == [("현대", "구로동"), ("현대", "개봉동")]
