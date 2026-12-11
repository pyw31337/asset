"""TEMP PROBE v3 — 인천 4곳 실거래가 빈 결과 원인 조사용 임시 스크립트.
조사 후 삭제 예정. API 키 값은 절대 로그에 남기지 않는다.

v1/v2 교훈: v1/v2는 requests params로 키를 보내 %를 이중 인코딩해
HTTP 403 SERVICE_KEY_IS_NOT_REGISTERED_ERROR를 받았다. 이는 프로브
방식의 문제였고, 수집기는 그렇지 않다. 수집기
scripts/realestate/collect_apt_trades.py 의 fetch_month는
  key_param(key): '%'가 있으면 그대로, 없으면 quote
  url = f"{API}?serviceKey={key_param(key)}&LAWD_CD=...&DEAL_YMD=...&numOfRows=1000&pageNo=1"
  urllib.request.urlopen(Request(url, User-Agent Mozilla/5.0))
방식이다. v3은 수집기와 문자 그대로 같은 방식으로 호출해
각 지역의 resultCode/totalCount/실제 item 수를 로그한다.
"""
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

API = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade"
REGIONS = [
    ("28260", "서구"),
    ("28110", "중구"),
    ("28140", "동구"),
    ("28720", "옹진군"),
    ("28185", "연수구(대조군)"),
]
MONTHS = ["202611", "202610"]


def key_param(key):
    return key if "%" in key else urllib.parse.quote(key, safe="")


def text_of(root, tag):
    el = root.find(f".//{tag}")
    return el.text.strip() if el is not None and el.text else ""


def probe(lawd_cd, name, ym):
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "")
    url = (
        f"{API}?serviceKey={key_param(key)}&LAWD_CD={lawd_cd}"
        f"&DEAL_YMD={ym}&numOfRows=1000&pageNo=1"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            status = resp.status
            body = resp.read()
    except urllib.error.HTTPError as exc:
        body = exc.read()
        print(
            f"PROBE_COLLECTOR_RESULT lawd_cd={lawd_cd} name={name} DEAL_YMD={ym} "
            f"http_status={exc.code} resp_bytes={len(body)} body={body[:500].decode('utf-8', 'replace')}",
            flush=True,
        )
        return
    except Exception as exc:
        print(f"PROBE {lawd_cd} {name} {ym}: REQUEST_ERROR type={type(exc).__name__}", flush=True)
        return
    try:
        root = ET.fromstring(body)
    except Exception as exc:
        print(f"PROBE {lawd_cd} {name} {ym}: XML_PARSE_ERROR type={type(exc).__name__} resp_bytes={len(body)}", flush=True)
        return
    items = root.findall(".//items/item")
    first = ""
    if items:
        apt = items[0].findtext("aptNm", default="") or ""
        amt = items[0].findtext("dealAmount", default="") or ""
        first = f" first_aptNm={apt} first_dealAmount={amt.strip()}"
    print(
        f"PROBE_COLLECTOR_RESULT lawd_cd={lawd_cd} name={name} DEAL_YMD={ym} "
        f"http_status={status} resp_bytes={len(body)} "
        f"resultCode={text_of(root, 'resultCode')} resultMsg={text_of(root, 'resultMsg')} "
        f"totalCount={text_of(root, 'totalCount')} item_count={len(items)}{first}",
        flush=True,
    )


def main():
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "")
    if not key:
        print("PROBE: DATA_GO_KR_SERVICE_KEY is not set", flush=True)
        sys.exit(1)
    print("PROBE: start collector-method DEAL_YMD=202611,202610 numOfRows=1000", flush=True)
    for lawd_cd, name in REGIONS:
        for ym in MONTHS:
            probe(lawd_cd, name, ym)
    print("PROBE: done", flush=True)


if __name__ == "__main__":
    main()
