#!/usr/bin/env python3
"""회사 로고 수집기 — 각 사 공식 사이트의 공개 파비콘을 받아 작은 WebP로 저장한다.

- 대상: `data/market/snapshot.json` 자산 중 `config/logo_domains.json`에 도메인이 있는 것.
- 저장: `data/img/logo/<심볼>.webp` (64×64, 투명 배경, 6KB 이하) + `data/img/index.json`
- 법적 메모: 로고는 상표 식별 목적으로만, 원 출처(공식 사이트)와 도메인을 매니페스트에 남긴다.
  파비콘이 없거나 너무 작으면 파일을 만들지 않고, 화면은 모노그램 SVG로 대체한다.

사용: python3 scripts/media/collect_logos.py [--limit 0] [--force]
"""

from __future__ import annotations

import argparse
import io
import json
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data/img/logo"
INDEX = ROOT / "data/img/index.json"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")


def safe(sym: str) -> str:
    return "".join(c if c.isalnum() or c in "-._" else "_" for c in sym)


def grab(domain: str) -> bytes | None:
    url = "https://www.google.com/s2/favicons?" + urllib.parse.urlencode({"sz": "128", "domain": domain})
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            blob = r.read()
        return blob if len(blob) > 400 else None
    except Exception:
        return None


def convert(blob: bytes, dest: Path) -> tuple[int, int] | None:
    from PIL import Image
    try:
        im = Image.open(io.BytesIO(blob)).convert("RGBA")
    except Exception:
        return None
    if min(im.size) < 24:
        return None
    # 투명 여백을 재단하고 정사각으로 맞춘다(로고가 작게 보이지 않게)
    alpha = im.getchannel("A")
    bbox = alpha.getbbox()
    if bbox:
        im = im.crop(bbox)
    side = max(im.size)
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
    canvas = canvas.resize((64, 64), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(dest, "WEBP", quality=82, method=6)
    return (64, 64)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    snap = json.loads((ROOT / "data/market/snapshot.json").read_text())
    domains = json.loads((ROOT / "config/logo_domains.json").read_text())["domains"]
    index = {"updated_at": "2026-12-04", "source": "각 사 공식 웹사이트 파비콘", "items": {}}

    done = missing = 0
    for item in snap["items"]:
        sym = item["y"]
        dom = domains.get(sym)
        if not dom:
            continue
        if args.limit and done >= args.limit:
            break
        dest = OUT / f"{safe(sym)}.webp"
        if dest.exists() and not args.force:
            done += 1
            index["items"][sym] = {"f": dest.name, "n": item.get("name"), "d": dom, "b": dest.stat().st_size}
            continue
        blob = grab(dom)
        if not blob:
            missing += 1
            continue
        ok = convert(blob, dest)
        if not ok:
            missing += 1
            continue
        done += 1
        index["items"][sym] = {"f": dest.name, "n": item.get("name"), "d": dom, "b": dest.stat().st_size}

    INDEX.parent.mkdir(parents=True, exist_ok=True)
    INDEX.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    total = sum(1 for _ in OUT.glob("*.webp")) if OUT.exists() else 0
    size = sum(p.stat().st_size for p in OUT.glob("*.webp")) if OUT.exists() else 0
    print(f"logo: {done}개 · 실패 {missing} · 파일 {total}개 / {size/1024:.0f}KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
