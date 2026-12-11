"""TEMP PROBE v5 — 인천 4곳 실거래가 빈 결과 원인 조사용 임시 스크립트.
조사 후 삭제 예정. API 키 값은 절대 로그에 남기지 않는다.

v4 스캔 결과(202611, 수집기와 동일한 urllib 방식):
- 구 코드 4곳은 개편 전 달 202601에도 totalCount=0 (과거 월도 소급 적용 안 됨).
- 28100-28299 스캔에서 0건이 아닌 코드: 28125=45, 28155=114, 28177=202,
  28200=275, 28237=425, 28245=193, 28275=235, 28290=237.
  (28185 연수구는 스캔 중 일시적 URLError, v3에서 202611=321건 확인됨)
- 스캔 중 일시 오류가 난 10개 코드가 있어 재확인이 필요하다.
v5는:
(1) 오류 난 10개 코드를 202611로 재호출,
(2) 새 코드 후보 4곳(28125, 28155, 28275, 28290)의 첫 거래 동(umdNm)/아파트명을
로그해 어느 구역인지 확인,
(3) 옹진군 28720을 여러 달(202601, 202511, 202506, 202501, 202412, 202401)로 확인,
(4) 대조군 강화군 28310을 202611로 확인한다.
"""
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

API = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade"
RETRY_CODES = ["28146", "28156", "28165", "28174", "28185", "28195", "28211", "28222", "28258", "28270"]
NEW_CODES = ["28125", "28155", "28275", "28290"]
ONGJIN_MONTHS = ["202601", "202511", "202506", "202501", "202412", "202401"]


def key_param(key):
    return key if "%" in key else urllib.parse.quote(key, safe="")


def call(lawd_cd, ym, num_rows=1):
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "")
    url = (
        f"{API}?serviceKey={key_param(key)}&LAWD_CD={lawd_cd}"
        f"&DEAL_YMD={ym}&numOfRows={num_rows}&pageNo=1"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = resp.read()
    except urllib.error.HTTPError as exc:
        return (f"HTTP_{exc.code}", None, [])
    except Exception as exc:
        return (f"ERROR_{type(exc).__name__}", None, [])
    try:
        root = ET.fromstring(body)
    except Exception:
        return ("XML_PARSE_ERROR", None, [])
    code_el = root.find(".//resultCode")
    code = code_el.text.strip() if code_el is not None and code_el.text else ""
    total_el = root.find(".//totalCount")
    total = total_el.text.strip() if total_el is not None and total_el.text else ""
    items = root.findall(".//items/item")
    firsts = []
    for it in items[:3]:
        umd = it.findtext("umdNm", default="") or ""
        apt = it.findtext("aptNm", default="") or ""
        firsts.append(f"{umd}/{apt}")
    return (code, total, firsts)


def main():
    if not os.environ.get("DATA_GO_KR_SERVICE_KEY"):
        print("PROBE: DATA_GO_KR_SERVICE_KEY is not set", flush=True)
        sys.exit(1)
    print("PROBE: (1) retry errored scan codes for 202611", flush=True)
    for cd in RETRY_CODES:
        code, total, _ = call(cd, "202611", num_rows=1)
        print(f"PROBE_RETRY lawd_cd={cd} DEAL_YMD=202611 resultCode={code} totalCount={total}", flush=True)
    print("PROBE: (2) new-code candidates, first items for 202611", flush=True)
    for cd in NEW_CODES:
        code, total, firsts = call(cd, "202611", num_rows=3)
        print(f"PROBE_NEW lawd_cd={cd} DEAL_YMD=202611 resultCode={code} totalCount={total} first_items={firsts}", flush=True)
    print("PROBE: (3) Ongjin 28720 across months", flush=True)
    for ym in ONGJIN_MONTHS:
        code, total, _ = call("28720", ym, num_rows=1)
        print(f"PROBE_ONGJIN lawd_cd=28720 DEAL_YMD={ym} resultCode={code} totalCount={total}", flush=True)
    print("PROBE: (4) Ganghwa 28310 control for 202611", flush=True)
    code, total, firsts = call("28310", "202611", num_rows=3)
    print(f"PROBE_GANGHWA lawd_cd=28310 DEAL_YMD=202611 resultCode={code} totalCount={total} first_items={firsts}", flush=True)
    print("PROBE: done", flush=True)


if __name__ == "__main__":
    main()
