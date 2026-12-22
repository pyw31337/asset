#!/usr/bin/env python3
"""
차트용 일봉 넓히기 — 시장 요약(snapshot)에 없는 종목의 최근 5년 일봉.

  python3 scripts/market/collect_hist_ext.py [--limit 260]

- 대상: data/market/universe.json 에서 국내 주식 시가총액 상위 · 국내 ETF 거래대금 상위 · 미국 주식 시가총액 상위 · 미국 ETF 전체.
  내 보유·관심 종목 목록은 비공개라 공개 저장소의 수집 대상에 넣지 않는다 → 누구에게나 같은 기준으로 넓힌다.
- 한 종목은 하루 한 번이면 충분하다. 매시간 실행마다 오래된 것부터 --limit 개씩 받아 하루 안에 한 바퀴 돈다.
- 5년 치를 통째로 다시 받아 저장하므로 배당·분할로 값이 바뀌어도 이어 붙이기 오류가 없다. 장중 값은 넣지 않는다.
결과
  data/market/hist/<심볼>.json   {"s", "d": [[날짜, 종가, 거래량]], "splits", "currency", "fetched_at", "ext": 1}
  data/market/hist_index.json    {"items": {심볼: [마지막 날짜, 분할 기록]}} — 화면이 없는 파일을 부르지 않게 한다
  data/observability/market_ext.json
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import collect_market as cm  # noqa: E402

TOP = {"kr_stock": 400, "kr_etf": 150, "us_stock": 350}
FRESH = timedelta(hours=20)


def yahoo_symbol(row: list) -> str:
    """유니버스 행 → 야후 심볼. 국내는 코드+거래소, 미국은 네이버 심볼의 빈칸을 '-' 로(BRK B → BRK-B)."""
    if row[2] in ("KOSPI", "KOSDAQ"):
        return f"{row[0]}.{'KS' if row[2] == 'KOSPI' else 'KQ'}"
    return (str(row[8] or "").split("|")[0] or str(row[0]).split(".")[0]).strip().replace(" ", "-").replace(".", "-")


def select(items: list[list]) -> list[str]:
    kr = [r for r in items if r[2] in ("KOSPI", "KOSDAQ")]
    us = [r for r in items if r[2] not in ("KOSPI", "KOSDAQ")]

    def top(rows, kind, col, n=None):
        return sorted((r for r in rows if r[3] == kind), key=lambda r: -(r[col] or 0))[:n]
    rows = top(kr, "stock", 6, TOP["kr_stock"]) + top(us, "stock", 6, TOP["us_stock"]) + top(kr, "etf", 7, TOP["kr_etf"]) + top(us, "etf", 6)
    return list(dict.fromkeys(yahoo_symbol(r) for r in rows))


def load_ext() -> dict[str, dict]:
    out = {}
    for p in cm.HIST.glob("*.json"):
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if d.get("ext") and d.get("d"):
            out[d["s"]] = d
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=260)
    a = ap.parse_args()
    now = datetime.now(timezone.utc)
    uni = json.loads((cm.OUT / "universe.json").read_text(encoding="utf-8"))["items"]
    core = {x["y"] for x in json.loads((cm.OUT / "snapshot.json").read_text(encoding="utf-8"))["items"]}
    have = load_ext()
    # 한 번 받은 종목은 순위에서 밀려나도 계속 새로 받는다(보던 차트가 멈추지 않게)
    want = [s for s in dict.fromkeys(select(uni) + sorted(have)) if s not in core]
    at = {s: datetime.fromisoformat(have[s]["fetched_at"]) if s in have else datetime.min.replace(tzinfo=timezone.utc) for s in want}
    due = sorted((s for s in want if now - at[s] >= FRESH), key=lambda s: at[s])[: a.limit]
    ok, fail, streak = 0, [], 0
    for sym in due:
        try:
            rows, meta = cm.fetch_daily(sym, "5y")
            rows = [r[:3] for r in rows if r[4] in ("previous", "closed")]
            if len(rows) < 2:
                raise ValueError("일봉 부족")
            meta["ext"] = 1
            cm.save_hist(sym, rows, meta)
            have[sym] = {"d": rows, **meta}
            ok, streak = ok + 1, 0
        except Exception as e:  # noqa: BLE001
            fail.append({"y": sym, "error": str(e)[-160:]})
            streak += 1
            if streak >= 8:   # 야후가 막은 상태 — 두드리지 않고 다음 시간에 이어 받는다
                break
        time.sleep(0.3)
    items = {s: [d["d"][-1][0], d.get("splits") or []] for s, d in sorted(have.items()) if s not in core}
    (cm.OUT / "hist_index.json").write_text(json.dumps({"updated_at": datetime.now(cm.KST).isoformat(timespec="seconds"), "items": items},
                                                       ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    obs = cm.ROOT / "data/observability/market_ext.json"
    obs.parent.mkdir(parents=True, exist_ok=True)
    obs.write_text(json.dumps({"schema": "lets_observability_v1", "service_id": "asset", "source": "yahoo_finance_chart_ext",
                               "observed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                               "duration_s": round((datetime.now(timezone.utc) - now).total_seconds(), 1),
                               "counts": {"targets": len(want), "due": len(due), "ok": ok, "failed": len(fail), "available": len(items)},
                               "failed": fail[:30]}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[market_ext] 대상 {len(want)} · 이번 {len(due)} · 성공 {ok} · 실패 {len(fail)} · 차트 있는 종목 {len(items)} {fail[:4]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
