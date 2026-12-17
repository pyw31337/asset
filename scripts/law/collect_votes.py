#!/usr/bin/env python3
"""본회의 표결(의원별) → 의안별 찬반 집계 수집기. 국내 기기(맥미니)에서 실행.

입력  data/law/re_laws.json            (부동산 법안 원장 — 표결 대상 의안번호)
      열린국회정보 TVBPMBILL11           (의안번호 → BILL_ID 연결)
      열린국회정보 nojepdqqaweusdfbi     (의안별 의원 표결, 의원 1명 = 1행)
출력  data/law/re_votes.json            의안번호별 찬성·반대·기권·불참·표결일·정당별 집계
로컬  data/law/votes_cache/bill_ids_<대수>.json   (의안번호→BILL_ID 캐시, 커밋하지 않음)

규칙: 실제 API 응답만 집계한다(가짜 수치 금지). 키는 환경변수 ASSEMBLY_API_KEY 로만 받는다.
RULE #79: 한 번에 --limit 건만, 실패·한도 초과는 조용히 멈추고 다음 실행에서 이어간다(멱등).
표결이 없는 의안은 'none' 으로 기록해 30일간 다시 부르지 않는다.

사용:
  ASSEMBLY_API_KEY=키 python3 scripts/law/collect_votes.py --limit 200
  python3 scripts/law/collect_votes.py --selftest
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LEDGER = ROOT / "data" / "law" / "re_laws.json"
OUT = ROOT / "data" / "law" / "re_votes.json"
CACHE = ROOT / "data" / "law" / "votes_cache"
BASE = "https://open.assembly.go.kr/portal/openapi/"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")
VOTE_CODE = "nojepdqqaweusdfbi"
TARGET_RESULTS = {"원안가결", "수정가결", "부결"}   # 본회의에서 표결한 의안
RETRY_NONE_DAYS = 30
SLEEP = 0.25
KINDS = ("찬성", "반대", "기권", "불참")


class Stop(Exception):
    """한도 초과·반복 실패 — 조용히 멈추고 다음 실행에서 이어간다."""


def call(code: str, key: str, **p):
    q = {"KEY": key, "Type": "json", **p}
    url = BASE + code + "?" + urllib.parse.urlencode(q)
    last = None
    for i in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 * (i + 1))
    raise Stop(f"{code} 호출 실패: {type(last).__name__}")


def parse(js: dict, code: str):
    """→ (rows, result_code). INFO-000 정상, INFO-200 데이터 없음."""
    if "RESULT" in js:
        return [], js["RESULT"].get("CODE", "")
    rows, rc = [], ""
    for blk in js.get(code, []):
        for h in blk.get("head", []):
            if "RESULT" in h:
                rc = h["RESULT"].get("CODE", "")
        if "row" in blk:
            rows = blk["row"]
    return rows, rc


def aggregate(rows: list[dict]):
    """의원별 행 → [찬성, 반대, 기권, 불참, 표결일, {정당: [찬,반,기,불]}]. 행이 없으면 None."""
    if not rows:
        return None
    tot = [0, 0, 0, 0]
    party: dict[str, list[int]] = {}
    vdate = ""
    for r in rows:
        k = r.get("RESULT_VOTE_MOD")
        if k not in KINDS:
            continue
        i = KINDS.index(k)
        tot[i] += 1
        party.setdefault(r.get("POLY_NM") or "무소속", [0, 0, 0, 0])[i] += 1
        d = (r.get("VOTE_DATE") or "")[:8]
        if d and (not vdate or d > vdate):
            vdate = d
    if sum(tot) == 0:
        return None
    vd = f"{vdate[:4]}-{vdate[4:6]}-{vdate[6:8]}" if len(vdate) == 8 else ""
    return tot + [vd, party]


def load_json(p: Path, default):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return default


def bill_ids(age: str, need: set[str], key: str) -> dict[str, str]:
    """의안번호 → BILL_ID. 대수별로 한 번 받아 캐시한다."""
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"bill_ids_{age}.json"
    cur = load_json(path, {})
    if need <= set(cur):
        return cur
    cur = {}
    page, total = 1, None
    while True:
        js = call("TVBPMBILL11", key, AGE=age, pIndex=page, pSize=1000)
        rows, rc = parse(js, "TVBPMBILL11")
        if rc not in ("INFO-000",) and not rows:
            break
        for r in rows:
            if r.get("BILL_NO") and r.get("BILL_ID"):
                cur[str(r["BILL_NO"])] = r["BILL_ID"]
        if total is None:
            for blk in js.get("TVBPMBILL11", []):
                for h in blk.get("head", []):
                    if "list_total_count" in h:
                        total = h["list_total_count"]
        if len(rows) < 1000 or (total and page * 1000 >= total):
            break
        page += 1
        time.sleep(SLEEP)
    path.write_text(json.dumps(cur, ensure_ascii=False), encoding="utf-8")
    return cur


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=200, help="이번 실행에서 표결을 새로 받을 의안 수")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        return selftest()

    key = os.environ.get("ASSEMBLY_API_KEY", "").strip()
    if not key:
        print("ASSEMBLY_API_KEY 가 비어 있음", file=sys.stderr)
        return 1

    led = json.loads(LEDGER.read_text(encoding="utf-8"))
    ci = {c: i for i, c in enumerate(led["cols"])}
    targets = [b[ci["no"]] for b in led["bills"] if b[ci["result"]] in TARGET_RESULTS]
    out = load_json(OUT, {"schema": "letsasset.re_votes.v1", "votes": {}})
    votes: dict = out.setdefault("votes", {})
    today = date.today()

    def fresh_none(v):
        try:
            return (today - date.fromisoformat(v["checked"])).days < RETRY_NONE_DAYS
        except Exception:  # noqa: BLE001
            return False

    todo = [n for n in targets if n not in votes or (votes[n].get("none") and not fresh_none(votes[n]))]
    print(f"표결 대상 {len(targets)}건 · 이미 수집 {len(targets) - len(todo)}건 · 이번 대기 {len(todo)}건 (최대 {a.limit}건)")
    done = got = 0
    try:
        by_age: dict[str, list[str]] = {}
        for n in todo[: a.limit]:
            by_age.setdefault(str(n)[:2], []).append(str(n))
        for age, nos in by_age.items():
            ids = bill_ids(age, set(nos), key)
            for n in nos:
                bid = ids.get(n)
                if not bid:
                    votes[n] = {"none": 1, "checked": today.isoformat(), "why": "BILL_ID 없음"}
                    continue
                js = call(VOTE_CODE, key, AGE=age, BILL_ID=bid, pIndex=1, pSize=1000)
                rows, rc = parse(js, VOTE_CODE)
                if rc == "ERROR-337":      # 일일 호출 한도
                    raise Stop("일일 호출 한도 초과")
                agg = aggregate(rows)
                if agg:
                    votes[n] = {"y": agg[0], "n": agg[1], "a": agg[2], "x": agg[3], "d": agg[4], "p": agg[5], "id": bid}
                    got += 1
                else:
                    votes[n] = {"none": 1, "checked": today.isoformat()}
                done += 1
                if done % 20 == 0:
                    save(out)
                time.sleep(SLEEP)
    except Stop as e:
        print(f"중단(다음 실행에서 이어감): {e}")
    finally:
        save(out)
    print(f"이번 실행: 조회 {done}건 · 표결 있음 {got}건 · 누적 표결 {sum(1 for v in votes.values() if not v.get('none'))}건")
    return 0


def save(out: dict) -> None:
    out["generated_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    out["cols"] = "y=찬성 n=반대 a=기권 x=불참 d=표결일 p={정당:[찬,반,기,불]}"
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def selftest() -> int:
    rows = [{"RESULT_VOTE_MOD": k, "POLY_NM": p, "VOTE_DATE": "20261210 172123"}
            for k, p in [("찬성", "가"), ("찬성", "가"), ("반대", "나"), ("기권", "나"), ("불참", "가")]]
    g = aggregate(rows)
    assert g[:4] == [2, 1, 1, 1] and g[4] == "2026-12-10" and g[5]["가"] == [2, 0, 0, 1], g
    assert aggregate([]) is None
    assert parse({"RESULT": {"CODE": "INFO-200"}}, "x") == ([], "INFO-200")
    print("selftest ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
