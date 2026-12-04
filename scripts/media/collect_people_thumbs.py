#!/usr/bin/env python3
"""인물 썸네일 수집기 — 렛츠피플·위키데이터가 가리키는 인물 사진을 작은 원형 썸네일 WebP로 저장한다.

- 대상: `data/intel/interests/*.json`(인물·관계 편)의 인물 노드와 `data/intel/people_photos.json`
  가 가진 위키미디어 공용 사진 URL. 사진이 없는 인물은 파일을 만들지 않고 화면이 모노그램 아바타를 쓴다.
- 저장: `data/img/people/<QID 또는 이름해시>.webp` (128×128, 8KB 이하) + `data/img/index.json` 의 `people`
- 매니페스트에 QID·원문 문서·작가·라이선스를 남긴다(화면은 원문 링크로 돌아갈 수 있다).
- 법적 메모: 위키미디어 공용의 자유 라이선스 사진만 쓴다. 초상 사진은 인물 식별 목적으로만 작게 쓴다.

사용: python3 scripts/media/collect_people_thumbs.py [--force] [--limit N]
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data/img/people"
INDEX = ROOT / "data/img/index.json"
INTEL = ROOT / "data/intel"
UA = "LetsAsset/1.0 (photo thumbnails; contact pyw213@naver.com)"


def get(url: str, timeout: int = 40) -> bytes | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except Exception:
        return None


def jget(url: str) -> dict:
    blob = get(url)
    return json.loads(blob.decode()) if blob else {}


def slug(node: dict) -> str:
    qid = node.get("qid")
    if qid:
        return qid
    return "n-" + hashlib.sha1(node["name"].encode()).hexdigest()[:12]


def credit(photo_url: str) -> dict:
    """위키미디어 공용 파일의 작가·라이선스(화면 출처 표기용)."""
    m = re.search(r"Special:FilePath/([^?]+)", photo_url)
    if not m:
        return {}
    title = "File:" + urllib.parse.unquote(m.group(1)).replace("_", " ")
    q = urllib.parse.urlencode({
        "action": "query", "titles": title, "prop": "imageinfo",
        "iiprop": "extmetadata|url", "format": "json", "formatversion": "2",
    })
    d = jget("https://commons.wikimedia.org/w/api.php?" + q)
    pages = d.get("query", {}).get("pages") or []
    if not pages or "imageinfo" not in pages[0]:
        return {}
    info = pages[0]["imageinfo"][0]
    meta = info.get("extmetadata", {})

    def g(k: str) -> str:
        v = meta.get(k, {}).get("value", "")
        return re.sub(r"<[^>]+>", "", str(v)).strip()

    return {
        "artist": g("Artist")[:60],
        "license": g("LicenseShortName"),
        "page": info.get("descriptionurl") or "",
    }


def save_square(blob: bytes, dest: Path) -> bool:
    from PIL import Image
    try:
        im = Image.open(io.BytesIO(blob))
        im.load()
    except Exception:
        return False
    im = im.convert("RGB")
    w, h = im.size
    side = min(w, h)
    # 인물 사진은 얼굴이 위쪽에 오는 경우가 많아 세로 사진은 위에서 조금만 자른다
    top = 0 if h <= w else int((h - side) * 0.18)
    left = (w - side) // 2
    im = im.crop((left, top, left + side, top + side)).resize((128, 128), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    q = 86
    while q >= 60:
        im.save(dest, "WEBP", quality=q, method=6)
        if dest.stat().st_size <= 8_000:
            return True
        q -= 8
    return dest.stat().st_size <= 12_000


def collect_targets() -> dict[str, dict]:
    """이름 → {name, qid, photo, people} — 최근 편부터, 사진이 있는 것 우선."""
    out: dict[str, dict] = {}
    cache = {}
    p = INTEL / "people_photos.json"
    if p.exists():
        try:
            cache = json.loads(p.read_text())
        except Exception:
            cache = {}
    briefs = sorted((INTEL / "interests").glob("2*.json"), reverse=True) if (INTEL / "interests").exists() else []
    for f in briefs:
        try:
            b = json.loads(f.read_text())
        except Exception:
            continue
        for node in (b.get("graph", {}).get("nodes") or []):
            if node.get("kind") not in ("person", "context"):
                continue
            name = node.get("name")
            if not name or name in out:
                continue
            photo = node.get("photo")
            qid = node.get("qid")
            pc = cache.get(name) or {}
            photo = photo or pc.get("photo")
            qid = qid or pc.get("qid")
            if photo:
                out[name] = {"name": name, "qid": qid, "photo": photo, "people": node.get("people")}
    for name, pc in cache.items():
        if name not in out and pc.get("photo"):
            out[name] = {"name": name, "qid": pc.get("qid"), "photo": pc["photo"], "people": None}
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()

    targets = collect_targets()
    prev = {}
    if INDEX.exists():
        try:
            prev = json.loads(INDEX.read_text())
        except Exception:
            prev = {}
    index = {
        **prev,
        "updated_at": "2026-12-04",
        "source": prev.get("source") or "각 사 공식 웹사이트 아이콘(파비콘·터치 아이콘) — 식별 목적",
        "items": dict(prev.get("items") or {}),
        "apt": prev.get("apt", {}),
        "people": {},
    }

    done = missing = kept = 0
    items = list(targets.items())
    for name, t in items:
        if args.limit and done >= args.limit:
            break
        key = slug(t)
        dest = OUT / f"{key}.webp"
        if dest.exists() and not args.force:
            meta = (prev.get("people") or {}).get(name) or {}
            index["people"][name] = {"f": dest.name, "qid": t.get("qid"), **{k: meta.get(k) for k in ("artist", "license", "page") if meta.get(k)}}
            done += 1
            kept += 1
            continue
        photo = t["photo"]
        # 320px 폭의 작은 원본을 받아 128px로 줄인다(전송량·저장소 절약)
        blob = get(photo)
        if not blob or not save_square(blob, dest):
            missing += 1
            continue
        done += 1
        entry = {"f": dest.name, "qid": t.get("qid"), "b": dest.stat().st_size}
        entry.update({k: v for k, v in credit(photo).items() if v})
        index["people"][name] = entry

    INDEX.parent.mkdir(parents=True, exist_ok=True)
    index["count"] = len(index["items"])
    INDEX.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    total = sum(1 for _ in OUT.glob("*.webp")) if OUT.exists() else 0
    size = sum(p.stat().st_size for p in OUT.glob("*.webp")) if OUT.exists() else 0
    print(f"people: 대상 {len(items)} · 확보 {done}(유지 {kept}) · 실패 {missing} · 파일 {total}개 / {size/1024:.0f}KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
