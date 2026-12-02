#!/usr/bin/env python3
"""
렛츠에셋 — 금융감독원 DART 수집 (최대주주 보유 주식 · 매일 공시 목록)

  OPENDART_API_KEY=... python3 scripts/intel/collect_dart.py

출처: OpenDART (opendart.fss.or.kr) — 키는 GitHub Secrets OPENDART_API_KEY
  1. corpCode.xml          전체 회사 고유번호 ↔ 종목코드 (주 1회 새로 받음)
  2. hyslrSttus.json       회사별 '최대주주 및 특수관계인 주식 소유 현황' (정기보고서 기준)
                           — 최신 보고서부터 찾아 받고 30일 지나면 다시 받는다. 한 번에 max_calls 까지 → 다음 실행에서 이어서 (RULE #76)
                           — 시가총액 큰 회사부터 채운다
  3. list.json             최근 공시 목록 (오늘 포함 4일치 · 매번 새로)
결과 (data/dart/ — 커밋하지 않고 Actions 캐시에 이어 붙인다)
  data/dart/corp_codes.json            {종목코드: [고유번호, 회사명]}
  data/dart/holders/<종목코드>.json     {fetched_at, corp_code, corp_name, bsns_year, reprt_code, rows:[[이름, 관계, 주식 종류, 기말 주식수, 기말 지분율]]}
  data/dart/disclosures/<YYYYMMDD>.json [[접수번호, 회사명, 종목코드, 시장(Y/K/N/E), 보고서명, 제출인, 접수일, 비고]]
  data/dart/insider/<종목코드>.json     임원·주요주주 특정증권 소유 보고 (elestock) 최근 2년 — 시총 상위 FILINGS_TOP 곳, 7일마다
                                       [[접수일, 보고자, 직위, 등기임원, 주요주주, 보유 수, 증감, 보유 비율, 증감 비율, 접수번호]]
  data/dart/dividends/<종목코드>.json   배당(사업보고서) [[구분, 주식 종류, 당기, 전기, 전전기]] — 90일마다
  data/dart/financials/<연도>_<보고서>.json  상장사 주요 계정 {종목코드: {CFS|OFS: {revenue|op|net|assets|liabilities|equity: [당기, 당기 누적, 전기]}}}
  data/dart/major/<종목코드>.json       5% 대량보유 상황 보고 (majorstock) 최근 2년
                                       [[접수일, 보고자, 보고 구분, 보유 수, 증감, 보유 비율, 증감 비율, 보고 사유, 접수번호]]
  data/observability/dart.json         실제 호출·성공·실패 건수 (RULE #75)
"""
from __future__ import annotations

import io
import json
import os
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "dart"
API = "https://opendart.fss.or.kr/api"
KST = timezone(timedelta(hours=9))
MAX_CALLS = int(os.environ.get("DART_MAX_CALLS", "2500"))
REFRESH_DAYS = 30
FILINGS_TOP = int(os.environ.get("DART_FILINGS_TOP", "400"))
FILINGS_MAX = int(os.environ.get("DART_FILINGS_MAX_CALLS", "900"))
FILINGS_REFRESH_DAYS = 7
DIV_MAX = int(os.environ.get("DART_DIV_MAX_CALLS", "600"))
stats = {"calls": 0, "ok": 0, "no_data": 0, "failed": 0, "holders_updated": 0, "disclosures": 0}
errors: list[str] = []
KEY = os.environ.get("OPENDART_API_KEY", "").strip()
DEADLINE = float("inf")


def call(path: str, **params) -> bytes | None:
    url = f"{API}/{path}?" + urllib.parse.urlencode({"crtfc_key": KEY, **params})
    last = None
    for i in range(3):
        if time.monotonic() >= DEADLINE:
            raise SystemExit("[dart] 실행 시간 한도 도달 · 다음 수집에서 이어서 진행")
        stats["calls"] += 1
        try:
            remaining = max(1, DEADLINE - time.monotonic())
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "LetsAsset DART collector"}), timeout=min(30, remaining)) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 * (i + 1))
    stats["failed"] += 1
    errors.append(f"{path} {params.get('corp_code', '')} {last}".replace(KEY, "[redacted]")[:200])
    return None


def jcall(path: str, **params) -> dict | None:
    b = call(path, **params)
    if b is None:
        return None
    try:
        d = json.loads(b)
    except ValueError:
        stats["failed"] += 1
        errors.append(f"{path} JSON 아님: {b[:120]!r}")
        return None
    st = d.get("status")
    if st == "000":
        stats["ok"] += 1
    elif st == "013":  # 조회된 데이터가 없음
        stats["no_data"] += 1
    else:
        stats["failed"] += 1
        errors.append(f"{path} {params.get('corp_code', '')} {st} {d.get('message')}"[:200])
        if st in ("010", "011", "012", "020", "021", "800", "901"):  # 키 오류·한도 초과·점검 → 더 부르지 않는다
            raise SystemExit(f"[dart] 중단: {st} {d.get('message')}")
    return d


def num(v):
    s = str(v or "").replace(",", "").strip()
    try:
        return int(float(s)) if s not in ("", "-") else None
    except ValueError:
        return None


def fnum(v):
    s = str(v or "").replace(",", "").strip()
    try:
        return float(s) if s not in ("", "-") else None
    except ValueError:
        return None


def corp_codes() -> dict:
    p = OUT / "corp_codes.json"
    if p.exists() and time.time() - p.stat().st_mtime < 7 * 86400:
        return json.loads(p.read_text(encoding="utf-8"))
    b = call("corpCode.xml")
    if not b or not b.startswith(b"PK"):
        if p.exists():
            return json.loads(p.read_text(encoding="utf-8"))
        raise SystemExit(f"[dart] 회사 고유번호 목록을 받지 못했습니다: {(b or b'')[:200]!r}")
    stats["ok"] += 1
    z = zipfile.ZipFile(io.BytesIO(b))
    root = ET.fromstring(z.read(z.namelist()[0]))
    out = {}
    for el in root.iter("list"):
        sc = (el.findtext("stock_code") or "").strip()
        if sc:
            out[sc] = [el.findtext("corp_code").strip(), (el.findtext("corp_name") or "").strip()]
    OUT.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return out


def report_candidates(today: date) -> list[tuple[str, str]]:
    """최신 정기보고서부터: 3분기(11014)·반기(11012)·1분기(11013)·사업보고서(11011)"""
    y = today.year
    out = []
    if today.month >= 12 or (today.month == 11 and today.day >= 20):
        out.append((str(y), "11014"))
    if today.month >= 9:
        out.append((str(y), "11012"))
    if today.month >= 6:
        out.append((str(y), "11013"))
    if today.month >= 4:
        out.append((str(y - 1), "11011"))
    out += [(str(y - 1), "11014"), (str(y - 1), "11012"), (str(y - 2), "11011")]
    seen, res = set(), []
    for c in out:
        if c not in seen:
            seen.add(c)
            res.append(c)
    return res[:4]


def holders(codes: dict, today: date):
    uni = ROOT / "data" / "market" / "universe.json"
    order = []
    if uni.exists():  # 시가총액 큰 회사부터 (보통주만)
        items = json.loads(uni.read_text(encoding="utf-8"))["items"]
        order = [x[0] for x in sorted((x for x in items if x[2] in ("KOSPI", "KOSDAQ") and x[3] == "stock"), key=lambda x: -(x[6] or 0))]
    order += [c for c in codes if c not in set(order)]
    d = OUT / "holders"
    d.mkdir(parents=True, exist_ok=True)
    cands = report_candidates(today)
    for sc in order:
        if sc not in codes:
            continue
        p = d / f"{sc}.json"
        if p.exists():
            old = json.loads(p.read_text(encoding="utf-8"))
            if (datetime.now(KST) - datetime.fromisoformat(old["fetched_at"])).days < REFRESH_DAYS:
                continue
        if stats["calls"] + len(cands) > MAX_CALLS:
            break
        corp, name = codes[sc]
        got = None
        for y, rc in cands:
            r = jcall("hyslrSttus.json", corp_code=corp, bsns_year=y, reprt_code=rc)
            time.sleep(0.12)
            if r and r.get("status") == "000" and r.get("list"):
                got = (y, rc, r["list"])
                break
        rows = []
        if got:
            for it in got[2]:
                nm = (it.get("nm") or "").strip()
                if not nm or nm in ("계", "합계", "소계"):
                    continue
                rows.append([nm, (it.get("relate") or "").strip(), (it.get("stock_knd") or "").strip(),
                             num(it.get("trmend_posesn_stock_co")), fnum(it.get("trmend_posesn_stock_qota_rt"))])
        p.write_text(json.dumps({"fetched_at": datetime.now(KST).isoformat(timespec="seconds"), "corp_code": corp, "corp_name": name,
                                 "bsns_year": got[0] if got else None, "reprt_code": got[1] if got else None,
                                 "rcept_no": got[2][0].get("rcept_no") if got else None, "rows": rows},
                                ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        stats["holders_updated"] += 1


def filings(codes: dict, today: date):
    """시총 상위 회사의 임원·주요주주 소유 보고와 5% 대량보유 보고 (회사마다 전체 이력이 한 번에 온다 → 최근 2년만 남김)"""
    uni = ROOT / "data" / "market" / "universe.json"
    if not uni.exists():
        return
    items = json.loads(uni.read_text(encoding="utf-8"))["items"]
    top = [x[0] for x in sorted((x for x in items if x[2] in ("KOSPI", "KOSDAQ") and x[3] == "stock"), key=lambda x: -(x[6] or 0))][:FILINGS_TOP]
    since = (today - timedelta(days=730)).strftime("%Y%m%d")
    used = 0
    for kind, path, conv in (
        ("insider", "elestock.json", lambda it: [it.get("rcept_dt"), it.get("repror"), it.get("isu_exctv_ofcps"), it.get("isu_exctv_rgist_at"), it.get("isu_main_shrholdr"),
                                                 num(it.get("sp_stock_lmp_cnt")), num(it.get("sp_stock_lmp_irds_cnt")), fnum(it.get("sp_stock_lmp_rate")), fnum(it.get("sp_stock_lmp_irds_rate")), it.get("rcept_no")]),
        ("major", "majorstock.json", lambda it: [it.get("rcept_dt"), it.get("repror"), it.get("report_tp"), num(it.get("stkqy")), num(it.get("stkqy_irds")),
                                                 fnum(it.get("stkrt")), fnum(it.get("stkrt_irds")), (it.get("report_resn") or "").strip()[:200], it.get("rcept_no")]),
    ):
        d = OUT / kind
        d.mkdir(parents=True, exist_ok=True)
        for sc in top:
            if sc not in codes:
                continue
            p = d / f"{sc}.json"
            if p.exists() and time.time() - p.stat().st_mtime < FILINGS_REFRESH_DAYS * 86400:
                continue
            if used >= FILINGS_MAX:
                return
            used += 1
            r = jcall(path, corp_code=codes[sc][0])
            time.sleep(0.12)
            if r is None:
                continue
            rows = [conv(it) for it in (r.get("list") or []) if (it.get("rcept_dt") or "").replace("-", "") >= since]
            rows.sort(key=lambda x: x[0] or "", reverse=True)
            p.write_text(json.dumps({"fetched_at": datetime.now(KST).isoformat(timespec="seconds"), "corp_name": codes[sc][1], "rows": rows},
                                    ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            stats[f"{kind}_updated"] = stats.get(f"{kind}_updated", 0) + 1


def dividends(codes: dict, today: date):
    """최대주주 자료가 있는 회사의 배당(사업보고서 alotMatter) — 주당 현금배당금·배당성향·시가배당률. 90일마다."""
    hd = OUT / "holders"
    d = OUT / "dividends"
    d.mkdir(parents=True, exist_ok=True)
    year = str(today.year - 1 if today.month >= 4 else today.year - 2)
    used = 0
    for hp in sorted(hd.glob("*.json")) if hd.exists() else []:
        sc = hp.stem
        p = d / f"{sc}.json"
        if p.exists() and time.time() - p.stat().st_mtime < 90 * 86400:
            continue
        if sc not in codes or used >= DIV_MAX:
            if used >= DIV_MAX:
                return
            continue
        used += 1
        r = jcall("alotMatter.json", corp_code=codes[sc][0], bsns_year=year, reprt_code="11011")
        time.sleep(0.12)
        if r is None:
            continue
        rows = [[(it.get("se") or "").strip(), (it.get("stock_knd") or "").strip(), (it.get("thstrm") or "").strip(), (it.get("frmtrm") or "").strip(), (it.get("lwfr") or "").strip()]
                for it in (r.get("list") or [])]
        p.write_text(json.dumps({"fetched_at": datetime.now(KST).isoformat(timespec="seconds"), "bsns_year": year, "rows": rows}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        stats["dividends_updated"] = stats.get("dividends_updated", 0) + 1


ACCTS = {"매출액": "revenue", "수익(매출액)": "revenue", "영업수익": "revenue", "영업이익": "op", "영업이익(손실)": "op", "당기순이익": "net", "당기순이익(손실)": "net",
         "자산총계": "assets", "부채총계": "liabilities", "자본총계": "equity"}


def financials(codes: dict, today: date):
    """상장사 주요 재무(다중회사 주요계정 fnlttMultiAcnt — 한 번에 100곳): 직전 사업연도 · 올해 최신 분기 · 작년 같은 분기. 30일마다."""
    y = today.year
    q = "11014" if today.month >= 12 or (today.month == 11 and today.day >= 15) else "11012" if today.month >= 9 else "11013" if today.month >= 6 else None
    periods = [(str(y - 1 if today.month >= 4 else y - 2), "11011")]
    if q:
        periods += [(str(y), q), (str(y - 1), q)]
    d = OUT / "financials"
    d.mkdir(parents=True, exist_ok=True)
    listed = sorted(codes.items())
    for yr, rc in periods:
        p = d / f"{yr}_{rc}.json"
        if p.exists() and time.time() - p.stat().st_mtime < 30 * 86400:
            continue
        out = {}
        for i in range(0, len(listed), 100):
            batch = listed[i:i + 100]
            r = jcall("fnlttMultiAcnt.json", corp_code=",".join(v[0] for _, v in batch), bsns_year=yr, reprt_code=rc)
            time.sleep(0.2)
            if not r or r.get("status") != "000":
                continue
            for it in r.get("list", []):
                sc = (it.get("stock_code") or "").strip()
                k = ACCTS.get((it.get("account_nm") or "").strip())
                if not sc or not k:
                    continue
                fs = it.get("fs_div") or ""
                e = out.setdefault(sc, {"CFS": {}, "OFS": {}, "currency": it.get("currency")})
                e.setdefault(fs, {})[k] = [num(it.get("thstrm_amount")), num(it.get("thstrm_add_amount")), num(it.get("frmtrm_amount"))]
        if out:
            p.write_text(json.dumps({"fetched_at": datetime.now(KST).isoformat(timespec="seconds"), "bsns_year": yr, "reprt_code": rc, "corps": out},
                                    ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            stats[f"financials_{yr}_{rc}"] = len(out)


def disclosures(today: date):
    d = OUT / "disclosures"
    d.mkdir(parents=True, exist_ok=True)
    for back in range(4):
        day = (today - timedelta(days=back)).strftime("%Y%m%d")
        rows, page = [], 1
        while True:
            r = jcall("list.json", bgn_de=day, end_de=day, page_no=page, page_count=100)
            time.sleep(0.12)
            if not r or r.get("status") != "000":
                break
            for it in r.get("list", []):
                rows.append([it.get("rcept_no"), it.get("corp_name"), (it.get("stock_code") or "").strip(), it.get("corp_cls"),
                             (it.get("report_nm") or "").strip(), it.get("flr_nm"), it.get("rcept_dt"), (it.get("rm") or "").strip()])
            if page >= int(r.get("total_page") or 1):
                break
            page += 1
        if rows:
            (d / f"{day}.json").write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            stats["disclosures"] += len(rows)


def main():
    global DEADLINE
    started = datetime.now(timezone.utc)
    DEADLINE = time.monotonic() + 60 * float(os.environ.get("DART_DEADLINE_MIN", "32"))
    today = datetime.now(KST).date()
    if not KEY:
        print("[dart] OPENDART_API_KEY 가 없어 건너뜁니다.", file=sys.stderr)
        return
    msg = ""
    try:
        codes = corp_codes()
        disclosures(today)
        financials(codes, today)
        holders(codes, today)
        filings(codes, today)
        dividends(codes, today)
    except SystemExit as e:
        msg = str(e)
        print(msg, file=sys.stderr)
    hd = OUT / "holders"
    (ROOT / "data" / "observability").mkdir(parents=True, exist_ok=True)
    (ROOT / "data" / "observability" / "dart.json").write_text(json.dumps({
        "schema": "lets_observability_v1", "service_id": "asset", "source": "opendart",
        "observed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "duration_s": round((datetime.now(timezone.utc) - started).total_seconds(), 1),
        "counts": {**stats, "holders_files": len(list(hd.glob("*.json"))) if hd.exists() else 0,
                   "insider_files": len(list((OUT / "insider").glob("*.json"))) if (OUT / "insider").exists() else 0,
                   "major_files": len(list((OUT / "major").glob("*.json"))) if (OUT / "major").exists() else 0},
        "stopped": msg, "errors": errors[:20]}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"[dart] 호출 {stats['calls']} · 성공 {stats['ok']} · 자료 없음 {stats['no_data']} · 실패 {stats['failed']} · 최대주주 갱신 {stats['holders_updated']}곳 · 공시 {stats['disclosures']}건")


if __name__ == "__main__":
    main()
