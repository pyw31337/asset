"""TEMP PROBE — 인천 4곳 실거래가 빈 결과 원인 조사용 임시 스크립트.
조사 후 삭제 예정. API 키 값은 절대 로그에 남기지 않는다.
수집기 scripts/realestate/collect_apt_trades.py 와 동일한 요청
(같은 엔드포인트, LAWD_CD, DEAL_YMD=202611, numOfRows=1000, pageNo=1,
XML 응답 파싱)으로 호출하되, 수집기가 남기지 않는 totalCount를 함께 로그한다.
"""
import os
import sys
import xml.etree.ElementTree as ET

import requests

API_URL = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade"
DEAL_YMD = "202611"
REGIONS = [
    ("28260", "서구"),
    ("28110", "중구"),
    ("28140", "동구"),
    ("28720", "옹진군"),
    ("28185", "연수구(대조군)"),
]


def text_of(root, tag):
    el = root.find(f".//{tag}")
    return el.text.strip() if el is not None and el.text else ""


def probe(lawd_cd, name):
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "")
    if not key:
        print(f"PROBE {lawd_cd} {name}: ERROR service key missing", flush=True)
        return
    params = {
        "serviceKey": key,
        "LAWD_CD": lawd_cd,
        "DEAL_YMD": DEAL_YMD,
        "numOfRows": 1000,
        "pageNo": 1,
    }
    try:
        resp = requests.get(API_URL, params=params, timeout=30)
    except Exception as exc:
        print(f"PROBE {lawd_cd} {name}: REQUEST_ERROR type={type(exc).__name__}", flush=True)
        return
    print(f"PROBE {lawd_cd} {name}: http_status={resp.status_code} resp_bytes={len(resp.content)}", flush=True)
    try:
        root = ET.fromstring(resp.content)
    except Exception as exc:
        print(f"PROBE {lawd_cd} {name}: XML_PARSE_ERROR type={type(exc).__name__}", flush=True)
        return
    result_code = text_of(root, "resultCode")
    result_msg = text_of(root, "resultMsg")
    total_count = text_of(root, "totalCount")
    items = root.findall(".//items/item")
    first = ""
    if items:
        apt = items[0].findtext("aptNm", default="") or ""
        amt = items[0].findtext("dealAmount", default="") or ""
        first = f" first_aptNm={apt} first_dealAmount={amt.strip()}"
    print(
        f"PROBE_RESULT lawd_cd={lawd_cd} name={name} DEAL_YMD={DEAL_YMD} "
        f"resultCode={result_code} resultMsg={result_msg} "
        f"totalCount={total_count} item_count={len(items)}{first}",
        flush=True,
    )


def main():
    if not os.environ.get("DATA_GO_KR_SERVICE_KEY"):
        print("PROBE: DATA_GO_KR_SERVICE_KEY is not set", flush=True)
        sys.exit(1)
    print("PROBE: start DEAL_YMD=202611 numOfRows=1000 (same params as collector)", flush=True)
    for lawd_cd, name in REGIONS:
        probe(lawd_cd, name)
    print("PROBE: done", flush=True)


if __name__ == "__main__":
    main()
