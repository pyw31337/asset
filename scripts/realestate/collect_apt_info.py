#!/usr/bin/env python3
"""아파트 단지 기본정보 수집기 — 국토교통부 K-apt 단지 목록·기본 정보(공공데이터포털).

실거래 자료에는 단지명·동·면적·가격만 있어, 화면에 세대수·사용승인일·주소를 함께 보여주지 못했다.
이 수집기는 시군구 단위로 K-apt 단지 목록을 받아 우리 실거래 단지명과 맞추고, 맞은 단지의
기본정보(세대수·사용승인일·도로명주소·동수)를 붙인다.

  DATA_GO_KR_SERVICE_KEY=... python3 scripts/realestate/collect_apt_info.py
  python3 scripts/realestate/collect_apt_info.py --regions 11530 --refresh-days 30

결과
  data/realestate/apt_info.json
    regions: { "11530": {"name": "구로구", "kapt_count": 181} }
    items:   { "11530|한마을": {name, umd, kapt, code, units, use_date, addr, road, dongs, build} }

- 기본정보 호출 수를 줄이려고 `data/raw/apt_basis.json` 에 kaptCode 별 응답을 캐시한다(기본 30일).
- K-apt 는 가입 단지만 담는다. 실거래에는 있으나 K-apt 에 없는 단지는 이름만 남기고 값은 비운다(추정으로 채우지 않는다).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data/realestate/apt_info.json"
CACHE = ROOT / "data/raw/apt_basis.json"
KST = timezone(timedelta(hours=9))
LIST_API = "https://apis.data.go.kr/1613000/AptListService4/getSigunguAptList4"
BASIS_API = "https://apis.data.go.kr/1613000/AptBasisInfoServiceV5/getAphusBassInfoV5"
UA = "LetsAsset/1.0 (realestate apt info; contact pyw213@naver.com)"


def key_param(key: str) -> str:
    return key if "%" in key else urllib.parse.quote(key, safe="")


def api(url: str, params: dict, key: str) -> dict | None:
    q = urllib.parse.urlencode({"serviceKey": key_param(key), **params}, safe="%")
    req = urllib.request.Request(f"{url}?{q}", headers={"User-Agent": UA})
    for i in range(3):
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.loads(r.read().decode())
        except Exception:  # noqa: BLE001
            time.sleep(1.5 * (i + 1))
    return None


def norm(name: str) -> str:
    s = re.sub(r"\([^)]*\)", "", str(name))
    s = re.sub(r"\s+", "", s)
    s = s.replace(",", "")
    changed = True
    while changed:
        changed = False
        for suf in ("아파트", "주상복합", "단지", "차"):
            if s.endswith(suf) and len(s) > len(suf) + 1:
                s = s[: -len(suf)]
                changed = True
    return s.lower()


def best_match(name: str, umd: str, rows: list[dict]) -> dict | None:
    """실거래 단지명 ↔ K-apt 단지명. K-apt 는 '개봉한마을'처럼 동 이름을 붙여 쓴다.

    같은 법정동 안에서만 맞추고, 점수가 비슷한 후보가 둘 이상이면 맞추지 않는다(추정 금지).
    """
    from difflib import SequenceMatcher

    target = norm(name)
    if not target:
        return None
    scored: list[tuple[float, dict]] = []
    for c in rows:
        if (c.get("as3") or "") and umd and c.get("as3") != umd:
            continue
        cand = norm(c.get("kaptName", ""))
        if not cand:
            continue
        if cand == target:
            score = 100.0
        elif cand == norm(umd) + target or cand == "구로" + target or cand == "신도림" + target:
            score = 95.0
        elif cand.endswith(target) and len(cand) - len(target) <= 6:
            score = 84.0
        elif cand.startswith(target) and len(cand) - len(target) <= 3:
            score = 76.0
        else:
            score = SequenceMatcher(None, target, cand).ratio() * 100
            if score < 86:
                continue
        # 숫자·차수 표기가 다르면(1차 vs 2차) 다른 단지다
        if re.findall(r"\d+", target) != re.findall(r"\d+", cand):
            score -= 25
        scored.append((score, c))
    if not scored:
        return None
    scored.sort(key=lambda x: -x[0])
    best_score, best = scored[0]
    second = scored[1][0] if len(scored) > 1 else 0
    if best_score < 70 or (best_score - second) < 6:
        return None
    return best


def load(path: Path, default):
    try:
        return json.loads(path.read_text())
    except Exception:
        return default


def save(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))


def list_complexes(key: str, code: str) -> list[dict]:
    rows, page = [], 1
    while True:
        d = api(LIST_API, {"sigunguCode": code, "numOfRows": "1000", "pageNo": str(page)}, key)
        if not d:
            break
        body = (d.get("response") or {}).get("body") or {}
        items = body.get("items") or []
        if isinstance(items, dict):
            items = [items]
        rows.extend(items)
        total = int(body.get("totalCount") or 0)
        if len(rows) >= total or not items:
            break
        page += 1
        if page > 10:
            break
    return rows


def basis(key: str, kapt: str) -> dict | None:
    d = api(BASIS_API, {"kaptCode": kapt}, key)
    if not d:
        return None
    body = (d.get("response") or {}).get("body") or {}
    item = body.get("item")
    if isinstance(item, list):
        item = item[0] if item else None
    return item


def ymd(v) -> str | None:
    s = str(v or "").strip()
    if re.fullmatch(r"\d{8}", s):
        return f"{s[:4]}-{s[4:6]}-{s[6:]}"
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}.*", s):
        return s[:10]
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--regions", default="")
    ap.add_argument("--refresh-days", type=int, default=30)
    ar = ap.parse_args()

    key = os.environ.get("DATA_GO_KR_SERVICE_KEY", "").strip()
    if not key and Path("/workspace/.data_go_kr_key").exists():
        key = Path("/workspace/.data_go_kr_key").read_text().strip()
    if not key:
        raise SystemExit("DATA_GO_KR_SERVICE_KEY 가 없습니다")

    # 우리 실거래 자료가 있는 시군구만
    apt_dir = ROOT / "data/realestate/apt"
    codes = [p.stem for p in sorted(apt_dir.glob("*.json"))]
    if ar.regions:
        codes = [c.strip() for c in ar.regions.split(",") if c.strip()]
    cfg = load(ROOT / "config/realestate_regions.json", {})
    region_names: dict[str, str] = {}
    for g in cfg.get("groups", []):
        for c, n in g.get("regions", []):
            region_names[str(c)] = n

    cache = load(CACHE, {})
    prev = load(OUT, {})
    prev_items = prev.get("items") or {}
    today = date.today()
    out = {"updated_at": today.isoformat(), "source": "국토교통부 K-apt 단지목록·기본정보 (공공데이터포털)",
           "regions": {}, "items": {}}
    calls = 0
    for code in codes:
        apts = load(apt_dir / f"{code}.json", {})
        if not apts:
            continue
        trades: dict[tuple[str, str], dict] = {}
        for name, rows in apts.items():
            for r in rows:
                if len(r) < 7 or not r[0] or not r[3]:
                    continue
                umd = r[6] or ""
                k = (name, umd)
                t = trades.setdefault(k, {"name": name, "umd": umd, "n": 0, "last": r[0], "build": None})
                t["n"] += 1
                if r[0] > t["last"]:
                    t["last"] = r[0]
        # 건축년도는 최근 거래 원자료에 있다
        recent = load(ROOT / f"data/realestate/recent/{code}.json", [])
        builds = {}
        for r in recent if isinstance(recent, list) else []:
            if len(r) >= 7 and r[1] and r[6]:
                builds[(r[1], r[2])] = int(r[6])

        complex_rows = list_complexes(key, code)
        calls += 1
        matched = 0
        for (name, umd), t in trades.items():
            c = best_match(name, umd, complex_rows)
            old = prev_items.get(f"{code}|{name}|{umd}") or {}
            base = {"name": name, "umd": umd, "trades": t["n"], "last": t["last"],
                    "build": builds.get((name, umd)) or t.get("build")}
            # 좌표는 다른 수집기(collect_apt_coords)가 채운다 — 다시 만들 때 지우지 않는다
            for f in ("lat", "lon", "geo", "osm"):
                if old.get(f) is not None:
                    base[f] = old[f]
            if not c:
                out["items"][f"{code}|{name}|{umd}"] = base
                continue
            kapt = c.get("kaptCode")
            entry = cache.get(kapt) or {}
            fetched = entry.get("_at")
            fresh = fetched and (today - date.fromisoformat(fetched[:10])).days < ar.refresh_days
            if not fresh:
                b = basis(key, kapt)
                calls += 1
                if b:
                    entry = {
                        "_at": datetime.now(KST).isoformat(timespec="seconds"),
                        "units": b.get("kaptdaCnt"),
                        "use_date": ymd(b.get("kaptUsedate")),
                        "addr": b.get("kaptAddr"),
                        "road": b.get("doroJuso"),
                        "dongs": b.get("kaptDongCnt"),
                        "name": b.get("kaptName"),
                        "bjd": b.get("bjdCode"),
                    }
                    cache[kapt] = entry
                else:
                    entry = entry or {}
                time.sleep(0.05)
            base.update({
                "kapt": c.get("kaptName"),
                "code": kapt,
                "bjd": c.get("bjdCode"),
                "addr": entry.get("addr") or " ".join(x for x in (c.get("as1"), c.get("as2"), c.get("as3"), c.get("as4")) if x),
                "road": entry.get("road"),
                "units": int(float(entry["units"])) if entry.get("units") not in (None, "") else None,
                "use_date": entry.get("use_date"),
                "dongs": int(float(entry["dongs"])) if entry.get("dongs") not in (None, "") else None,
            })
            if base.get("units") or base.get("use_date"):
                matched += 1
            out["items"][f"{code}|{name}|{umd}"] = base
        out["regions"][code] = {"name": region_names.get(code, code), "kapt_count": len(complex_rows),
                                "matched": matched, "trades_complexes": len(trades)}

    save(CACHE, cache)
    # 이전 항목·지역 요약 중 이번에 다루지 않은 것은 유지
    for k, v in prev_items.items():
        out["items"].setdefault(k, v)
    for k, v in (prev.get("regions") or {}).items():
        out["regions"].setdefault(k, v)
    out["count"] = len(out["items"])
    save(OUT, out)
    print(f"apt_info: {len(codes)}개 시군구 · 단지 {out['count']}곳 · K-apt 호출 {calls}회 · "
          f"세대수/사용승인일 확보 {sum(1 for v in out['items'].values() if v.get('units'))}곳")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
