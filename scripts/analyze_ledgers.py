#!/usr/bin/env python3
"""렛츠에셋 분석 단계(analyze) — 모은 원장을 실제로 열어 지표·품질 경고를 계산한다.

수집(collect)이 "몇 건 모았나"만 말한다면, 이 단계는 "무엇을 알 수 있나"를 계산한다.
원칙(RULE #75): 모든 수치는 저장소 안의 실제 파일을 열어 센다. 읽지 못한 파일은 error 로 남기고 0으로 채우지 않는다.

  python3 scripts/analyze_ledgers.py           # 사람이 읽는 요약
  python3 scripts/analyze_ledgers.py --json    # 기계용(관측 원장에 그대로 넣는 형태)
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
KST = timezone(timedelta(hours=9))


def load(rel, default=None):
    try:
        return json.loads((ROOT / rel).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def ratio(part, whole):
    return round(part / whole, 4) if whole else None


def top_counter(values, n=5):
    counts = {}
    for v in values:
        key = str(v or "미상").strip() or "미상"
        counts[key] = counts.get(key, 0) + 1
    return [{"key": k, "count": c} for k, c in sorted(counts.items(), key=lambda kv: -kv[1])[:n]]


def analyze_disclosures():
    d = load("data/intel/disclosures.json") or {}
    items = d.get("items") or []
    today = datetime.now(KST).strftime("%Y%m%d")
    priced = [i.get("cap_krw") for i in items if isinstance(i.get("cap_krw"), (int, float)) and i["cap_krw"]]
    return {
        "source": d.get("source"),
        "updated_at": d.get("updated_at"),
        "records": len(items),
        "today": sum(1 for i in items if str(i.get("date")) == today),
        "unique_corps": len({i.get("code") for i in items if i.get("code")}),
        "by_tag": top_counter([i.get("tag") for i in items], 6),
        "by_market": top_counter([i.get("market") for i in items], 4),
        "with_source_url_ratio": ratio(sum(1 for i in items if i.get("url")), len(items)),
        "cap_coverage_ratio": ratio(len(priced), len(items)),
    }


def analyze_fundamentals():
    d = load("data/intel/fundamentals.json") or {}
    items = d.get("items") or []
    priced = [i for i in items if isinstance(i.get("cap_krw"), (int, float))]
    per = [i for i in items if isinstance(i.get("per"), (int, float))]
    pbr = [i for i in items if isinstance(i.get("pbr"), (int, float))]
    roe = [i for i in items if isinstance(i.get("roe"), (int, float))]
    top = sorted(priced, key=lambda i: -i["cap_krw"])[:5]
    return {
        "source": d.get("source"),
        "updated_at": d.get("updated_at"),
        "annual": d.get("annual"),
        "quarter": d.get("quarter"),
        "records": len(items),
        "by_market": top_counter([i.get("market") for i in items], 4),
        "cap_total_krw": sum(i["cap_krw"] for i in priced),
        "per_coverage_ratio": ratio(len(per), len(items)),
        "pbr_coverage_ratio": ratio(len(pbr), len(items)),
        "roe_coverage_ratio": ratio(len(roe), len(items)),
        "median_per": round(statistics.median(i["per"] for i in per), 2) if per else None,
        "median_pbr": round(statistics.median(i["pbr"] for i in pbr), 2) if pbr else None,
        "top_by_cap": [{"name": i.get("name"), "code": i.get("code"), "cap_krw": i.get("cap_krw"), "per": i.get("per")} for i in top],
    }


def analyze_insider():
    d = load("data/intel/insider_trades.json") or {}
    rows = (d.get("insider") or []) + (d.get("major_5pct") or [])
    buys = [r for r in rows if isinstance(r.get("value_krw"), (int, float)) and r["value_krw"] > 0]
    sells = [r for r in rows if isinstance(r.get("value_krw"), (int, float)) and r["value_krw"] < 0]
    ranked = sorted((r for r in rows if isinstance(r.get("value_krw"), (int, float))), key=lambda r: -abs(r["value_krw"]))[:5]
    return {
        "source": d.get("source"),
        "updated_at": d.get("updated_at"),
        "records": len(rows),
        "insider": len(d.get("insider") or []),
        "major_5pct": len(d.get("major_5pct") or []),
        "buy_count": len(buys),
        "sell_count": len(sells),
        "buy_value_krw": sum(r["value_krw"] for r in buys),
        "sell_value_krw": sum(r["value_krw"] for r in sells),
        "net_value_krw": sum(r["value_krw"] for r in rows if isinstance(r.get("value_krw"), (int, float))),
        "unique_corps": len({r.get("code") for r in rows if r.get("code")}),
        "top_by_value": [{"corp": r.get("corp"), "reporter": r.get("reporter"), "value_krw": r.get("value_krw"), "date": r.get("date")} for r in ranked],
    }


def analyze_rich():
    d = load("data/intel/rich_list.json") or {}
    people = d.get("people") or []
    homonym = [p for p in people if p.get("homonym_risk")]
    return {
        "updated_at": d.get("updated_at"),
        "records": len(people),
        "companies_covered": d.get("companies_covered"),
        "homonym_risk": len(homonym),
        "with_photo": sum(1 for p in people if p.get("photo")),
        "with_wikidata": sum(1 for p in people if p.get("wikidata")),
        "verified_insider": sum(1 for p in people if isinstance(p.get("verified"), dict) and (p["verified"].get("insider_matches") or 0) > 0),
        "total_value_krw": sum(p.get("value_krw") or 0 for p in people),
    }


def analyze_prime_land():
    d = load("data/intel/prime_land.json") or {}
    trades = d.get("top_trades_90d") or []
    totals = []
    for group in (d.get("top_ppy_by_sido") or {}).values() if isinstance(d.get("top_ppy_by_sido"), dict) else []:
        if isinstance(group, dict):
            totals.append(group)
    ppy = [t.get("price_man") for t in trades if isinstance(t.get("price_man"), (int, float))]
    return {
        "source": d.get("source"),
        "updated_at": d.get("updated_at"),
        "top_trades_90d": len(trades),
        "record_highs_30d": len(d.get("record_highs_30d") or []),
        "regions_with_data": d.get("regions_with_data"),
        "sido_groups": len(d.get("top_ppy_by_sido") or {}) if isinstance(d.get("top_ppy_by_sido"), dict) else len(totals),
        "median_price_man": round(statistics.median(ppy), 1) if ppy else None,
        "max_price_man": max(ppy) if ppy else None,
        "latest_trade_date": max((t.get("date") for t in trades if t.get("date")), default=None),
    }


def analyze_rent():
    d = load("data/intel/rent_summary.json") or {}
    regions = d.get("regions") or []
    ratios = [r.get("ratio84") for r in regions if isinstance(r.get("ratio84"), (int, float)) and r.get("ratio84") <= 100]  # 전세가율 가드: 100% 초과는 평균·통계에서 제외 (원본은 그대로 둔다)
    over = d.get("over_100") or []
    return {
        "source": d.get("source"),
        "updated_at": d.get("updated_at"),
        "regions": len(regions),
        "trades_sum": sum(r.get("n") or 0 for r in regions),
        "median_ratio84": round(statistics.median(ratios), 1) if ratios else None,
        "regions_above_80_ratio84": sum(1 for r in ratios if r > 80),
        "over_100_count": len(over),
        "over_100_top": [{"region": o.get("region"), "apt": o.get("apt"), "ratio": None, "guard": "확인 필요"} for o in over[:5]],
        "high_ratio_complexes": len(d.get("high_ratio_complexes") or []),
    }


def analyze_apt_info():
    d = load("data/realestate/apt_info.json") or {}
    items = d.get("items") or {}
    rows = list(items.values()) if isinstance(items, dict) else items
    def has_coord(r):
        return isinstance(r, dict) and (r.get("lat") or r.get("lng") or r.get("coords") or r.get("x"))
    return {
        "source": d.get("source"),
        "updated_at": d.get("updated_at"),
        "records": len(rows),
        "with_coords": sum(1 for r in rows if has_coord(r)),
        "with_build_year": sum(1 for r in rows if isinstance(r, dict) and r.get("build")),
        "regions": len(d.get("regions") or {}) if isinstance(d.get("regions"), dict) else len(d.get("regions") or []),
    }


def analyze_people_ledgers():
    ethics = load("data/intel/ethics_review/rows.json") or {}
    lawyers = load("data/intel/lawyers.json") or {}
    stories = load("data/intel/stories/index.json") or {}
    eth_rows = ethics.get("rows") if isinstance(ethics, dict) else ethics
    law_people = lawyers.get("people") if isinstance(lawyers, dict) else lawyers
    return {
        "ethics_review": len(eth_rows or []),
        "ethics_updated_at": ethics.get("updated_at") if isinstance(ethics, dict) else None,
        "lawyers": len(law_people or []),
        "lawyers_updated_at": lawyers.get("updated_at") if isinstance(lawyers, dict) else None,
        "stories": len(stories.get("stories") or []) if isinstance(stories, dict) else len(stories or []),
        "stories_updated_at": stories.get("updated_at") if isinstance(stories, dict) else None,
    }


REQUIRED = {
    "disclosures": "data/intel/disclosures.json",
    "fundamentals": "data/intel/fundamentals.json",
    "insider": "data/intel/insider_trades.json",
    "rich": "data/intel/rich_list.json",
    "prime_land": "data/intel/prime_land.json",
    "rent": "data/intel/rent_summary.json",
    "apt_info": "data/realestate/apt_info.json",
}


def build():
    now = datetime.now(timezone.utc)
    sections = {}
    errors = []
    for name, fn in (("disclosures", analyze_disclosures), ("fundamentals", analyze_fundamentals), ("insider", analyze_insider),
                     ("rich", analyze_rich), ("prime_land", analyze_prime_land), ("rent", analyze_rent),
                     ("apt_info", analyze_apt_info), ("people_ledgers", analyze_people_ledgers)):
        missing = REQUIRED.get(name)
        if missing and not (ROOT / missing).exists():
            errors.append({"section": name, "error": f"원장 파일 없음: {missing}"})
            sections[name] = {"error": f"원장 파일 없음: {missing}"}
            continue
        try:
            sections[name] = fn()
        except Exception as exc:                       # 한 원장이 깨져도 나머지 분석은 계속한다
            errors.append({"section": name, "error": f"{type(exc).__name__}: {exc}"})
            sections[name] = {"error": f"{type(exc).__name__}: {exc}"}

    issues = []
    def warn(level, key, title, detail):
        issues.append({"level": level, "key": key, "title": title, "detail": detail})

    f = sections.get("fundamentals") or {}
    if f.get("records") and (f.get("per_coverage_ratio") or 0) < 0.4:
        warn("medium", "per-coverage", "PER 를 계산하지 못한 상장사가 절반 이상", f"PER 보유 {f.get('per_coverage_ratio'):.0%} — 적자 기업은 PER 이 없는 것이 정상이지만 결측 원인을 한 번 확인해야 해요.")
    r = sections.get("rent") or {}
    if r.get("over_100_count"):
        warn("medium", "jeonse-over-100", "전세가율 100% 초과 단지", f"{r['over_100_count']}건 — 입력 오류 또는 깡통전세 위험 신호로, 화면에서 위험 표시가 필요해요.")
    rich = sections.get("rich") or {}
    if rich.get("records") and (rich.get("homonym_risk") or 0) / max(rich["records"], 1) > 0.3:
        warn("medium", "homonym", "동명이인 위험이 표시된 인물이 30% 초과", f"{rich.get('homonym_risk')}/{rich.get('records')}명 — 이름 외 교차검증이 더 필요해요.")
    a = sections.get("apt_info") or {}
    if a.get("records") and (a.get("with_coords") or 0) / max(a["records"], 1) < 0.5:
        warn("low", "apt-coords", "단지 좌표 보유율이 절반 미만", f"{a.get('with_coords')}/{a.get('records')}곳 — 지도 레이어 정확도에 영향을 줘요.")
    d = sections.get("disclosures") or {}
    if d.get("records") and d.get("today") == 0:
        warn("low", "disclosure-today", "오늘 접수된 공시가 0건", "휴장일이면 정상이에요. 연속 2회 이상이면 DART 수집 상태를 확인하세요.")
    for e in errors:
        warn("high", "section-" + e["section"], f"{e['section']} 분석을 계산하지 못했어요", e["error"])

    return {
        "schema": "lets_asset_analysis_v1",
        "generated_at": now.isoformat(),
        "ok": not errors,
        "metrics_count": sum(1 for s in sections.values() if isinstance(s, dict) and "error" not in s),
        "sections": sections,
        "quality": {"issue_count": len(issues), "issues": issues},
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args(argv)
    result = build()
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
        return 0 if result["ok"] else 1
    s = result["sections"]
    print(f"렛츠에셋 분석: 지표 묶음 {result['metrics_count']}개 · 품질 경고 {result['quality']['issue_count']}건")
    print(f"  공시 {s['disclosures'].get('records')}건(오늘 {s['disclosures'].get('today')}) · 상장사 {s['fundamentals'].get('records')}곳"
          f"(PER 보유 {s['fundamentals'].get('per_coverage_ratio')}) · 지분보고 {s['insider'].get('records')}건"
          f"(순액 {s['insider'].get('net_value_krw'):,}원)" if s['insider'].get('net_value_krw') is not None else "  (지분보고 없음)")
    print(f"  부호 {s['rich'].get('records')}명 · 실거래 상위 {s['prime_land'].get('top_trades_90d')}건 · 전세가율 지역 {s['rent'].get('regions')}곳"
          f" · 단지 {s['apt_info'].get('records')}곳(좌표 {s['apt_info'].get('with_coords')})")
    for i in result["quality"]["issues"]:
        print(f"  [{i['level']}] {i['title']} — {i['detail']}")
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
