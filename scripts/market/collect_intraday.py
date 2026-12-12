#!/usr/bin/env python3
"""장중 1분봉 수집 — 스냅샷 163개 종목만 대상.

- Yahoo Finance chart API (키 없음, query1/query2 호스트 순환 + 3회 재시도 + 지수 백오프).
  일봉 수집(collect_market.py)과 같은 엔드포인트·같은 패턴, interval만 1m으로 바꾼다.
- 산출물:
    data/market/intraday/<key>.json   종목별 당일 1분봉 (상세 차트용, 주문형 로드)
    data/market/intraday.json         163개 종목의 장중 마지막가·등락·시각 압축본 (홈 스트립용)
    data/observability/intraday.json  수집 관측 기록 (lets_observability_v1)
- 스케줄은 .github/workflows/collect_intraday.yml (15분마다).
  스크립트 안에서 장 시간대만 수집한다 — 한국 장 09:00-15:30 KST, 미국 장 21:30-06:00 KST.
  두 장이 모두 닫힌 시간대에는 아무것도 받지 않고 종료한다.
- Yahoo 429(속도 제한)가 나면 해당 종목은 건너뛰고 직전 종가를 쓴다.
  수집 실패가 페이지를 깨뜨리지 않는다 — 클라이언트는 "장중 시세 갱신 지연"을 보여준다.
- 지연 시간은 API 응답 meta.dataDelay(분)로 확인해 기록한다.
  표시 기준은 15분 지연이다.

사용법: python3 scripts/market/collect_intraday.py [--force] [--symbols A,B]

2026-12-12 main 대조 후 수정 (phase2-impl):
- 심볼 URL 인코딩(^KS11·KRW=X·GC=F — collect_market.py와 같은 quote 처리)
- 스냅샷의 파생 항목(derived: GOLD_KRW_DON 등 7개)은 야후 심볼이 아니므로 제외
- 주말 게이트(한국장 월–금, 미국장 저녁 월–금·새벽 화–토 KST)
- 정규장 시간대(meta.currentTradingPeriod.regular) 밖 봉은 버린다 —
  개장 전 range=1d가 돌려주는 전일 세션 봉이 "장중"으로 보이지 않게
- 429 연속 실패 시 회로 차단(이전 파일 유지), 관측 기록에 실패 목록 기록
- 압축본 항목에 ts(마지막 봉 시각 epoch) 추가 — 화면 신선도 판정용
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request
import urllib.error
from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MARKET_DIR = os.path.join(ROOT, "data", "market")
INTRA_DIR = os.path.join(MARKET_DIR, "intraday")
OBS_DIR = os.path.join(ROOT, "data", "observability")
SNAP_PATH = os.path.join(MARKET_DIR, "snapshot.json")
CFG_PATH = os.path.join(ROOT, "config", "market_universe.json")

KST = ZoneInfo("Asia/Seoul")
HOSTS = ["query1", "query2"]
# 장 시간대 (KST 기준). 미국 장은 서머타임에 따라 1시간 앞당겨지므로
# 경계에서는 API가 빈 봉을 돌려주는 것으로 자연스럽게 걸러진다.
KR_OPEN, KR_CLOSE = (9, 0), (15, 30)
US_OPEN, US_CLOSE = (21, 30), (6, 0)


def now_kst():
    return datetime.now(KST)


def market_open(now):
    """(kr_open, us_open) — 두 장 중 열린 쪽을 돌려준다. 주말은 닫힌 것으로 본다.

    한국장: 월–금 09:00–15:30 KST.
    미국장: 저녁 21:30–24:00은 월–금, 새벽 00:00–06:00은 화–토 KST
    (미국 월–금 세션이 KST로는 다음날 새벽까지 이어진다).
    공휴일은 여기서 거르지 못한다 — 정규장 봉 필터와 화면 신선도 판정이 막는다.
    """
    mins = now.hour * 60 + now.minute
    wd = now.weekday()  # 월=0
    kr = wd < 5 and KR_OPEN[0] * 60 + KR_OPEN[1] <= mins <= KR_CLOSE[0] * 60 + KR_CLOSE[1]
    us = (wd < 5 and mins >= US_OPEN[0] * 60 + US_OPEN[1]) or \
         (1 <= wd <= 5 and mins <= US_CLOSE[0] * 60 + US_CLOSE[1])
    return kr, us


def is_kr(sym):
    return sym.endswith(".KS") or sym.endswith(".KQ")


def is_us(sym):
    # 미국 주식·ETF 티커. 지수(^)·선물(=F)·환율(=X)·암호화폐(-USD)는 어느 장에도 속하지 않아 항상 받는다.
    if sym.startswith("^") or sym.endswith("=F") or sym.endswith("=X") or "-USD" in sym:
        return None
    return not is_kr(sym)


def safe(sym):
    return "".join(c if c.isalnum() or c in "._-" else "_" for c in sym)


def get_json(url, tries=3):
    last = None
    for i in range(tries):
        host = HOSTS[i % len(HOSTS)]
        u = url.replace("{host}", host)
        req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            last = e
            # 429는 곧바로 다시 치면 더 막힌다 — 다른 호스트로 한 번만 더 시도한다.
            if e.code == 429:
                if i >= 1:
                    break
                time.sleep(5)
            elif i + 1 < tries:
                time.sleep(2 ** i)
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
            last = e
            if i + 1 < tries:
                time.sleep(2 ** i)
    raise RuntimeError(f"GET 실패: {url} ({last})")


def fetch_1m(sym):
    """1분봉을 받는다. (points, meta) — points는 [unix_ts, close] 목록."""
    q = urllib.parse.quote(sym, safe="")
    d = get_json(
        "https://{host}.finance.yahoo.com/v8/finance/chart/"
        f"{q}?range=1d&interval=1m&includePrePost=false"
    )
    res = (d.get("chart") or {}).get("result") or []
    if not res:
        raise RuntimeError(f"{sym}: 결과 없음 {(d.get('chart') or {}).get('error')}")
    r = res[0]
    meta = r.get("meta") or {}
    ts = r.get("timestamp") or []
    closes = ((r.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
    points = [[int(t), float(c)] for t, c in zip(ts, closes) if c is not None]
    # 정규장 시간대 밖 봉은 버린다. 개장 전·휴장일에는 range=1d가 전일 세션을
    # 돌려주는데, 그걸 그대로 쓰면 어제 종가가 "장중"으로 보인다.
    period = (meta.get("currentTradingPeriod") or {}).get("regular") or {}
    start, end = period.get("start"), period.get("end")
    if start and end:
        points = [pt for pt in points if start <= pt[0] <= end]
        meta["_session"] = [int(start), int(end)]
    return points, meta


def load_snapshot_symbols():
    try:
        with open(SNAP_PATH, encoding="utf-8") as f:
            snap = json.load(f)
        # derived 항목(GOLD_KRW_DON 등)은 계산값이라 야후 심볼이 아니다 — 제외.
        seen, out = set(), []
        for i in snap.get("items", []):
            y = i.get("y")
            if y and not i.get("derived") and y not in seen:
                seen.add(y)
                out.append(y)
        return out
    except (OSError, json.JSONDecodeError, KeyError):
        return []


def load_config_symbols():
    try:
        with open(CFG_PATH, encoding="utf-8") as f:
            cfg = json.load(f)
        # 주의: config의 kr_stock 그룹은 비어 있다(수집 때마다 네이버 시총 상위로 채움).
        # 이 폴백은 스냅샷 캐시가 없을 때만 쓰이며 국내 주식 70개가 빠진다.
        out = []
        for g in cfg.get("groups", []):
            for it in g.get("items", []):
                if it.get("y") and it["y"] not in out:
                    out.append(it["y"])
        return out
    except (OSError, json.JSONDecodeError, KeyError):
        return []


def main():
    args = sys.argv[1:]
    force = "--force" in args
    only = None
    for i, a in enumerate(args):
        if a.startswith("--symbols="):
            only = [s.strip() for s in a.split("=", 1)[1].split(",") if s.strip()]
        elif a == "--symbols" and i + 1 < len(args):
            only = [s.strip() for s in args[i + 1].split(",") if s.strip()]
    now = now_kst()
    kr_open, us_open = market_open(now)
    if not force and not kr_open and not us_open:
        print(f"[{now:%H:%M}] 두 장 모두 닫힘 — 수집하지 않음")
        return 0

    syms = load_snapshot_symbols() or load_config_symbols()
    if only:
        syms = [s for s in syms if s in only]
    if not syms:
        print("수집 대상 종목이 없음 (snapshot.json도 config도 없음)")
        return 1

    os.makedirs(INTRA_DIR, exist_ok=True)
    os.makedirs(OBS_DIR, exist_ok=True)
    compact = []
    ok = failed = skipped = 0
    delays = []
    failures = []
    consec_429 = 0
    aborted = False
    for sym in syms:
        kind = is_us(sym)
        if not force:
            if kind is True and not us_open:
                skipped += 1
                continue
            if kind is False and not kr_open:
                skipped += 1
                continue
        try:
            points, meta = fetch_1m(sym)
        except RuntimeError as e:
            failed += 1
            failures.append({"y": sym, "error": str(e)[:160]})
            print(f"  FAIL {sym}: {e}")
            # 429가 이어지면 IP 단위로 막힌 것이다 — 나머지를 다 치지 않고 멈춘다.
            # 이전 장중 파일이 그대로 남고, 화면은 신선도 판정으로 "갱신 지연"을 보여준다.
            consec_429 = consec_429 + 1 if "429" in str(e) else 0
            if consec_429 >= 12:
                aborted = True
                print("  429 연속 12건 — 수집 중단, 이전 파일 유지")
                break
            continue
        consec_429 = 0
        if not points:
            skipped += 1
            continue
        last_ts, last = points[-1]
        prev = meta.get("previousClose") or meta.get("chartPreviousClose")
        chg = (last - prev) / prev * 100 if prev else None
        delay = meta.get("dataDelay")
        if isinstance(delay, (int, float)):
            delays.append(delay)
        key = safe(sym)
        try:
            ex_tz = ZoneInfo(meta.get("exchangeTimezoneName") or "Asia/Seoul")
        except ZoneInfoNotFoundError:
            ex_tz = KST
        session = meta.get("_session")
        with open(os.path.join(INTRA_DIR, key + ".json"), "w", encoding="utf-8") as f:
            json.dump({
                "symbol": sym,
                # 세션 날짜는 거래소 시간대 기준 (미국장은 KST 자정을 넘긴다)
                "asof": datetime.fromtimestamp(last_ts, tz=timezone.utc).astimezone(ex_tz).strftime("%Y-%m-%d"),
                "updated_at": now.strftime("%Y-%m-%dT%H:%M:%S+09:00"),
                "delayed_min": delay if isinstance(delay, (int, float)) else 15,
                "prev_close": prev,
                "last": last, "chg": chg, "last_ts": last_ts,
                "session": session,
                "points": points,
            }, f, ensure_ascii=False, separators=(",", ":"))
        compact.append({
            "y": sym, "last": last, "chg": chg, "ts": last_ts,
            "t": datetime.fromtimestamp(last_ts, tz=timezone.utc).astimezone(KST).strftime("%H:%M"),
        })
        ok += 1
        time.sleep(0.2)  # Yahoo 속도 제한 완화용 최소 간격

    compact.sort(key=lambda x: x["y"])
    if compact:
        # 전부 실패하면 이전 장중 파일을 덮지 않는다 — 직전 값을 유지한다.
        with open(os.path.join(MARKET_DIR, "intraday.json"), "w", encoding="utf-8") as f:
            json.dump({
                "updated_at": now.strftime("%Y-%m-%dT%H:%M:%S+09:00"),
                "delayed_min": int(max(delays)) if delays else 15,
                "count": len(compact),
                "items": compact,
            }, f, ensure_ascii=False, separators=(",", ":"))
    else:
        print("  장중 수집 0건 — 이전 intraday.json을 유지한다")
    with open(os.path.join(OBS_DIR, "intraday.json"), "w", encoding="utf-8") as f:
        json.dump({
            "schema": "lets_observability_v1", "service_id": "asset",
            "source": "yahoo_finance_chart_1m",
            "observed_at": now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "counts": {"ok": ok, "failed": failed, "skipped_closed": skipped, "symbols": len(syms),
                       "aborted_429": aborted},
            "errors": failures[:30],
        }, f, ensure_ascii=False, indent=1)
    print(f"장중 수집 완료: ok={ok} failed={failed} skipped={skipped} (kr_open={kr_open} us_open={us_open})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
