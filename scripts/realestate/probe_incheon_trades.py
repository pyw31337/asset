"""TEMP PROBE v2 — 인천 4곳 실거래가 빈 결과 원인 조사용 임시 스크립트.
조사 후 삭제 예정. API 키 값은 절대 로그에 남기지 않는다.
1차 프로브(2026-12-12 07:15 KST): 5개 지역 모두 HTTP 403, 응답 286바이트,
XML 파싱 불가로 resultCode/totalCount 없음. 그래서 이번에는 403 응답 본문
(서버 오류 메시지)과 키 인코딩 변형을 함께 확인한다. 본문을 로그할 때는
키 값과 디코딩된 키 값을 [REDACTED]로 치환한다.
"""
import os
import sys
import urllib.parse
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


def redact(text, key):
    out = text
    for secret in {key, urllib.parse.unquote(key), urllib.parse.quote(key, safe="")}:
        if secret and len(secret) > 8:
            out = out.replace(secret, "[REDACTED]")
    return out


def text_of(root, tag):
    el = root.find(f".//{tag}")
    return el.text.strip() if el is not None and el.text else ""


def report(lawd_cd, name, label, resp):
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "")
    body = redact(resp.text[:1000], key)
    print(f"{label} {lawd_cd} {name}: http_status={resp.status_code} resp_bytes={len(resp.content)}", flush=True)
    print(f"{label} {lawd_cd} {name}: body={body}", flush=True)
    try:
        root = ET.fromstring(resp.content)
    except Exception as exc:
        print(f"{label} {lawd_cd} {name}: XML_PARSE_ERROR type={type(exc).__name__}", flush=True)
        return
    print(
        f"{label}_RESULT lawd_cd={lawd_cd} name={name} DEAL_YMD={DEAL_YMD} "
        f"resultCode={text_of(root, 'resultCode')} resultMsg={text_of(root, 'resultMsg')} "
        f"errMsg={text_of(root, 'errMsg')} returnReasonCode={text_of(root, 'returnReasonCode')} "
        f"totalCount={text_of(root, 'totalCount')} item_count={len(root.findall('.//items/item'))}",
        flush=True,
    )


def probe(lawd_cd, name):
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "")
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
    report(lawd_cd, name, "PROBE", resp)


def probe_variant(lawd_cd, name, variant, key_value, use_raw_url):
    base = {"LAWD_CD": lawd_cd, "DEAL_YMD": DEAL_YMD, "numOfRows": 1000, "pageNo": 1}
    try:
        if use_raw_url:
            query = "&".join(f"{k}={v}" for k, v in base.items())
            url = f"{API_URL}?serviceKey={key_value}&{query}"
            resp = requests.get(url, timeout=30)
        else:
            params = {"serviceKey": key_value, **base}
            resp = requests.get(API_URL, params=params, timeout=30)
    except Exception as exc:
        print(f"PROBE_VARIANT {variant} {lawd_cd}: REQUEST_ERROR type={type(exc).__name__}", flush=True)
        return
    report(lawd_cd, name, f"PROBE_VARIANT {variant}", resp)


def main():
    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "")
    if not key:
        print("PROBE: DATA_GO_KR_SERVICE_KEY is not set", flush=True)
        sys.exit(1)
    print("PROBE: start DEAL_YMD=202611 numOfRows=1000 (same params as collector)", flush=True)
    print(f"PROBE: key_len={len(key)} key_has_percent={('%' in key)}", flush=True)
    for lawd_cd, name in REGIONS:
        probe(lawd_cd, name)
    print("PROBE: variants for control 28185 only", flush=True)
    probe_variant("28185", "연수구(대조군)", "unquoted-key", urllib.parse.unquote(key), False)
    probe_variant("28185", "연수구(대조군)", "raw-url-key-as-stored", key, True)
    print("PROBE: done", flush=True)


if __name__ == "__main__":
    main()
