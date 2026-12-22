#!/usr/bin/env python3
"""개발호재 수집기 — 서울시 정비사업 추진현황(공식 파일)과 철도 사업을 모아
지도 레이어용 `data/dev/projects.json`을 만든다.

자료
1) 서울특별시 「서울시 정비사업 추진현황」 (서울 열린데이터광장 OA-22856, 공공누리 제1유형)
   - 분기마다 XLSX로 갱신. 구역지정·추진위·조합설립·건축심의·사업시행·관리처분·이주·착공 날짜와
     건립 세대수가 들어 있다. 인증키 없이 내려받을 수 있다.
2) 철도·교통: `config/dev_rail.json` 큐레이션 항목 + 출처 링크 생존 확인.

좌표: 정비구역은 지번주소의 법정동을 뽑아 그 동의 경계 중심(행정동이 다르면 구 중심)에
핀을 찍는다. 구역 경계·정확한 필지 좌표는 공개 자료에 없어 **근사**로 표시한다.

사용: python3 scripts/realestate/collect_dev_news.py [--dry]
"""

from __future__ import annotations

import argparse
import io
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOWNLOAD = "https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false"
PAGE = "https://data.seoul.go.kr/dataList/OA-22856/S/1/datasetView.do"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")

STAGES = ["구역지정", "추진위", "조합설립", "건축심의", "사업시행", "관리처분", "이주", "착공"]

# 전국 재개발·재건축 정비사업 표준데이터 (공공데이터포털 15155703) — 서울 밖 구역을 채운다.
# API는 활용신청(자동승인) 후 serviceKey 로 부른다. 키가 없거나 막히면 서울 자료만 남기고 정상 종료한다.
NATIONAL_API = "https://api.data.go.kr/openapi/tn_pubr_public_redevelopment_reconstruction_project_api"
NATIONAL_PAGE = "https://www.data.go.kr/data/15155703/standard.do"


def national_rows(key: str, max_pages: int = 3) -> list[dict]:
    """전국 정비사업 표준데이터 — 한 페이지 1000행, 최대 max_pages 쪽.

    응답 형식: {"response":{"header":{...},"body":{"items":[{...}],"totalCount":N}}}
    실패(키 미등록·한도·미승인)는 예외를 올리지 않고 빈 목록 — 서울 자료는 그대로 쓴다.
    """
    if not key:
        return []
    kp = key if "%" in key else urllib.parse.quote(key, safe="")
    out: list[dict] = []
    for page in range(1, max_pages + 1):
        q = f"serviceKey={kp}&pageNo={page}&numOfRows=1000&type=json"
        try:
            req = urllib.request.Request(f"{NATIONAL_API}?{q}", headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                body = json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            print(f"전국 정비사업: HTTP {e.code} — 이 API 활용신청(자동승인)이 필요합니다")
            break
        except Exception as e:  # noqa: BLE001
            print(f"전국 정비사업: {type(e).__name__} {str(e)[:160]}")
            break
        resp = body.get("response") or {}
        code = str((resp.get("header") or {}).get("resultCode", ""))
        items = ((resp.get("body") or {}).get("items")) or []
        if isinstance(items, dict):
            items = [items]
        if code and code != "00":
            print(f"전국 정비사업: resultCode {code} {(resp.get('header') or {}).get('resultMsg', '')} — 건너뜀")
            break
        out.extend(items)
        total = int(((resp.get("body") or {}).get("totalCount")) or 0)
        if len(out) >= total or not items:
            break
    return out


def stage_of(text: str) -> tuple[str | None, int | None]:
    """'조합설립인가'·'사업시행인가' 같은 표기를 우리 8단계로 맞춘다. 모르는 표기는 비운다."""
    s = re.sub(r"\s+", "", str(text or ""))
    if not s:
        return None, None
    for st in sorted(STAGES, key=len, reverse=True):
        if st in s:
            return st, STAGES.index(st)
    for st, words in (("구역지정", ("지정", "고시")), ("추진위", ("추진위",)), ("조합설립", ("조합",)),
                      ("사업시행", ("시행",)), ("관리처분", ("처분",)), ("이주", ("이주",)), ("착공", ("착공", "공사"))):
        if any(w in s for w in words):
            return st, STAGES.index(st)
    return None, None


def sido_short(name: str) -> str:
    s = str(name or "").strip()
    for suf in ("특별시", "광역시", "특별자치시", "특별자치도", "도"):
        if s.endswith(suf):
            return s[: -len(suf)]
    return s


def region_for(sido: str, sgg: str, exact: dict, split: dict) -> str | None:
    """전국 자료의 '시도명·시군구명' → 우리 지역 코드.

    표준데이터는 시군구까지만 적는다('부천시'). 우리 지역 목록은 구까지 나뉜 곳이 있어
    ('부천 원미구'·'부천 소사구'·'부천 오정구') 이름이 하나로 정해지지 않으면 붙이지 않는다.
    """
    ek = (sido_short(sido), re.sub(r"\s+", "", sgg))
    if ek in exact:
        return exact[ek]
    cands = split.get(ek, [])
    return cands[0] if len(cands) == 1 else None



def fetch_xlsx(seq: str) -> bytes:
    data = {"infId": "OA-22856", "seqNo": seq, "seq": seq, "infSeq": "2"}
    req = urllib.request.Request(DOWNLOAD, data=urllib.parse.urlencode(data).encode(),
                                 headers={"User-Agent": UA, "Referer": PAGE,
                                          "Content-Type": "application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def read_rows(blob: bytes):
    import openpyxl
    wb = openpyxl.load_workbook(io.BytesIO(blob), data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    title = wb.sheetnames[0]
    return title, rows


def d(v):
    if not v:
        return None
    s = str(v)
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", s)
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None


def dong_of(addr: str) -> str | None:
    """'수송동146-12' → '수송동', '신문로1가158' → '신문로1가'"""
    if not addr:
        return None
    s = re.sub(r"\s+", "", str(addr))
    m = re.match(r"^(.+?(?:동|가|리))\d", s)
    if m:
        return m.group(1)
    m = re.match(r"^(.+?(?:동|가|리))$", s)
    return m.group(1) if m else None


def load_bounds():
    p = ROOT / "data/geo/bounds.json"
    if not p.exists():
        return {}, {}
    b = json.loads(p.read_text())
    gu, dongs = {}, {}
    for s in b["sgg"]:
        gu[s["code"]] = s["center"]
        d = ROOT / f"data/geo/dong/{s['code']}.json"
        if d.exists():
            dongs[s["code"]] = {x["name"]: x["center"] for x in json.loads(d.read_text())}
    return gu, dongs


# 법정동 → 행정동 (경계 자료가 행정동 기준인 구만 명시)
LEGAL_TO_ADMIN = {
    "11530": {"개봉동": ["개봉1동", "개봉2동", "개봉3동"], "구로동": ["구로1동", "구로2동", "구로3동", "구로4동", "구로5동"],
              "고척동": ["고척1동", "고척2동"], "오류동": ["오류1동", "오류2동"], "수궁동": ["수궁동"], "궁동": ["수궁동"],
              "온수동": ["수궁동"], "천왕동": ["오류2동"], "항동": ["항동"], "신도림동": ["신도림동"], "가리봉동": ["가리봉동"]},
}


def link_alive(url: str) -> bool:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=15) as r:
            return 200 <= r.status < 400
    except Exception:
        return False


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry", action="store_true")
    args = ap.parse_args()

    gu_center, dong_center = load_bounds()
    summary = json.loads((ROOT / "data/realestate/summary.json").read_text())["regions"]
    legal = {r["code"]: r["name"] for r in summary}
    region_by_name = {}
    region_split = {}
    for r in summary:
        label = sido_short(r.get("group_label", ""))
        key = (label, re.sub(r"\s+", "", r["name"]))
        region_by_name[key] = r["code"]
        parts = str(r["name"]).split()
        if len(parts) == 2 and parts[0].endswith("시"):   # '부천 원미구' → 시 단위 이름 '부천시'
            region_split.setdefault((label, parts[0]), []).append(r["code"])

    blob, title = None, ""
    for seq in ("2", "1"):
        try:
            blob = fetch_xlsx(seq)
            title, rows = read_rows(blob)
            break
        except Exception as e:
            print(f"정비사업 파일(seq={seq}) 실패: {e}")
    if not blob:
        return 1
    period = re.search(r"(\d{2})[.\s]*(\d{1,2})월", title)
    as_of = f"20{period.group(1)}-{int(period.group(2)):02d}" if period else ""

    projects = []
    for row in rows[4:]:
        if not row or not row[2] or not row[3]:
            continue
        gu_name = str(row[2]).strip()
        name = str(row[3]).strip()
        addr = str(row[4] or "").strip()
        road = str(row[5] or "").strip()
        public = str(row[6] or "").strip()
        zone = str(row[7] or "").strip()
        kind = str(row[8] or "").strip()
        stage = str(row[9] or "").strip()
        old_households = row[10] if isinstance(row[10], (int, float)) else None
        dates = {"구역지정": d(row[12]), "추진위": d(row[13]), "조합설립": d(row[14]),
                 "건축심의": d(row[15]), "사업시행": d(row[16]), "관리처분": d(row[17]),
                 "이주": d(row[20]), "착공": d(row[22])}
        total = row[23] if isinstance(row[23], int) else None
        sale = row[24] if isinstance(row[24], int) else None
        rent = row[25] if isinstance(row[25], int) else None

        code = next((c for c, n in legal.items() if n == gu_name or n.replace(" ", "") == gu_name), None)
        ldong = dong_of(addr)
        center = None
        approx = None
        if code and ldong and code in dong_center:
            m = LEGAL_TO_ADMIN.get(code, {})
            cands = m.get(ldong) or [ldong]
            for c in cands:
                if c in dong_center[code]:
                    center = dong_center[code][c]
                    approxn = "동 중심"
                    break
        if not center and code and code in gu_center:
            center = gu_center[code]
            approxn = "구 중심"
        projects.append({
            "id": f"{code or 'xx'}-{re.sub(r'[^0-9A-Za-z가-힣]', '', name)[:20]}",
            "gu": gu_name, "region": code, "dong": ldong, "name": name,
            "type": "정비사업", "kind": kind, "public": public, "zone": zone,
            "stage": stage, "stage_index": STAGES.index(stage) if stage in STAGES else None,
            "old_households": old_households, "units": total, "sale": sale, "rent": rent,
            "addr": addr, "road": road, "dates": {k: v for k, v in dates.items() if v},
            "lat": center[1] if center else None, "lon": center[0] if center else None,
            "loc_approx": approxn if center else None,
            "source": {"name": "서울시 정비사업 추진현황", "url": PAGE},
        })

    # 전국 재개발·재건축 정비사업 표준데이터 — 서울 밖 단지의 ‘정비구역’ 참고 지표가 쓴다.
    # 서울 자료와 같은 구역은 서울 쪽(동·날짜·세대수까지 있음)을 남기고 겹치면 버린다.
    national, n_err = [], ""
    try:
        nrow = national_rows(os.environ.get("DATA_GO_KR_SERVICE_KEY", ""))
    except Exception as e:  # noqa: BLE001
        nrow, n_err = [], f"{type(e).__name__}"
    seen = {(p["region"], re.sub(r"[^0-9A-Za-z가-힣]", "", p["name"]).replace("구역", "").replace("지구", "")) for p in projects if p["region"]}
    n_matched = n_unlinked = 0
    for r in nrow:
        zone = str(r.get("구역명") or "").strip()
        sgg = str(r.get("시군구명") or "").strip()
        sido = str(r.get("시도명") or "").strip()
        if not zone or not sgg:
            continue
        zkey = re.sub(r"[^0-9A-Za-z가-힣]", "", zone).replace("구역", "").replace("지구", "")
        code = region_for(sido, sgg, region_by_name, region_split)
        if not code:          # 우리 지역 목록에 없는 시군구 — 화면에 붙일 곳이 없어 세기만 한다
            n_unlinked += 1
            continue
        if (code, zkey) in seen:
            continue
        seen.add((code, zkey))
        n_matched += 1
        stage, sidx = stage_of(r.get("진행단계내용"))
        num = lambda v: int(re.sub(r"[^0-9]", "", str(v))) if re.sub(r"[^0-9]", "", str(v)) else None
        national.append({
            "id": f"nat-{code}-{re.sub(r'[^0-9A-Za-z가-힣]', '', zone)[:20]}",
            "gu": sgg, "region": code, "dong": None, "name": zone,
            "type": "정비사업", "kind": str(r.get("사업유형") or "재개발·재건축").strip(),
            "public": None, "zone": str(r.get("용도지역") or "").strip() or None,
            "stage": stage, "stage_index": sidx,
            "old_households": None, "units": num(r.get("세대수")), "sale": None, "rent": None,
            "bcr": float(str(r.get("건폐율")).replace("%", "")) if re.sub(r"[^0-9.]", "", str(r.get("건폐율") or "")) else None,
            "area": num(r.get("총면적")),
            "addr": None, "road": None,
            "dates": {"구역지정": d(r.get("지정일자"))} if d(r.get("지정일자")) else {},
            "lat": None, "lon": None, "loc_approx": "시군구",
            "source": {"name": "전국재개발재건축정비사업표준데이터", "url": NATIONAL_PAGE},
            "basis": d(r.get("데이터기준일자")),
        })

    # 철도·교통 큐레이션 + 링크 생존 확인
    rail_cfg = json.loads((ROOT / "config/dev_rail.json").read_text())
    rail = []
    for it in rail_cfg["items"]:
        srcs = []
        for s in it["sources"]:
            srcs.append({**s, "alive": link_alive(s["url"]), "checked": date.today().isoformat()})
        rail.append({**it, "sources": srcs, "type": it.get("type", "철도"),
                     "loc_approx": "역 위치 근사"})

    by_gu, by_stage = {}, {}
    for p in projects:
        by_gu[p["gu"]] = by_gu.get(p["gu"], 0) + 1
        by_stage[p["stage"]] = by_stage.get(p["stage"], 0) + 1

    out = {
        "updated_at": date.today().isoformat(),
        "as_of": as_of,
        "source": {
            "name": "서울특별시 「서울시 정비사업 추진현황」 (서울 열린데이터광장 OA-22856, 공공누리 제1유형)",
            "url": PAGE,
            "note": ("구역지정·추진위·조합설립·건축심의·사업시행·관리처분·이주·착공 날짜와 건립 세대수. "
                     "분기 갱신 파일을 그대로 옮기고, 좌표는 동 중심 근사."),
        },
        "stages": STAGES,
        "stats": {"count": len(projects), "by_gu": by_gu, "by_stage": by_stage,
                  "national": {"rows": len(nrow), "linked": n_matched, "unlinked": n_unlinked, "error": n_err or None}},
        "projects": projects + national,
        "rail": rail,
    }
    if args.dry:
        print(json.dumps({"as_of": as_of, "count": len(projects), "national": len(national), "gu": by_gu}, ensure_ascii=False)[:500])
        return 0
    path = ROOT / "data/dev/projects.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(f"dev: 서울 정비사업 {len(projects)}곳({as_of}) · 전국 {(len(nrow))}행 중 {len(national)}곳 연결 · 철도 {len(rail)}건 · "
          f"{path.stat().st_size / 1024:.0f}KB")
    guro = [p for p in projects if p["region"] == "11530"]
    print("구로구:", len(guro), "·", ", ".join(f"{p['name']}({p['stage']})" for p in guro[:8]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
