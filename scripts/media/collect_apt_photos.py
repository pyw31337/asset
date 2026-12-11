#!/usr/bin/env python3
"""단지 사진 수집기 — 자유 라이선스 사진(Wikimedia Commons)만 받는다.

왜 Commons만 쓰나: 네이버부동산·카카오맵 단지 사진은 저작권자 사진이라 공개 사이트에
복제해 실을 수 없다. Commons에서 단지 이름으로 검색해 자유 라이선스 사진이 있으면 쓰고,
없으면 화면이 단지 도식(SVG)으로 대체한다. (수집 0건도 정상 결과다 — 그대로 보고한다.)

- 대상: `data/realestate/apt/<시군구>.json`의 단지 중 거래가 많은 순
  (수도권은 `--per-gu-priority`곳까지 — 서울·인천·경기 단지를 먼저·많이 찾는다)
- 저장: `data/img/apt/<시군구>-<해시>.webp` (가로 420px, 40KB 이하) + `data/img/index.json`의 `apt`
- 매니페스트에 작가·라이선스·원문 URL을 남겨 화면에서 출처를 표시한다.

사용: python3 scripts/media/collect_apt_photos.py [--per-gu 12] [--force]
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data/img/apt"
INDEX = ROOT / "data/img/index.json"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")
API = "https://commons.wikimedia.org/w/api.php"


def api(params: dict) -> dict:
    params = {**params, "format": "json", "formatversion": "2"}
    url = API + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": "letsasset/1.0 (contact: pyw213@naver.com)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def search(query: str) -> list[dict]:
    try:
        d = api({"action": "query", "generator": "search", "gsrsearch": query,
                 "gsrnamespace": "6", "gsrlimit": "4", "prop": "imageinfo",
                 "iiprop": "url|size|extmetadata", "iiurlwidth": "900"})
    except Exception:
        return []
    return [p for p in (d.get("query", {}).get("pages") or []) if p.get("imageinfo")]


def clean_meta(info: dict) -> dict:
    m = info.get("extmetadata", {})
    def g(k):
        v = m.get(k, {}).get("value", "")
        import re
        return re.sub(r"<[^>]+>", "", str(v)).strip()
    return {"artist": g("Artist")[:80], "license": g("LicenseShortName"), "page": info.get("descriptionurl") or ""}


def save(url: str, dest: Path) -> bool:
    from PIL import Image
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            blob = r.read()
        im = Image.open(io.BytesIO(blob)).convert("RGB")
    except Exception:
        return False
    w = 420
    if im.width > w:
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, "WEBP", quality=74, method=6)
    return dest.stat().st_size <= 60_000


def watch_keys() -> set[str]:
    """즐겨찾기 우선 목록(config/watch_apts.json) → {"시군구|단지명"}."""
    try:
        d = json.loads((ROOT / "config/watch_apts.json").read_text())
        return {f"{a['code']}|{a['apt']}" for a in d.get("apts", [])}
    except Exception:
        return set()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--per-gu", type=int, default=12)
    ap.add_argument("--per-gu-priority", type=int, default=0, help="수도권(서울·인천·경기) 시군구별 상한(0이면 --per-gu와 같음)")
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    # 다른 수집기(로고·인물·지도 썸네일)가 같은 파일에 쓰는 sections 를 지우지 않도록 통째로 이어받는다.
    index = {"updated_at": "2026-12-04", "source": "각 사 공식 웹사이트 파비콘", "items": {}, "apt": {}}
    if INDEX.exists():
        try:
            index = {**index, **json.loads(INDEX.read_text())}
        except Exception:
            pass
    index.setdefault("apt", {})
    index["count"] = len(index.get("items") or {})

    apt_dir = ROOT / "data/realestate/apt"
    # 수도권 우선: 서울·인천·경기 시군구부터, 수도권은 더 많은 단지를 찾는다
    try:
        _cfg = json.loads((ROOT / "config/realestate_regions.json").read_text())
        _prio = {g: i for i, g in enumerate(_cfg.get("priority_groups", ["seoul", "incheon", "gyeonggi"]))}
        _group_of = {str(c): g["id"] for g in _cfg.get("groups", []) for c, _n in g.get("regions", [])}
        _rank = lambda c: _prio.get(_group_of.get(c, ""), len(_prio))  # noqa: E731
    except Exception:
        _prio, _rank = {}, lambda c: 0  # noqa: E731
    per_gu_priority = args.per_gu_priority or args.per_gu
    got = tried = 0
    for path in sorted(apt_dir.glob("*.json"), key=lambda p: _rank(p.stem)):
        code = path.stem
        data = json.loads(path.read_text())
        favs = watch_keys()
        ordered = sorted(data.items(), key=lambda kv: -len(kv[1]))
        # 즐겨찾기 단지는 거래 순위와 무관하게 먼저, 그다음 거래 상위 per_gu 곳.
        cap = per_gu_priority if _rank(code) < len(_prio) else args.per_gu
        ranked = [kv for kv in ordered if f"{code}|{kv[0]}" in favs] + ordered[:cap]
        for apt, rows in ranked:
            umd = next((r[6] for r in rows if len(r) > 6), "") or ""
            key = f"{code}|{apt}"
            if key in index["apt"] and not args.force:
                continue
            tried += 1
            hits = search(f'{apt} 아파트')
            if f"{code}|{apt}" in favs:  # 즐겨찾기는 질의를 넓혀 한 번 더 찾는다(띄어쓰기·지명 변형)
                hits += search(apt) + search(f'{umd} {apt}')
            best = None
            for p in hits:
                info = p["imageinfo"][0]
                if int(info.get("width", 0)) < 500:
                    continue
                if apt[:3] and apt[:3] not in p.get("title", ""):
                    continue
                best = p
                break
            if not best:
                continue
            info = best["imageinfo"][0]
            h = hashlib.sha1(f"{code}{apt}".encode()).hexdigest()[:10]
            dest = OUT / f"{code}-{h}.webp"
            if dest.exists() and not args.force:
                ok = True
            else:
                ok = save(info.get("thumburl") or info["url"], dest)
            if not ok:
                continue
            got += 1
            index["apt"][key] = {"f": dest.name, "apt": apt, "umd": umd, **clean_meta(info),
                                 "b": dest.stat().st_size}

    INDEX.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    size = sum(p.stat().st_size for p in OUT.glob("*.webp")) if OUT.exists() else 0
    print(f"apt photos: 검색 {tried} · 수집 {got} · 파일 {len(index['apt'])} / {size/1024:.0f}KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
