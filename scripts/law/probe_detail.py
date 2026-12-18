#!/usr/bin/env python3
"""의안 본문(제안이유·주요내용)을 API로 받을 수 있는지 확인한다. 키는 출력하지 않는다. 국내 기기에서 실행.

사용: ASSEMBLY_API_KEY=키 python3 probe_detail.py [의안번호 ...]
 1) TVBPMBILL11 로 의안번호 → BILL_ID
 2) 후보 API 몇 개에 BILL_ID 를 넣어 응답 필드와 본문 길이, '제N조' 언급 수를 출력
"""
import json, os, re, sys, urllib.error, urllib.parse, urllib.request

KEY = os.environ.get("ASSEMBLY_API_KEY", "").strip()
BASE = "https://open.assembly.go.kr/portal/openapi/"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")
NOS = sys.argv[1:] or ["2223961", "2223911"]
CANDS = ["BILLINFODETAIL", "BILLINFOPPSR", "BILLINFOEXPR", "ALLBILL"]


def call(code, **p):
    q = {"KEY": KEY, "Type": "json", "pIndex": 1, "pSize": 5, **p}
    req = urllib.request.Request(BASE + code + "?" + urllib.parse.urlencode(q), headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            return json.loads(r.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        return {"_err": f"HTTP {e.code}"}
    except Exception as e:
        return {"_err": f"{type(e).__name__}: {e}"}


def rows_of(js, code):
    for b in js.get(code, []):
        if "row" in b:
            return b["row"]
    return []


def rc(js, code):
    if "RESULT" in js:
        return js["RESULT"].get("CODE"), js["RESULT"].get("MESSAGE")
    for b in js.get(code, []):
        for h in b.get("head", []):
            if "RESULT" in h:
                return h["RESULT"].get("CODE"), h["RESULT"].get("MESSAGE")
    return js.get("_err"), ""


if not KEY:
    sys.exit("ASSEMBLY_API_KEY 가 비어 있음")
for no in NOS:
    js = call("TVBPMBILL11", AGE=str(no)[:2], BILL_NO=no)
    r = rows_of(js, "TVBPMBILL11")
    bid = r[0]["BILL_ID"] if r else None
    print(f"\n##### 의안 {no} → BILL_ID {'있음' if bid else '없음'} {r[0]['BILL_NAME'] if r else ''}")
    if not bid:
        continue
    for code in CANDS:
        for params in ({"BILL_ID": bid}, {"AGE": str(no)[:2], "BILL_ID": bid}):
            js = call(code, **params)
            rs = rows_of(js, code)
            print(f"--- {code} {list(params)} → {rc(js, code)} · {len(rs)}행")
            if rs:
                row = rs[0]
                for k, v in row.items():
                    if isinstance(v, str) and len(v) > 80:
                        print(f"   {k}: {len(v)}자 · 제N조 언급 {len(re.findall(r'제\\d+조', v))}회 · 앞 120자: {v[:120]!r}")
                print("   필드:", ", ".join(row.keys()))
                break
