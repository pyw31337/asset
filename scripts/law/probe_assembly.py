#!/usr/bin/env python3
"""열린국회정보 표결 API 응답 모양 확인용(키는 출력하지 않는다).

사용: ASSEMBLY_API_KEY=키 python3 probe_assembly.py [엔드포인트코드 ...]
주의: GitHub Actions(해외 IP)에서는 open.assembly.go.kr 이 시간 초과로 막힌다 → 국내 기기(맥미니)에서 실행.
"""
import os, sys, urllib.error, urllib.parse, urllib.request

KEY = os.environ.get("ASSEMBLY_API_KEY", "").strip()
BASE = "https://open.assembly.go.kr/portal/openapi/"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")


def get(code, key, **p):
    q = {"Type": "json", "pIndex": 1, "pSize": 3, **p}
    if key:
        q = {"KEY": key, **q}
    url = BASE + code + "?" + urllib.parse.urlencode(q)
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return f"HTTP {r.status}: " + r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return f"HTTP {e.code}: " + e.read().decode("utf-8", "replace")
    except Exception as e:
        return f"ERR {type(e).__name__}: {e}"


def show(title, txt):
    print(f"=== {title} ===\n{txt.replace(KEY, '***') if KEY else txt}"[:1800] + "\n")


codes = sys.argv[1:] or ["nzmimeepazxkubdpn"]
print(f"키 길이={len(KEY)}자 · 공백/따옴표 포함={any(c in KEY for c in ' \"' + chr(39))}\n")
show("키 없이 TVBPMBILL11 (샘플 모드·대조군)", get("TVBPMBILL11", "", AGE=22))
if KEY:
    show("키 있음 TVBPMBILL11 (대조군)", get("TVBPMBILL11", KEY, AGE=22))
    for c in codes:
        for extra in ({"AGE": 22}, {}):
            show(f"키 있음 {c} {extra}", get(c, KEY, **extra))
else:
    print("ASSEMBLY_API_KEY 가 비어 있음")
