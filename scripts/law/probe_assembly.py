#!/usr/bin/env python3
"""열린국회정보 표결 API 응답 모양 확인용(키는 출력하지 않는다)."""
import json, os, sys, urllib.request, urllib.parse

KEY = os.environ.get("ASSEMBLY_API_KEY", "")
BASE = "https://open.assembly.go.kr/portal/openapi/"
CANDS = sys.argv[1:] or ["nzmimeepazxkubdpn"]

def get(code, **p):
    q = {"KEY": KEY, "Type": "json", "pIndex": 1, "pSize": 3, **p}
    url = BASE + code + "?" + urllib.parse.urlencode(q)
    try:
        with urllib.request.urlopen(url, timeout=30) as r:
            return r.read().decode("utf-8", "replace")
    except Exception as e:
        return f"ERR {type(e).__name__}: {e}"

if not KEY:
    print("ASSEMBLY_API_KEY 가 비어 있음"); sys.exit(0)
for c in CANDS:
    for extra in ({"AGE": 22}, {"AGE": 21}, {}):
        txt = get(c, **extra).replace(KEY, "***")
        print(f"=== {c} {extra} ===\n{txt[:1800]}\n")
