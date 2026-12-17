#!/usr/bin/env python3
"""렛츠로 법안 원장 → 렛츠에셋 요약본(부동산 법안 탐색·상단 알림).

렛츠로(https://pyw31337.github.io/law/data)가 만드는 두 원장을 읽어, 렛츠에셋 화면이
한 번에 내려받기 좋은 크기로 나눈 요약본을 만든다. 원장 자체는 고치지 않는다.

  입력  data/cross_real_estate_laws.json  (letslaw.cross_real_estate_laws.v2, 5,500여 건)
        data/new_laws_alerts.json         (letslaw.new_laws_alerts.v2, 최근 발의·가결·공포)
  출력  data/law/re_laws.json              목록·필터·검색용 색인(요약문 없음)
        data/law/re_laws/d0..d9.json       법안별 상세(요약문·처벌·계도·사건) 10조각
        data/law/re_laws_alerts.json       상단 알림 배너용(부동산·자산 관련 신규 입법·시행)

사용:
  python3 scripts/law/build_law_digest.py                     # 라이브 원장에서 받아 생성
  python3 scripts/law/build_law_digest.py --source ../law/data # 이미 받아 둔 원장으로 생성
  python3 scripts/law/build_law_digest.py --check             # 생성 결과 검증만
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "data" / "law"

LAW_BASE = os.environ.get("LAW_BASE", "https://pyw31337.github.io/law/data").rstrip("/")
LEDGER = "cross_real_estate_laws.json"
ALERTS = "new_laws_alerts.json"
LEDGER_SCHEMA = "letslaw.cross_real_estate_laws.v2"
ALERTS_SCHEMA = "letslaw.new_laws_alerts.v2"

KST = timezone(timedelta(hours=9))
TODAY = datetime.now(KST).date()

SHARDS = 20
# 배너에 올릴 기간 — 이 밖의 법안은 '법안' 화면에서 본다.
PUBLISH_WINDOW = 60      # 공포 후 60일까지 '공포' 단계
PROPOSE_WINDOW = 21      # 발의 후 21일까지 '발의' 단계
IN_FORCE_WINDOW = 45     # 시행 후 45일까지 '시행' 단계
PASSED_WINDOW = 180      # 원장에 처리일이 오래된 '가결' 상태가 남아 있어, 최근 것만 배너에 올린다
ALERT_LIMIT = 60         # 배너 자료 상한(화면은 이 중 앞쪽만 펼친다)
# 배너에 '개정이유'를 같이 보여 줄 단계 — 공포·시행된 법은 개정이유가 그 법의 것이 맞다.
WHY_STAGES = {"시행", "시행 예정", "공포"}

# 부동산 원장에 들어오지 않는 '자산·세제' 법률 — 배너에서만 함께 본다.
ASSET_LAW = (
    "종합부동산세법", "소득세법", "조세특례제한법", "상속세 및 증여세법", "지방세법",
    "법인세법", "부가가치세법", "양도소득세", "취득세", "재산세",
)
RE_KEYWORD = (
    "부동산", "주택", "주거", "전세", "임대", "재건축", "재개발", "청약", "분양",
    "토지", "국토", "건축", "정비사업", "오피스텔", "상가", "농지", "택지", "중개", "등기",
)
# 원장의 넓은 분류(토지·허가 / 건축·시설 / 기타 부동산)는 이름에 부동산 말이 있는 법안만 배너에 올린다.
PRIMARY_RE = {"임대차·전세사기", "재건축·정비", "세제", "대출·금융", "청약·분양", "주택·주거"}

STAGE_ORDER = {"시행 예정": 0, "시행": 1, "가결": 2, "공포": 3, "발의": 4}
STATUS_LABEL = {
    "공포·시행": "공포·시행", "가결·공포 대기": "가결", "계류": "계류", "종료(폐기·철회)": "종료",
}

# 분야별 '내 생활에 어떻게 닿나' 한 줄 — 법 내용을 새로 지어내지 않고, 분야가 닿는 범위만 말한다.
CAT_HINT = {
    "임대차·전세사기": "전월세 계약·보증금·갱신과 닿는 분야입니다",
    "재건축·정비": "재건축·재개발 추진과 정비구역, 이주·보상과 닿는 분야입니다",
    "세제": "보유·거래·상속 단계의 세금과 닿는 분야입니다",
    "대출·금융": "주택담보대출·전세대출의 한도와 조건과 닿는 분야입니다",
    "청약·분양": "청약 자격·당첨·분양 조건과 닿는 분야입니다",
    "토지·허가": "토지 이용·개발행위 허가와 닿는 분야입니다",
    "주택·주거": "주거 지원·주택 공급과 닿는 분야입니다",
    "건축·시설": "건축 허가·안전·시설 기준과 닿는 분야입니다",
    "기타 부동산": "부동산 거래·등기·관리 전반과 닿는 분야입니다",
}

_LAW_TAIL = re.compile(
    r"\s*(일부개정법률안|전부개정법률안|제정법률안|개정법률안|법률안|일부개정법률|전부개정법률)\s*(\(대안\))?\s*$"
)


def log(msg: str) -> None:
    print(msg, flush=True)


def fetch_json(base: str | Path, name: str) -> dict[str, Any]:
    """원장 읽기 — http(s)면 받아서, 경로면 파일에서."""
    src = str(base)
    if src.startswith("http"):
        url = f"{src}/{name}"
        last: Exception | None = None
        for attempt in range(4):
            try:
                req = urllib.request.Request(url, headers={
                    "User-Agent": "letsasset-lawdigest/1.0 (+https://pyw31337.github.io/asset/)",
                    "Accept": "application/json",
                    "Accept-Encoding": "gzip",
                })
                with urllib.request.urlopen(req, timeout=120) as r:
                    raw = r.read()
                    if r.headers.get("Content-Encoding") == "gzip":
                        raw = gzip.decompress(raw)
                return json.loads(raw)
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:  # noqa: PERF203
                last = e
                wait = 3 * (attempt + 1)
                log(f"  ! {url} 실패({e}) — {wait}초 뒤 다시")
                time.sleep(wait)
        raise SystemExit(f"원장을 받지 못했습니다: {url} ({last})")
    path = Path(base) / name
    if not path.exists():
        raise SystemExit(f"원장 파일이 없습니다: {path}")
    return json.loads(path.read_text(encoding="utf-8"))


def d(value: Any) -> str:
    """날짜 문자열 앞 10자(YYYY-MM-DD)만. 빈 값은 빈 문자열."""
    if not value:
        return ""
    s = str(value)[:10]
    return s if re.fullmatch(r"\d{4}-\d{2}-\d{2}", s) else ""


def date_of(value: Any) -> date | None:
    s = d(value)
    if not s:
        return None
    try:
        return date.fromisoformat(s)
    except ValueError:
        return None


def law_short(name: str) -> str:
    """'주택법 일부개정법률안(대안)' → '주택법'."""
    s = _LAW_TAIL.sub("", name or "").strip()
    return s or (name or "").strip()


def first_sentence(text: str, limit: int = 110) -> str:
    """개정이유 첫 문장 — '◇ 주요내용' 앞까지만, 길면 자른다."""
    s = (text or "").strip()
    s = re.sub(r"^\[(일부|전부)개정\]\s*", "", s)
    if not s:
        return ""
    cut = s.split("◇")[0].strip()
    m = re.search(r"(?:다\.|음\.|함\.)\s", cut)
    if m:
        cut = cut[: m.end()].strip()
    if len(cut) > limit:
        cut = cut[: limit - 1].rstrip(" ,·") + "…"
    return cut


def is_asset_law(name: str) -> bool:
    return any(k in (name or "") for k in ASSET_LAW)


def is_re_name(name: str) -> bool:
    return any(k in (name or "") for k in RE_KEYWORD)


def stage_of(bill: dict[str, Any]) -> tuple[str, str] | None:
    """배너 단계 — (단계, 그 단계의 날짜). 배너에 올릴 이유가 없으면 None."""
    status = bill.get("status") or ""
    if status.startswith("종료"):
        return None
    eff = date_of(bill.get("effective_dt"))
    if eff:
        if eff > TODAY:
            return ("시행 예정", d(bill.get("effective_dt")))
        if (TODAY - eff).days <= IN_FORCE_WINDOW:
            return ("시행", d(bill.get("effective_dt")))
    if status == "가결·공포 대기":
        when = date_of(bill.get("proc_dt")) or date_of(bill.get("propose_dt"))
        # 원장에는 1990년대 가결 상태가 그대로 남은 법안이 있다 — 최근 것만 배너에 올린다.
        if when and when <= TODAY and (TODAY - when).days <= PASSED_WINDOW:
            return ("가결", when.isoformat())
    prom = date_of(bill.get("prom_dt"))
    if prom and prom <= TODAY and (TODAY - prom).days <= PUBLISH_WINDOW:
        return ("공포", d(bill.get("prom_dt")))
    prop = date_of(bill.get("propose_dt"))
    if status == "계류" and prop and (TODAY - prop).days <= PROPOSE_WINDOW:
        return ("발의", d(bill.get("propose_dt")))
    return None


def compact_index(bills: list[dict[str, Any]]) -> dict[str, Any]:
    """목록·필터·검색용 — 요약문·처벌·사건은 빼고 '무엇을 고를지'에 필요한 값만."""
    rows = []
    for b in bills:
        rows.append([
            b.get("no") or "",
            law_short(b.get("name") or ""),
            b.get("name") or "",
            b.get("re_category") or "",
            b.get("government") or "",
            b.get("ministry") or "",
            b.get("minister") or "",
            b.get("status") or "",
            d(b.get("propose_dt")),
            d(b.get("proc_dt")),
            d(b.get("prom_dt")),
            d(b.get("effective_dt")),
            1 if b.get("is_special_law") else 0,
            b.get("law_class") or "",
            int(b.get("case_count") or 0),
            d(b.get("statute_effective_dt")),
            b.get("proc_result") or "",
        ])
    cats = sorted({r[3] for r in rows if r[3]}, key=lambda c: -sum(1 for r in rows if r[3] == c))
    govs = sorted({r[4] for r in rows if r[4]}, key=lambda g: -sum(1 for r in rows if r[4] == g))
    ministries = sorted({r[5] for r in rows if r[5]}, key=lambda m: -sum(1 for r in rows if r[5] == m))
    return {
        "schema": "letsasset.re_laws.v1",
        "shards": SHARDS,
        "cols": ["no", "short", "name", "cat", "gov", "ministry", "minister", "status",
                 "propose", "proc", "prom", "eff", "special", "lawClass", "cases", "statuteEff", "result"],
        "cats": cats,
        "govs": govs,
        "ministries": ministries,
        "count": len(rows),
        "bills": rows,
    }


def shard_of(no: str) -> int:
    digits = re.sub(r"\D", "", no or "")
    return (int(digits) if digits else 0) % SHARDS


def compact_detail(bills: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """법안별 상세 — 요약문·처벌·계도·사건·원문 링크. 조각 파일 10개로 나눠 담는다."""
    shards: list[dict[str, Any]] = [{"cols": DETAIL_COLS, "bills": {}} for _ in range(SHARDS)]
    for b in bills:
        cases = []
        for c in (b.get("cases") or [])[:3]:
            cases.append([c.get("case_no") or "", (c.get("title") or "")[:140],
                          c.get("court") or "", c.get("decided") or "", c.get("url") or ""])
        shards[shard_of(b.get("no") or "")]["bills"][b.get("no") or ""] = [
            b.get("summary") or "",
            b.get("penalty") or [],
            b.get("grace") or [],
            cases,
            b.get("minister_note") or "",
            b.get("proposer") or "",
            b.get("committee") or "",
            b.get("prom_law") or "",
            b.get("link") or "",
            b.get("statute_status") or "",
        ]
    return shards


DETAIL_COLS = ["summary", "penalty", "grace", "cases", "ministerNote", "proposer",
               "committee", "promLaw", "link", "statuteStatus"]


def alert_items(ledger: dict[str, Any], alerts: dict[str, Any]) -> list[dict[str, Any]]:
    """배너에 올릴 항목 — 원장 전체에서 단계별로 뽑고, 알림 피드의 자산·세제 법안을 더한다."""
    by_no: dict[str, dict[str, Any]] = {}
    for b in ledger.get("bills") or []:
        no = b.get("no") or ""
        if no:
            by_no[no] = b
    # 알림 피드에만 있는 법안(부동산 원장 밖)도 후보로 — 원장에 있으면 원장 쪽을 쓴다.
    for a in alerts.get("items") or []:
        no = a.get("no") or ""
        if no and no not in by_no:
            name = a.get("name") or ""
            if a.get("is_real_estate") or is_asset_law(name) or is_re_name(name):
                by_no[no] = a

    items: list[dict[str, Any]] = []
    seen: set[str] = set()
    for b in by_no.values():
        name = b.get("name") or ""
        if b.get("status", "").startswith("종료"):
            continue
        re_flag = bool(b.get("is_real_estate")) or is_re_name(name) or bool(b.get("re_category"))
        asset_flag = is_asset_law(name)
        # 넓은 분류만으로 걸린 법안(예: 원산지 표시법이 '토지·허가'로 분류)은 배너에서 뺀다.
        if not (is_re_name(name) or asset_flag or (b.get("re_category") in PRIMARY_RE)):
            continue
        st = stage_of(b)
        if not st:
            continue
        stage, when = st
        no = b.get("no") or ""
        if no in seen:
            continue
        seen.add(no)
        items.append({
            "no": no,
            "name": law_short(name),
            "full": name,
            "cat": b.get("re_category") or "",
            "relevance": "부동산" if re_flag else "자산·세제",
            "stage": stage,
            "when": when,
            "status": b.get("status") or "",
            "special": bool(b.get("is_special_law")),
            "gov": b.get("government") or "",
            "ministry": b.get("ministry") or "",
            "apply": d(b.get("effective_dt")),
            "why": first_sentence(b.get("summary") or "", 100) if stage in WHY_STAGES else "",
            "link": f"https://pyw31337.github.io/law/bills.html?no={no}",
            "news": news_query(name),
            "n": 1,
        })

    def key(it: dict[str, Any]) -> tuple[int, float, str]:
        w = date_of(it["when"]) or date(1900, 1, 1)
        # 시행 예정은 날짜가 가까운 순, 나머지는 최근 순 — 두 축을 한 키로 묶는다.
        if it["stage"] == "시행 예정":
            delta = (w - TODAY).days
        else:
            delta = -(TODAY - w).days if w.year > 1900 else 9999
        return (STAGE_ORDER.get(it["stage"], 9), delta, it["name"])

    items.sort(key=key)
    # 같은 법의 같은 단계 법안이 여러 건이면 하나로 묶고 건수를 센다(대표는 가장 최근 것).
    merged: list[dict[str, Any]] = []
    where: dict[tuple[str, str], dict[str, Any]] = {}
    for it in items:
        k = (it["name"], it["stage"])
        hit = where.get(k)
        if hit:
            hit["n"] += 1
            continue
        where[k] = it
        merged.append(it)
    return merged[:ALERT_LIMIT]


def news_query(name: str) -> str:
    """렛츠뉴스 검색어 — 법 이름에서 수식어만 덜어 낸다."""
    s = law_short(name)
    s = re.sub(r"\((대안|정부|위원장|의원)\)", "", s).strip()
    s = re.sub(r"\s*등에 관한\s*법(률)?$", "", s).strip()
    return s or law_short(name)


def build(source: str | Path, out_dir: Path) -> dict[str, Any]:
    log(f"원장 읽기 — {source}")
    ledger = fetch_json(source, LEDGER)
    if ledger.get("schema") != LEDGER_SCHEMA:
        raise SystemExit(f"부동산 원장 스키마가 다릅니다: {ledger.get('schema')} (기대 {LEDGER_SCHEMA})")
    bills = ledger.get("bills") or []
    if len(bills) < 1000:
        raise SystemExit(f"부동산 원장이 비었습니다: {len(bills)}건")
    try:
        alerts = fetch_json(source, ALERTS)
    except SystemExit:
        log("  ! 알림 피드를 받지 못해 원장만으로 배너를 만듭니다")
        alerts = {"items": []}

    # 모든 조각을 메모리에서 다 만든 뒤에 쓴다 — 중간에 실패해도 반쪽짜리 원장이 배포되지 않게.
    index = compact_index(bills)
    index["generated_at"] = ledger.get("generated_at") or datetime.now(KST).isoformat(timespec="seconds")
    index["source"] = ledger.get("source") or "open.assembly.go.kr ALLBILL"
    index["upstream"] = LEDGER_SCHEMA
    shards = compact_detail(bills)
    items = alert_items(ledger, alerts)
    feed = {
        "schema": "letsasset.re_laws_alerts.v1",
        "generated_at": index["generated_at"],
        "upstream": [LEDGER_SCHEMA, ALERTS_SCHEMA],
        "note": "부동산·자산 관련 법안 중 시행 예정·시행·가결·공포·최근 발의만. 시행일과 계도기간은 국가법령정보센터 부칙에서 확인된 값만 씁니다.",
        "counts": {s: sum(1 for it in items if it["stage"] == s) for s in STAGE_ORDER},
        "items": items,
    }
    write_json(out_dir / "re_laws_alerts.json", feed)
    # 파일 쓰기는 여기서 한 번에 — 만들다 만 상태로 남지 않게 위에서 다 계산해 두었다.
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "re_laws").mkdir(parents=True, exist_ok=True)
    write_json(out_dir / "re_laws.json", index)
    for i, shard in enumerate(shards):
        write_json(out_dir / "re_laws" / f"d{i}.json", shard)
    write_json(out_dir / "re_laws_alerts.json", feed)

    size = (out_dir / "re_laws.json").stat().st_size / 1e6
    dsize = sum(p.stat().st_size for p in (out_dir / "re_laws").glob("d*.json")) / 1e6
    log(f"  색인 {len(bills):,}건 · {size:.2f}MB · 상세 {SHARDS}조각 {dsize:.2f}MB · 배너 {len(items)}건")
    for s in STAGE_ORDER:
        log(f"    {s}: {feed['counts'][s]}")
    return feed


def write_json(path: Path, data: Any) -> None:
    """값이 그대로면 파일을 건드리지 않는다 — 4시간마다 도는 수집이 같은 내용으로 커밋을 만들지 않게.

    generated_at 만 바뀌었을 때도 그대로 둔다(자료 내용이 같으면 새로 쓸 이유가 없다).
    """
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if path.exists():
        try:
            old = json.loads(path.read_text(encoding="utf-8"))
            a = dict(data); b = dict(old)
            a.pop("generated_at", None); b.pop("generated_at", None)
            if a == b:
                return
        except (json.JSONDecodeError, AttributeError):
            pass
    path.write_text(text, encoding="utf-8")


def check(out_dir: Path) -> int:
    """생성 결과 검증 — 화면이 읽을 최소 조건만 본다."""
    problems: list[str] = []
    index = json.loads((out_dir / "re_laws.json").read_text(encoding="utf-8"))
    if index.get("schema") != "letsasset.re_laws.v1":
        problems.append("색인 스키마 불일치")
    cols = index.get("cols") or []
    if not cols:
        problems.append("색인 열 정의 없음")
    rows = index.get("bills") or []
    if len(rows) < 1000:
        problems.append(f"색인 법안이 적습니다: {len(rows)}")
    if rows and len(rows[0]) != len(cols):
        problems.append(f"색인 열 수 불일치: {len(rows[0])} != {len(cols)}")
    if not index.get("cats"):
        problems.append("분야 목록 없음")
    for i in range(int(index.get("shards") or SHARDS)):
        p = out_dir / "re_laws" / f"d{i}.json"
        if not p.exists():
            problems.append(f"상세 조각 없음: {p.name}")
            continue
        shard = json.loads(p.read_text(encoding="utf-8"))
        if not shard.get("bills"):
            problems.append(f"상세 조각이 비었습니다: {p.name}")
        for no, rec in list(shard["bills"].items())[:3]:
            if len(rec) != len(shard.get("cols") or []):
                problems.append(f"상세 열 수 불일치: {no}")
                break
    feed = json.loads((out_dir / "re_laws_alerts.json").read_text(encoding="utf-8"))
    if feed.get("schema") != "letsasset.re_laws_alerts.v1":
        problems.append("배너 스키마 불일치")
    for it in feed.get("items") or []:
        if not it.get("no") or not it.get("name") or not it.get("stage"):
            problems.append(f"배너 항목 필수값 없음: {it.get('no')}")
            break
    # 색인과 상세가 같은 법안을 가리키는지 한 건 표본 확인
    if rows:
        sample = rows[0][0]
        shard = json.loads((out_dir / "re_laws" / f"d{shard_of(sample)}.json").read_text(encoding="utf-8"))
        if sample not in shard["bills"]:
            problems.append(f"상세 조각에 표본 법안이 없습니다: {sample}")
    if problems:
        for p in problems:
            log(f"  ✗ {p}")
        return 1
    log(f"  ✓ 색인 {len(rows):,}건 · 조각 {index.get('shards')}개 · 배너 {len(feed.get('items') or [])}건")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="렛츠로 부동산 법안 원장 → 렛츠에셋 요약본")
    ap.add_argument("--source", default=LAW_BASE, help="원장 위치(http(s) URL 또는 로컬 data 디렉터리)")
    ap.add_argument("--out", default=str(OUT_DIR), help="출력 디렉터리(기본 data/law)")
    ap.add_argument("--check", action="store_true", help="이미 만든 요약본만 검증")
    args = ap.parse_args(argv)
    out_dir = Path(args.out)
    if args.check:
        return check(out_dir)
    build(args.source, out_dir)
    return check(out_dir)


if __name__ == "__main__":
    sys.exit(main())
