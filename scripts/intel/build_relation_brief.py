#!/usr/bin/env python3
"""
이해관계 × 경제 흐름 — 매일 1편. 렛츠피플(people)의 관계 기록과 렛츠에셋(asset)의 지분·공시를 교차한다.

  python3 scripts/intel/build_relation_brief.py                 # 오늘 1편 생성 (people 공개 사이트에서 관계 자료를 받는다)
  python3 scripts/intel/build_relation_brief.py --date 2026-12-04 --force
  python3 scripts/intel/build_relation_brief.py --people-dir ../people/_site   # 로컬 체크아웃으로 시험

입력
  data/intel/rich_list.json      DART 정기보고서 최대주주·특수관계인 × 종가 = 상장주식 평가액
  data/intel/insider_trades.json 최근 45일 임원·주요주주 매매 · 5% 대량보유 보고
  data/intel/disclosures.json    최근 주요 공시
  people 공개 배포분              https://pyw31337.github.io/people/data/... (검색 색인 + 인물 프로필)
                                 학력(P69)·출생지(P19)·가족(P22/P25/P26/P40)·직업 — 렛츠피플이 위키데이터에서 옮긴 기록

결과 (커밋한다 — 매일 쌓이는 기록)
  data/intel/interests/<날짜>.json   그날의 1편 (관계망 노드·연결선 + 자본 이동 + 원문 링크)
  data/intel/interests/index.json    날짜 색인 (최신순, 테마·인물 수)
  data/intel/interests/qid_cache.json 위키데이터 동명이인 판별 캐시 (이름 → QID·설명)

원칙 (ROADMAP Phase 3 · RULE #75)
  · 모든 값은 수집된 실제 자료에서만 나온다. 지어낸 수치·관계 없음.
  · 관계는 '근거'와 함께 적는다. 위키데이터 학력·출생지·가족 기록은 사실, 같은 회사 지분 보유는
    공시된 사실이지만 "그래서 어떤 이해관계"인지는 우리가 쓰지 않는다(판단하지 않음).
  · 이름만 같은 사람을 이어 붙이지 않는다. QID(위키데이터 항목)로 확인된 사람만 그래프에 넣고,
    이름으로만 찾은 경우는 설명에 그 회사가 나올 때만 받아들인다.
"""
from __future__ import annotations

import argparse
import json
import math
import re
import time
import unicodedata
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
D = ROOT / "data"
OUT = D / "intel" / "interests"
CACHE = D / "cache" / "people"
KST = timezone(timedelta(hours=9))
PEOPLE_BASE = "https://pyw31337.github.io/people/"
PEOPLE_REPO = "https://github.com/pyw31337/people"
UA = "LetsAsset/1.0 (public data collector; +https://pyw31337.github.io/asset/)"

BIZ = ("기업인", "기업가", "경영인", "사업가", "회장", "부회장", "사장", "대표", "창업", "의장", "총수", "CEO",
       "재벌", "오너", "business", "executive", "entrepreneur", "chairman", "investor", "투자")
PERSON = re.compile(r"^[가-힣]{2,5}$")
INST = re.compile(r"(주식회사|\(주\)|㈜|재단|공단|은행|증권|보험|생명|화재|투자|자산운용|펀드|조합|공사|협회|학교|법인|홀딩스|지주|그룹|캐피탈|파트너스|인베스트|신탁|기금|회사)")
SCHOOL = re.compile(r"^(.*?(?:대학교|대학|고등학교|중학교|초등학교|대학원))")
REGIONS = ("서울특별시", "부산광역시", "대구광역시", "인천광역시", "광주광역시", "대전광역시", "울산광역시",
           "세종특별자치시", "경기도", "강원특별자치도", "충청북도", "충청남도", "전북특별자치도", "전라남도",
           "경상북도", "경상남도", "제주특별자치도", "대한민국", "재일 한국인")
FAMILY_LABEL = {"father": "부", "mother": "모", "spouse": "배우자", "children": "자녀", "sibling": "형제·자매",
                "brother": "형제", "sister": "자매", "son": "아들", "daughter": "딸", "relative": "친척"}


def log(msg: str) -> None:
    print(f"[interests] {msg}", flush=True)


def load(p: Path, default=None):
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def save(p: Path, obj, indent=None) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=indent, separators=None if indent else (",", ":")),
                 encoding="utf-8")


def won(v) -> str:
    """원 → '26.5조' / '4,560억' / '3,200만'"""
    if v is None:
        return "—"
    v = float(v)
    if v >= 1e12:
        return f"{v / 1e12:.1f}조"
    if v >= 1e8:
        return f"{v / 1e8:,.0f}억"
    if v >= 1e4:
        return f"{v / 1e4:,.0f}만"
    return f"{v:,.0f}"


# ──────────────────────────────────────────────────────────────
# 렛츠피플 공개 배포분 — 검색 색인(이름·설명·학력·출생지)과 인물 프로필(가족·학력 원문)
# ──────────────────────────────────────────────────────────────
class People:
    """렛츠피플 공개 자료. shard = 사람 id의 코드포인트 합 % 64 (people/js/people-common.js 와 같은 규칙)."""

    def __init__(self, base: str | None, directory: Path | None, offline: bool = False):
        self.base = (base or "").rstrip("/") + "/"
        self.dir = directory
        self.offline = offline
        self._rows: list | None = None
        self._shards: dict[str, dict] = {}
        self._profiles: dict[str, dict] = {}

    # -- 원자료 읽기 --
    def _get(self, rel: str):
        if self.dir:
            p = self.dir / rel
            if p.exists():
                return json.loads(p.read_text(encoding="utf-8"))
        if self.offline:
            return None
        cp = CACHE / rel.replace("/", "_")
        if cp.exists() and time.time() - cp.stat().st_mtime < 86400:
            try:
                return json.loads(cp.read_text(encoding="utf-8"))
            except ValueError:
                pass
        try:
            req = urllib.request.Request(self.base + rel, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
            cp.parent.mkdir(parents=True, exist_ok=True)
            cp.write_bytes(raw)
            return json.loads(raw)
        except Exception as e:  # noqa: BLE001
            log(f"people {rel} 실패: {e}")
            return None

    def rows(self) -> list:
        """검색 색인 — [id, 이름, 분류, 별칭, 설명, 학력, 출생지, 순위, 사진]"""
        if self._rows is not None:
            return self._rows
        meta = self._get("data/search/meta.json") or {}
        keys = [s["key"] for s in meta.get("shards", [])] or [f"h{i}" for i in range(8)] + ["l0", "l1", "l2", "etc"]
        rows: list = []
        for k in keys:
            d = self._get(f"data/search/{k}.json")
            if isinstance(d, list):
                rows.extend(d)
        self._rows = rows
        log(f"people 검색 색인 {len(rows):,}명")
        return rows

    def profile(self, qid: str) -> dict | None:
        if qid in self._profiles:
            return self._profiles[qid]
        key = format(sum(ord(c) for c in "wd-" + qid) % 64, "02x")
        if key not in self._shards:
            d = self._get(f"data/profiles/{key}.json") or {}
            self._shards[key] = d.get("profiles", d if isinstance(d, dict) else {})
        prof = self._shards[key].get("wd-" + qid)
        self._profiles[qid] = prof
        return prof

    def clusters(self) -> dict:
        """학교·지역별 인물 수 — 허브 노드의 '같은 학교·지역 인물' 수에 쓴다."""
        d = self._get("data/people_clusters.json") or {}
        out = {}
        for key, field in (("alumni_clusters", "school"), ("regional_clusters", "region")):
            for c in d.get(key, []):
                out[c.get("cluster")] = {"type": field, "count": c.get("count")}
        return out

    def by_name(self, name: str) -> list:
        if not hasattr(self, "_byname"):
            idx: dict[str, list] = {}
            for r in self.rows():
                idx.setdefault(r[1], []).append(r)
            self._byname = idx
        return self._byname.get(name, [])


def school_key(s: str) -> str:
    s = unicodedata.normalize("NFC", str(s or "")).strip()
    s = re.sub(r"\(.*?\)", "", s).strip()
    m = SCHOOL.match(s)
    return (m.group(1) if m else s).strip()


def region_key(s: str) -> str:
    s = str(s or "").strip()
    if not s or s in REGIONS:
        return ""
    return s


# ──────────────────────────────────────────────────────────────
# 위키데이터 — 이름만 있는 사람(임원·5% 보유자)의 QID 확인
# ──────────────────────────────────────────────────────────────
def wikidata(names: list[str]) -> dict:
    vals = " ".join(f'"{n}"@ko' for n in names)
    q = ("SELECT ?item ?l ?desc WHERE { VALUES ?l { " + vals + " } ?item rdfs:label ?l; wdt:P31 wd:Q5. "
         'OPTIONAL { ?item schema:description ?desc FILTER(lang(?desc)="ko") } }')
    url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": q, "format": "json"})
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=60) as r:
            rows = json.loads(r.read())["results"]["bindings"]
    except Exception as e:  # noqa: BLE001
        log(f"wikidata 실패: {e}")
        return {}
    out: dict[str, list] = {}
    for b in rows:
        out.setdefault(b["l"]["value"], []).append(
            {"qid": b["item"]["value"].rsplit("/", 1)[1], "desc": b.get("desc", {}).get("value", "")})
    return out


def fill_qids(cache: dict, todo: list[tuple[str, list[str]]], offline: bool) -> None:
    """todo: [(이름, 관련 회사 이름들)] — 회사가 설명에 나오거나 기업인 설명이 하나뿐일 때만 채택"""
    todo = [(n, c) for n, c in todo if n not in cache]
    if not todo or offline:
        return
    for i in range(0, len(todo), 25):
        batch = todo[i:i + 25]
        found = wikidata([n for n, _ in batch])
        for name, corps in batch:
            cands = found.get(name, [])
            corp_c = [c for c in cands if any(cp and cp[:2] in c["desc"] for cp in corps if len(cp) >= 2)]
            biz = [c for c in cands if any(k in c["desc"] for k in BIZ)]
            pick = (corp_c or (biz if len(biz) == 1 else []))
            cache[name] = {"checked_at": NOW.isoformat(timespec="seconds"),
                           "qid": pick[0]["qid"] if pick else None,
                           "desc": pick[0]["desc"] if pick else None,
                           "match": "corp" if corp_c else ("biz" if pick else None)}
        time.sleep(1.0)
        log(f"위키데이터 확인 {min(i + 25, len(todo))}/{len(todo)}")


# ──────────────────────────────────────────────────────────────
# 자본 쪽 인물 — 지분(부자 순위)·임원 매매·5% 보유
# ──────────────────────────────────────────────────────────────
def actors(disc: dict, ins: dict, rich: dict) -> dict:
    out: dict[str, dict] = {}

    for p in (rich or {}).get("people", []):
        name = p.get("name")
        if not name:
            continue
        qid = None
        w = p.get("wikidata") or ""
        m = re.search(r"Q\d+", w)
        if m:
            qid = m.group(0)
        out[name] = {
            "name": name, "qid": qid, "desc": p.get("desc"), "rank": p.get("rank"),
            "value_krw": p.get("value_krw") or 0, "top_corp": p.get("top_corp"),
            "holdings": [{k: h.get(k) for k in ("code", "corp", "kind", "shares", "pct", "value_krw", "report", "rcept_no", "naver")}
                         for h in (p.get("holdings") or [])],
            "kinds": ["지분"], "trades": [], "path": "data/intel/rich_list.json",
        }

    for t in (ins or {}).get("insider", []):
        name = t.get("reporter") or ""
        if not PERSON.match(name) or INST.search(name):
            continue
        a = out.setdefault(name, {"name": name, "qid": None, "desc": None, "value_krw": 0,
                                  "holdings": [], "kinds": [], "trades": [], "path": "data/intel/insider_trades.json"})
        if "임원" not in a["kinds"]:
            a["kinds"].append("임원")
        a["trades"].append({"date": t.get("date"), "corp": t.get("corp"), "code": t.get("code"),
                            "change": t.get("change"), "value_krw": t.get("value_krw"),
                            "pct_after": t.get("pct_after"), "pct_change": t.get("pct_change"),
                            "position": t.get("position"), "kind": "임원·주요주주",
                            "url": t.get("url"), "naver": t.get("naver")})

    for t in (ins or {}).get("major_5pct", []):
        name = t.get("reporter") or ""
        if not PERSON.match(name) or INST.search(name):
            continue
        a = out.setdefault(name, {"name": name, "qid": None, "desc": None, "value_krw": 0,
                                  "holdings": [], "kinds": [], "trades": [], "path": "data/intel/insider_trades.json"})
        if "5%" not in a["kinds"]:
            a["kinds"].append("5%")
        a["trades"].append({"date": t.get("date"), "corp": t.get("corp"), "code": t.get("code"),
                            "change": t.get("change"), "value_krw": None, "pct_after": t.get("pct"),
                            "pct_change": t.get("pct_change"), "position": "5% 대량보유",
                            "reason": t.get("reason"), "kind": "5% 대량보유", "url": t.get("url"), "naver": t.get("naver")})

    for a in out.values():
        a["corps"] = sorted({h.get("corp") for h in a["holdings"] if h.get("corp")} |
                            {t.get("corp") for t in a["trades"] if t.get("corp")})
        a["cap_krw"] = max([a.get("value_krw") or 0] + [h.get("value_krw") or 0 for h in a["holdings"]])
        a["photo"] = None
        a["event"] = None
        a["conf"] = "명단"
    return out


def resolve_from_people(actors_: dict, people: People) -> None:
    """이름 색인에서 회사가 설명에 나오거나, 기업인 설명이 하나뿐인 후보만 받아들인다."""
    for name, a in actors_.items():
        if a.get("qid"):
            continue
        cands = people.by_name(name)
        if not cands:
            continue
        corps = [c for c in a.get("corps", []) if c and len(c) >= 2]
        corp_c = [r for r in cands if any(c[:2] in (r[4] or "") for c in corps)]
        biz = [r for r in cands if any(k in (r[4] or "") for k in BIZ)]
        pick = corp_c[0] if len(corp_c) == 1 else (biz[0] if len(biz) == 1 else None)
        if not pick:
            continue
        qid = str(pick[0]).replace("wd-", "")
        a["qid"] = qid
        a["desc"] = a.get("desc") or pick[4]
        a["match"] = "corp" if len(corp_c) == 1 else "biz"
        a["conf"] = "회사일치" if len(corp_c) == 1 else "직함"


def attach_profiles(actors_: dict, people: People, qcache: dict) -> None:
    """QID → 렛츠피플 프로필. 이름만 아는 사람은 설명에 회사가 나올 때만 붙인다."""
    for name, a in actors_.items():
        qid = a.get("qid")
        if not qid:
            c = qcache.get(name) or {}
            qid, desc = c.get("qid"), c.get("desc")
            a["qid"] = qid
            a["desc"] = a.get("desc") or desc
            a["match"] = "corp" if c.get("match") == "corp" else ("biz" if qid else None)
        else:
            a["match"] = "rich"
        if not qid:
            # 이름만 겹치는 자료는 그래프에 넣지 않는다(동명이인) — 목록에는 남겨 두고 표시만 한다.
            a["conf"] = "이름만"
            continue
        prof = people.profile(qid) or {}
        a["profile"] = {
            "educations": [x for x in (prof.get("educations") or []) if x],
            "birth_places": [x for x in (prof.get("birth_places") or []) if x],
            "family": {k: v for k, v in (prof.get("family") or {}).items() if v},
            "occupations": prof.get("occupations") or [],
            "primary_org": prof.get("primary_org"),
            "description": prof.get("description") or a.get("desc"),
            "photo": prof.get("photo_url"),
            "source_url": prof.get("source_url") or f"https://www.wikidata.org/wiki/{qid}",
            "wikipedia": prof.get("wikipedia_url"),
            "name": prof.get("name") or name,
        }
        a["photo"] = prof.get("photo_url")
        a["desc"] = a.get("desc") or prof.get("description")
        # 신뢰 표시: 지분 자료에서 온 QID > 설명에 회사가 있는 이름 일치 > 직함만 일치
        if a.get("match") == "rich" or a.get("conf") == "명단":
            a["conf"] = "QID"
        elif a.get("conf") not in ("회사일치", "직함"):
            a["conf"] = "QID" if a.get("match") == "corp" else "직함"


# ──────────────────────────────────────────────────────────────
# 테마 후보 — 학연 · 지연 · 가족 · 같은 회사
# ──────────────────────────────────────────────────────────────
def theme_candidates(actors_: dict) -> list[dict]:
    known = {n: a for n, a in actors_.items() if a.get("conf") != "이름만"}
    cands: list[dict] = []

    def score(members: list[dict], bonus: float) -> float:
        cap = sum(m.get("cap_krw") or 0 for m in members)
        return len(members) * 2 + math.log10(max(cap, 1e8)) + bonus

    # 학연
    schools: dict[str, list[str]] = {}
    for n, a in known.items():
        for ed in (a.get("profile") or {}).get("educations", []):
            k = school_key(ed)
            if len(k) >= 3:
                schools.setdefault(k, []).append(n)
    for k, names in schools.items():
        names = sorted(set(names))
        if len(names) < 2:
            continue
        members = [known[n] for n in names]
        shared_corp = {c for c in members[0]["corps"] for m in members[1:] if c in m["corps"]}
        cands.append({"type": "school", "key": k, "label": k, "members": names,
                      "basis": "위키데이터 P69 학력 (렛츠피플 프로필)",
                      "score": score(members, 1.5 if shared_corp else 0) + 0.25 * len(names),
                      "shared_corp": sorted(shared_corp)[:3]})

    # 지연 (출생지)
    regions: dict[str, list[str]] = {}
    for n, a in known.items():
        for bp in (a.get("profile") or {}).get("birth_places", []):
            k = region_key(bp)
            if k:
                regions.setdefault(k, []).append(n)
    for k, names in regions.items():
        names = sorted(set(names))
        if len(names) < 3:
            continue
        members = [known[n] for n in names]
        shared_corp = {c for c in members[0]["corps"] for m in members[1:] if c in m["corps"]}
        cands.append({"type": "region", "key": k, "label": k, "members": names,
                      "basis": "위키데이터 P19 출생지 (렛츠피플 프로필)",
                      "score": score(members, 0.5 if shared_corp else -0.5),
                      "shared_corp": sorted(shared_corp)[:3]})

    # 가족 — 두 사람이 모두 자본 쪽 인물일 때 (가족 연결로 이어진 묶음)
    fam_edges: list[dict] = []
    for n, a in known.items():
        for rel, names in ((a.get("profile") or {}).get("family") or {}).items():
            for other in names:
                if other in known and other != n:
                    fam_edges.append({"a": n, "b": other, "rel": rel})
    if fam_edges:
        parent: dict[str, str] = {}

        def find(x: str) -> str:
            parent.setdefault(x, x)
            while parent[x] != x:
                parent[x] = parent[parent[x]]
                x = parent[x]
            return x

        for e in fam_edges:
            ra, rb = find(e["a"]), find(e["b"])
            if ra != rb:
                parent[rb] = ra
        groups: dict[str, list[str]] = {}
        for e in fam_edges:
            groups.setdefault(find(e["a"]), set()).update([e["a"], e["b"]])
        for names in groups.values():
            names = sorted(names)
            members = [known[n] for n in names]
            show = names if len(names) <= 3 else names[:3] + [f"외 {len(names) - 3}명"]
            cands.append({"type": "family", "key": "+".join(names), "label": " · ".join(show),
                          "members": names, "basis": "위키데이터 가족 기록(P22·P25·P26·P40) — 렛츠피플 프로필",
                          "score": score(members, 2.0) + 0.5 * len(names),
                          "pairs": [{"a": e["a"], "b": e["b"], "rel": e["rel"]} for e in fam_edges
                                    if e["a"] in names and e["b"] in names]})

    # 같은 회사 지분
    corps: dict[str, list[str]] = {}
    for n, a in known.items():
        for c in a["corps"]:
            if c:
                corps.setdefault(c, []).append(n)
    for c, names in corps.items():
        names = sorted(set(names))
        if len(names) < 2:
            continue
        members = [known[n] for n in names]
        cands.append({"type": "corp", "key": c, "label": c, "members": names,
                      "basis": "DART 최대주주·특수관계인 현황 · 임원 매매 · 5% 대량보유",
                      "score": score(members, 1.0) + 0.2 * len(names)})

    cands.sort(key=lambda x: -x["score"])
    return cands


TYPE_ORDER = ["school", "family", "corp", "region"]
TYPE_LABEL = {"school": "학연", "family": "혈연", "corp": "한 회사", "region": "지연"}


def pick_theme(cands: list[dict], day: date, history: list[dict]) -> dict | None:
    """요일로 유형을 돌리고, 최근 10일 안에 쓴 테마는 피한다."""
    recent = {h.get("theme_key") for h in history[:10]}
    want = TYPE_ORDER[day.toordinal() % len(TYPE_ORDER)]
    pool = [c for c in cands if c["type"] == want and f"{c['type']}:{c['key']}" not in recent]
    if not pool:
        pool = [c for c in cands if f"{c['type']}:{c['key']}" not in recent]
    if not pool:
        pool = cands
    if not pool:
        return None
    top = pool[:12]
    return top[day.toordinal() % len(top)]


# ──────────────────────────────────────────────────────────────
# 그래프 · 글
# ──────────────────────────────────────────────────────────────
def build_graph(theme: dict, actors_: dict, clusters: dict) -> dict:
    nodes, edges = [], []
    names = theme["members"]
    hub_id = "h:" + theme["key"]
    hub_type = TYPE_LABEL[theme["type"]]
    total = (clusters.get(theme["label"]) or {}).get("count")
    nodes.append({"id": hub_id, "kind": "hub", "type": hub_type, "name": theme["label"],
                  "desc": theme["basis"], "count": len(names), "total": total})
    for n in names:
        a = actors_[n]
        prof = a.get("profile") or {}
        top = max(a["holdings"], key=lambda h: h.get("value_krw") or 0) if a["holdings"] else None
        nodes.append({
            "id": "p:" + n, "kind": "person", "name": n,
            "role": " · ".join(a["kinds"]), "desc": a.get("desc") or "",
            "cap_krw": a.get("cap_krw") or 0, "rank": a.get("rank"),
            "top_corp": (top or {}).get("corp") or (a["corps"][0] if a["corps"] else None),
            "pct": (top or {}).get("pct"),
            "photo": a.get("photo"), "qid": a.get("qid"),
            "people": "https://pyw31337.github.io/people/?q=" + urllib.parse.quote(n),
            "source": prof.get("source_url"),
            "educations": (prof.get("educations") or [])[:4],
            "birth": (prof.get("birth_places") or [])[:3],
            "family": prof.get("family") or {},
        })
        evidence = {"school": "위키데이터 학력 기록에 이 학교가 있다", "region": "위키데이터 출생지 기록에 이 지역이 있다",
                    "family": "위키데이터 가족 기록으로 이어진 사람이다", "corp": "DART 공시에 같은 회사 지분·매매가 있다"}[theme["type"]]
        edges.append({"a": hub_id, "b": "p:" + n, "type": hub_type, "label": theme["label"],
                      "evidence": evidence, "conf": "사실"})

    # 테마 밖의 연결: 가족·같은 회사 (두 사람 모두 이 글에 있을 때만)
    def extra(a: str, b: str, typ: str, label: str, evidence: str) -> None:
        if {a, b} <= set(names) and a != b:
            edges.append({"a": "p:" + a, "b": "p:" + b, "type": typ, "label": label, "evidence": evidence, "conf": "사실"})

    if theme["type"] == "family":
        for p in theme.get("pairs", []):
            extra(p["a"], p["b"], FAMILY_LABEL.get(p["rel"], "가족"), FAMILY_LABEL.get(p["rel"], "가족"),
                  "위키데이터 가족 기록(P22·P25·P26·P40)")
    else:
        for n in names:
            fam = (actors_[n].get("profile") or {}).get("family") or {}
            for rel, others in fam.items():
                for o in others:
                    if o in names and o != n:
                        extra(n, o, "가족", FAMILY_LABEL.get(rel, "가족"), "위키데이터 가족 기록")
        for i, n in enumerate(names):
            for m in names[i + 1:]:
                shared = set(actors_[n]["corps"]) & set(actors_[m]["corps"])
                if shared:
                    c = sorted(shared)[0]
                    extra(n, m, "공동 지분", c, f"DART 공시에 두 사람의 {c} 지분·매매가 함께 있다")
    # 테마 밖 가족 — 관계만 보이는 참고 노드(자본 자료가 없는 사람)
    held = set(names)
    for n in names[:4]:
        fam = (actors_[n].get("profile") or {}).get("family") or {}
        for rel, others in fam.items():
            for o in others:
                if o in held or len([x for x in nodes if x["kind"] == "context"]) >= 4:
                    continue
                held.add(o)
                nodes.append({"id": "c:" + o, "kind": "context", "name": o, "rel": FAMILY_LABEL.get(rel, "가족"),
                              "desc": "가족 기록에만 있는 사람 · 자본 자료 없음"})
                edges.append({"a": "p:" + n, "b": "c:" + o, "type": "가족", "label": FAMILY_LABEL.get(rel, "가족"),
                              "evidence": "위키데이터 가족 기록(P22·P25·P26·P40)", "conf": "사실"})
    return {"nodes": nodes, "edges": edges}


def collect_flows(theme: dict, actors_: dict, ins: dict) -> list[dict]:
    flows: list[dict] = []
    for n in theme["members"]:
        a = actors_[n]
        hold = sorted(a["holdings"], key=lambda h: -(h.get("value_krw") or 0))[:3]
        for h in hold:
            flows.append({
                "person": n, "kind": "지분", "corp": h.get("corp"), "code": h.get("code"),
                "shares": h.get("shares"), "pct": h.get("pct"), "value_krw": h.get("value_krw"),
                "date": None, "basis": f"DART 정기보고서 최대주주·특수관계인 현황 ({h.get('report')})",
                "dart": ("https://dart.fss.or.kr/dsaf001/main.do?rcpNo=" + str(h["rcept_no"])) if h.get("rcept_no")
                        else "https://dart.fss.or.kr/dsab007/main.do?option=corp&textCrpNm=" + urllib.parse.quote(h.get("corp") or ""),
                "naver": h.get("naver"),
            })
        for t in sorted(a["trades"], key=lambda x: (x.get("date") or ""), reverse=True)[:3]:
            flows.append({
                "person": n, "kind": t.get("kind") or "임원·주요주주", "corp": t.get("corp"), "code": t.get("code"),
                "shares": t.get("change"), "pct": t.get("pct_after"), "pct_change": t.get("pct_change"),
                "value_krw": t.get("value_krw"), "date": t.get("date"),
                "basis": (t.get("position") or "") + (f" · {t['reason']}" if t.get("reason") else ""),
                "dart": t.get("url"), "naver": t.get("naver"),
            })
    # 공시가 있는(날짜가 있는) 이동을 먼저, 그다음 금액 순
    flows.sort(key=lambda f: (f["date"] is None, -(abs(f.get("value_krw") or 0))))
    return flows[:24]


def make_brief(theme: dict, actors_: dict, ins: dict, disc: dict, rich: dict, clusters: dict | None = None) -> dict:
    names = theme["members"]
    members = [actors_[n] for n in names]
    cap = sum(m.get("cap_krw") or 0 for m in members)
    g = build_graph(theme, actors_, clusters or {})
    flows = collect_flows(theme, actors_, ins)
    dated = [f for f in flows if f.get("date")]
    fam_edges = [e for e in g["edges"] if e["type"] == "가족"]
    corp_edges = [e for e in g["edges"] if e["type"] == "공동 지분"]
    shared = theme.get("shared_corp") or []

    label = theme["label"]
    t = theme["type"]
    if t == "school":
        title = f"{label} 동문, 같은 {shared[0]} 주식을 들고 있다" if shared else f"{label} 동문 {len(names)}명의 상장주식 {won(cap)}"
    elif t == "family":
        title = f"{label} — 한 집안이 든 상장주식 {won(cap)}"
    elif t == "corp":
        title = f"{label} — 지분이 겹치는 {len(names)}명, {won(cap)}"
    else:
        title = f"{label} 출신 {len(names)}명의 상장주식 {won(cap)}"

    lede_parts = []
    why = {
        "school": f"렛츠피플에 기록된 학력(위키데이터 P69)에 <b>{label}</b>이 있는 사람 중",
        "region": f"렛츠피플에 기록된 출생지(위키데이터 P19)가 <b>{label}</b>인 사람 중",
        "family": "렛츠피플에 기록된 가족 관계(위키데이터 P22·P25·P26·P40)로 이어진 사람 중",
        "corp": f"렛츠에셋 DART 자료에 <b>{label}</b> 지분·매매가 함께 나오는 사람 중",
    }[t]
    lede_parts.append(f"{why} <b>{len(names)}명</b>이 공시·시세 자료에서 확인됩니다.")
    if cap:
        lede_parts.append(f"이들이 신고한 상장주식 평가액은 합계 <b>{won(cap)}</b>입니다.")
    if shared:
        lede_parts.append(f"{', '.join(shared)} 주식은 이 중 두 사람 이상이 함께 들고 있습니다.")
    if fam_edges and t != "family":
        lede_parts.append(f"이 가운데 <b>{len(fam_edges)}쌍</b>은 가족 기록으로도 이어져 있습니다.")
    if dated:
        lede_parts.append(f"최근 45일 안에 남긴 공시 기록은 <b>{len(dated)}건</b>입니다.")

    facts = [
        {"label": "관계로 묶인 사람", "value": f"{len(names)}명"},
        {"label": "신고된 상장주식", "value": won(cap)},
        {"label": "가족 연결", "value": f"{len(fam_edges)}쌍" if fam_edges else "—"},
        {"label": "공동 지분", "value": f"{len(corp_edges)}쌍" if corp_edges else "—"},
    ]

    sources = [{"name": "렛츠피플 공개 자료 (위키데이터 학력·출생지·가족)", "url": "https://pyw31337.github.io/people/"},
               {"name": "금융감독원 DART (정기보고서 최대주주 현황 · 임원·주요주주 · 5% 대량보유)",
                "url": "https://dart.fss.or.kr"}]
    caveats = [
        "관계 기록은 위키데이터가 공개한 학력·출생지·가족 항목을 렛츠피플이 옮긴 것입니다. 같은 이름의 다른 사람을 두고 확인 없이 이어 붙이지 않았습니다.",
        "지분은 DART 정기보고서의 최대주주·특수관계인 보유 주식 수에 네이버 증권 종가를 곱한 추정 평가액입니다(보고서 이후 변동이 반영되지 않을 수 있음).",
        "임원·주요주주 매매의 금액은 증감 주식 수 × 전일 종가 추정치입니다.",
        "관계가 곧 공동 행동이나 이해관계를 뜻하지는 않습니다. 렛츠에셋은 누가 무엇을 들고 있고 언제 신고했는지만 적습니다.",
    ]
    return {"schema": "lets_asset_interests_v1", "date": BRIEF_DATE.isoformat(),
            "generated_at": NOW.isoformat(timespec="seconds"),
            "title": title, "kicker": f"{TYPE_LABEL[t]} · 자본",
            "lede": " ".join(lede_parts), "theme": {"type": t, "type_label": TYPE_LABEL[t], "key": theme["key"],
                                                   "label": label, "basis": theme["basis"],
                                                   "shared_corp": shared},
            "stats": {"people": len(names), "cap_krw": cap, "flows": len(flows), "dated_flows": len(dated),
                      "edges": len(g["edges"]), "family_pairs": len(fam_edges), "corp_pairs": len(corp_edges)},
            "facts": facts, "graph": g, "flows": flows, "sources": sources, "caveats": caveats,
            "inputs": {"rich_people": len((rich or {}).get("people", [])),
                       "insider_rows": len((ins or {}).get("insider", [])),
                       "major5_rows": len((ins or {}).get("major_5pct", [])),
                       "disclosures": len((disc or {}).get("items", []))}}


# ──────────────────────────────────────────────────────────────
def main() -> None:
    global NOW, BRIEF_DATE
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", help="기준일 YYYY-MM-DD (기본: 오늘)")
    ap.add_argument("--people-base", default=None, help="렛츠피플 공개 주소 (기본 https://pyw31337.github.io/people/)")
    ap.add_argument("--people-dir", help="렛츠피플 체크아웃의 _site 디렉터리 (로컬 시험용)")
    ap.add_argument("--offline", action="store_true", help="네트워크를 쓰지 않는다(캐시·로컬만)")
    ap.add_argument("--force", action="store_true", help="이미 있어도 다시 만든다")
    args = ap.parse_args()

    NOW = datetime.now(KST)
    BRIEF_DATE = date.fromisoformat(args.date) if args.date else NOW.date()
    target = OUT / f"{BRIEF_DATE.isoformat()}.json"
    index_p = OUT / "index.json"
    index = load(index_p, {"updated_at": None, "days": []}) or {"updated_at": None, "days": []}

    rich = load(D / "intel" / "rich_list.json", {}) or {}
    ins = load(D / "intel" / "insider_trades.json", {}) or {}
    disc = load(D / "intel" / "disclosures.json", {}) or {}
    if not rich.get("people"):
        log("rich_list.json 이 비어 있습니다 — build_intel.py 를 먼저 실행하세요")
        return

    a_ = actors(disc, ins, rich)
    log(f"자본 쪽 인물 {len(a_):,}명 (지분 {sum(1 for x in a_.values() if '지분' in x['kinds'])} · "
        f"임원 {sum(1 for x in a_.values() if '임원' in x['kinds'])} · 5% {sum(1 for x in a_.values() if '5%' in x['kinds'])})")

    qcache = load(OUT / "qid_cache.json", {}) or {}
    # QID가 없는 사람은 위키데이터에서 확인 — 회사 이름이 설명에 나오는 후보만 채택
    todo = [(n, a["corps"]) for n, a in sorted(a_.items(), key=lambda kv: -(kv[1].get("cap_krw") or 0))[:220]
            if not a.get("qid")]
    fill_qids(qcache, todo, args.offline)
    save(OUT / "qid_cache.json", qcache, indent=0)

    people = People(args.people_base or PEOPLE_BASE, Path(args.people_dir) if args.people_dir else None, args.offline)
    resolve_from_people(a_, people)
    attach_profiles(a_, people, qcache)
    cluster_stats = people.clusters()
    known = {n: a for n, a in a_.items() if a.get("conf") != "이름만"}
    log(f"렛츠피플 프로필과 연결된 사람 {len(known):,}명 · 이름만 겹친 사람 {len(a_) - len(known):,}명(그래프 제외)")

    if target.exists() and not args.force:
        prev = load(target, {})
        if prev.get("generated_at", "")[:10] == NOW.isoformat()[:10]:
            pass  # 같은 날 다시 만들어도 자료가 갱신되면 새로 쓴다

    cands = theme_candidates(a_)
    log(f"테마 후보 {len(cands)}개 — " + ", ".join(f"{c['type']}:{c['label']}({len(c['members'])})" for c in cands[:6]))
    theme = pick_theme(cands, BRIEF_DATE, index.get("days", []))
    if not theme:
        log("테마를 만들 수 없습니다 (관계 자료가 붙은 인물이 2명 미만)")
        return

    brief = make_brief(theme, a_, ins, disc, rich, cluster_stats)
    brief["theme_key"] = f"{theme['type']}:{theme['key']}"
    brief["backfill"] = BRIEF_DATE < NOW.date()  # 오늘 이전 날짜로 채운 초기 편
    save(target, brief, indent=1)

    days = [d for d in index.get("days", []) if d.get("date") != brief["date"]]
    days.append({"date": brief["date"], "title": brief["title"], "theme_type": theme["type"],
                 "theme_label": theme["label"], "theme_key": brief["theme_key"],
                 "people": brief["stats"]["people"], "cap_krw": brief["stats"]["cap_krw"],
                 "flows": brief["stats"]["flows"]})
    days.sort(key=lambda d: d["date"], reverse=True)
    save(index_p, {"updated_at": NOW.isoformat(timespec="seconds"), "count": len(days),
                   "source": "렛츠피플 관계 기록 × DART 지분·공시 (scripts/intel/build_relation_brief.py)",
                   "days": days[:400]}, indent=1)
    # 오래된 편은 400일까지만 남긴다
    for p in sorted(OUT.glob("20*.json"))[:-400]:
        p.unlink()
    log(f"{brief['date']} — {brief['theme']['type_label']} {brief['theme']['label']} · {brief['title']} "
        f"(인물 {brief['stats']['people']} · 흐름 {brief['stats']['flows']} · 누적 {len(days)}편)")


if __name__ == "__main__":
    main()
