#!/usr/bin/env python3
"""국회 의안정보시스템(likms) 새 화면이 의안 본문(제안이유·주요내용·신구조문)을 불러오는 주소를 찾는다.
국내 기기에서 실행, 키 불필요. 상세 화면의 자바스크립트 파일(최대 12개)을 한 번씩 읽어 주소 문자열만 추린다.
"""
import html, re, sys, time, urllib.error, urllib.request

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")
HOST = "https://likms.assembly.go.kr"
BID = sys.argv[1] if len(sys.argv) > 1 else "PRC_4C3B9EE8224141C5B26051DA2D6234"


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "ko"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.geturl(), r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, url, e.read().decode("utf-8", "replace")
    except Exception as e:
        return 0, url, f"ERR {type(e).__name__}: {e}"


def text_of(h):
    h = re.sub(r"(?is)<(script|style).*?</\1>", " ", h)
    h = re.sub(r"(?s)<[^>]+>", " ", h)
    return re.sub(r"\s+", " ", html.unescape(h)).strip()


st, final, page = fetch(f"{HOST}/bill/billDetail.do?billId={BID}")
print(f"billDetail.do → HTTP {st} · 최종 주소 {final}")
print("제목:", re.findall(r"(?is)<title>(.*?)</title>", page)[:1])
i = page.find("본문 내용 바로가기")
body = text_of(page)
print("본문 텍스트 중 의안 이름/발의 관련:", [m.group(0) for m in re.finditer(r"(?:발의자|제안일|소관위원회|제안이유)[^ ]{0,10} [^ ]{0,20}", body)][:6])

srcs = re.findall(r"""<script[^>]+src=["']([^"']+)["']""", page)
js = [s if s.startswith("http") else HOST + (s if s.startswith("/") else "/bill/" + s) for s in srcs]
js = [s for s in js if "jquery" not in s.lower() and "bootstrap" not in s.lower()][:12]
print("\n스크립트 파일:", js)
seen = {}
pat = re.compile(r"""["'`](/bill/[A-Za-z0-9_/\-]*\.do)""")
for u in js:
    time.sleep(1.0)
    s, _, code = fetch(u)
    found = sorted(set(pat.findall(code)))
    keep = [p for p in found if re.search(r"(?i)detail|sumry|summary|cont|rsn|reason|text|file|compar|old|new", p)]
    print(f"\n{u.split('?')[0].rsplit('/', 1)[-1]} → HTTP {s} · {len(code)}자 · .do 주소 {len(found)}개")
    for p in keep[:40]:
        print("   ", p)
        seen[p] = u
print("\n==== 후보 주소 모음 ====")
for p in sorted(seen):
    print(p)
