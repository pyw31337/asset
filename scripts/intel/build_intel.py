#!/usr/bin/env python3
"""
렛츠에셋 인텔리전스 — 받아 둔 실데이터만으로 만드는 가공 자료 (지어낸 숫자 없음 · RULE #75)

  python3 scripts/intel/build_intel.py

입력 (수집기가 만든 것)
  data/market/universe.json · snapshot.json   네이버 증권 전 종목 하루치 시세 · 일봉 지표 (collect_universe / collect_market)
  data/realestate/apt/*.json · summary.json    국토교통부 아파트 매매 실거래가 (collect_apt_trades)
  data/dart/holders · disclosures              금융감독원 DART 최대주주 현황 · 공시 목록 (collect_dart)
결과 (data/intel/ — 커밋한다: 매일 쌓이는 기록)
  rich_list.json        상장주식 평가액 순위 = DART 최대주주·특수관계인 보유 주식 × 전일 종가
  people_photos.json    인물 사진(위키데이터 P18 · 위키미디어 공용) 캐시 — 맞는 사람을 못 찾으면 사진 없음
  prime_land.json       전국 최고가 거래 · 신고가 거래 · 시도별 평당가 상위 단지
  disclosures.json      최근 주요 공시 (최대주주 변경 · 대량보유 · 임원 소유 · 합병 · 공개매수 · 자사주 …)
  stories/<날짜>.json    그날의 이야기 (최소 1편 · 모든 수치에 출처)
  stories/index.json    전체 이야기 목록 (최신순)
"""
from __future__ import annotations

import argparse
import json
import os
import re
import statistics
import time
import unicodedata
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
D = ROOT / "data"
OUT = D / "intel"
KST = timezone(timedelta(hours=9))
NOW = datetime.now(KST)
TODAY = NOW.date()
PYEONG = 3.305785
stats = {"wikidata_calls": 0, "wikidata_failed": 0}

# 렛츠피플 공개 배포분 — 부자 300명을 프로필(person.html?id=…)로 잇고, 종목코드가 같은 기업·단체(org.html?id=…)를 찾는다.
PEOPLE_BASE = os.environ.get("PEOPLE_BASE", "https://pyw31337.github.io/people/").rstrip("/") + "/"
PEOPLE_UA = "LetsAsset/1.0 (public data collector; +https://pyw31337.github.io/asset/)"
PEOPLE_CACHE = D / "cache" / "people"
PEOPLE_EXACT_BUCKETS = 256  # people/scripts/build_public_site.py: EXACT_BUCKETS
# 부자 목록은 기업·주식을 쥔 사람이다. 이름이 같아도 배우·가수·정치인 같은 다른 직업이면 동명이인으로 보고 잇지 않는다.
BIZ_ROLE = re.compile(r"기업인|기업가|경영인|사업가|회장|부회장|사장|대표이사|대표|창업|의장|총수|CEO|business|executive|entrepreneur|chairman|billionaire|오너", re.I)


def load(p: Path, default=None):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def save(p: Path, obj, indent=None):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=indent, separators=None if indent else (",", ":")), encoding="utf-8")


def eok(man: float) -> str:
    """만원 → 'N억 M만'"""
    man = int(round(man))
    e, r = divmod(man, 10000)
    return f"{e}억{f' {r:,}만' if r else ''}" if e else f"{r:,}만"


def won(v: float) -> str:
    """원 → '12.3조' / '4,560억'"""
    if v >= 1e12:
        return f"{v / 1e12:.1f}조"
    return f"{v / 1e8:,.0f}억"


# ── 시세 ──
UNI = load(D / "market" / "universe.json", {"items": []})
KRP = {x[0]: x for x in UNI["items"] if x[2] in ("KOSPI", "KOSDAQ")}
SNAP = load(D / "market" / "snapshot.json", {"items": []})
NV = "https://m.stock.naver.com/domestic/stock/"

INST = re.compile(r"(주식회사|\(주\)|㈜|재단|공단|은행|증권|보험|생명|화재|투자|자산운용|펀드|조합|공사|협회|학교|법인|홀딩스|지주|그룹|캐피탈|파트너스|인베스트|신탁|기금|회사|Co\.|Ltd|Inc|LLC|L\.P|Fund|Bank|Trust|Holdings|Limited|Corporation)", re.I)
PERSON = re.compile(r"^[가-힣]{2,5}$")


CORP_NAMES = {x[1].replace(" ", "") for x in KRP.values()} | {x[1] for x in KRP.values()}
CORP_SUFFIX = r"(물산|전자|자동차|모비스|건설|화학|제약|바이오|중공업|산업|상사|통신|에너지|증권|생명|화재|카드|캐피탈|제철|철강|해운|항공|식품|유통|홀딩스|지주|그룹|엔터|게임|미디어|반도체|디스플레이|전기|기공|정밀|시스템|솔루션|테크|랩스|코퍼|인터내셔널|글로벌|이앤씨|건영|개발|문화|학원|병원|의료)$"


def price_for(code: str, knd: str):
    """보통주 = 종목코드, 우선주 = 끝자리 5 (예: 005930 → 005935)"""
    if "우" in knd and code[:-1] + "5" in KRP:
        return KRP[code[:-1] + "5"]
    if "우" in knd:
        return None
    return KRP.get(code)


def dps_of(code: str, knd: str):
    """DART 배당: 주당 현금배당금(원) 당기 — 보통주/우선주"""
    d = load(D / "dart" / "dividends" / f"{code}.json", {})
    want = "우선주" if "우" in knd else "보통주"
    for se, sk, th, *_ in d.get("rows", []):
        if "주당" in se and "현금배당금" in se and (sk == want or (not sk and want == "보통주")):
            try:
                return float(th.replace(",", "")), d.get("bsns_year")
            except ValueError:
                return None, None
    return None, None


def latest_insider(code: str, name: str):
    """임원·주요주주 소유 보고(elestock)에서 같은 사람의 가장 최근 보고 [접수일, 보유 수]"""
    for r in load(D / "dart" / "insider" / f"{code}.json", {}).get("rows", []):
        if r[1] == name and r[5]:
            return r[0], r[5]
    return None, None


def rich_list():
    hd = D / "dart" / "holders"
    people: dict[str, dict] = {}
    files = sorted(hd.glob("*.json")) if hd.exists() else []
    for p in files:
        h = load(p, {})
        code = p.stem
        for nm, rel, knd, shares, pct in h.get("rows", []):
            # 개인만: 관계가 계열회사·법인·재단이거나 이름이 상장사·회사 이름이면 제외 (삼성물산·현대모비스 같은 계열사 주주)
            if not shares or not PERSON.match(nm) or INST.search(nm) or re.search(r"계열|회사|법인|재단|기금|조합|공단", rel or "") \
                    or nm in CORP_NAMES or re.search(CORP_SUFFIX, nm):
                continue
            px = price_for(code, knd)
            if not px or not px[4]:
                continue
            val = shares * px[4]
            prev = px[4] / (1 + (px[5] or 0) / 100)
            per = people.setdefault(nm, {"name": nm, "value": 0.0, "prev": 0.0, "holdings": []})
            per["value"] += val
            per["prev"] += shares * prev
            dps, dyear = dps_of(code, knd or "보통주")
            ld, ls = latest_insider(code, nm) if "우" not in (knd or "") else (None, None)
            per["holdings"].append({"code": px[0], "corp": h.get("corp_name"), "kind": knd or "보통주", "shares": shares, "pct": pct, "relation": rel,
                                    "value_krw": round(val), "price": px[4], "report": f"{h.get('bsns_year')}-{h.get('reprt_code')}", "rcept_no": h.get("rcept_no"), "naver": NV + px[0],
                                    "dps": dps, "dividend_krw": round(dps * shares) if dps else None, "dividend_year": dyear,
                                    # 교차 확인: 정기보고서 최대주주 현황 vs 가장 최근 임원·주요주주 소유 보고 (보고서 이후 사고팔았는지)
                                    "check_insider": {"date": ld, "shares": ls, "same": ls == shares} if ls else None})
    ranked = sorted(people.values(), key=lambda x: -x["value"])[:300]
    for i, r in enumerate(ranked, 1):
        r["rank"] = i
        r["value_krw"] = round(r.pop("value"))
        prev = r.pop("prev")
        r["chg1d_krw"] = round(r["value_krw"] - prev)
        r["chg1d_pct"] = round((r["value_krw"] / prev - 1) * 100, 2) if prev else None
        r["holdings"].sort(key=lambda x: -x["value_krw"])
        r["top_corp"] = r["holdings"][0]["corp"]
        divs = [h["dividend_krw"] for h in r["holdings"] if h["dividend_krw"]]
        r["dividend_krw"] = sum(divs) if divs else None
        chk = [h["check_insider"] for h in r["holdings"] if h["check_insider"]]
        r["verified"] = {"insider_reports": len(chk), "insider_matches": sum(1 for c in chk if c["same"]), "photo_match": None}
        # 동명이인일 수 있음: 회사가 여럿이면서 관계가 '본인'인 곳이 둘 이상이면 표시
        r["homonym_risk"] = len({h["corp"] for h in r["holdings"] if h["relation"] == "본인"}) > 1
    return ranked, len(files)


# ── 인물 사진: 위키데이터 (렛츠피플도 같은 출처) ──
BIZ = ("기업인", "경영인", "사업가", "회장", "부회장", "사장", "대표", "창업", "의장", "총수", "CEO", "business", "executive", "entrepreneur", "chairman")


def wikidata(names: list[str]) -> dict:
    vals = " ".join(f'"{n}"@ko' for n in names)
    q = f"""SELECT ?item ?l ?desc ?img WHERE {{ VALUES ?l {{ {vals} }} ?item rdfs:label ?l; wdt:P31 wd:Q5.
      OPTIONAL {{ ?item wdt:P18 ?img }} OPTIONAL {{ ?item schema:description ?desc FILTER(lang(?desc)="ko") }} }}"""
    url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": q, "format": "json"})
    stats["wikidata_calls"] += 1
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "LetsAsset/1.0 (public data collector)"}), timeout=60) as r:
            rows = json.loads(r.read())["results"]["bindings"]
    except Exception:  # noqa: BLE001
        stats["wikidata_failed"] += 1
        return {}
    out: dict[str, list] = {}
    for b in rows:
        out.setdefault(b["l"]["value"], []).append({"qid": b["item"]["value"].rsplit("/", 1)[1], "desc": b.get("desc", {}).get("value", ""), "img": b.get("img", {}).get("value", "")})
    return out


def photos(ranked):
    cache = load(OUT / "people_photos.json", {})
    todo = [r for r in ranked[:150] if r["name"] not in cache or (NOW - datetime.fromisoformat(cache[r["name"]]["checked_at"])).days > 30]
    for i in range(0, len(todo), 25):
        batch = todo[i:i + 25]
        found = wikidata([r["name"] for r in batch])
        for r in batch:
            corps = [h["corp"] for h in r["holdings"]]
            cands = found.get(r["name"], [])
            # 회사 이름이 설명에 나오면 가장 확실, 아니면 기업인 설명이 하나뿐일 때만 채택
            best = [c for c in cands if any(cp and cp[:2] in c["desc"] for cp in corps)]
            if not best:
                biz = [c for c in cands if any(k in c["desc"] for k in BIZ)]
                best = biz if len(biz) == 1 else []
            c = best[0] if best else None
            cache[r["name"]] = {"checked_at": NOW.isoformat(timespec="seconds"), "qid": c["qid"] if c else None,
                                "photo": (c["img"].replace("http://", "https://") + "?width=320") if c and c["img"] else None,
                                "desc": c["desc"] if c else None, "match": "corp" if c and any(cp and cp[:2] in c["desc"] for cp in corps) else ("biz" if c else None)}
        time.sleep(1)
    save(OUT / "people_photos.json", cache, indent=1)
    for r in ranked:
        ph = cache.get(r["name"]) or {}
        r["photo"] = ph.get("photo")
        r["wikidata"] = f"https://www.wikidata.org/wiki/{ph['qid']}" if ph.get("qid") else None
        r["desc"] = ph.get("desc")
        if r.get("verified") is not None:
            r["verified"]["photo_match"] = ph.get("match")
    return sum(1 for r in ranked if r.get("photo"))


# ── 렛츠피플 프로필 연결 (부자 300 → person.html?id=…) ──
def people_name_key(value: str) -> str:
    """렛츠피플 이름 색인의 키 — NFKC · 소문자 · 공백 정리 (build_public_site.py: search_text와 같은 규칙)."""
    return " ".join(unicodedata.normalize("NFKC", str(value or "")).lower().split())


def people_exact_bucket(key: str) -> str:
    """렛츠피플 data/search/exact/<hh>.json 샤드 번호 (build_public_site.py: exact_bucket과 같은 해시)."""
    number = 0
    for char in key:
        number = (number * 31 + ord(char)) % PEOPLE_EXACT_BUCKETS
    return f"{number:02x}"


def people_get(rel: str, cache_days: float = 1.0, offline: bool = False):
    """렛츠피플 공개 파일을 읽는다. 받은 파일은 data/cache/people/(커밋 안 함)에 두고, 실패하면 지난 저장본을 쓴다."""
    cp = PEOPLE_CACHE / rel.replace("/", "_")
    fresh = bool(cp.exists()) and time.time() - cp.stat().st_mtime < cache_days * 86400
    if offline or fresh:
        try:
            return json.loads(cp.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            if offline:
                return None
    try:
        req = urllib.request.Request(PEOPLE_BASE + rel, headers={"User-Agent": PEOPLE_UA})
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
        cp.parent.mkdir(parents=True, exist_ok=True)
        cp.write_bytes(raw)
        return json.loads(raw)
    except Exception:  # noqa: BLE001 — 렛츠피플 파일을 못 읽어도 부자 순위는 그대로 낸다
        try:
            return json.loads(cp.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None


def people_exact_rows(name: str, offline: bool = False) -> list:
    """정확히 같은 이름의 렛츠피플 프로필 행들 — [id, 이름, 분류, 별칭, 설명, 학력, 출생지, …]."""
    key = people_name_key(name)
    if not key:
        return []
    table = people_get(f"data/search/exact/{people_exact_bucket(key)}.json", offline=offline)
    return (table or {}).get(key) or []


def people_profile_url(person_id: str) -> str:
    return PEOPLE_BASE + "person.html?id=" + urllib.parse.quote(person_id)


def people_search_url(name: str) -> str:
    return PEOPLE_BASE + "people.html?q=" + urllib.parse.quote(name)


def resolve_people_ids(ranked: list, offline: bool = False) -> dict:
    """부자 순위의 각 인물 → 렛츠피플 프로필 ID (person_id · people_url).
    ① 위키데이터 QID가 렛츠피플 이름 색인에 그 프로필로 있으면 wd-Q…
    ② 없으면 정확 일치 후보가 '한 명'이고 그 사람이 기업인일 때만 그 ID
    ③ 동명이인(후보 둘 이상)·다른 직업(배우·가수·정치인 등)·이름 미등재는 고르지 않고 검색(?q=) 폴백."""
    counts = {"wikidata": 0, "exact": 0, "ambiguous": 0, "role_mismatch": 0, "not_found": 0}
    for r in ranked:
        name = r.get("name") or ""
        rows = people_exact_rows(name, offline=offline)
        ids = list(dict.fromkeys(str(row[0]) for row in rows if row and row[0]))
        qid = str(r.get("wikidata") or "").rsplit("/", 1)[-1]
        person_id = None
        if qid and re.fullmatch(r"Q[1-9]\d*", qid) and "wd-" + qid in ids:
            person_id = "wd-" + qid
            counts["wikidata"] += 1
        elif len(ids) == 1:
            row = next(row for row in rows if str(row[0]) == ids[0])
            category = row[2] if len(row) > 2 else ""
            description = row[4] if len(row) > 4 else ""
            if not r.get("homonym_risk") and (category == "business" or BIZ_ROLE.search(description or "")):
                person_id = ids[0]
                counts["exact"] += 1
            else:
                counts["role_mismatch"] += 1
        elif len(ids) > 1:
            counts["ambiguous"] += 1
        else:
            counts["not_found"] += 1
        r["person_id"] = person_id
        r["people_url"] = people_profile_url(person_id) if person_id else people_search_url(name)
    counts["resolved"] = counts["wikidata"] + counts["exact"]
    counts["fallback"] = counts["ambiguous"] + counts["role_mismatch"] + counts["not_found"]
    return counts


# ── 렛츠피플 기업·단체 ←→ 상장 종목 (종목코드로 잇는다) ──
def stock_symbols(universe_items: list | None = None) -> dict:
    """국내 상장 주식: 6자리 종목코드 → 렛츠에셋 종목 키 (KOSPI .KS · KOSDAQ .KQ)."""
    items = universe_items if universe_items is not None else UNI.get("items", [])
    out = {}
    for row in items:
        if not isinstance(row, (list, tuple)) or len(row) < 4:
            continue
        code, market, kind = row[0], row[2], row[3]
        if market in ("KOSPI", "KOSDAQ") and kind == "stock":
            out[str(code)] = f"{code}{'.KQ' if market == 'KOSDAQ' else '.KS'}"
    return out


def people_org_links(universe_items: list | None = None, org_index: dict | None = None) -> dict | None:
    """종목코드가 같은 렛츠피플 기업·단체(org.html?id=org-…) 지도 → 종목 상세의 '렛츠피플 기업 정보' 링크.
    유니버스나 렛츠피플 색인이 없으면 None을 돌려주고, 부르는 쪽은 커밋해 둔 지난 지도를 그대로 둔다."""
    symbols = stock_symbols(universe_items)
    idx = org_index if org_index is not None else people_get("data/orgs/index.json")
    if not symbols or not idx:
        return None
    items = {}
    for org in idx.get("orgs") or []:
        code = str(org.get("stock_code") or "")
        if code and code in symbols and org.get("id"):
            items[code] = {"id": org["id"], "name": org.get("name") or "", "symbol": symbols[code]}
    return {"schema": "lets.asset_people_orgs.v1", "updated_at": NOW.isoformat(timespec="seconds"),
            "source": PEOPLE_BASE + "data/orgs/index.json", "count": len(items), "items": items}


# ── 부동산 ──
def prime_land():
    summ = load(D / "realestate" / "summary.json", {"regions": []})
    regs = {r["code"]: r for r in summ.get("regions", [])}
    ad = D / "realestate" / "apt"
    trades, records = [], []
    by_cplx = []
    d90 = (TODAY - timedelta(days=92)).isoformat()
    d30 = (TODAY - timedelta(days=31)).isoformat()
    for p in sorted(ad.glob("*.json")) if ad.exists() else []:
        code = p.stem
        reg = regs.get(code, {})
        label = f"{reg.get('group_label', '')} {reg.get('name', code)}".strip()
        cplx: dict[tuple, list] = {}  # 이름이 같은 다른 단지(법정동이 다름)를 섞지 않는다 — 섞으면 가짜 신고가가 난다
        for apt, rows in load(p, {}).items():
            for r in rows:
                if not r[4]:  # [일, 전용, 층, 거래가(만원), 해제, 동, 법정동]
                    cplx.setdefault((apt, r[6]), []).append(r)
        for (apt, umd), ok in cplx.items():
            for r in ok:
                if r[0] >= d90:
                    trades.append({"date": r[0], "apt": apt, "region": label, "code": code, "umd": umd, "area": r[1], "floor": r[2], "price_man": r[3]})
            # 신고가: 같은 면적(소수점 버림)에서 이전 모든 거래보다 높은 최근 30일 거래
            by_area: dict[int, list] = {}
            for r in ok:
                by_area.setdefault(int(r[1]), []).append(r)
            for a, rs in by_area.items():
                rs.sort()
                for i, r in enumerate(rs):
                    if r[0] >= d30 and i >= 3:
                        prev_max = max(x[3] for x in rs[:i])
                        if r[3] > prev_max:
                            records.append({"date": r[0], "apt": apt, "region": label, "code": code, "umd": umd, "area": r[1], "floor": r[2],
                                            "price_man": r[3], "prev_max_man": prev_max, "jump_pct": round((r[3] / prev_max - 1) * 100, 1), "prior_trades": i})
            recent = [r for r in ok if r[0] >= d90 and r[1] > 0]
            if len(recent) >= 3:
                by_cplx.append({"apt": apt, "region": label, "group": reg.get("group_label", ""), "code": code, "umd": umd,
                                "ppy_man": round(statistics.median(r[3] / (r[1] / PYEONG) for r in recent)), "n": len(recent)})
    land = lambda a: "https://m.land.naver.com/search/result/" + urllib.parse.quote(a)  # noqa: E731
    for x in trades + records + by_cplx:
        x["naver_land"] = land(x["apt"])
    top_by_group = {}
    for c in sorted(by_cplx, key=lambda x: -x["ppy_man"]):
        top_by_group.setdefault(c["group"], [])
        if len(top_by_group[c["group"]]) < 10:
            top_by_group[c["group"]].append(c)
    return {"updated_at": NOW.isoformat(timespec="seconds"), "source": "국토교통부 아파트 매매 실거래가 (공공데이터포털)",
            "note": "해제 거래 제외 · 거래가 단위 만원 · 평당 = 전용 3.3㎡ · 신고가 = 같은 단지·같은 전용면적에서 그 전 모든 거래(3건 이상)보다 높은 최근 30일 거래",
            "top_trades_90d": sorted(trades, key=lambda x: -x["price_man"])[:100],
            "record_highs_30d": sorted(records, key=lambda x: (x["date"], x["price_man"]), reverse=True)[:200],
            "top_ppy_by_sido": top_by_group, "regions_with_data": sum(1 for r in regs.values() if r.get("months"))}


# ── 공시 ──
KEY_DISC = [("최대주주변경", "최대주주 변경"), ("주식등의대량보유상황보고서", "5% 대량보유"), ("임원ㆍ주요주주특정증권등소유상황보고서", "임원·주요주주 소유 변동"),
            ("공개매수", "공개매수"), ("합병", "합병"), ("분할", "분할"), ("자기주식취득", "자사주 취득"), ("자기주식처분", "자사주 처분"), ("자기주식소각", "자사주 소각"),
            ("유상증자", "유상증자"), ("무상증자", "무상증자"), ("영업정지", "영업정지"), ("소송", "소송"), ("횡령", "횡령·배임"), ("배임", "횡령·배임"),
            ("상장폐지", "상장폐지"), ("감자", "감자"), ("단일판매ㆍ공급계약", "대규모 공급계약"), ("현금ㆍ현물배당", "배당")]


def disclosures():
    dd = D / "dart" / "disclosures"
    out = []
    for p in sorted(dd.glob("*.json"), reverse=True)[:7] if dd.exists() else []:
        for rno, corp, sc, cls, rpt, flr, dt, rm in load(p, []):
            tag = next((t for k, t in KEY_DISC if k in rpt.replace(" ", "")), None)
            if not tag or cls not in ("Y", "K"):
                continue
            px = KRP.get(sc)
            out.append({"rcept_no": rno, "date": dt, "corp": corp, "code": sc, "market": {"Y": "KOSPI", "K": "KOSDAQ"}[cls], "report": rpt, "tag": tag,
                        "filer": flr, "cap_krw": round(px[6] * 1e8) if px and px[6] else None,
                        "url": f"https://dart.fss.or.kr/dsaf001/main.do?rcpNo={rno}", "naver": NV + sc if sc else None})
    out.sort(key=lambda x: (x["date"], x["cap_krw"] or 0), reverse=True)
    return out


# ── 임원·주요주주 매매 · 5% 대량보유 ──
def insider():
    out_i, out_m = [], []
    since = (TODAY - timedelta(days=45)).isoformat()
    for kind, dest in (("insider", out_i), ("major", out_m)):
        dd = D / "dart" / kind
        for p in sorted(dd.glob("*.json")) if dd.exists() else []:
            h = load(p, {})
            px = KRP.get(p.stem)
            for r in h.get("rows", []):
                dt = (r[0] or "")
                dt = f"{dt[:4]}-{dt[4:6]}-{dt[6:8]}" if len(dt) == 8 and "-" not in dt else dt
                if dt < since:
                    continue
                if kind == "insider":
                    chg = r[6]
                    if not chg:
                        continue
                    dest.append({"date": dt, "code": p.stem, "corp": h.get("corp_name"), "reporter": r[1], "position": r[2], "registered": r[3], "major_holder": r[4],
                                 "shares_after": r[5], "change": chg, "pct_after": r[7], "pct_change": r[8], "value_krw": round(chg * px[4]) if px and px[4] else None,
                                 "url": f"https://dart.fss.or.kr/dsaf001/main.do?rcpNo={r[9]}", "naver": NV + p.stem})
                else:
                    dest.append({"date": dt, "code": p.stem, "corp": h.get("corp_name"), "reporter": r[1], "type": r[2], "shares": r[3], "change": r[4], "pct": r[5],
                                 "pct_change": r[6], "reason": r[7], "url": f"https://dart.fss.or.kr/dsaf001/main.do?rcpNo={r[8]}", "naver": NV + p.stem})
    out_i.sort(key=lambda x: (x["date"], abs(x["value_krw"] or 0)), reverse=True)
    out_m.sort(key=lambda x: (x["date"], abs(x["pct_change"] or 0)), reverse=True)
    return out_i, out_m


# ── 그날의 이야기 ──
def stories(ranked, land, disc, ins=(), maj=()):
    day = TODAY.isoformat()
    S = []

    def add(kind, title, lede, facts, entities, sources, score):
        S.append({"id": f"{day}-{kind}-{len(S) + 1}", "date": day, "kind": kind, "title": title, "lede": lede, "facts": facts,
                  "entities": entities, "sources": sources, "score": round(score, 2), "generated_at": NOW.isoformat(timespec="seconds")})

    src_mk = {"name": "네이버 증권 (전 종목 하루치 시세)", "url": "https://m.stock.naver.com"}
    big = [x for x in KRP.values() if x[3] == "stock" and (x[6] or 0) >= 10000 and x[5] is not None]  # 시총 1조 이상
    if big:
        up = max(big, key=lambda x: x[5])
        dn = min(big, key=lambda x: x[5])
        ups = sum(1 for x in KRP.values() if (x[5] or 0) > 0)
        dns = sum(1 for x in KRP.values() if (x[5] or 0) < 0)
        add("market", f"시총 1조 이상 {len(big)}개 중 가장 많이 오른 {up[1]}({up[5]:+.2f}%), 가장 많이 내린 {dn[1]}({dn[5]:+.2f}%)",
            f"국내 상장 {len(KRP):,}종목 중 오른 종목 {ups:,}개, 내린 종목 {dns:,}개입니다. 시가총액 1조 원 이상 대형주에서는 {up[1]}이(가) {up[5]:+.2f}%로 가장 많이 올랐고 {dn[1]}이(가) {dn[5]:+.2f}%로 가장 많이 내렸습니다.",
            [{"label": up[1], "value": f"{up[4]:,.0f}원 ({up[5]:+.2f}%)"}, {"label": dn[1], "value": f"{dn[4]:,.0f}원 ({dn[5]:+.2f}%)"}, {"label": "오른·내린 종목", "value": f"{ups:,} / {dns:,}"}],
            [{"type": "stock", "code": up[0], "name": up[1], "naver": NV + up[0]}, {"type": "stock", "code": dn[0], "name": dn[1], "naver": NV + dn[0]}],
            [src_mk], 1 + abs(up[5]) / 10 + abs(dn[5]) / 10)
    closed = [x for x in SNAP.get("items", []) if x.get("quote_status") in ("closed", "previous")]
    def yahoo(x):
        sym = urllib.parse.quote(x["y"], safe="")
        return {"name": f"Yahoo Finance · {x['name']}", "url": f"https://finance.yahoo.com/quote/{sym}/history/"}

    hi = [x for x in closed if x.get("offhi52") == 0 and (x.get("n") or 0) >= 200
          and x.get("group") in ("kr_stock", "us_stock", "kr_index", "us_index", "commodity", "etf")]
    if hi:
        add("market", f"최근 일봉이 52주 고점에 닿은 자산 {len(hi)}개",
            "수집한 마감 일봉에서 현재 값이 표시상 52주 고점과 같은 자산입니다. 자산별 거래일이 다를 수 있습니다.",
            [{"label": x["name"], "value": f"{x['last']:,.2f} · {x['asof']}"} for x in hi[:8]],
            [{"type": "symbol", "code": x["y"], "name": x["name"]} for x in hi[:8]],
            [yahoo(x) for x in hi[:8]], 1.2 + len(hi) / 20)
    big_mv = [x for x in closed if x.get("group") in ("commodity", "fx", "crypto", "rate")
              and x.get("chg1d") is not None and abs(x["chg1d"]) >= 1.5]
    for x in sorted(big_mv, key=lambda x: -abs(x["chg1d"]))[:2]:
        add("macro", f"{x['name']} 일봉 {x['chg1d']:+.2f}%",
            f"{x['asof']} 마감 일봉이 직전 일봉 대비 {x['chg1d']:+.2f}% 움직였습니다.",
            [{"label": "일봉", "value": f"{x['last']:,.2f} {x.get('unit') or ''}"}],
            [{"type": "symbol", "code": x["y"], "name": x["name"]}], [yahoo(x)], 1 + abs(x["chg1d"]) / 3)
    if ranked:
        top = ranked[:50]
        mv = max(top, key=lambda r: abs(r["chg1d_krw"]))
        add("wealth", f"상장주식 부자 1위 {ranked[0]['name']} {won(ranked[0]['value_krw'])} · 오늘 가장 크게 움직인 {mv['name']} {'+' if mv['chg1d_krw'] >= 0 else '-'}{won(abs(mv['chg1d_krw']))}",
            f"DART 최대주주 현황의 보유 주식에 네이버 증권 수집 가격을 곱한 상장주식 평가액 기준입니다. 상위 50명 가운데 {mv['name']}({mv['top_corp']} 등)의 평가액이 하루 {mv['chg1d_pct']:+.2f}% 변했습니다.",
            [{"label": f"{r['rank']}위 {r['name']}", "value": f"{won(r['value_krw'])} ({r['top_corp']})"} for r in ranked[:5]],
            [{"type": "person", "name": r["name"]} for r in ranked[:5]],
            [{"name": "금융감독원 DART 최대주주 현황", "url": "https://opendart.fss.or.kr"}, src_mk], 1.1 + abs(mv["chg1d_pct"] or 0) / 5)
    rec = [r for r in land.get("record_highs_30d", []) if r["date"] >= (TODAY - timedelta(days=10)).isoformat()]
    if rec:
        b = max(rec, key=lambda r: r["price_man"])
        j = max(rec, key=lambda r: r["jump_pct"])
        add("land", f"최근 열흘 아파트 신고가 {len(rec)}건 — 최고 {b['apt']} {eok(b['price_man'])}",
            f"국토교통부 실거래가 신고 기준으로 최근 열흘 동안 같은 단지·같은 면적의 이전 최고가를 넘은 거래가 {len(rec)}건 신고됐습니다. 가장 비싼 거래는 {b['region']} {b['apt']} 전용 {b['area']}㎡({eok(b['price_man'])}), 가장 크게 뛴 거래는 {j['region']} {j['apt']}(이전 최고가 대비 {j['jump_pct']:+.1f}%)입니다.",
            [{"label": f"{r['apt']} {r['area']}㎡", "value": f"{eok(r['price_man'])} (이전 {eok(r['prev_max_man'])})"} for r in sorted(rec, key=lambda r: -r["price_man"])[:6]],
            [{"type": "apt", "name": r["apt"], "region": r["region"], "naver_land": r["naver_land"]} for r in rec[:6]],
            [{"name": "국토교통부 아파트 매매 실거래가", "url": "https://rt.molit.go.kr"}], 1 + len(rec) / 100)
    tt = land.get("top_trades_90d", [])[:1]
    if tt:
        t = tt[0]
        add("land", f"수집된 최근 3개월 아파트 최고가: {t['region']} {t['apt']} {eok(t['price_man'])}",
            f"수집된 지역의 최근 3개월 신고 거래 가운데 가장 비싼 거래는 {t['date']} {t['region']} {t['umd']} {t['apt']} 전용 {t['area']}㎡ {t['floor']}층, {eok(t['price_man'])}입니다.",
            [{"label": f"{x['apt']} {x['area']}㎡", "value": f"{eok(x['price_man'])} · {x['region']}"} for x in land["top_trades_90d"][:6]],
            [{"type": "apt", "name": t["apt"], "region": t["region"], "naver_land": t["naver_land"]}],
            [{"name": "국토교통부 아파트 매매 실거래가", "url": "https://rt.molit.go.kr"}], 0.9)
    recent_disc = [x for x in disc if x["date"] >= (TODAY - timedelta(days=3)).strftime("%Y%m%d")]
    for tag in ("최대주주 변경", "공개매수", "합병", "5% 대량보유", "횡령·배임"):
        xs = [x for x in recent_disc if x["tag"] == tag]
        if not xs:
            continue
        xs.sort(key=lambda x: -(x["cap_krw"] or 0))
        add("disclosure", f"{tag} 공시 {len(xs)}건 — {', '.join(x['corp'] for x in xs[:3])}",
            f"최근 사흘 동안 금융감독원 전자공시에 '{tag}' 공시가 {len(xs)}건 올라왔습니다. 시가총액이 큰 순서로 {', '.join(x['corp'] for x in xs[:3])}입니다.",
            [{"label": x["corp"], "value": f"{x['report']} ({x['date'][:4]}.{x['date'][4:6]}.{x['date'][6:]})"} for x in xs[:6]],
            [{"type": "stock", "code": x["code"], "name": x["corp"], "naver": x["naver"], "dart": x["url"]} for x in xs[:6]],
            [{"name": "금융감독원 전자공시 DART", "url": "https://dart.fss.or.kr"}], 1 + len(xs) / 20 + (1 if tag in ("최대주주 변경", "공개매수") else 0))
    wk = (TODAY - timedelta(days=7)).isoformat()
    bigtr = [x for x in ins if x["date"] >= wk and x["value_krw"] and abs(x["value_krw"]) >= 1e9]
    if bigtr:
        buys = sorted((x for x in bigtr if x["change"] > 0), key=lambda x: -x["value_krw"])
        sells = sorted((x for x in bigtr if x["change"] < 0), key=lambda x: x["value_krw"])
        lead = (buys or sells)[0]
        add("insider", f"최근 1주 임원·주요주주 10억 원 이상 매매 {len(bigtr)}건 — 매수 {len(buys)} · 매도 {len(sells)}",
            f"DART 임원·주요주주 특정증권 소유 보고 기준으로 최근 1주 동안 평가액 10억 원이 넘는 지분 변동이 {len(bigtr)}건 보고됐습니다. 가장 큰 건은 {lead['corp']} {lead['reporter']}({lead['position'] or '주요주주'})의 {'매수' if lead['change'] > 0 else '매도'} {abs(lead['change']):,}주(약 {won(abs(lead['value_krw']))})입니다.",
            [{"label": f"{x['corp']} {x['reporter']}", "value": f"{'+' if x['change'] > 0 else ''}{x['change']:,}주 · 약 {won(abs(x['value_krw']))} ({x['date']})"} for x in (buys[:3] + sells[:3])],
            [{"type": "stock", "code": x["code"], "name": x["corp"], "naver": x["naver"], "dart": x["url"]} for x in (buys[:3] + sells[:3])],
            [{"name": "금융감독원 DART 임원·주요주주 소유 보고", "url": "https://dart.fss.or.kr"}, src_mk], 1.3 + len(bigtr) / 30)
    mj = [x for x in maj if x["date"] >= wk and x["pct_change"] and abs(x["pct_change"]) >= 1]
    if mj:
        who = ", ".join("{}({})".format(x["corp"], x["reporter"]) for x in mj[:3])
        add("insider", f"최근 1주 5% 대량보유 지분 1%p 이상 변동 {len(mj)}건 — {who}",
            f"5% 이상 대주주가 지분을 1%p 넘게 늘리거나 줄인 보고가 최근 1주 {len(mj)}건입니다.",
            [{"label": f"{x['corp']} · {x['reporter']}", "value": f"{x['pct']}% ({x['pct_change']:+.2f}%p) {x['date']}"} for x in mj[:6]],
            [{"type": "stock", "code": x["code"], "name": x["corp"], "naver": x["naver"], "dart": x["url"]} for x in mj[:6]],
            [{"name": "금융감독원 DART 주식 등의 대량보유 상황 보고", "url": "https://dart.fss.or.kr"}], 1.2 + len(mj) / 30)
    S.sort(key=lambda s: -s["score"])
    return S


# ── 재무 지표 (DART 주요 계정 × 시가총액) ──
def fundamentals():
    fd = D / "dart" / "financials"
    files = {p.stem: load(p, {}) for p in sorted(fd.glob("*.json"))} if fd.exists() else {}
    annual = max((k for k in files if k.endswith("_11011")), default=None)
    quarters = sorted((k for k in files if not k.endswith("_11011")), reverse=True)
    qcur = quarters[0] if quarters else None
    qprev = next((k for k in quarters[1:] if k.split("_")[1] == (qcur or "_").split("_")[1]), None)

    def acct(key, sc, name, idx=0):
        c = (files.get(key) or {}).get("corps", {}).get(sc)
        if not c:
            return None, None
        for fs in ("CFS", "OFS"):
            v = c.get(fs, {}).get(name)
            if v and v[idx] is not None:
                return v[idx], fs
        return None, None
    out = []
    for sc, x in KRP.items():
        if x[3] != "stock" or not x[6]:
            continue
        cap = x[6] * 1e8  # 억원 → 원
        rev, fs = acct(annual, sc, "revenue") if annual else (None, None)
        op, _ = acct(annual, sc, "op") if annual else (None, None)
        net, _ = acct(annual, sc, "net") if annual else (None, None)
        eq, _ = acct(annual, sc, "equity") if annual else (None, None)
        li, _ = acct(annual, sc, "liabilities") if annual else (None, None)
        if rev is None and net is None and eq is None:
            continue
        # 최신 분기 누적 vs 작년 같은 분기 누적 (매출·영업이익 증가율)
        qr, _ = acct(qcur, sc, "revenue", 1) if qcur else (None, None)
        qr0, _ = acct(qprev, sc, "revenue", 1) if qprev else (None, None)
        qo, _ = acct(qcur, sc, "op", 1) if qcur else (None, None)
        qo0, _ = acct(qprev, sc, "op", 1) if qprev else (None, None)
        g = lambda a, b: round((a / b - 1) * 100, 1) if a is not None and b and b > 0 else None  # noqa: E731
        out.append({"code": sc, "name": x[1], "market": x[2], "price": x[4], "cap_krw": round(cap), "fs": fs, "annual": annual, "quarter": qcur,
                    "revenue": rev, "op": op, "net": net, "equity": eq, "liabilities": li,
                    "per": round(cap / net, 1) if net and net > 0 else None, "pbr": round(cap / eq, 2) if eq and eq > 0 else None,
                    "roe": round(net / eq * 100, 1) if net is not None and eq and eq > 0 else None, "op_margin": round(op / rev * 100, 1) if op is not None and rev else None,
                    "debt_ratio": round(li / eq * 100, 1) if li is not None and eq and eq > 0 else None,
                    "rev_yoy_q": g(qr, qr0), "op_yoy_q": g(qo, qo0), "naver": NV + sc})
    return {"updated_at": NOW.isoformat(timespec="seconds"), "source": "금융감독원 DART 다중회사 주요계정 + 네이버 증권 시가총액",
            "note": "PER·PBR·ROE 는 직전 사업연도(연결 우선, 없으면 별도) 기준 · 증가율은 최신 분기 누적 vs 작년 같은 분기 누적 · 적자면 PER 없음", "annual": annual, "quarter": qcur,
            "items": sorted(out, key=lambda r: -r["cap_krw"])}


# ── 교차검증 (서로 다른 출처끼리 맞춰 보기) ──
def validate(ranked, land):
    out = {"updated_at": NOW.isoformat(timespec="seconds")}
    # 1) 시세: Yahoo 일봉 종가(snapshot) vs 네이버 하루치 시세(universe) — 같은 종목
    rows = []
    usym = {(x[8] or "").split("|")[0]: x for x in UNI["items"] if x[2] not in ("KOSPI", "KOSDAQ")}
    for it in SNAP.get("items", []):
        y = it.get("y", "")
        u = KRP.get(y[:6]) if re.match(r"^\d{6}\.K[SQ]$", y) else usym.get(y.replace("-", "."))
        if not u or not u[4] or not it.get("last"):
            continue
        diff = (it["last"] / u[4] - 1) * 100
        rows.append({"symbol": y, "name": it.get("name"), "yahoo": it["last"], "yahoo_date": it.get("asof"), "naver": u[4], "diff_pct": round(diff, 2), "ok": abs(diff) <= 1.0})
    out["price_yahoo_vs_naver"] = {"checked": len(rows), "ok": sum(r["ok"] for r in rows), "mismatch": [r for r in rows if not r["ok"]][:50],
                                   "note": "1% 넘게 다르면 표시 — 대부분 날짜 차이(한쪽이 하루 늦음)이거나 액면분할·권리락"}
    # 2) 부자 순위: 정기보고서 보유 주식 vs 최근 임원·주요주주 소유 보고
    chk = [(r["name"], h) for r in ranked[:300] for h in r["holdings"] if h.get("check_insider")]
    out["holdings_report_vs_insider"] = {"checked": len(chk), "same": sum(1 for _, h in chk if h["check_insider"]["same"]),
                                         "changed": [{"name": n, "corp": h["corp"], "report_shares": h["shares"], "insider_shares": h["check_insider"]["shares"], "insider_date": h["check_insider"]["date"]}
                                                     for n, h in chk if not h["check_insider"]["same"]][:100],
                                         "note": "다르면 정기보고서 이후 사고팔았거나, 임원 보고가 특수관계인 합산이 아닌 본인 몫만인 경우"}
    # 3) 부동산: 같은 날·단지·면적·층·가격이 두 번 들어간 거래, 지역 평당가의 5배 넘는 거래(입력 오류 의심)
    dup = out_ = 0
    sus = []
    regs = {r["code"]: r for r in load(D / "realestate" / "summary.json", {"regions": []}).get("regions", [])}
    for p in sorted((D / "realestate" / "apt").glob("*.json")) if (D / "realestate" / "apt").exists() else []:
        ppy_reg = (regs.get(p.stem) or {}).get("ppy3")
        for apt, rs in load(p, {}).items():
            seen = set()
            for r in rs:
                k = (r[0], r[1], r[2], r[3], r[5])
                if k in seen:
                    dup += 1
                seen.add(k)
                if ppy_reg and r[1] > 0 and not r[4] and r[3] / (r[1] / PYEONG) > ppy_reg * 5:
                    out_ += 1
                    if len(sus) < 50:
                        sus.append({"region": p.stem, "apt": apt, "date": r[0], "area": r[1], "price_man": r[3], "region_ppy3": ppy_reg})
    out["realestate_sanity"] = {"duplicate_rows": dup, "over_5x_region_ppy": out_, "samples": sus,
                                "note": "중복은 같은 날 같은 층·면적·가격이 두 번 신고된 경우(실제 두 채일 수도 있음). 5배 초과는 입력 오류 의심."}
    # 4) 사진: 회사 이름까지 맞은 경우 vs 기업인 설명만 맞은 경우
    ph = load(OUT / "people_photos.json", {})
    out["photos"] = {"checked": len(ph), "with_photo": sum(1 for v in ph.values() if v.get("photo")),
                     "match_corp": sum(1 for v in ph.values() if v.get("match") == "corp"), "match_biz_only": sum(1 for v in ph.values() if v.get("match") == "biz")}
    # 5) 전관 원장: 위키백과 본문 vs 위키데이터(직위·소속)
    lw = load(OUT / "lawyers.json", {})
    if lw:
        ppl = lw.get("people", [])
        out["lawyers_wikipedia_vs_wikidata"] = {"people": len(ppl), "post_confirmed": sum(1 for p in ppl if (p.get("verified") or {}).get("post_wikidata")),
                                                "firm_confirmed": sum(1 for p in ppl if (p.get("verified") or {}).get("firm_wikidata"))}
    return out


def backfill_progress():
    """한 번에 다 받을 수 없어 주기적으로 이어 받는 수집의 진행률 — 실제 파일 수로 셈 (RULE #75)"""
    cfg = load(ROOT / "config" / "realestate_regions.json", {"groups": []})
    regions = sum(len(g["regions"]) for g in cfg["groups"])
    cnt = lambda p, pat="*.json": len(list(p.glob(pat))) if p.exists() else 0  # noqa: E731
    rent_obs = load(D / "observability" / "rent.json", {}).get("counts", {})
    listed = sum(1 for x in KRP.values() if x[3] == "stock")
    items = {
        "realestate_sale": {"done": cnt(D / "realestate" / "trades", "*/*.json"), "target": regions * int(cfg.get("backfill_months", 36)), "unit": "시군구×월"},
        "realestate_rent": {"done": rent_obs.get("month_files", 0), "target": regions * int(cfg.get("rent_backfill_months", 24)), "unit": "시군구×월"},
        "dart_holders": {"done": cnt(D / "dart" / "holders"), "target": listed, "unit": "상장사"},
        "dart_dividends": {"done": cnt(D / "dart" / "dividends"), "target": cnt(D / "dart" / "holders"), "unit": "최대주주 자료가 있는 회사"},
        "dart_insider": {"done": cnt(D / "dart" / "insider"), "target": 400, "unit": "시총 상위 회사"},
        "dart_major_5pct": {"done": cnt(D / "dart" / "major"), "target": 400, "unit": "시총 상위 회사"},
        "dart_financials": {"done": cnt(D / "dart" / "financials"), "target": 3, "unit": "보고서 기간"},
    }
    for v in items.values():
        v["pct"] = round(min(100, v["done"] / v["target"] * 100), 1) if v["target"] else None
    return {"updated_at": NOW.isoformat(timespec="seconds"), "note": "4시간마다 하루 한도 안에서 이어 받는다 — 100%가 되면 이후로는 최근 자료만 갱신", "items": items}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--cached-only", action="store_true")
    args = parser.parse_args()
    save(D / "observability" / "backfill.json", backfill_progress(), indent=1)
    ranked, holder_files = rich_list()
    n_photo = photos(ranked) if ranked and not args.cached_only else 0
    people_link = resolve_people_ids(ranked, offline=args.cached_only) if ranked else {"resolved": 0, "fallback": 0}
    save(OUT / "rich_list.json", {"updated_at": NOW.isoformat(timespec="seconds"),
                                  "method": "DART 정기보고서 '최대주주 및 특수관계인 주식 소유 현황'의 개인 보유 주식 수 × 네이버 증권 수집 가격. 상장주식만(비상장·부동산·현금 제외). 같은 이름은 한 사람으로 합쳤다(homonym_risk 표시).",
                                  "sources": ["금융감독원 DART (opendart.fss.or.kr)", "네이버 증권 시세", "인물 사진: 위키데이터·위키미디어 공용 (CC 라이선스)", "인물 프로필: 렛츠피플 공개 이름 색인(data/search/exact)"],
                                  "companies_covered": holder_files, "people_link": people_link, "people": ranked})
    org_links = people_org_links()
    if org_links:
        save(OUT / "people_orgs.json", org_links)
    land = prime_land()
    save(OUT / "prime_land.json", land)
    disc = disclosures()
    save(OUT / "disclosures.json", {"updated_at": NOW.isoformat(timespec="seconds"), "source": "금융감독원 전자공시 DART", "items": disc[:500]})
    ins, maj = insider()
    save(OUT / "insider_trades.json", {"updated_at": NOW.isoformat(timespec="seconds"), "source": "금융감독원 DART 임원·주요주주 특정증권 소유 보고 · 주식 등의 대량보유 상황 보고",
                                       "note": "최근 45일 · value_krw = 증감 주식 수 × 전일 종가(추정) · 시가총액 상위 회사부터 수집", "insider": ins[:1000], "major_5pct": maj[:500]})
    S = stories(ranked, land, disc, ins, maj)
    fund = fundamentals()
    save(OUT / "fundamentals.json", fund)
    val = validate(ranked, land)
    # 교차검증: DART 순이익·자본으로 계산한 PER·PBR 과 네이버 시가총액의 짝이 맞는지(극단값 표시)
    val["fundamentals_sanity"] = {"companies": len(fund["items"]), "per_over_1000": sum(1 for r in fund["items"] if (r["per"] or 0) > 1000),
                                  "pbr_over_50": sum(1 for r in fund["items"] if (r["pbr"] or 0) > 50),
                                  "note": "극단값은 단위·연결/별도 혼동 또는 일시적 이익 급감 — 화면에서는 따로 표시 권장"}
    save(OUT / "validation.json", val, indent=1)
    sd = OUT / "stories"
    save(sd / f"{TODAY.isoformat()}.json", S, indent=1)
    idx = []
    for p in sorted(sd.glob("20*.json"), reverse=True):
        for s in load(p, []):
            idx.append({k: s[k] for k in ("id", "date", "kind", "title", "score")})
    save(sd / "index.json", {"updated_at": NOW.isoformat(timespec="seconds"), "days": len(list(sd.glob("20*.json"))), "count": len(idx), "stories": idx})
    obs = {"schema": "lets_observability_v1", "service_id": "asset", "source": "intel_build", "observed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "counts": {"dart_holder_files": holder_files, "rich_people": len(ranked), "with_photo": n_photo, "top_trades_90d": len(land["top_trades_90d"]),
                      "record_highs_30d": len(land["record_highs_30d"]), "disclosures_key": len(disc), "insider_45d": len(ins), "major_45d": len(maj), "stories_today": len(S), "stories_total": len(idx), **stats}}
    save(D / "observability" / "intel.json", obs, indent=1)
    print(f"[intel] 부자 {len(ranked)}명(사진 {n_photo} · 렛츠피플 프로필 {people_link.get('resolved', 0)}·검색 {people_link.get('fallback', 0)}) · DART 회사 {holder_files} · 신고가 {len(land['record_highs_30d'])} · 주요 공시 {len(disc)} · 오늘 이야기 {len(S)}편 · 누적 {len(idx)}편" + (f" · 피플 기업 {org_links['count']}곳" if org_links else ""))


if __name__ == "__main__":
    main()
