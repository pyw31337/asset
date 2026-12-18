#!/usr/bin/env python3
"""국회 의안정보시스템(likms)에서 제안이유·주요내용과 신구조문대비표 링크를 받을 수 있는지 확인한다.
국내 기기에서 실행. 키 불필요. 요청은 의안당 2회, 1.5초 간격으로만 보낸다.

사용: python3 probe_summary.py [BILL_ID ...]   (없으면 의안번호 2223961 의 BILL_ID 를 TVBPMBILL11 로 찾는다 — 키 필요)
"""
import html, os, re, sys, time, urllib.error, urllib.parse, urllib.request, json

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")
HOST = "https://likms.assembly.go.kr/bill/"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "ko"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:
        return 0, f"ERR {type(e).__name__}: {e}"


def text_of(h):
    h = re.sub(r"(?is)<(script|style).*?</\1>", " ", h)
    h = re.sub(r"(?s)<[^>]+>", " ", h)
    return re.sub(r"\s+", " ", html.unescape(h)).strip()


ids = sys.argv[1:]
if not ids:
    key = os.environ.get("ASSEMBLY_API_KEY", "").strip()
    q = urllib.parse.urlencode({"KEY": key, "Type": "json", "AGE": 22, "BILL_NO": 2223961, "pSize": 1})
    req = urllib.request.Request("https://open.assembly.go.kr/portal/openapi/TVBPMBILL11?" + q, headers={"User-Agent": UA})
    js = json.loads(urllib.request.urlopen(req, timeout=30).read().decode())
    ids = [b["row"][0]["BILL_ID"] for b in js["TVBPMBILL11"] if "row" in b]

for bid in ids:
    print(f"\n##### {bid}")
    for name in ("summaryPopup.do", "billDetail.do"):
        st, body = fetch(f"{HOST}{name}?billId={bid}")
        t = text_of(body)
        print(f"--- {name} → HTTP {st} · HTML {len(body)}자 · 텍스트 {len(t)}자 · '제N조' {len(re.findall(r'제\d+조', t))}회")
        i = t.find("제안이유")
        print("   제안이유 위치:", i, "· 앞부분:", repr(t[i:i + 260]) if i >= 0 else "-")
        links = sorted(set(re.findall(r'(?:href|onclick|src)="[^"]*(?:신구|대비|Blob|download|pdf|hwp|File)[^"]*"', body, re.I)))[:8]
        print("   첨부·파일 링크 후보:", links or "-")
        time.sleep(1.5)
