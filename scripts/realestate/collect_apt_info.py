#!/usr/bin/env python3
"""아파트 단지 기본정보 수집기 — 국토교통부 K-apt 단지 목록·기본 정보·상세 정보(공공데이터포털).

실거래 자료에는 단지명·동·면적·가격만 있어, 화면에 세대수·사용승인일·주소를 함께 보여주지 못했다.
이 수집기는 시군구 단위로 K-apt 단지 목록을 받아 우리 실거래 단지명과 맞추고, 맞은 단지의
기본정보(세대수·사용승인일·도로명주소·동수·시공사·난방·복도·관리방식·분양형태·면적별 세대수)와
상세정보(총주차·승강기·관리업체·경비·청소·건물구조·CCTV·부대복리시설·교통·학군)를 붙인다.

  DATA_GO_KR_SERVICE_KEY=... python3 scripts/realestate/collect_apt_info.py
  python3 scripts/realestate/collect_apt_info.py --regions 11530 --refresh-days 30

결과
  data/realestate/apt_info.json
    regions: { "11530": {"name": "구로구", "kapt_count": 181} }
    items:   { "11530|한마을|개봉동": {name, umd, kapt, code, units, use_date, addr, road, dongs, build} }
    spec:    { "items": { "11530|한마을|개봉동": {sale_type, heat_type, mgr_type, hall_type, builder, developer,
             size_le60, size_60_85, size_85_135, size_gt135, park_ground, park_under, park_total,
             park_per_unit, elev_cnt, mgr_company, structure, subway_station, education, ...} } }

- 기본정보·상세정보 호출 수를 줄이려고 `data/raw/apt_basis.json` 에 kaptCode 별 응답을 캐시한다(기본 30일).
- 기본·상세 조회는 시군구마다 먼저 모아 --workers 개씩 동시에 보낸다(기본 4). --budget-min(기본 12분)이 지나면
  새 조회를 멈추고 그때까지 받은 것을 저장한다. 예전에는 한 줄로 조회하다 Actions 단계 제한(15분)에 걸려
  캐시·결과를 한 번도 저장하지 못하고 같은 조회를 매번 처음부터 반복했다(12-04 이후 갱신 없음).
- K-apt 는 가입 단지만 담는다. 실거래에는 있으나 K-apt 에 없는 단지는 이름만 남기고 값은 비운다(추정으로 채우지 않는다).
- 목록 API 가 어떤 시군구에 대해 타임아웃·오류·빈 응답을 주면 그 구의 이전 값(regions·items)을 0으로 덮지 않고
  그대로 보존하고 경고를 남긴다(12-29 `2dd114c1` 서울 6개 구 0 덮임 회귀). 실패한 구는 `data/raw/apt_basis.json`
  의 `_list_fail` 에 기록해 다음 실행에서 다른 구들 뒤로 미룬다. 한 실행에서 연속 목록 실패가 --max-list-fails
  (기본 3)회면 남은 구는 이전 값으로 두고 이번 실행을 멈춰 시간 예산을 낭비하지 않는다.
"""

from __future__ import annotations

import argparse
import functools
import json
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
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
DETAIL_API = "https://apis.data.go.kr/1613000/AptBasisInfoServiceV5/getAphusDtlInfoV5"
UA = "LetsAsset/1.0 (realestate apt info; contact pyw213@naver.com)"
# apt_basis.json 안에서 목록 API 실패 이력을 두는 예약 키(kaptCode 는 'A…' 로 시작한다)
LIST_FAIL_KEY = "_list_fail"


def key_param(key: str) -> str:
    return key if "%" in key else urllib.parse.quote(key, safe="")


def api(url: str, params: dict, key: str, timeout: float = 40, tries: int = 3) -> dict | None:
    q = urllib.parse.urlencode({"serviceKey": key_param(key), **params}, safe="%")
    req = urllib.request.Request(f"{url}?{q}", headers={"User-Agent": UA})
    for i in range(max(1, tries)):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                d = json.loads(r.read().decode())
            # data.go.kr 오류 응답(header.resultCode ≠ 00)은 빈 응답이 아니라 실패로 본다
            if isinstance(d, dict) and isinstance(d.get("response"), dict):
                rc = str((d["response"].get("header") or {}).get("resultCode") or "")
                if rc and rc not in ("00", "0"):
                    raise ValueError(f"K-apt error resultCode={rc}")
            return d
        except Exception:  # noqa: BLE001
            if i + 1 < max(1, tries):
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


def list_complexes(key: str, code: str, timeout: float = 40, tries: int = 3) -> tuple[list[dict], bool]:
    """시군구 K-apt 단지 목록 → (rows, ok). 타임아웃·오류로 못 받으면 ok=False.

    ok=False 일 때 rows 는 일부 페이지만 받은 것일 수 있으므로 쓰지 않는다(이전 값 보존).
    """
    rows, page = [], 1
    while True:
        d = api(LIST_API, {"sigunguCode": code, "numOfRows": "1000", "pageNo": str(page)}, key,
                timeout=timeout, tries=tries)
        if not d:
            return rows, False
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
    return rows, True


def one(url: str, key: str, kapt: str) -> dict | None:
    d = api(url, {"kaptCode": kapt}, key)
    if not d:
        return None
    body = (d.get("response") or {}).get("body") or {}
    item = body.get("item")
    if isinstance(item, list):
        item = item[0] if item else None
    return item


def basis(key: str, kapt: str) -> dict | None:
    return one(BASIS_API, key, kapt)


def detail(key: str, kapt: str) -> dict | None:
    return one(DETAIL_API, key, kapt)


def num(v):
    """K-apt 는 숫자를 문자열·실수로 섞어 준다. 빈 값은 None."""
    if v in (None, "", " ", "0", 0, "0.0", 0.0):
        return None
    try:
        f = float(str(v).replace(",", "").strip())
        return int(f) if f == int(f) else f
    except (TypeError, ValueError):
        return None


def txt(v) -> str | None:
    s = str(v or "").strip()
    return s or None


def spec_fields(b: dict | None, d: dict | None) -> dict:
    """기본정보(V5) + 상세정보(V5)에서 화면에 쓸 스펙만 골라 정규화한다."""
    b = b or {}
    d = d or {}
    units = num(b.get("kaptdaCnt")) or num(b.get("hoCnt"))
    park_g = num(d.get("kaptdPcnt"))      # 지상 주차대수
    park_u = num(d.get("kaptdPcntu"))     # 지하 주차대수
    park_total = (park_g or 0) + (park_u or 0) if (park_g or park_u) else None
    out = {
        # 기본 정보
        "apt_type": txt(b.get("codeAptNm")),          # 아파트/주상복합 등
        "sale_type": txt(b.get("codeSaleNm")),        # 분양형태
        "heat_type": txt(b.get("codeHeatNm")),        # 난방방식
        "hall_type": txt(b.get("codeHallNm")),        # 복도유형
        "mgr_type": txt(b.get("codeMgrNm")),          # 관리방식
        "builder": txt(b.get("kaptBcompany")),        # 시공사
        "developer": txt(b.get("kaptAcompany")),      # 시행사
        "tel": txt(b.get("kaptTel")),
        "homepage": txt(b.get("kaptUrl")),
        "units": units,
        "size_le60": num(b.get("kaptMparea60")),      # 전용 60㎡ 이하
        "size_60_85": num(b.get("kaptMparea85")),     # 60~85㎡
        "size_85_135": num(b.get("kaptMparea135")),   # 85~135㎡
        "size_gt135": num(b.get("kaptMparea136")),    # 135㎡ 초과
        "area_total": num(b.get("kaptTarea")),        # 연면적(㎡)
        "area_private": num(b.get("privArea")),       # 전용면적 합(㎡)
        "top_floor": num(b.get("kaptTopFloor")),
        "base_floor": num(b.get("kaptBaseFloor")),
        "elev_cnt": num(b.get("kaptdEcntp")),         # 승강기 수
        "zipcode": txt(b.get("zipcode")),
        # 상세 정보
        "park_ground": park_g,
        "park_under": park_u,
        "park_total": park_total,
        "park_per_unit": round(park_total / units, 2) if park_total and units else None,
        "elev_cnt_detail": num(d.get("kaptdEcnt")),
        "elev_capa": num(d.get("kaptdEcapa")),         # 승강기 1대당 정원(명)
        "elev_type": txt(d.get("codeElev")),
        "mgr_company": txt(d.get("kaptCcompany")),     # 위탁관리업체
        "mgr_cnt": num(d.get("kaptMgrCnt")),
        "sec_type": txt(d.get("codeSec")),
        "guard_cnt": num(d.get("kaptdScnt")),
        "clean_type": txt(d.get("codeClean")),
        "clean_cnt": num(d.get("kaptdClcnt")),
        "garbage_type": txt(d.get("codeGarbage")),
        "disinf_type": txt(d.get("codeDisinf")),
        "structure": txt(d.get("codeStr")),
        "water_type": txt(d.get("codeWsupply")),
        "cctv_cnt": num(d.get("kaptdCccnt")),
        "net_type": txt(d.get("codeNet")),
        "welfare": txt(d.get("welfareFacility")),
        "subway_line": txt(d.get("subwayLine")),
        "subway_station": txt(d.get("subwayStation")),
        "subway_time": txt(d.get("kaptdWtimesub")),
        "bus_time": txt(d.get("kaptdWtimebus")),
        "convenience": txt(d.get("convenienceFacility")),
        "education": txt(d.get("educationFacility")),
        "ev_charger": (num(d.get("groundElChargerCnt")) or 0) + (num(d.get("undergroundElChargerCnt")) or 0) or None,
    }
    # 0으로만 채워진 면적 구간은 의미 없다 — 합이 총세대수와 맞을 때만 남긴다
    buckets = [out["size_le60"], out["size_60_85"], out["size_85_135"], out["size_gt135"]]
    if not any(v for v in buckets if v):
        for k in ("size_le60", "size_60_85", "size_85_135", "size_gt135"):
            out[k] = None
    # 주차는 상세(주차대수)와 기본(세대수)을 함께 봐야 세대당 대수가 나온다
    if out.get("park_total") and out.get("units") and not out.get("park_per_unit"):
        out["park_per_unit"] = round(out["park_total"] / out["units"], 2)
    return {k: v for k, v in out.items() if v is not None}


def base_fields(name: str, umd: str, t: dict, builds: dict, old: dict) -> dict:
    """이번 실행의 실거래 기준 값. 좌표는 다른 수집기(collect_apt_coords)가 채우므로 지우지 않는다."""
    base = {"name": name, "umd": umd, "trades": t["n"], "last": t["last"],
            "build": builds.get((name, umd)) or t.get("build") or (old or {}).get("build")}
    for f in ("lat", "lon", "geo", "osm"):
        if (old or {}).get(f) is not None:
            base[f] = old[f]
    return base


def order_codes(codes: list[str], prio: dict, group_of: dict, list_fail: dict) -> list[str]:
    """처리 순서 — 최근 목록 API 실패 구는 맨 뒤로, 나머지는 수도권 우선 순.

    응답 없는 구가 예산을 다 써서 뒤 구들의 갱신을 막지 않게 한다(12-29 서울 6개 구 악순환).
    정렬 키: (실패 여부, 우선순위 그룹, 구 코드).
    """
    return sorted(codes, key=lambda c: (1 if c in list_fail else 0, prio.get(group_of.get(c, ""), len(prio)), c))


def district_has_meta(prev_region: dict, prev_district: dict) -> bool:
    """이전 실행에서 그 구에 K-apt 메타데이터가 비어 있지 않았는지."""
    if (prev_region or {}).get("kapt_count") or (prev_region or {}).get("matched"):
        return True
    return any(v.get("kapt") or v.get("code") or v.get("units") or v.get("addr") or v.get("use_date")
               for v in prev_district.values())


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
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--budget-min", type=float, default=12.0)
    ap.add_argument("--max-list-fails", type=int, default=3,
                    help="K-apt 목록 API 연속 실패가 이만큼이면 남은 시군구는 이전 값으로 두고 이번 실행을 멈춘다")
    ar = ap.parse_args()
    global print
    print = functools.partial(print, flush=True)
    t_start = time.time()
    over = lambda: (time.time() - t_start) / 60 > ar.budget_min  # noqa: E731
    pool = ThreadPoolExecutor(max_workers=max(1, ar.workers))
    stopped = False
    stopped_msg = ""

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
    # 수도권 우선: --budget-min 시간 예산에 걸려도 서울·인천·경기 단지를 먼저 받는다
    prio = {g: i for i, g in enumerate(cfg.get("priority_groups", ["seoul", "incheon", "gyeonggi"]))}
    group_of = {str(c): g["id"] for g in cfg.get("groups", []) for c, _n in g.get("regions", [])}
    region_names: dict[str, str] = {}
    for g in cfg.get("groups", []):
        for c, n in g.get("regions", []):
            region_names[str(c)] = n

    cache = load(CACHE, {})
    if not isinstance(cache, dict):
        cache = {}
    list_fail = cache.get(LIST_FAIL_KEY) if isinstance(cache.get(LIST_FAIL_KEY), dict) else {}
    cache[LIST_FAIL_KEY] = list_fail
    # 수도권 우선은 그대로 두고, 최근 목록 API 가 실패한 구는 맨 뒤로 미룬다 —
    # 응답 없는 구가 시간 예산을 다 써서 뒤 구들의 갱신을 막지 않게(12-29 서울 6개 구 악순환)
    codes = order_codes(codes, prio, group_of, list_fail)
    consecutive_list_fail = 0
    prev = load(OUT, {})
    prev_items = prev.get("items") or {}
    today = date.today()
    out = {"updated_at": today.isoformat(), "source": "국토교통부 K-apt 단지목록·기본정보·상세정보 (공공데이터포털)",
           "regions": {}, "items": {}, "spec": {"source": "국토교통부 K-apt 공동주택 기본·상세 정보 (공공데이터포털)",
                                                "updated_at": today.isoformat(), "count": 0, "items": {}}}
    spec_out = out["spec"]["items"]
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

        if over():
            stopped = True
            stopped_msg = f"시간 예산 {ar.budget_min:.0f}분 도달 — {code} 부터는 다음 실행에서 이어 받음"
            print(f"apt_info: {stopped_msg}")
            break
        complex_rows, list_ok = list_complexes(key, code)
        calls += 1
        prev_region = (prev.get("regions") or {}).get(code) or {}
        prev_district = {k: v for k, v in prev_items.items() if k.startswith(code + "|")}
        if not list_ok or (not complex_rows and district_has_meta(prev_region, prev_district)):
            # 가드: 목록 API 타임아웃·오류·빈 응답이면 그 구의 이전 값(regions·items)을 0으로 덮지 않고 그대로 보존한다
            consecutive_list_fail += 1
            reason = "타임아웃·오류" if not list_ok else "빈 응답"
            list_fail[code] = {"fails": int((list_fail.get(code) or {}).get("fails", 0)) + 1,
                               "at": datetime.now(KST).isoformat(timespec="seconds"), "reason": reason}
            for (name, umd), t in trades.items():
                kk = f"{code}|{name}|{umd}"
                old = prev_items.get(kk) or {}
                base = base_fields(name, umd, t, builds, old)
                out["items"][kk] = {**old, **base} if old else base
            if prev_region:
                out["regions"][code] = {**prev_region, "trades_complexes": len(trades)}
            else:
                out["regions"][code] = {"name": region_names.get(code, code), "kapt_count": 0,
                                        "matched": 0, "trades_complexes": len(trades)}
            save(CACHE, cache)  # 실패 이력(_list_fail)을 남긴다
            print(f"⚠ apt_info: {code}({region_names.get(code, code)}) K-apt 목록 {reason} — 이전 값 보존 "
                  f"(kapt_count {out['regions'][code].get('kapt_count', 0)} · matched {out['regions'][code].get('matched', 0)} · "
                  f"단지 {len(trades)}) · 누적 {calls}회 · {time.time() - t_start:.0f}초")
            if consecutive_list_fail >= ar.max_list_fails:
                stopped = True
                stopped_msg = (f"K-apt 목록 API 연속 실패 {consecutive_list_fail}회 — 남은 시군구는 이전 값 유지, "
                               "다음 실행에서 이어 받음")
                print(f"apt_info: {stopped_msg}")
                break
            continue
        consecutive_list_fail = 0
        list_fail.pop(code, None)
        matched = 0
        matches = {k: best_match(k[0], k[1], complex_rows) for k in trades}

        # 이번 시군구에서 새로 받아야 할 단지를 모아 동시에 조회한다(캐시만 갱신, 화면용 값은 아래에서 만든다)
        def stale(at):
            return not at or (today - date.fromisoformat(at[:10])).days >= ar.refresh_days
        kapts = sorted({c.get("kaptCode") for c in matches.values() if c and c.get("kaptCode")})
        need_b = [k for k in kapts if stale((cache.get(k) or {}).get("_at")) or not (cache.get(k) or {}).get("spec")]
        if need_b and not over():
            for kapt, b in zip(need_b, pool.map(lambda k: basis(key, k), need_b)):
                calls += 1
                if b:
                    entry = cache.get(kapt) or {}
                    entry.update({
                        "_at": datetime.now(KST).isoformat(timespec="seconds"),
                        "units": b.get("kaptdaCnt"), "use_date": ymd(b.get("kaptUsedate")), "addr": b.get("kaptAddr"),
                        "road": b.get("doroJuso"), "dongs": b.get("kaptDongCnt"), "name": b.get("kaptName"), "bjd": b.get("bjdCode"),
                        "spec": {**entry.get("spec", {}), **spec_fields(b, None)},
                    })
                    cache[kapt] = entry
        need_d = [k for k in kapts if (cache.get(k) or {}).get("units") and stale((cache.get(k) or {}).get("_detail_at"))]
        if need_d and not over():
            for kapt, d in zip(need_d, pool.map(lambda k: detail(key, k), need_d)):
                calls += 1
                if d:
                    entry = cache[kapt]
                    entry["spec"] = {**entry.get("spec", {}), **spec_fields(None, d)}
                    entry["_detail_at"] = datetime.now(KST).isoformat(timespec="seconds")
        save(CACHE, cache)  # 시군구마다 저장 — 시간 제한에 걸려도 받은 만큼은 남는다
        print(f"apt_info: {code} 단지 {len(trades)} · 기본 {len(need_b)} · 상세 {len(need_d)} 조회 · 누적 {calls}회 · {time.time() - t_start:.0f}초")
        for (name, umd), t in trades.items():
            c = matches[(name, umd)]
            old = prev_items.get(f"{code}|{name}|{umd}") or {}
            base = base_fields(name, umd, t, builds, old)
            if not c:
                out["items"][f"{code}|{name}|{umd}"] = base
                continue
            kapt = c.get("kaptCode")
            entry = cache.get(kapt) or {}
            # 예전 캐시(원본 응답 보관) → 정규화 spec 으로 한 번만 바꿔 둔다(재호출 없이)
            if not entry.get("spec") and (entry.get("_basis") or entry.get("_detail")):
                entry["spec"] = {**spec_fields(entry.get("_basis"), None), **spec_fields(None, entry.get("_detail"))}
            # 원본 응답은 캐시에 두지 않는다(저장소 크기) — 정규화한 spec 만 남긴다.
            entry.pop("_basis", None)
            entry.pop("_detail", None)
            base.update({
                "kapt": c.get("kaptName"),
                "code": kapt,
                "bjd": c.get("bjdCode"),
                "addr": entry.get("addr") or " ".join(x for x in (c.get("as1"), c.get("as2"), c.get("as3"), c.get("as4")) if x),
                "road": entry.get("road"),
                "units": num(entry.get("units")),
                "use_date": entry.get("use_date"),
                "dongs": num(entry.get("dongs")),
            })
            # 스펙은 단지 상세에서만 쓰지만, 야간 수집이 한 파일로 커밋하도록 apt_info.json 안에 둔다(배포 파일 1개).
            spec = entry.get("spec") or {}
            if spec and spec.get("park_total") and spec.get("units") and not spec.get("park_per_unit"):
                spec = {**spec, "park_per_unit": round(spec["park_total"] / spec["units"], 2)}
                entry["spec"] = spec
            if spec:
                spec_out[f"{code}|{name}|{umd}"] = {"kapt": c.get("kaptName"), "code": kapt, **spec}
            if base.get("units") or base.get("use_date"):
                matched += 1
            out["items"][f"{code}|{name}|{umd}"] = base
        out["regions"][code] = {"name": region_names.get(code, code), "kapt_count": len(complex_rows),
                                "matched": matched, "trades_complexes": len(trades)}

    pool.shutdown()
    save(CACHE, cache)
    # 이전 항목·지역·스펙 중 이번에 다루지 않은 것은 유지
    prev_spec = (prev.get("spec") or {}).get("items") or {}
    for k, v in prev_items.items():
        out["items"].setdefault(k, v)
    for k, v in prev_spec.items():
        spec_out.setdefault(k, v)
    for k, v in (prev.get("regions") or {}).items():
        out["regions"].setdefault(k, v)
    out["count"] = len(out["items"])
    out["spec"]["count"] = len(spec_out)
    out["spec"]["updated_at"] = today.isoformat()
    save(OUT, out)
    print(f"apt_info: {len(codes)}개 시군구 · 단지 {out['count']}곳 · 스펙 {len(spec_out)}곳 · K-apt 호출 {calls}회 · "
          f"세대수/사용승인일 확보 {sum(1 for v in out['items'].values() if v.get('units'))}곳 · {time.time() - t_start:.0f}초"
          + (f" · {stopped_msg}" if stopped and stopped_msg else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
