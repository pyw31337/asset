#!/usr/bin/env python3
"""인구·세대 수집기 — 행정안전부 주민등록 인구통계(월별)에서 구·동 단위 인구를 받아
`data/geo/population.json`으로 정리한다.

- 소스: https://jumin.mois.go.kr/statMonth.do (행정안전부 주민등록 인구 및 세대현황)
  · 화면이 쓰는 것과 같은 POST 조회를 그대로 쓴다(공개 통계, 로그인 없음).
- 받는 값: 월별 `총 거주자수`(주민등록 인구)와 `세대수`.
- 대상: 전국 시군구(시도별 조회) + 실거래 자료가 있는 구의 행정동(시도 → 구 조회).
- 순이동(전입−전출): 행안부 '지역별 인구이동 현황'은 공공데이터포털 오픈API 키(별도 등록)가
  필요해 받지 않는다. 화면에는 `인구 증감`으로 표기하고 `status`에 미수집 사유를 남긴다.

사용: python3 scripts/realestate/collect_population.py [--months 12] [--dry] [--workers 4] [--force]

- 월별 통계라 이미 받은 최신 달이 같으면(그리고 대상 구가 모두 들어 있으면) 네트워크를 쓰지 않고 끝낸다(--force 로 무시).
- 시도·구 조회는 서로 독립이라 --workers 개를 동시에 보낸다(기본 4 — 행안부 서버에 무리가 없는 수준).
  예전에는 120여 개 구를 한 줄로 조회하다 Actions 단계 제한(15분)에 걸려 매번 결과를 쓰지 못하고 끝났다.
- last-good 가드: 조회 실패가 있거나 기존 파일 대비 시군구·행정동 수/최신 인구 합이 급감하면
  기존 파일을 덮어쓰지 않고 1로 끝낸다(--dry 에서도 같은 검사를 한다).
"""

from __future__ import annotations

import argparse
import functools
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
URL = "https://jumin.mois.go.kr/statMonth.do"
ORG_URL = "https://jumin.mois.go.kr/selectHangkikcdListAjax.do"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")
HEAD = {"User-Agent": UA, "Referer": URL,
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"}


def post(url: str, data: dict, timeout: int = 90) -> str:
    req = urllib.request.Request(url, data=urllib.parse.urlencode(data).encode(), headers=HEAD)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def table_rows(html: str) -> list[list[str]]:
    """페이지의 데이터 표(가장 큰 표)에서 셀 텍스트 행을 꺼낸다."""
    tables = [t for t in re.findall(r"<table.*?</table>", html, re.S) if len(t) > 4000]
    if not tables:
        return []
    rows = []
    for tr in re.findall(r"<tr[^>]*>.*?</tr>", tables[0], re.S):
        cells = [re.sub(r"<[^>]+>", "", c).strip()
                 for c in re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)]
        if len(cells) > 2:
            rows.append(cells)
    return rows


def num(s: str):
    s = (s or "").replace(",", "").strip()
    if not s or s == "-":
        return None
    try:
        return int(float(s))
    except ValueError:
        return None


def query(org_type: str, lvl1: str, lvl2: str, y0: int, m0: int, y1: int, m1: int) -> list[list[str]]:
    data = {
        "sltOrgType": org_type,
        "sltOrgLvl1": lvl1,
        "sltOrgLvl2": lvl2,
        "searchYearMonth": "month",
        "searchYearStart": str(y0), "searchMonthStart": f"{m0:02d}",
        "searchYearEnd": str(y1), "searchMonthEnd": f"{m1:02d}",
        "sltUndefType": "Y",
        "sltOrderType": "1", "sltOrderValue": "1",
        "nowYear": str(y1),
    }
    return table_rows(post(URL, data))


def parse(rows: list[list[str]], months: int) -> list[dict]:
    """[코드, 이름, 인구1, 세대1, 인구2, 세대2, …] → [{code,name,pop,hh}]"""
    out = []
    for cells in rows:
        if len(cells) < 4:
            continue
        vals = cells[2:]
        pop, hh = [], []
        for i in range(0, min(len(vals), months * 2), 2):
            pop.append(num(vals[i]))
            hh.append(num(vals[i + 1]) if i + 1 < len(vals) else None)
        if not any(p for p in pop if p):
            continue
        out.append({"code": cells[0], "name": cells[1], "pop": pop, "hh": hh})
    return out


def month_list(back: int) -> list[str]:
    today = date.today()
    y, m = today.year, today.month - 1 or 12
    if today.month == 1:
        y -= 1
    out = []
    for _ in range(back):
        out.append(f"{y:04d}-{m:02d}")
        m -= 1
        if m == 0:
            y, m = y - 1, 12
    return list(reversed(out))


def norm(name: str) -> str:
    return (name or "").replace(" ", "").replace("제", "")


def last_good_reasons(old: dict | None, out: dict, status: dict) -> list[str]:
    """새 수집 결과가 기존(last-good) 파일을 덮어써도 되는지 검사한다.

    조회 실패가 하나라도 있거나, 기존 대비 시군구·행정동 수나 최신 달 인구 합이
    급감(5% 초과 감소)하면 사유를 돌려준다. 호출자는 사유가 있으면 파일을 쓰지
    않고 return 1 해야 한다 — 부분 수집 결과가 좋은 자료를 지우지 않게.
    구조적으로 매핑이 없는 dong_missing은 실패로 보지 않는다.
    """
    reasons = []
    if status.get("sido_fail"):
        reasons.append(f"시도 조회 실패 {len(status['sido_fail'])}곳")
    if status.get("dong_fail"):
        reasons.append(f"행정동 조회 실패 {len(status['dong_fail'])}곳")
    if not out.get("regions"):
        reasons.append("시군구 결과 없음")
    if not out.get("dongs"):
        reasons.append("행정동 결과 없음")
    if old:
        def dong_count(data: dict) -> int:
            return sum(len(v.get("dongs", {})) for v in data.get("dongs", {}).values())

        def latest_pop(data: dict) -> int:
            return sum((v.get("pop") or [0])[-1] or 0 for v in data.get("regions", {}).values())

        for label, before, after in (
            ("시군구 수", len(old.get("regions", {})), len(out.get("regions", {}))),
            ("행정동 구 수", len(old.get("dongs", {})), len(out.get("dongs", {}))),
            ("행정동 수", dong_count(old), dong_count(out)),
            ("최신 달 인구 합", latest_pop(old), latest_pop(out)),
        ):
            if before and after < before * 0.95:
                reasons.append(f"{label} 급감 {before} → {after}")
    return reasons


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--months", type=int, default=12)
    ap.add_argument("--dry", action="store_true")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    global print
    print = functools.partial(print, flush=True)  # Actions 로그에 진행 상황이 바로 보이게
    t_start = time.time()
    back = max(2, min(24, args.months))
    months = month_list(back)
    path = ROOT / "data/geo/population.json"
    old = None
    if path.exists():
        try:
            old = json.loads(path.read_text())
        except ValueError:
            old = None
    if old and not args.force and not args.dry:
        try:
            have_apt0 = {f.stem for f in (ROOT / "data/realestate/apt").glob("*.json")} if (ROOT / "data/realestate/apt").exists() else set()
            missing = [c for c in have_apt0 if c not in old.get("dongs", {})]
            if old.get("months", [])[-1:] == months[-1:] and old.get("regions") and len(missing) <= len(old.get("status", {}).get("dong_missing", [])):
                print(f"population: 최신 달({months[-1]}) 자료가 이미 있어 건너뜀 · 시군구 {len(old['regions'])} · 구 {len(old.get('dongs', {}))}")
                return 0
        except (KeyError, IndexError):
            pass
    y0, m0 = map(int, months[0].split("-"))
    y1, m1 = map(int, months[-1].split("-"))

    status = {"sido_ok": 0, "sido_fail": [], "regions": 0, "dongs": 0}

    # 행정기관코드 목록 (시도·시군구)
    sido, gu = {}, {}
    try:
        locs = json.loads(post(ORG_URL, {"sltOrgLvl": "1"}, 60))["locations"]
        for it in locs:
            if it.get("levels") == "1":
                sido[it["sidonm"]] = it["hangkikcd"]
            elif it.get("levels") == "2":
                gu[(it["sidonm"], it.get("sikunkunm", ""))] = it["hangkikcd"]
    except Exception as e:
        print("행정기관코드 조회 실패:", e)
        return 1

    regions: dict[str, dict] = {}
    pool = ThreadPoolExecutor(max_workers=max(1, args.workers))

    def sido_rows(item):
        name, code = item
        try:
            return name, parse(query("2", code, "A", y0, m0, y1, m1), back), None
        except Exception as e:  # noqa: BLE001
            return name, None, e

    for name, rows, err in pool.map(sido_rows, sido.items()):
        if err is not None:
            status["sido_fail"].append(f"{name}: {err}")
            continue
        if not rows:
            status["sido_fail"].append(f"{name}: 빈 결과")
            continue
        status["sido_ok"] += 1
        for r in rows:
            if norm(r["name"]) == norm(name):
                continue  # 시도 자체 행
            regions[norm(r["name"])] = {"name": r["name"], "sido": name, "pop": r["pop"], "hh": r["hh"]}

    summary_path = ROOT / "data/realestate/summary.json"
    meta = json.loads(summary_path.read_text())["regions"] if summary_path.exists() else []
    legal = {}
    for r in meta:
        legal.setdefault(norm(r["name"]), r["code"])

    out_regions = {}
    for key, v in regions.items():
        code = legal.get(key)
        if code:
            out_regions[code] = {"name": v["name"], "pop": v["pop"], "hh": v["hh"]}
    status["regions"] = len(out_regions)

    # 행정동 — 실거래 자료가 있는 구부터 (서울 먼저)
    # 실거래(단지) 자료가 있는 구 — 지도에서 단지·동을 함께 보는 곳
    have_apt = {f.stem for f in (ROOT / "data/realestate/apt").glob("*.json")} if (ROOT / "data/realestate/apt").exists() else set()
    targets = ["11530"] + sorted(c for c in have_apt if c != "11530")
    out_dongs = {}
    jobs = []
    for code in targets:
        m = next((r for r in meta if r["code"] == code), None)
        if not m:
            continue
        gname = m["name"]
        sido_name = next((s for (s, g) in gu if norm(g) == norm(gname)), None)
        if not sido_name:
            status.setdefault("dong_missing", []).append(gname)
            continue
        hk = gu.get((sido_name, next(g for (s, g) in gu if norm(g) == norm(gname))))
        jobs.append((code, gname, sido[sido_name], hk))

    def dong_rows(job):
        code, gname, lvl1, hk = job
        try:
            return code, gname, parse(query("2", lvl1, hk, y0, m0, y1, m1), back), None
        except Exception as e:  # noqa: BLE001
            return code, gname, None, e

    print(f"population: 시도 {status['sido_ok']}곳 완료 · 구 {len(jobs)}곳 조회 시작 (동시 {args.workers}) · {time.time() - t_start:.0f}초")
    for code, gname, rows, err in pool.map(dong_rows, jobs):
        if err is not None:
            status.setdefault("dong_fail", []).append(f"{gname}: {err}")
            continue
        if not rows:
            status.setdefault("dong_fail", []).append(f"{gname}: 빈 결과")
            continue
        dongs, gu_row = {}, None
        for r in rows:
            if norm(r["name"]) == norm(gname):
                gu_row = r
                continue
            if r["name"].endswith("동") or r["name"].endswith("가"):
                dongs[norm(r["name"])] = {"name": r["name"], "pop": r["pop"], "hh": r["hh"]}
        if dongs:
            out_dongs[code] = {"dongs": dongs}
            if gu_row:
                out_dongs[code]["gu"] = {"pop": gu_row["pop"], "hh": gu_row["hh"]}
            status["dongs"] += len(dongs)

    out = {
        "updated_at": date.today().isoformat(),
        "source": {
            "name": "행정안전부 주민등록 인구통계 · 월별 주민등록 인구 및 세대현황",
            "url": "https://jumin.mois.go.kr/statMonth.do",
            "note": ("월별 총 거주자수·세대수. 순이동(전입−전출)은 행안부 '지역별 인구이동 현황' "
                     "오픈API 키 등록이 필요해 미수집 — 인구 증감(자연증감+순이동)으로 표기한다."),
        },
        "months": months,
        "regions": out_regions,
        "dongs": out_dongs,
        "status": status,
    }
    reasons = last_good_reasons(old, out, status)
    if reasons:
        pool.shutdown()
        print("population: last-good 가드 — " + " · ".join(reasons) + " · 기존 파일을 덮어쓰지 않음")
        return 1
    if args.dry:
        print(json.dumps({"months": [months[0], months[-1]], "regions": len(out_regions),
                          "dongs": {k: len(v["dongs"]) for k, v in out_dongs.items()},
                          "status": status}, ensure_ascii=False))
        return 0
    pool.shutdown()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(f"population: {len(out_regions)} 시군구 · {sum(len(v['dongs']) for v in out_dongs.values())} 동 · "
          f"{len(months)}개월 ({months[0]}~{months[-1]}) → {path.stat().st_size / 1024:.0f}KB · {time.time() - t_start:.0f}초")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
