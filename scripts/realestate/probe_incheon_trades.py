"""TEMP PROBE v4 — 인천 4곳 실거래가 빈 결과 원인 조사용 임시 스크립트.
조사 후 삭제 예정. API 키 값은 절대 로그에 남기지 않는다.

v3 확정 결과(수집기와 동일한 urllib 방식, 202611/202610):
서구 28260, 중구 28110, 동구 28140, 옹진군 28720 모두 HTTP 200,
resultCode=000, totalCount=0. 대조군 연수구 28185는 202611=321건, 202610=435건.
즉 API 자체가 구 코드 4곳에 대해 0건을 돌려준다.
가설: 2026-07-01 인천 행정구역 개편(중구+동구->제물포구/영종구,
서구->서해구/검단구)으로 구 코드가 바뀌어 구 코드로는 0건이 된다.
v4는 이를 검증한다:
(1) 구 코드 4곳을 개편 전 달 202601로 호출해 과거 월도 0건인지 확인,
(2) 28100-28299 전 코드를 202611, numOfRows=1로 스캔해 totalCount>0인
인천 코드를 모두 로그한다. 0건인 코드는 로그하지 않는다.
"""
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

API = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade"
OLD_CODES = [("28260", "서구(구)"), ("28110", "중구(구)"), ("28140", "동구(구)"), ("28720", "옹진군")]


def key_param(key):
    return key if "%" in key else urllib.parse.quote(key, safe="")


def total_count(lawd_cd, ym, num_rows=1):
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "")
    url = (
        f"{API}?serviceKey={key_param(key)}&LAWD_CD={lawd_cd}"
        f"&DEAL_YMD={ym}&numOfRows={num_rows}&pageNo=1"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = resp.read()
            status = resp.status
    except urllib.error.HTTPError as exc:
        return (lawd_cd, ym, f"HTTP_{exc.code}", None)
    except Exception as exc:
        return (lawd_cd, ym, f"ERROR_{type(exc).__name__}", None)
    try:
        root = ET.fromstring(body)
    except Exception:
        return (lawd_cd, ym, "XML_PARSE_ERROR", None)
    code_el = root.find(".//resultCode")
    code = code_el.text.strip() if code_el is not None and code_el.text else ""
    total_el = root.find(".//totalCount")
    total = total_el.text.strip() if total_el is not None and total_el.text else ""
    return (lawd_cd, ym, code, total)


def main():
    if not os.environ.get("DATA_GO_KR_SERVICE_KEY"):
        print("PROBE: DATA_GO_KR_SERVICE_KEY is not set", flush=True)
        sys.exit(1)
    print("PROBE: (1) old codes in pre-reorg month 202601", flush=True)
    for lawd_cd, name in OLD_CODES:
        cd, ym, code, total = total_count(lawd_cd, "202601", num_rows=1000)
        print(f"PROBE_OLD lawd_cd={cd} name={name} DEAL_YMD={ym} resultCode={code} totalCount={total}", flush=True)
    print("PROBE: (2) scan 28100-28299 for 202611 (only totalCount>0 logged)", flush=True)
    found = []
    for num in range(28100, 28300):
        lawd_cd = str(num)
        cd, ym, code, total = total_count(lawd_cd, "202611", num_rows=1)
        if code != "000":
            print(f"PROBE_SCAN lawd_cd={cd} resultCode={code} totalCount={total}", flush=True)
        elif total not in (None, "", "0"):
            found.append((cd, total))
            print(f"PROBE_SCAN_NONZERO lawd_cd={cd} DEAL_YMD=202611 resultCode={code} totalCount={total}", flush=True)
    print(f"PROBE: scan done nonzero_codes={found}", flush=True)
    print("PROBE: done", flush=True)


if __name__ == "__main__":
    main()
