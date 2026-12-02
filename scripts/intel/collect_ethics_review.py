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
MAX_PAGES = 25
stats = {"calls": 0, "ok": 0, "failed": 0, "posts_seen": 0, "posts_new": 0, "files": 0, "files_text": 0, "rows": 0}
errors: list[str] = []
WANT = re.compile(r"취업\s*심사|취업제한|취업승인|업무취급")
RESULT = re.compile(r"^(취업\s*가능|취업\s*제한|취업\s*승인|취업\s*불승인|승인|불승인|제한|가능|업무취급\s*승인|업무취급\s*불승인)$")


def get(url: str, binary=False):
    stats["calls"] += 1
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
    """게시판 목록에서 글 링크 찾기 — 링크 글자에 '취업심사' 등이 있는 것만"""
    out = []
    for m in re.finditer(r'<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', page_html, flags=re.S | re.I):
        href, label = html.unescape(m.group(1)), re.sub(r"<[^>]+>|\s+", " ", m.group(2)).strip()
        if not WANT.search(label) or href.startswith("javascript:void"):
            continue
        js = re.search(r"\(\s*['\"]?(\d+)['\"]?", href) if href.startswith("javascript") else None
        url = urllib.parse.urljoin(base, href) if not js else f"{BOARD}?mode=view&cntId={js.group(1)}"
        out.append((url, label))
    return out


def attachments(post_html: str, base: str):
    out = []
    for m in re.finditer(r'<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>', post_html, flags=re.S | re.I):
        href, label = html.unescape(m.group(1)), re.sub(r"<[^>]+>|\s+", " ", m.group(2)).strip()
        if re.search(r"\.(hwpx?|pdf)\b", label + href, re.I) or re.search(r"down|file", href, re.I) and re.search(r"\.(hwpx?|pdf|xlsx?)", label, re.I):
            if re.search(r"\.(hwpx?|pdf)", label + href, re.I) and not href.startswith("javascript"):
                out.append((urllib.parse.urljoin(base, href), label))
    seen, res = set(), []
    for u, l in out:
        if u not in seen:
            seen.add(u)
            res.append((u, l))
    return res


def parse_rows(text: str, post_title: str):
    """표 칸이 한 줄씩 나온 글자에서 '결과' 칸을 기준으로 앞 칸들을 한 줄로 묶는다"""
    lines = [x.strip() for x in text.split("\n") if x.strip()]
    rows, prev = [], -1
    for i, ln in enumerate(lines):
        if not RESULT.match(ln.replace(" ", "") if len(ln) < 12 else ln):
            continue
        ctx = lines[max(prev + 1, i - 8):i]  # 앞 줄의 결과 칸 뒤부터
        prev = i
        firm = next((c for c in reversed(ctx) if re.search(r"법무법인|법률사무소|김앤장|회계법인|주식회사|㈜|\(주\)|협회|재단|공사|은행|증권|보험", c)), None)
        rows.append({"post": post_title, "result": ln.replace(" ", ""), "context": ctx, "employer": firm,
                     "law_firm": bool(firm and re.search(r"법무법인|법률사무소|김앤장", firm))})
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
        if not items and pg > 1:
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
