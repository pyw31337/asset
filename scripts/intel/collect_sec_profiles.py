#!/usr/bin/env python3
"""미국 상장사 개요(SEC 공식 자료) 수집 — 해외 종목 상세의 '회사 개요'용.

SEC company_tickers.json(전체 상장사 목록)에서 아직 받지 않은 회사를 하루 한도(SEC_BATCH, 기본 150곳) 안에서 이어 받는다.
회사마다 data.sec.gov/submissions/CIK##########.json 에서 업종(SIC)·거래소·결산월·본사 소재지·홈페이지만 뽑아
data/intel/sec_profiles.json 한 파일에 쌓는다(공시 목록 같은 큰 필드는 버린다). 같은 CIK는 다시 받지 않는다(멱등).
요청 간격 0.25초(SEC 한도 초당 10회 이내). 실패·차단이면 그날은 조용히 멈추고 다음 실행에서 이어 간다(RULE #76·#79).
환경변수 SEC_USER_AGENT(연락처 포함 권장)가 없으면 일반 이름으로 요청한다.
"""
import json, os, sys, time, urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "intel" / "sec_profiles.json"
LIST_URL = "https://www.sec.gov/files/company_tickers.json"
SUB_URL = "https://data.sec.gov/submissions/CIK%s.json"


def get(url, ua):
    req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def compact(doc, ticker):  # ticker: 이 행을 대표하는 종목
    """submissions 응답에서 화면에 쓰는 필드만 남긴다. 없는 값은 키째 뺀다."""
    addr = (doc.get("addresses") or {}).get("business") or {}
    tickers = [t for t in (doc.get("tickers") or [])]
    ex = (doc.get("exchanges") or [])
    if ticker in tickers and len(ex) == len(tickers):
        ex = [ex[tickers.index(ticker)]]
    row = {
        "c": str(doc.get("cik", "")).zfill(10),
        "n": doc.get("name") or "",
        "s": doc.get("sic") or "",
        "sd": doc.get("sicDescription") or "",
        "x": (ex[0] if ex else ""),
        "fy": doc.get("fiscalYearEnd") or "",
        "st": addr.get("stateOrCountryDescription") or addr.get("stateOrCountry") or "",
        "ci": addr.get("city") or "",
        "w": doc.get("website") or "",
    }
    return {k: v for k, v in row.items() if v}


def load():
    try:
        return json.loads(OUT.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"items": {}}


def save(doc):
    doc["updated_at"] = datetime.now(timezone.utc).isoformat()
    doc["count"] = len(doc["items"])
    doc["source"] = "SEC EDGAR submissions (data.sec.gov)"
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")


def run(batch=None):
    batch = batch or int(os.environ.get("SEC_BATCH", "150"))
    ua = os.environ.get("SEC_USER_AGENT", "").strip() or "LetsAsset research contact: admin@letsasset.local"
    doc = load()
    have = {v.get("c") for v in doc["items"].values()}      # 이미 받은 CIK
    try:
        raw = get(LIST_URL, ua)
    except Exception as ex:
        print("SEC 목록을 받지 못해 건너뜀:", ex); return 0
    rows = list(raw.values()) if isinstance(raw, dict) else raw
    todo = [(str(r.get("cik_str", "")).zfill(10), r.get("ticker", "")) for r in rows]
    todo = [t for t in todo if t[0] and t[1] and t[0] not in have][:batch]
    done = fail = 0
    for cik, tk in todo:
        try:
            d = get(SUB_URL % cik, ua)
        except Exception as ex:
            fail += 1
            if fail >= 5:
                print("연속 실패로 오늘은 여기서 멈춤:", ex); break
            continue
        fail = 0
        row = compact(d, tk)
        for t in {tk, *(d.get("tickers") or [])}:        # 같은 회사의 다른 종류 주식(GOOG·GOOGL)도 같은 개요를 가리킨다
            doc["items"][t] = row
        done += 1
        time.sleep(0.25)
    if done:
        save(doc)
    print("SEC 회사 개요: 새로 %d곳, 누적 %d곳, 남은 대상 %d곳" % (done, len(doc["items"]), max(0, len(rows) - len(have) - done)))
    return 0


if __name__ == "__main__":
    sys.exit(run())
