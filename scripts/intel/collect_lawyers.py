#!/usr/bin/env python3
"""
렛츠에셋 — 전관 변호사 원장 (공개 자료만 · 평가 없이 경력 사실만)

  python3 scripts/intel/collect_lawyers.py            # GitHub Actions 에서 실행 (위키미디어 요청 한도 때문에)
  python3 scripts/intel/collect_lawyers.py --selftest # 본문 분석 시험

'전관'의 정의(이 원장): 판사·검사(법원장·검사장·대법관·헌법재판관·검찰총장 포함)를 지낸 사람이 지금 법무법인·법률사무소에 있다고 공개 자료에 적힌 경우.
'예우'나 부정 여부는 판단하지 않는다 — 화면 문구도 '전관 변호사 현황'처럼 사실만.

출처
  1. 한국어 위키백과 분류: 대한민국의 판사·검사·대법관·헌법재판관·검찰총장·법무부 장관·변호사 (하위 분류 1단계까지)
  2. 위키데이터: 국적 대한민국 + 직업 판사(Q16533)·검사(Q600751) 인물과 그 한국어 위키백과 문서
  3. 각 문서의 위키 원문(정보상자·본문)에서 법원·검찰 직위와 법무법인 이름을 찾는다. 근거 문장을 같이 남긴다.
결과
  data/intel/lawyers.json            인물별 [이름, 전 직위(최고 직위), 로펌, 근거 문장, 출처 URL] + 로펌별 집계
  data/observability/lawyers.json    실제 호출·성공·실패 (RULE #75)
"""
from __future__ import annotations

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "intel" / "lawyers.json"
OBS = ROOT / "data" / "observability" / "lawyers.json"
KST = timezone(timedelta(hours=9))
WIKI = "https://ko.wikipedia.org/w/api.php"
UA = {"User-Agent": "LetsAsset/1.0 (https://pyw31337.github.io/asset/; public data collector)"}
stats = {"calls": 0, "ok": 0, "failed": 0, "titles": 0, "pages_parsed": 0}
errors: list[str] = []

CATS = ["분류:대한민국의 판사", "분류:대한민국의 검사", "분류:대한민국의 대법관", "분류:대한민국의 헌법재판관", "분류:대한민국의 검찰총장",
        "분류:대한민국의 법무부 장관", "분류:대한민국의 법원장", "분류:대한민국의 변호사", "분류:대한민국의 법조인"]

# ── 본문 분석 ──
COURT = r"(?:대법원|헌법재판소|[가-힣]{1,6}(?:고등|지방|가정|행정|회생|특허|민사지방|형사지방)법원|사법연수원|법원행정처)"
PROS = r"(?:대검찰청|[가-힣]{1,6}(?:고등|지방)검찰청|[가-힣]{1,6}지검|[가-힣]{1,6}고검|법무부)"
SUB = r"(?:\s*[가-힣]{1,6}(?:지원|지청|재판부))?"
MOD = r"(?:\s*(?:형사|민사|가사|수석|초대|원로|단독|배석|특수|공안|강력|형사\d+부|제\d+부|\d+부|반부패부|기획조정부))*"
TITLE = r"(대법원장|대법관|헌법재판소장|재판관|법원장|수석부장판사|부장판사|판사|검찰총장|고검장|검사장|지검장|차장검사|부장검사|지청장|검사|장관|차관|검찰국장)"
POST = re.compile(rf"(?<![가-힣])((?:{COURT}|{PROS}){SUB}{MOD}\s*{TITLE})(?![가-힣]*(?:비서|보좌|실장|직무대리))")
GLUE = re.compile(r"(?<![가-힣])((?:[가-힣]{1,6}(?:고등|지방|가정|행정|회생|특허)법원|[가-힣]{1,6}(?:고등|지방)검찰청|[가-힣]{1,6}지검|[가-힣]{1,6}고검)(?:\s*[가-힣]{1,6}(?:지원|지청))?)장(?![관실학비부원])")  # '제주지방법원장' · '부산고검장을'  (대법원장은 TOP_ONLY 로만)
TOP_ONLY = re.compile(r"제\s*\d+\s*대\s*(대법원장|헌법재판소장|검찰총장|법무부\s*장관)")
RANK = ["대법원장", "헌법재판소장", "대법관", "재판관", "검찰총장", "장관", "차관", "고검장", "법원장", "검사장", "지검장", "수석부장판사",
        "검찰국장", "차장검사", "부장판사", "지청장", "부장검사", "판사", "검사"]
RANK_ALL = None
RANK_KO = {"재판관": "헌법재판관", "장관": "법무부 장관", "차관": "법무부 차관"}
FIRM = re.compile(r"(김앤장|(?:법무법인|법무법인\s*\(유한\)|법무법인\(유한\)|법무조합)\s*[‘'\"「]?([가-힣A-Za-z0-9&]{1,12})|([가-힣A-Za-z]{1,10})\s*법률사무소)")
CUR = re.compile(r"(현재|현\s|현직|재직\s*중|~\s*\)|~\s*현재|~\s*$|에서\s*(?:변호사|대표변호사|고문|파트너|고문\s*변호사)(?:로)?\s*(?:활동|일하|근무|재직)|대표변호사|구성원\s*변호사|고문\s*변호사|고문으로|변호사로\s*(?:활동|개업|일하))")
RANK_ALL = [RANK_KO.get(r, r) for r in RANK]
CUR_KEYS = ("소속", "소속기관", "현직", "직업", "현 소속", "직장", "근무처", "현직위")
NOT_FIRM = {"설립", "소속", "등", "및", "의", "에서", "출신", "변호사", "대표", "대표변호사", "고문", "합동", "개인", "개업", "사무소", "로펌", "소재", "공동", "신설", "근무", "활동", "이후", "현재", "퇴임"}
PARTICLE = re.compile(r"(에서|에는|에게|으로|부터|까지|에|을|를|의|로|과|와|은|는|이|가)$")


def clean(wt: str) -> str:
    wt = re.sub(r"<ref[^>]*/>", "", wt)
    wt = re.sub(r"<ref.*?</ref>", "", wt, flags=re.S)
    wt = re.sub(r"<!--.*?-->", "", wt, flags=re.S)
    wt = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", wt)  # [[링크|글자]] → 글자
    wt = re.sub(r"'''?", "", wt)
    wt = re.sub(r"<br\s*/?>", "\n", wt)
    wt = re.sub(r"<[^>]+>", "", wt)
    return wt


def firm_name(n: str) -> str | None:
    """조사 떼기('태평양에서' → '태평양') · 이름이 아닌 말 거르기"""
    n = n.strip()
    if re.search(r"\d|년|월|부터|이후|당시|현재", n) or PARTICLE.fullmatch(n):
        return None
    for _ in range(2):
        if len(n) > 2 and PARTICLE.search(n):
            n = PARTICLE.sub("", n)
    return None if n in NOT_FIRM or len(n) < 2 else n


def norm_firm(m) -> str | None:
    if m.group(1).startswith("김앤장"):
        return "김앤장 법률사무소"
    if m.group(2):
        n = firm_name(m.group(2))
        return f"법무법인 {n}" if n else None
    if m.group(3):
        n = firm_name(m.group(3))
        return f"{n} 법률사무소" if n else None
    return None


def best_rank(posts: list[str]) -> str | None:
    found = set()
    for p in posts:
        m = re.search(TITLE + r"$", p)
        if m:
            t = m.group(1)
            if t in ("장관", "차관") and "법무부" not in p:
                continue
            if t == "재판관" and "헌법재판소" not in p:
                continue
            found.add(t)
        elif p.endswith("장"):
            found.add("법원장" if "법원" in p else "검사장")
    for r in RANK:
        if r in found:
            return RANK_KO.get(r, r)
    return None


def parse(title: str, wikitext: str) -> dict | None:
    t = clean(wikitext)
    lines = [x.strip(" *#|") for x in t.split("\n") if x.strip()]
    posts, firms = [], {}

    def addp(p):
        p = re.sub(r"\s+", " ", p).strip()
        if p not in posts:
            posts.append(p)
    for ln in lines:
        if ln.startswith("{{") or ln.startswith("분류:") or ln.lower().startswith("category"):
            continue
        for m in POST.finditer(ln):
            p = m.group(1)
            if re.search(r"(대법원장|헌법재판소장|검찰총장|장관|차관)$", p) and not TOP_ONLY.search(ln) and not re.search(r"제\s*\d+\s*대", ln) and ln.split("=")[0].strip() not in ("직위", "직책", "현직", "전직"):
                continue  # '대법원장이 임명' 같은 문맥 언급은 경력이 아님
            addp(p)
        for m in GLUE.finditer(ln):
            addp(m.group(0))
        for m in TOP_ONLY.finditer(ln):
            addp(m.group(1))
        for m in FIRM.finditer(ln):
            f = norm_firm(m)
            if not f:
                continue
            s_ = max(0, m.start() - 40)
            ev = ln[s_:m.end() + 40].strip()
            key = ln.split("=")[0].strip() if "=" in ln[:20] else ""
            cur = bool(CUR.search(ln[max(0, m.start() - 25):m.end() + 30])) or key in CUR_KEYS
            d = firms.setdefault(f, {"firm": f, "evidence": ev[:160], "current_hint": False, "mentions": 0})
            d["mentions"] += 1
            if cur and not d["current_hint"]:
                d["evidence"] = ev[:160]
            d["current_hint"] = d["current_hint"] or cur
    judicial = [p for p in posts if re.search(r"판사|대법|법원장|재판관|검사|검찰|지검|고검|지청|법무부|장$", p)]
    if not judicial:
        return None
    flist = sorted(firms.values(), key=lambda f: (not f["current_hint"], -f["mentions"]))
    cur = [f for f in flist if f["current_hint"]]
    return {"name": re.sub(r"\s*\(.*\)$", "", title), "title": title, "top_post": best_rank(judicial), "posts": judicial[:12],
            "firm": cur[0]["firm"] if cur else None, "firm_evidence": cur[0]["evidence"] if cur else None,
            "firms_mentioned": flist[:6], "firm_is_current_hint": bool(cur),
            "wikipedia": "https://ko.wikipedia.org/wiki/" + urllib.parse.quote(title.replace(" ", "_"))}


# ── 받기 ──
def get(params: dict, base=WIKI):
    stats["calls"] += 1
    url = base + "?" + urllib.parse.urlencode({**params, "format": "json", "formatversion": "2", "maxlag": "5"})
    for i in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                d = json.loads(r.read())
            if "error" in d and d["error"].get("code") == "maxlag":
                time.sleep(5 * (i + 1))
                continue
            stats["ok"] += 1
            return d
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(5 * (i + 1) if "429" in str(e) else 2 * (i + 1))
    stats["failed"] += 1
    errors.append(f"{params.get('list') or params.get('prop')} {str(last)[:120]}")
    return None


def category_titles() -> set[str]:
    titles, seen_cats = set(), set()
    todo = [(c, 0) for c in CATS]
    while todo:
        cat, depth = todo.pop(0)
        if cat in seen_cats:
            continue
        seen_cats.add(cat)
        cont = {}
        while True:
            d = get({"action": "query", "list": "categorymembers", "cmtitle": cat, "cmlimit": "500", "cmtype": "page|subcat", **cont})
            time.sleep(1)
            if not d:
                break
            for m in d.get("query", {}).get("categorymembers", []):
                if m["ns"] == 14 and depth < 1:
                    todo.append((m["title"], depth + 1))
                elif m["ns"] == 0:
                    titles.add(m["title"])
            if "continue" not in d:
                break
            cont = {"cmcontinue": d["continue"]["cmcontinue"]}
    return titles


def wikidata_titles() -> set[str]:
    q = """SELECT ?t WHERE { ?p wdt:P27 wd:Q884; wdt:P106 ?o. VALUES ?o { wd:Q16533 wd:Q600751 }
      ?a schema:about ?p; schema:isPartOf <https://ko.wikipedia.org/>; schema:name ?t }"""
    stats["calls"] += 1
    try:
        url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": q, "format": "json"})
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
            b = json.loads(r.read())["results"]["bindings"]
        stats["ok"] += 1
        return {x["t"]["value"] for x in b}
    except Exception as e:  # noqa: BLE001
        stats["failed"] += 1
        errors.append(f"wikidata {e}"[:150])
        return set()


def fetch_pages(titles: list[str]):
    for i in range(0, len(titles), 50):
        batch = titles[i:i + 50]
        d = get({"action": "query", "prop": "revisions|pageprops", "rvprop": "content", "rvslots": "main", "ppprop": "wikibase_item", "titles": "|".join(batch), "redirects": "1"})
        time.sleep(1)
        for p in (d or {}).get("query", {}).get("pages", []):
            revs = p.get("revisions") or []
            if revs:
                yield p["title"], revs[0]["slots"]["main"].get("content", ""), (p.get("pageprops") or {}).get("wikibase_item")


def wikidata_check(people: list[dict]):
    """교차검증: 위키백과 본문에서 읽은 직위·로펌을 위키데이터(P39 직위, P108 소속)와 맞춰 본다"""
    qids = [p["wikidata"].rsplit("/", 1)[1] for p in people if p.get("wikidata")]
    facts: dict[str, dict] = {}
    for i in range(0, len(qids), 80):
        vals = " ".join(f"wd:{q}" for q in qids[i:i + 80])
        q = f"""SELECT ?p ?prop ?l WHERE {{ VALUES ?p {{ {vals} }} VALUES ?prop {{ wdt:P39 wdt:P108 wdt:P106 }}
          ?p ?prop ?x. ?x rdfs:label ?l. FILTER(lang(?l)="ko") }}"""
        stats["calls"] += 1
        try:
            url = "https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": q, "format": "json"})
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
                for b in json.loads(r.read())["results"]["bindings"]:
                    f = facts.setdefault(b["p"]["value"].rsplit("/", 1)[1], {"post": [], "emp": [], "occ": []})
                    f[{"P39": "post", "P108": "emp", "P106": "occ"}[b["prop"]["value"].rsplit("/", 1)[1]]].append(b["l"]["value"])
            stats["ok"] += 1
        except Exception as e:  # noqa: BLE001
            stats["failed"] += 1
            errors.append(f"wikidata check {e}"[:150])
        time.sleep(2)
    KEY = {"대법원장": "대법원장", "헌법재판소장": "헌법재판소장", "대법관": "대법관", "헌법재판관": "재판관", "검찰총장": "검찰총장", "법무부 장관": "법무부",
           "법무부 차관": "법무부", "고검장": "검", "법원장": "법원", "검사장": "검", "지검장": "검", "부장판사": "판사", "판사": "판사", "차장검사": "검사", "부장검사": "검사", "검사": "검사"}
    for p in people:
        f = facts.get((p.get("wikidata") or "").rsplit("/", 1)[-1])
        if not f:
            p["verified"] = {"wikidata": False}
            continue
        k = KEY.get(p["top_post"] or "", "@@")
        post_ok = any(k in x for x in f["post"] + f["occ"])
        core = (p.get("firm") or "").replace("법무법인 ", "").replace(" 법률사무소", "")
        firm_ok = bool(core) and any(core in x for x in f["emp"])
        p["verified"] = {"wikidata": True, "post_wikidata": post_ok, "firm_wikidata": firm_ok, "wikidata_posts": f["post"][:6], "wikidata_employers": f["emp"][:4]}


def main():
    if "--selftest" in sys.argv:
        return selftest()
    started = datetime.now(timezone.utc)
    titles = sorted(category_titles() | wikidata_titles())
    stats["titles"] = len(titles)
    people = []
    for title, wt, qid in fetch_pages(titles):
        stats["pages_parsed"] += 1
        r = parse(title, wt)
        if r:
            r["wikidata"] = f"https://www.wikidata.org/wiki/{qid}" if qid else None
            people.append(r)
    wikidata_check(people)
    jeongwan = [p for p in people if p["firm"]]
    by_firm: dict[str, list] = {}
    for p in jeongwan:
        by_firm.setdefault(p["firm"], []).append({"name": p["name"], "top_post": p["top_post"]})
    firms = sorted(({"firm": f, "count": len(v), "people": sorted(v, key=lambda x: RANK_ALL.index(x["top_post"]) if x["top_post"] in RANK_ALL else 99)} for f, v in by_firm.items()), key=lambda x: -x["count"])
    if stats["pages_parsed"] < 100 and OUT.exists():
        print(f"[lawyers] 문서 {stats['pages_parsed']}개뿐 — 지난 자료를 지킵니다. {errors[:3]}", file=sys.stderr)
    else:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(json.dumps({
            "updated_at": datetime.now(KST).isoformat(timespec="seconds"),
            "definition": "판사·검사(대법관·법원장·검사장·검찰총장 등 포함) 경력이 있고, 공개 자료(위키백과)에 법무법인·법률사무소가 적힌 사람. 부정·예우 여부는 판단하지 않음.",
            "caveats": ["위키백과 문서가 있는 사람만 들어간다(고위직 위주).", "firm 은 '현재·재직 중·~ )·정보상자 소속' 같은 현재 표시가 있는 로펌만. 그 밖의 언급은 firms_mentioned (과거 소속·사건 언급일 수 있음).", "같은 이름 문서는 '(법조인)' 같은 구분자로 나뉘어 있다."],
            "sources": ["한국어 위키백과 (CC BY-SA 4.0)", "위키데이터"],
            "counts": {"judicial_people": len(people), "with_firm": len(jeongwan), "firms": len(firms),
                       "post_confirmed_by_wikidata": sum(1 for p in people if (p.get("verified") or {}).get("post_wikidata")),
                       "firm_confirmed_by_wikidata": sum(1 for p in people if (p.get("verified") or {}).get("firm_wikidata"))},
            "firms": firms, "people": sorted(people, key=lambda p: (p["firm"] is None, RANK_ALL.index(p["top_post"]) if p["top_post"] in RANK_ALL else 99)),
        }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    OBS.parent.mkdir(parents=True, exist_ok=True)
    OBS.write_text(json.dumps({"schema": "lets_observability_v1", "service_id": "asset", "source": "kowiki_wikidata_lawyers",
                               "observed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                               "duration_s": round((datetime.now(timezone.utc) - started).total_seconds(), 1),
                               "counts": {**stats, "judicial_people": len(people), "with_firm": len(jeongwan)}, "errors": errors[:20]}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[lawyers] 호출 {stats['calls']} · 실패 {stats['failed']} · 문서 {stats['pages_parsed']}/{stats['titles']} · 판검사 경력 {len(people)}명 · 로펌 확인 {len(jeongwan)}명 · 로펌 {len(firms)}곳")


def selftest():
    samples = {
        "홍길동 (법조인)": """{{법조인 정보
| 이름 = 홍길동
| 직업 = 변호사
| 소속 = [[법무법인 광장]]
}}
'''홍길동'''(1960년 ~ )은 대한민국의 법조인이다. [[서울중앙지방검찰청]] 차장검사, [[대검찰청]] 반부패부장, [[부산고등검찰청]] 검사장을 지냈다. 현재 [[법무법인 광장]] 대표변호사로 활동하고 있다.<ref>기사</ref>
== 경력 ==
* [[서울중앙지방법원]] 판사
* 김앤장 법률사무소 변호사 (2010~2012)
[[분류:대한민국의 검사]]""",
        "김판사": """'''김판사'''는 대한민국의 판사이다. [[수원지방법원]] 부장판사, [[서울고등법원]] 부장판사를 거쳐 [[대전지방법원]] 법원장을 지냈다.""",
        "이무관": """'''이무관'''은 대한민국의 기업인이다.""",
    }
    for t, w in samples.items():
        print(t, "→", json.dumps(parse(t, w), ensure_ascii=False))


if __name__ == "__main__":
    main()
