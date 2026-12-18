#!/usr/bin/env python3
"""국회 의안정보시스템(likms)에서 제안이유·주요내용을 받을 수 있는 주소를 찾는다. 국내 기기에서 실행, 키 불필요.
의안 1건에 대해 상세 페이지 1회 + 후보 주소 최대 8회(1.5초 간격)만 요청한다.

사용: python3 probe_summary.py [BILL_ID]   (기본값: 이전 실행에서 쓴 계류 의안)
"""
import html, re, sys, time, urllib.error, urllib.request

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")
HOST = "https://likms.assembly.go.kr"
BID = sys.argv[1] if len(sys.argv) > 1 else "PRC_4C3B9EE8224141C5B26051DA2D6234"


def fetch(url, data=None, headers=None):
    h = {"User-Agent": UA, "Accept-Language": "ko", **(headers or {})}
    req = urllib.request.Request(url, data=data, headers=h)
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


st, page = fetch(f"{HOST}/bill/billDetail.do?billId={BID}")
print(f"billDetail.do → HTTP {st} · {len(page)}자")
t = text_of(page)
for kw in ("제안이유", "주요내용", "신구조문", "대비표", "의안원문", "원문"):
    print(f"  '{kw}' 위치:", [m.start() for m in re.finditer(kw, t)][:4])
i = t.find("제안이유")
print("  텍스트 앞 400자:", repr(t[:400]))

# 스크립트 안의 ajax·링크 주소 후보
paths = sorted(set(re.findall(r"""["'](/bill/[A-Za-z0-9_/\-]+\.do)(?:\?[^"']*)?["']""", page)))
print("\n/bill/*.do 주소:", paths)
ajax = sorted(set(re.findall(r"""(?:url|href|action)\s*[:=]\s*["']([^"']*(?:Sum|Cont|Text|Rsn|Reason|Prop|File|Blob|Down)[^"']*)["']""", page, re.I)))[:20]
print("관련 키워드 주소:", ajax)
for m in list(re.finditer(r"신구조문|제안이유|주요내용", page))[:6]:
    s = page[max(0, m.start() - 160): m.end() + 200].replace("\n", " ")
    print("  …", re.sub(r"\s+", " ", s))

# 후보 주소를 한 번씩만 시도
cands = [p for p in paths if re.search(r"(?i)sum|cont|text|rsn|reason|prop|file|blob|down", p)][:8]
for p in cands:
    time.sleep(1.5)
    st, body = fetch(f"{HOST}{p}?billId={BID}")
    tt = text_of(body)
    print(f"\n{p}?billId=… → HTTP {st} · {len(body)}자 · 텍스트 {len(tt)}자 · 제안이유 {'있음' if '제안이유' in tt else '없음'} · 제N조 {len(re.findall(r'제\d+조', tt))}회")
    print("   앞 200자:", repr(tt[:200]))
