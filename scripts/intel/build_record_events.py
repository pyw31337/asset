#!/usr/bin/env python3
"""
기록 탭의 사건 원장 — 수집된 자료에서 시장·부동산·자본 사건을 자동으로 뽑아 계속 쌓는다.

  python3 scripts/intel/build_record_events.py

입력
  data/market/hist/*.json          코스피·코스닥 일봉 (52주 고점·저점)
  data/intel/disclosures.json      DART 주요 공시
  data/intel/insider_trades.json   임원·주요주주 매매 · 5% 대량보유
  data/intel/prime_land.json       아파트 신고가·최고가 거래
결과
  data/intel/events/index.json     누적 사건 원장 (같은 사건은 한 번만, 오래된 것은 400일 뒤 정리)

원칙
  · 수집 자료에 있는 날짜·수치·원문 링크만 쓴다. 사건을 지어내지 않는다(RULE #75).
  · 하루에 너무 많이 쌓이지 않게 눈에 띄는 것만 고른다(기준은 아래 임계값).
  · 사건 id 는 원문 식별자(접수번호·단지·종목)로 만들어, 자료가 다시 들어와도 중복되지 않는다.
"""
from __future__ import annotations

import json
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
D = ROOT / "data"
OUT = D / "intel" / "events" / "index.json"
KST = timezone(timedelta(hours=9))
NOW = datetime.now(KST)
TODAY = NOW.date()

# 임원 매매는 5억 이상, 5% 보고는 0.5%p 이상 변동만 (하루 수십 건이 쌓이는 것을 막는다)
INSIDER_MIN_KRW = 500_000_000
MAJOR_MIN_PCT = 0.5
NOTABLE_TAGS = ("최대주주 변경", "공개매수", "합병", "분할", "자사주 취득", "자사주 처분", "유상증자",
                "감자", "상장폐지", "횡령·배임", "대규모 공급계약", "소송")
PER_DAY_CAP = {"시장": 3, "자본": 9, "부동산": 4}


def load(p: Path, default=None):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def save(p: Path, obj) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")


def won(v) -> str:
    v = float(v or 0)
    if v >= 1e12:
        return f"{v / 1e12:.1f}조"
    if v >= 1e8:
        return f"{v / 1e8:,.0f}억"
    if v >= 1e4:
        return f"{v / 1e4:,.0f}만"
    return f"{v:,.0f}"


def eok(man) -> str:
    man = int(round(man or 0))
    e, r = divmod(man, 10000)
    return f"{e}억{f' {r:,}만' if r else ''}" if e else f"{r:,}만"


def market_events() -> list[dict]:
    out = []
    for sym, name, url in (("^KS11", "코스피", "https://m.stock.naver.com/domestic/index/KOSPI"),
                           ("^KQ11", "코스닥", "https://m.stock.naver.com/domestic/index/KOSDAQ")):
        d = load(D / "market" / "hist" / f"{sym.replace('^', '_')}.json") or load(D / "market" / "hist" / f"{sym}.json")
        if not d:
            continue
        rows = [(r[0], float(r[1])) for r in d.get("d", []) if r and r[1] is not None]
        if len(rows) < 30:
            continue
        last_d = rows[-1][0]
        year_ago = (date.fromisoformat(last_d) - timedelta(days=365)).isoformat()
        win = [r for r in rows if r[0] >= year_ago]
        hi = max(win, key=lambda r: r[1])
        lo = min(win, key=lambda r: r[1])
        out.append({"id": f"mkt:{name}:high:{hi[0]}", "date": hi[0], "category": "시장", "kind": "고점",
                    "title": f"{name} {hi[1]:,.2f}", "sub": "52주 최고 종가", "value": hi[1], "url": url,
                    "src": "네이버 증권 · 일봉"})
        out.append({"id": f"mkt:{name}:low:{lo[0]}", "date": lo[0], "category": "시장", "kind": "저점",
                    "title": f"{name} {lo[1]:,.2f}", "sub": "52주 최저 종가", "value": lo[1], "url": url,
                    "src": "네이버 증권 · 일봉"})
    return out


def capital_events() -> list[dict]:
    out = []
    ins = load(D / "intel" / "insider_trades.json", {}) or {}
    for t in ins.get("insider", []):
        v = t.get("value_krw")
        if not v or abs(v) < INSIDER_MIN_KRW:
            continue
        out.append({"id": "ins:" + ":".join(str(t.get(k)) for k in ("date", "code", "reporter", "change")),
                    "date": t.get("date"), "category": "자본",
                    "kind": "매수" if (t.get("change") or 0) > 0 else "매도",
                    "title": f"{t.get('corp')} · {t.get('reporter')}",
                    "sub": f"{t.get('position') or '임원·주요주주'} · {abs(t.get('change') or 0):,}주 · {won(abs(v))}",
                    "value": abs(v), "url": t.get("url"), "src": "DART 임원·주요주주 소유 보고"})

    for t in ins.get("major_5pct", []):
        ch = t.get("pct_change")
        if ch is None or abs(ch) < MAJOR_MIN_PCT:
            continue
        out.append({"id": "maj:" + ":".join(str(t.get(k)) for k in ("date", "code", "reporter")),
                    "date": t.get("date"), "category": "자본", "kind": "5% 대량보유",
                    "title": f"{t.get('corp')} · {t.get('reporter')}",
                    "sub": f"{t.get('pct')}% ({ch:+.2f}p) · {t.get('reason') or ''}",
                    "value": None, "url": t.get("url"), "src": "DART 주식등의 대량보유 상황 보고"})

    disc = load(D / "intel" / "disclosures.json", {}) or {}
    for it in disc.get("items", []):
        if it.get("tag") not in NOTABLE_TAGS:
            continue
        d = it.get("date") or ""
        d = f"{d[:4]}-{d[4:6]}-{d[6:8]}" if len(d) == 8 and "-" not in d else d
        out.append({"id": "dis:" + str(it.get("rcept_no")), "date": d, "category": "자본", "kind": it.get("tag"),
                    "title": f"{it.get('corp')}", "sub": f"{it.get('report')}{(' · ' + it['filer']) if it.get('filer') else ''}",
                    "value": it.get("cap_krw"), "url": it.get("url"), "src": "DART 공시"})
    return out


def land_events() -> list[dict]:
    out = []
    pl = load(D / "intel" / "prime_land.json", {}) or {}
    for r in pl.get("record_highs_30d", []):
        out.append({"id": "land:rec:" + ":".join(str(r.get(k)) for k in ("date", "code", "apt", "area")),
                    "date": r.get("date"), "category": "부동산", "kind": "신고가",
                    "title": f"{r.get('apt')} {eok(r.get('price_man'))}",
                    "sub": f"{r.get('region')} {r.get('umd')} · {r.get('area')}㎡ · 직전 최고 {eok(r.get('prev_max_man'))}"
                           + (f" ({r.get('jump_pct'):+.1f}%)" if r.get("jump_pct") is not None else ""),
                    "value": (r.get("price_man") or 0) * 10000, "url": r.get("naver_land"), "src": "국토교통부 실거래가"})
    for r in pl.get("top_trades_90d", []):
        out.append({"id": "land:top:" + ":".join(str(r.get(k)) for k in ("date", "code", "apt", "area", "price_man")),
                    "date": r.get("date"), "category": "부동산", "kind": "최고가 거래",
                    "title": f"{r.get('apt')} {eok(r.get('price_man'))}",
                    "sub": f"{r.get('region')} {r.get('umd')} · {r.get('area')}㎡ · {r.get('floor')}층",
                    "value": (r.get("price_man") or 0) * 10000, "url": r.get("naver_land"), "src": "국토교통부 실거래가"})
    return out


def main() -> None:
    old = load(OUT, {}) or {}
    prev = {e["id"]: e for e in old.get("events", []) if e.get("id")}
    fresh = market_events() + capital_events() + land_events()

    # 하루 상한 — 같은 날 같은 분류가 너무 많으면 눈에 띄는 것만 남긴다
    by_day: dict[tuple, list] = {}
    for e in fresh:
        if not e.get("date"):
            continue
        by_day.setdefault((e["date"], e["category"]), []).append(e)
    keep = []
    for (d, cat), items in by_day.items():
        cap = PER_DAY_CAP.get(cat, 5)
        items.sort(key=lambda x: -(x.get("value") or 0))
        keep.extend(items[:cap])
    for e in keep:
        e["added_at"] = NOW.isoformat(timespec="seconds")
        prev[e["id"]] = e

    cutoff = (TODAY - timedelta(days=400)).isoformat()
    events = [e for e in prev.values() if e.get("date") and e["date"] >= cutoff]
    events.sort(key=lambda e: (e["date"], -(e.get("value") or 0)), reverse=True)
    counts = {}
    for e in events:
        counts[e["category"]] = counts.get(e["category"], 0) + 1
    save(OUT, {
        "updated_at": NOW.isoformat(timespec="seconds"),
        "source": "DART · 국토교통부 실거래가 · 네이버 증권 (scripts/intel/build_record_events.py)",
        "note": "수집 자료에서 자동으로 뽑은 사건만 쌓습니다. 같은 사건은 한 번만, 400일이 지난 것은 정리합니다. "
                "임원 매매 5억 이상 · 5% 보고 0.5%p 이상 · 주요 공시 태그만, 하루 상한을 둡니다.",
        "count": len(events), "categories": counts,
        "range": {"from": events[-1]["date"] if events else None, "to": events[0]["date"] if events else None},
        "events": events,
    })
    print(f"[events] {len(events)}건 (신규 {len(keep)}) · {counts}")


if __name__ == "__main__":
    main()
