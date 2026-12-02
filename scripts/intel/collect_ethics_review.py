#!/usr/bin/env python3
"""
렛츠에셋 — 퇴직공직자 취업심사 결과 (인사혁신처 공직윤리 게시판 · HWP/HWPX/PDF 첨부를 글자로 바꿔 표를 읽는다)

  python3 scripts/intel/collect_ethics_review.py      # GitHub Actions (collect_ethics.yml)

출처: 인사혁신처 누리집 공직윤리 게시판 https://www.mpm.go.kr/mpm/info/infoEthics/BizEthicsBoard/
  - 월별 '퇴직공직자 취업심사 결과' · '업무취급승인 심사결과' 글의 첨부파일
쓰임: 전관 원장(lawyers.json) 교차검증 — 법무법인·법률사무소 취업 심사 기록(공식)
결과
  data/intel/ethics_review/posts.json        받은 글 목록 [글 번호, 제목, 날짜, 첨부 이름, 글자 파일]
  data/intel/ethics_review/text/<글>_<n>.txt  첨부를 글자로 바꾼 원문 (표는 칸마다 한 줄)
  data/intel/ethics_review/rows.json         심사 결과 줄 (기관·직위·취업예정기관·결과 + 원문 앞뒤 줄)
  data/intel/ethics_review/debug/            글 목록·첨부 링크를 못 찾았을 때 받은 화면 앞부분(구조 확인용)
  data/observability/ethics_review.json      실제 호출·성공·실패
"""
from __future__ import annotations

import hashlib
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from hwp_text import to_text  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "intel" / "ethics_review"
BOARD = "https://www.mpm.go.kr/mpm/info/infoEthics/BizEthicsBoard/"
UA = {"User-Agent": "Mozilla/5.0 (LetsAsset public data collector)", "Accept-Language": "ko"}
KST = timezone(timedelta(hours=9))
MAX_PAGES = 45
stats = {"calls": 0, "ok": 0, "failed": 0, "posts_seen": 0, "posts_new": 0, "files": 0, "files_text": 0, "rows": 0}
errors: list[str] = []
WANT = re.compile(r"취업\s*심사|취업제한|취업승인|업무취급")
RESULT = re.compile(r"^(취업\s*가능|취업\s*제한|취업\s*승인|취업\s*불승인|승인|불승인|제한|가능|업무취급\s*승인|업무취급\s*불승인)$")


def get(url: str, binary=False):
    stats["calls"] += 1
    url = urllib.parse.quote(url, safe=":/?&=%#+,;@")  # 주소 안 한글(category=취업) → %인코딩
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                b = r.read()
                stats["ok"] += 1
                return (b, r.headers.get("Content-Disposition") or "", r.headers.get("Content-Type") or "") if binary else b.decode("utf-8", "ignore")
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(3 * (i + 1))
    stats["failed"] += 1
    errors.append(f"{url[:120]} {last}"[:220])
    return None


def debug(name: str, text: str):
    (OUT / "debug").mkdir(parents=True, exist_ok=True)
    (OUT / "debug" / name).write_text(text[:150000], encoding="utf-8")


def list_posts(page_html: str, base: str):
    """게시판 표의 제목 칸에서 '취업심사 결과' 글만 (메뉴의 '취업심사 자가진단' 같은 링크 제외)"""
    out = []
    for m in re.finditer(r'<td class="title">.*?<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', page_html, flags=re.S | re.I):
        href, label = html.unescape(m.group(1)), re.sub(r"<[^>]+>|\s+", " ", m.group(2)).strip()
        if "mode=view" in href and re.search(r"취업\s*심사\s*결과", label):
            out.append((urllib.parse.urljoin(base, href), label))
    return out


def attachments(post_html: str, base: str):
    """첨부 링크: javascript:Jnit_boardDownload('/board/file/<게시판>/<글>/<파일>/<키>', …) → 누리집 주소 + 경로"""
    out, seen = [], set()
    for m in re.finditer(r"Jnit_boardDownload\('([^']+)'.*?\)[^>]*>(.*?)</a>", post_html, flags=re.S):
        path, label = m.group(1), re.sub(r"<[^>]+>|\s+", " ", m.group(2)).strip()
        nm = re.search(r"(.+?\.(?:hwpx?|pdf))", label, re.I)
        name = nm.group(1).strip() if nm else label
        url = urllib.parse.urljoin("https://www.mpm.go.kr/", path)
        if url not in seen and re.search(r"\.(hwpx?|pdf)", label, re.I):
            seen.add(url)
            out.append((url, name))
    return out


YEAR = r"(?:19|20)\d{2}년\s?\d{1,2}월"
RES = r"(취업가능|취업제한|취업승인|취업불승인)"
RANKS = r"(검찰수사\d급|검찰\d급|전문경력관\s?\S군|일반직고위\S*?공무원|일반직고위감사공무원|고위공무원|지방\d급|특정\d급|임기제\S*?\d급|정무직|별정직|\d급|소방\S{1,3}|치안\S{1,2}|경무관|총경|경정|경감|경위|경사|검사장|검사|판사|해군\S{1,3}|육군\S{1,3}|공군\S{1,3}|해병\S{1,3}|수석연구원|책임연구원|선임연구원|연구원|임원|상임이사|교수|군무\S{1,4}|별정\S{1,3})$"


class _M:
    def __init__(self, a, b):
        self.g = (None, a, b)

    def group(self, i):
        return self.g[i]


def split_last_paren(emp: str):
    """'쿠팡(주)(Specialist)' → ('쿠팡(주)', 'Specialist') · '공사(기획본부장(상임이사))' → ('공사', '기획본부장(상임이사)') — 마지막 괄호 짝을 뒤에서부터 찾는다"""
    e = emp.rstrip()
    if not e.endswith(")"):
        return None
    depth = 0
    for i in range(len(e) - 1, -1, -1):
        depth += {")": 1, "(": -1}.get(e[i], 0)
        if depth == 0:
            return _M(e[:i], e[i + 1:-1]) if i > 0 else None
    return None


def parse_rows(text: str, post_title: str):
    """PDF·HWP 글자에서 표 줄 읽기: 연번·소속·직위·퇴직일·취업(예정)기관(직위)·일자·심사결과·결정사유 — 연번을 1부터 차례로 찾는다"""
    t = re.sub(r"\s*\n\s*", "", text)
    t = re.sub(r"연번퇴직\s*당시.*?일자", "", t)  # 쪽마다 반복되는 표 머리
    rows, pos, k = [], 0, 1

    def row_at(k, start):
        return re.compile(rf"(?<!\d){k}(?P<orgpos>(?![항호조급의 ])[가-힣A-Za-z0-9][가-힣A-Za-z0-9·ㆍ() ]{{1,44}}?)(?P<rdate>{YEAR})(?P<emp>.+?)\s?(?P<edate>{YEAR}(?:\s?\(심사\s?후\))?)\s?(?P<result>{RES})").search(t, start)
    m = row_at(1, 0)
    while m and k < 2000:
        nxt, step = None, 1
        for step in range(1, 5):  # 한 줄을 못 읽어도 다음 연번으로 이어 간다
            nxt = row_at(k + step, m.end())
            if nxt:
                break
        reason = t[m.end():nxt.start() if nxt else min(len(t), m.end() + 80)].strip()
        reason = re.split(r"참고\s*\d|※|□", reason)[0][:120]
        orgpos = re.sub(r"\s+", " ", m.group("orgpos")).strip()
        rk = re.search(RANKS, orgpos)
        emp = m.group("emp").strip()
        em = split_last_paren(emp)
        rows.append({"no": k, "agency": orgpos[:rk.start()].strip() if rk else orgpos, "rank": rk.group(1) if rk else None,
                     "retired": m.group("rdate").replace(" ", ""), "employer": (em.group(1) if em else emp).strip(), "employer_role": em.group(2).strip() if em else None,
                     "start": m.group("edate"), "result": m.group("result"), "reason": reason, "post": post_title,
                     "law_firm": bool(re.search(r"법무법인|법률사무소|김앤장|김\s*[ㆍ·]\s*장|법무조합", emp))})
        k += step
        m = nxt
    return rows


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "text").mkdir(exist_ok=True)
    started = datetime.now(timezone.utc)
    state = json.loads((OUT / "posts.json").read_text(encoding="utf-8")) if (OUT / "posts.json").exists() else {"posts": {}}
    posts = state["posts"]
    found_any = False
    try:  # 인사혁신처 누리집은 해외(GitHub 서버)에서 막히는 경우가 있다 → 15초 안에 첫 화면이 안 오면 바로 멈춤
        urllib.request.urlopen(urllib.request.Request(f"{BOARD}?pageIdx=1", headers=UA), timeout=15).read(100)
    except Exception as e:  # noqa: BLE001
        errors.append(f"첫 화면 응답 없음(해외 IP 차단 가능) {e}"[:200])
        stats["blocked"] = True
        (ROOT / "data" / "observability").mkdir(parents=True, exist_ok=True)
        (ROOT / "data" / "observability" / "ethics_review.json").write_text(json.dumps({"schema": "lets_observability_v1", "service_id": "asset", "source": "mpm_ethics_board",
            "observed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "counts": stats, "errors": errors, "note": "한국 IP 에서 돌려야 함 (아이맥 등)"}, ensure_ascii=False, indent=1), encoding="utf-8")
        print("[ethics] 첫 화면 응답 없음 — 해외 IP 차단으로 보고 멈춥니다.", errors[-1])
        return
    for pg in range(1, MAX_PAGES + 1):
        url = f"{BOARD}?pageIdx={pg}"
        h = get(url)
        if not h:
            continue
        items = list_posts(h, url)
        if pg == 1 and not items:
            debug("list_page1.html", h)
        if "mode=view" not in h and pg > 1:
            break
        found_any = found_any or bool(items)
        for purl, title in items:
            pid = hashlib.sha1(purl.encode()).hexdigest()[:12]
            stats["posts_seen"] += 1
            if pid in posts:
                continue
            ph = get(purl)
            time.sleep(1)
            if not ph:
                continue
            files = attachments(ph, purl)
            if not files:
                debug(f"post_{pid}.html", ph)
            date = (re.search(r"(20\d\d)[.\-](\d\d)[.\-](\d\d)", re.sub(r"<[^>]+>", " ", ph)) or [None])[0]
            rec = {"url": purl, "title": title, "date": date, "files": []}
            for n, (furl, fname) in enumerate(files):
                got = get(furl, binary=True)
                time.sleep(1)
                if not got:
                    continue
                data, disp, ctype = got
                stats["files"] += 1
                try:
                    txt = to_text(data, fname or disp)
                except Exception as e:  # noqa: BLE001
                    errors.append(f"변환 실패 {fname} {e}"[:200])
                    continue
                tp = OUT / "text" / f"{pid}_{n}.txt"
                tp.write_text(txt, encoding="utf-8")
                stats["files_text"] += 1
                rec["files"].append({"name": fname, "text": str(tp.relative_to(ROOT)), "chars": len(txt)})
            posts[pid] = rec
            stats["posts_new"] += 1
        time.sleep(1)
    # 모든 글자 파일에서 결과 줄 다시 읽기 (파서를 고치면 지난 자료도 다시 읽힌다)
    rows = []
    for pid, rec in posts.items():
        for f in rec["files"]:
            p = ROOT / f["text"]
            if p.exists():
                for r in parse_rows(p.read_text(encoding="utf-8"), rec["title"]):
                    rows.append({**r, "post_date": rec.get("date"), "post_url": rec["url"]})
    stats["rows"] = len(rows)
    (OUT / "posts.json").write_text(json.dumps({"updated_at": datetime.now(KST).isoformat(timespec="seconds"), "posts": posts}, ensure_ascii=False, indent=1), encoding="utf-8")
    (OUT / "rows.json").write_text(json.dumps({"updated_at": datetime.now(KST).isoformat(timespec="seconds"), "source": "인사혁신처 공직윤리 게시판 첨부(HWP·PDF → 글자)",
                                               "note": "표를 글자로 바꿔 '결과' 칸 앞의 칸들을 묶은 것 — context 원문으로 확인", "law_firm_rows": sum(r["law_firm"] for r in rows),
                                               "rows": rows}, ensure_ascii=False, indent=1), encoding="utf-8")
    (ROOT / "data" / "observability").mkdir(parents=True, exist_ok=True)
    (ROOT / "data" / "observability" / "ethics_review.json").write_text(json.dumps({
        "schema": "lets_observability_v1", "service_id": "asset", "source": "mpm_ethics_board", "observed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "duration_s": round((datetime.now(timezone.utc) - started).total_seconds(), 1), "counts": {**stats, "posts_total": len(posts)}, "found_list": found_any,
        "errors": errors[:30]}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[ethics] 호출 {stats['calls']} · 실패 {stats['failed']} · 글 {stats['posts_seen']}(새 {stats['posts_new']}) · 첨부 {stats['files']}(글자 {stats['files_text']}) · 결과 줄 {len(rows)} · {errors[:2]}")


if __name__ == "__main__":
    main()
