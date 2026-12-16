"""SEC 회사 개요 압축 규칙 검사(네트워크 없음)."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "intel"))
import collect_sec_profiles as c


def test_compact_keeps_only_screen_fields():
    doc = {"cik": "320193", "name": "Apple Inc.", "sic": "3571", "sicDescription": "Electronic Computers",
           "tickers": ["AAPL"], "exchanges": ["Nasdaq"], "fiscalYearEnd": "0925", "website": "",
           "addresses": {"business": {"city": "CUPERTINO", "stateOrCountry": "CA"}}, "filings": {"recent": {"x": 1}}}
    r = c.compact(doc, "AAPL")
    assert r["c"] == "0000320193" and r["x"] == "Nasdaq" and r["fy"] == "0925" and "w" not in r and "filings" not in r


def test_multi_class_picks_exchange_of_ticker():
    doc = {"cik": "1652044", "name": "Alphabet", "tickers": ["GOOG", "GOOGL"], "exchanges": ["Nasdaq", "Nasdaq"], "addresses": {}}
    assert c.compact(doc, "GOOGL")["x"] == "Nasdaq"


def test_seed_profile_file_is_valid():
    import json
    d = json.loads((Path(__file__).resolve().parents[1] / "data" / "intel" / "sec_profiles.json").read_text(encoding="utf-8"))
    assert d["count"] == len(d["items"]) >= 1000 and "AAPL" in d["items"]
