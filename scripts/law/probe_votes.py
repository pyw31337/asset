#!/usr/bin/env python3
"""표결 API(nojepdqqaweusdfbi) 요청 변수·응답 필드 확인. 키는 출력하지 않는다.

사용(국내 기기): ASSEMBLY_API_KEY=키 python3 probe_votes.py
1) 의안 목록(TVBPMBILL11)에서 본회의를 거친 의안 몇 건을 고른다.
2) 그 BILL_ID 로 표결 API 를 변수 조합을 바꿔 가며 불러, 되는 조합과 필드 이름을 출력한다.
"""
import json, os, sys, urllib.error, urllib.parse, urllib.request

KEY = os.environ.get("ASSEMBLY_API_KEY", "").strip()
BASE = "https://open.assembly.go.kr/portal/openapi/"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")
VOTE = "nojepdqqaweusdfbi"


def call(code, **p):
    q = {"KEY": KEY, "Type": "json", "pIndex": 1, "pSize": 5, **p}
    req = urllib.request.Request(BASE + code + "?" + urllib.parse.urlencode(q), headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        return {"_err": f"HTTP {e.code}"}
    except Exception as e:
        return {"_err": f"{type(e).__name__}: {e}"}


def rows(js, code):
    for blk in js.get(code, []):
        if "row" in blk:
            return blk["row"]
    return []


def result(js, code):
    if "RESULT" in js:
        return js["RESULT"]
    for blk in js.get(code, []):
        if "head" in blk:
            for h in blk["head"]:
                if "RESULT" in h:
                    return h["RESULT"]
    return js.get("_err")


if not KEY:
    sys.exit("ASSEMBLY_API_KEY 가 비어 있음")

# 1) 본회의 처리된 의안 고르기 (PROC_RESULT_CD 가 있는 것)
picked = []
for page in range(1, 6):
    js = call("TVBPMBILL11", AGE=22, pIndex=page, pSize=100)
    for r in rows(js, "TVBPMBILL11"):
        if r.get("PROC_RESULT_CD") and r.get("PROC_DT"):
            picked.append({k: r.get(k) for k in ("BILL_ID", "BILL_NO", "BILL_NAME", "PROC_RESULT_CD", "PROC_DT")})
    if len(picked) >= 3:
        break
print(f"본회의 처리 의안 {len(picked)}건 선택 (예: {picked[0]['BILL_NAME'] if picked else '-'})\n")

# 2) 변수 조합 시험
for b in picked[:2]:
    for params in ({"AGE": 22, "BILL_ID": b["BILL_ID"]},
                   {"BILL_ID": b["BILL_ID"]},
                   {"AGE": 22, "BILL_NO": b["BILL_NO"]}):
        js = call(VOTE, **params)
        rs = rows(js, VOTE)
        print(f"--- {list(params)} → {result(js, VOTE)} · {len(rs)}행")
        if rs:
            print(json.dumps(rs[0], ensure_ascii=False)[:900])
            print("필드:", ", ".join(rs[0].keys()))
            break
    print()
