#!/usr/bin/env python3
"""
렛츠에셋 시장 수집기 — 국내·미국·해외 지수, 국내·미국 종목, 금·은 등 현물, 환율, 금리, 가상자산의 일봉을 모아
웹 화면이 바로 쓰는 요약(snapshot)과 비교용 상관계수(corr)를 만든다.

  python3 scripts/market/collect_market.py            # 매일 (기존 기록은 최근 1개월만 받아 이어 붙임)
  python3 scripts/market/collect_market.py --full     # 처음/복구: 종목마다 10년치 다시 받기
  python3 scripts/market/collect_market.py --only ^KS11,GC=F

출처
  - 일봉: Yahoo Finance chart API (query1/2.finance.yahoo.com/v8/finance/chart) — 키 없음
  - 국내 시가총액 상위 목록: 네이버 증권 (m.stock.naver.com/api/stocks/marketValue)
결과
  data/market/hist/<심볼>.json   {"s": 심볼, "d": [["YYYY-MM-DD", 종가, 거래량], ...]}
  data/market/snapshot.json       심볼별 현재가·기간 수익률·52주 고저·이동평균 거리·RSI·변동성·낙폭 + 최근 3개월 스파크라인
  data/market/corr.json           주요 자산 90거래일 일간 수익률 상관계수
  data/observability/market.json  실제 성공/실패 건수(RULE #75 — 허수 금지)
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

ROOT = Path(__file__).resolve().parents[2]
CFG = ROOT / "config" / "market_universe.json"
OUT = ROOT / "data" / "market"
HIST = OUT / "hist"
KST = timezone(timedelta(hours=9))
UA = "Mozilla/5.0 (LetsAsset market collector)"

CORR_SET = ["^KS11", "^KQ11", "^GSPC", "^IXIC", "^N225", "GC=F", "SI=F", "HG=F", "CL=F", "KRW=X", "DX-Y.NYB", "^TNX", "BTC-USD", "TLT"]


def get_json(url: str, tries: int = 3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.5 * (i + 1))
    raise RuntimeError(f"{url}: {last}")


def safe(sym: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]", "_", sym)


# ------------------------------------------------------------------ 국내 시가총액 상위
def kr_top(market: str, n: int) -> list[dict]:
    d = get_json(f"https://m.stock.naver.com/api/stocks/marketValue/{market}?page=1&pageSize={n}")
    out = []
    for s in d.get("stocks", [])[:n]:
        code = s.get("itemCode")
        if not code or s.get("stockEndType") != "stock":
            continue
        cap = s.get("marketValue")  # 억원
        out.append({"y": f"{code}.{'KS' if market == 'KOSPI' else 'KQ'}", "name": s.get("stockName"), "code": code,
                    "market": market, "unit": "원",
                    "cap_100m": int(str(cap).replace(",", "")) if cap and cap != "N/A" else None})
    return out


# ------------------------------------------------------------------ 일봉
def fetch_daily(sym: str, rng: str) -> tuple[list[list], dict]:
    q = urllib.parse.quote(sym, safe="")
    host = "query1" if hash(sym) % 2 else "query2"
    d = get_json(f"https://{host}.finance.yahoo.com/v8/finance/chart/{q}?range={rng}&interval=1d&includePrePost=false&events=split")
    res = (d.get("chart") or {}).get("result") or []
    if not res:
        raise RuntimeError(f"{sym}: 결과 없음 {(d.get('chart') or {}).get('error')}")
    return parse_daily(res[0], datetime.now(timezone.utc))


def parse_daily(r: dict, now: datetime) -> tuple[list[list], dict]:
    ts = r.get("timestamp") or []
    indicators = r.get("indicators") or {}
    q0 = (indicators.get("quote") or [{}])[0]
    closes, vols = q0.get("close") or [], q0.get("volume") or []
    adjusted = (indicators.get("adjclose") or [{}])[0].get("adjclose") or []
    meta = r.get("meta") or {}
    try:
        exchange_tz = ZoneInfo(meta.get("exchangeTimezoneName") or "UTC")
    except ZoneInfoNotFoundError:
        exchange_tz = timezone(timedelta(seconds=meta.get("gmtoffset") or 0))
    today = now.astimezone(exchange_tz).date()
    period = (meta.get("currentTradingPeriod") or {}).get("regular") or {}
    session_close = datetime.fromtimestamp(period["end"], tz=exchange_tz) if period.get("end") else None
    rows = {}
    for i, t in enumerate(ts):
        c = closes[i] if i < len(closes) else None
        if c is None or not math.isfinite(c):
            continue
        day = datetime.fromtimestamp(t, tz=exchange_tz).date()
        v = vols[i] if i < len(vols) and vols[i] is not None else 0
        adj = adjusted[i] if i < len(adjusted) else None
        adj = round(adj, 8) if adj is not None and math.isfinite(adj) else None
        if day < today:
            status = "previous"
        elif session_close and session_close.date() == day:
            status = "closed" if now >= session_close else "intraday"
        else:
            status = "unconfirmed"
        rows[day] = [day.isoformat(), round(float(c), 6 if abs(c) < 10 else 4), int(v), adj, status]
    splits = {}
    for s in ((r.get("events") or {}).get("splits") or {}).values():
        num, den = s.get("numerator"), s.get("denominator")
        if s.get("date") and num and den and num != den:
            splits[datetime.fromtimestamp(s["date"], tz=exchange_tz).date().isoformat()] = round(num / den, 8)
    return list(rows[k] for k in sorted(rows)), {
        "splits": [[k, splits[k]] for k in sorted(splits)],
        "currency": meta.get("currency"),
        "timezone": str(exchange_tz),
        "fetched_at": now.astimezone(KST).isoformat(timespec="seconds"),
    }


def load_splits(sym: str) -> list | None:
    """저장해 둔 분할 기록 [[날짜, 비율]]. 아직 받은 적이 없으면 None(10년 치를 한 번 다시 받는다)."""
    try:
        return json.loads((HIST / f"{safe(sym)}.json").read_text(encoding="utf-8")).get("splits")
    except (OSError, json.JSONDecodeError):
        return None


def load_hist(sym: str) -> list[list]:
    p = HIST / f"{safe(sym)}.json"
    if p.exists():
        try:
            return json.loads(p.read_text(encoding="utf-8")).get("d") or []
        except (OSError, json.JSONDecodeError):
            return []
    return []


def save_hist(sym: str, rows: list[list], meta: dict):
    HIST.mkdir(parents=True, exist_ok=True)
    (HIST / f"{safe(sym)}.json").write_text(json.dumps({"s": sym, "d": rows, **meta}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def history_revised(old: list[list], recent: list[list]) -> bool:
    # 배당·분할로 조정종가 기준이 바뀌면 겹치는 확정 일봉에서 감지해 전체 기록을 다시 받는다.
    if not old or not recent:
        return False
    oldest = old[0]
    if len(oldest) < 4 and any(row[3] is not None for row in recent):
        return True
    previous = {row[0]: row for row in old if len(row) >= 4}
    for day, _, _, adjusted, status in recent:
        row = previous.get(day)
        if status == "previous" and row and row[3] and adjusted:
            if len(row) > 4 and row[4] not in ("previous", "closed"):
                continue
            return not math.isclose(row[3], adjusted, rel_tol=0.0001)
    return False


def merge(old: list[list], new: list[list]) -> list[list]:
    m = {r[0]: r for r in old}
    for r in new:
        m[r[0]] = r
    return [m[k] for k in sorted(m)]


# ------------------------------------------------------------------ 지표
def pct(a, b):
    return round((a / b - 1) * 100, 2) if a is not None and b not in (None, 0) else None


def close_on_or_before(rows, day: str):
    lo, hi = 0, len(rows) - 1
    ans = None
    while lo <= hi:
        mid = (lo + hi) // 2
        if rows[mid][0] <= day:
            ans = rows[mid]
            lo = mid + 1
        else:
            hi = mid - 1
    return ans[1] if ans else None


def rsi(closes, n=14):
    if len(closes) <= n:
        return None
    gains = losses = 0.0
    for i in range(1, n + 1):
        d = closes[i] - closes[i - 1]
        gains += max(d, 0)
        losses += max(-d, 0)
    ag, al = gains / n, losses / n
    for i in range(n + 1, len(closes)):
        d = closes[i] - closes[i - 1]
        ag = (ag * (n - 1) + max(d, 0)) / n
        al = (al * (n - 1) + max(-d, 0)) / n
    if al == 0:
        return 100.0
    return round(100 - 100 / (1 + ag / al), 1)


def metrics(rows: list[list]) -> dict:
    if len(rows) < 2:
        return {}
    closes = [r[1] for r in rows]
    last_day, last = rows[-1][0], closes[-1]
    d = datetime.strptime(last_day, "%Y-%m-%d")
    back = lambda days: close_on_or_before(rows, (d - timedelta(days=days)).strftime("%Y-%m-%d"))  # noqa: E731
    ytd_base = close_on_or_before(rows, f"{d.year - 1}-12-31")
    y1 = [r for r in rows if r[0] > (d - timedelta(days=365)).strftime("%Y-%m-%d")]
    c1 = [r[1] for r in y1] or closes[-250:]
    hi52, lo52 = max(c1), min(c1)
    ma = lambda n: (sum(closes[-n:]) / n) if len(closes) >= n else None  # noqa: E731
    rets = [math.log(closes[i] / closes[i - 1]) for i in range(max(1, len(closes) - 20), len(closes)) if closes[i - 1] > 0 and closes[i] > 0]
    vol20 = (math.sqrt(sum((x - sum(rets) / len(rets)) ** 2 for x in rets) / max(1, len(rets) - 1)) * math.sqrt(252) * 100) if len(rets) > 2 else None
    peak, mdd = c1[0], 0.0
    for c in c1:
        peak = max(peak, c)
        mdd = min(mdd, c / peak - 1)
    streak = 0
    for i in range(len(closes) - 1, 0, -1):
        s = 1 if closes[i] > closes[i - 1] else -1 if closes[i] < closes[i - 1] else 0
        if s == 0 or (streak and (s > 0) != (streak > 0)):
            break
        streak += s
    vols = [r[2] for r in rows[-21:-1] if r[2]]
    vratio = round(rows[-1][2] / (sum(vols) / len(vols)), 2) if vols and rows[-1][2] else None
    out = {
        "asof": last_day, "last": last, "prev": closes[-2],
        "chg1d": pct(last, closes[-2]),
        "chg1w": pct(last, back(7)), "chg1m": pct(last, back(30)), "chg3m": pct(last, back(91)),
        "chg6m": pct(last, back(182)), "chgytd": pct(last, ytd_base), "chg1y": pct(last, back(365)),
        "chg3y": pct(last, back(365 * 3)), "chg5y": pct(last, back(365 * 5)), "chg10y": pct(last, back(3650)),
        "hi52": hi52, "lo52": lo52, "offhi52": pct(last, hi52), "offlo52": pct(last, lo52),
        "rsi14": rsi(closes[-200:]), "vol20": round(vol20, 1) if vol20 is not None else None,
        "mdd1y": round(mdd * 100, 2), "streak": streak, "vratio": vratio,
        "spark": [round(c, 4) for c in closes[-63:]],
        "since": rows[0][0], "n": len(rows),
    }
    for n in (20, 60, 120, 200):
        m = ma(n)
        out[f"ma{n}"] = round(m, 4) if m else None
        out[f"dma{n}"] = pct(last, m) if m else None
    return out


def derive(expr, hist: dict) -> list[list]:
    op, a, b = expr[0], expr[1], expr[2]
    k = expr[3] if len(expr) > 3 else 1
    A = {r[0]: r[1] for r in hist.get(a, [])}
    B = {r[0]: r[1] for r in hist.get(b, [])}
    days = sorted(set(A) | set(B))
    out, la, lb = [], None, None
    for day in days:  # 두 시장 휴일이 다르면 직전 값을 이어 쓴다
        la = A.get(day, la)
        lb = B.get(day, lb)
        if la is None or lb is None:
            continue
        if op == "mul":
            v = la * lb * k
        elif op == "div":
            v = la / lb * k if lb else None
        else:
            v = (la - lb) * k
        if v is not None:
            out.append([day, round(v, 6 if abs(v) < 10 else 4), 0])
    return out


def correlation(hist: dict, syms: list[str], n: int = 90) -> dict:
    series = {}
    for s in syms:
        rows = hist.get(s) or []
        m = {rows[i][0]: math.log(rows[i][1] / rows[i - 1][1]) for i in range(1, len(rows)) if rows[i - 1][1] > 0 and rows[i][1] > 0}
        series[s] = m
    common = None
    for s in syms:
        common = set(series[s]) if common is None else common & set(series[s])
    days = sorted(common or [])[-n:]
    mat = []
    for a in syms:
        row = []
        for b in syms:
            xa = [series[a][d] for d in days]
            xb = [series[b][d] for d in days]
            if len(days) < 20:
                row.append(None)
                continue
            ma_, mb_ = sum(xa) / len(xa), sum(xb) / len(xb)
            cov = sum((x - ma_) * (y - mb_) for x, y in zip(xa, xb))
            va = math.sqrt(sum((x - ma_) ** 2 for x in xa))
            vb = math.sqrt(sum((y - mb_) ** 2 for y in xb))
            row.append(round(cov / (va * vb), 2) if va and vb else None)
        mat.append(row)
    return {"symbols": syms, "days": len(days), "from": days[0] if days else None, "to": days[-1] if days else None, "matrix": mat}


# ------------------------------------------------------------------ 실행
# ------------------------------------------------------------------ 국내 지수 보충(네이버)
# 야후는 코스피·코스닥 지수 일봉을 아침까지 늦게 올리는 날이 있다(2026.12.03: 종목은 12.02까지, 지수는 12.01까지).
# 야후 마지막 날짜 뒤의 거래일만 네이버 증권 지수 일별 시세로 채운다. 이미 있는 날짜는 건드리지 않는다.
NAVER_INDEX = {"^KS11": "KOSPI", "^KQ11": "KOSDAQ"}


def naver_index_rows(code: str, now: datetime) -> list[list]:
    d = get_json(f"https://m.stock.naver.com/api/index/{code}/price?pageSize=10&page=1")
    now_kst = now.astimezone(KST)
    close_at = now_kst.replace(hour=15, minute=40, second=0, microsecond=0)  # 정규장 15:30 마감 + 집계 여유
    rows = []
    for x in d if isinstance(d, list) else []:
        day, c = x.get("localTradedAt"), str(x.get("closePrice") or "").replace(",", "")
        try:
            c = float(c)
        except ValueError:
            continue
        if day < now_kst.date().isoformat():
            status = "previous"
        else:
            status = "closed" if now_kst >= close_at else "intraday"
        rows.append([day, round(c, 4), 0, round(c, 8), status])
    return sorted(rows)


def fill_kr_index(sym: str, rows: list[list], now: datetime) -> tuple[list[list], int]:
    if sym not in NAVER_INDEX or not rows:
        return rows, 0
    last = rows[-1][0]
    extra = [r for r in naver_index_rows(NAVER_INDEX[sym], now) if r[0] > last]
    return rows + extra, len(extra)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--full", action="store_true", help="모든 심볼 10년치 다시 받기")
    ap.add_argument("--only", help="쉼표로 구분한 심볼만")
    a = ap.parse_args()
    cfg = json.loads(CFG.read_text(encoding="utf-8"))
    started = datetime.now(timezone.utc)
    snapshot_path = OUT / "snapshot.json"
    prev = json.loads(snapshot_path.read_text(encoding="utf-8")) if snapshot_path.exists() else {}
    prev_by_symbol = {item["y"]: item for item in prev.get("items", [])}

    groups = cfg["groups"]
    kr_fail = None
    try:
        kr = []
        for mkt, n in (cfg.get("kr_top") or {}).items():
            kr += kr_top(mkt, int(n))
        for g in groups:
            if g["id"] == "kr_stock":
                g["items"] = kr
    except Exception as e:  # noqa: BLE001  (네이버가 막히면 지난번 목록을 그대로 쓴다)
        kr_fail = str(e)[:200]
        for g in groups:
            if g["id"] == "kr_stock":
                g["items"] = [{k: x.get(k) for k in ("y", "name", "code", "market", "unit", "cap_100m")}
                              for x in prev_by_symbol.values() if x.get("group") == "kr_stock"]
        print("[kr_top] 네이버 목록 실패 → 지난 목록 사용:", kr_fail, file=sys.stderr)

    only = set(a.only.split(",")) if a.only else None
    hist: dict[str, list] = {}
    quotes = {}
    ok, fail, new_rows = 0, [], 0
    items = []
    for g in groups:
        for it in g["items"]:
            sym = it["y"]
            items.append({**it, "group": g["id"]})
            old = load_hist(sym)
            if only and sym not in only:
                hist[sym] = old
                continue
            old_splits = load_splits(sym)
            rng = "10y" if (a.full or len(old) < 30 or old_splits is None) else "1mo"
            try:
                rows, meta = fetch_daily(sym, rng)
                new_split = any(s not in (old_splits or []) for s in meta["splits"])
                if rng != "10y" and (new_split or history_revised(old, rows)):
                    rng = "10y"
                    rows, meta = fetch_daily(sym, rng)
                if not rows:
                    raise ValueError("빈 일봉 응답")
                try:
                    rows, filled = fill_kr_index(sym, rows, datetime.now(timezone.utc))
                    if filled:
                        meta["filled_from"] = "네이버 증권 지수 일별 시세"
                        print(f"  + {sym} 네이버로 {filled}일 보충 ({rows[-1][0]})", file=sys.stderr)
                except Exception as e:  # noqa: BLE001  (보충 실패는 야후 값만으로 진행)
                    print("  ! 네이버 지수 보충 실패", sym, str(e)[:120], file=sys.stderr)
                if rng != "10y":
                    meta["splits"] = old_splits
                merged = rows if rng == "10y" else merge(old, rows)
                new_rows += max(0, len(merged) - len(old))
                hist[sym] = merged
                save_hist(sym, merged, meta)
                quotes[sym] = meta
                ok += 1
            except Exception as e:  # noqa: BLE001
                hist[sym] = old
                fail.append({"y": sym, "error": str(e)[:160]})
                print("  ✗", sym, str(e)[:160], file=sys.stderr)
            time.sleep(0.35)

    for dv in cfg.get("derived", []):
        rows = derive(dv["expr"], hist)
        if rows:
            hist[dv["id"]] = rows
            save_hist(dv["id"], rows, {})
        items.append({"y": dv["id"], "name": dv["name"], "group": dv["group"], "unit": dv.get("unit"), "derived": True, "expression": dv["expr"]})

    snap_items = []
    for it in items:
        rows = hist.get(it["y"]) or []
        m = metrics(rows)
        if not m:
            continue
        sym = it["y"]
        prior = prev_by_symbol.get(sym, {})
        meta = quotes.get(sym) or {k: prior.get(k) for k in ("currency", "timezone", "fetched_at", "splits")}
        status = "calculated" if it.get("derived") else "cached"
        if sym in quotes:
            status = rows[-1][4]
        if not meta.get("splits"):
            meta = {k: v for k, v in meta.items() if k != "splits"}
        snap_items.append({**it, **m, **meta, "quote_status": status})

    group_meta = [{"id": g["id"], "label": g["label"]} for g in groups] + [{"id": "ratio", "label": "비율·스프레드"}]
    now_kst = datetime.now(KST).isoformat(timespec="seconds")
    OUT.mkdir(parents=True, exist_ok=True)
    if ok:
        snapshot_path.write_text(json.dumps({
            "updated_at": now_kst, "groups": group_meta, "items": snap_items,
            "source": "Yahoo Finance 일봉 · 네이버 증권 시가총액 상위", "count": len(snap_items),
        }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        (OUT / "corr.json").write_text(json.dumps({"updated_at": now_kst, **correlation(hist, [s for s in CORR_SET if hist.get(s)])},
                                                  ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    obs = {
        "schema": "lets_observability_v1", "service_id": "asset", "source": "yahoo_finance_chart+naver_marketvalue",
        "observed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "duration_s": round((datetime.now(timezone.utc) - started).total_seconds(), 1),
        "counts": {"symbols_requested": ok + len(fail), "symbols_ok": ok, "symbols_failed": len(fail),
                   "new_daily_rows": new_rows, "snapshot_items": len(snap_items),
                   "hist_files": len(list(HIST.glob("*.json")))},
        "failed": fail[:30], "kr_top_error": kr_fail,
    }
    (ROOT / "data" / "observability").mkdir(parents=True, exist_ok=True)
    (ROOT / "data" / "observability" / "market.json").write_text(json.dumps(obs, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[market] 성공 {ok} · 실패 {len(fail)} · 새 일봉 {new_rows}줄 · 요약 {len(snap_items)}종")
    if ok == 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
