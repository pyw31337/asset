#!/usr/bin/env python3
"""회사 로고 수집기 — 각 사 공식 사이트의 공개 아이콘(파비콘·터치 아이콘)을 받아 작은 WebP로 저장한다.

- 대상: `data/market/snapshot.json` 자산과 `data/market/universe.json` 상위 종목 중
  `config/logo_domains.json` 에 도메인이 있는 것(이름으로도 찾는다).
- 저장: `data/img/logo/<심볼>.webp` (64×64, 투명 배경, 8KB 이하) + `data/img/index.json`
- 법적 메모: 로고는 상표 식별 목적으로만, 원 출처(공식 사이트 도메인·경로)를 매니페스트에 남긴다.
  아이콘을 얻지 못하면 파일을 만들지 않고, 화면은 모노그램 SVG로 대체한다.

수집 순서(작은 아이콘 하나로 끝내지 않는다)
  1. Google favicon 서비스(128px) — 대부분의 사이트
  2. 사이트 HTML의 icon/apple-touch-icon 링크 중 가장 큰 것
  3. https://<도메인>/apple-touch-icon.png
  4. https://<도메인>/favicon.ico

사용: python3 scripts/media/collect_logos.py [--limit 0] [--force] [--only SYM,SYM]
"""

from __future__ import annotations

import argparse
import io
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data/img/logo"
INDEX = ROOT / "data/img/index.json"
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")
MAX_BYTES = 8_000


def safe(sym: str) -> str:
    return "".join(c if c.isalnum() or c in "-._" else "_" for c in sym)


def get(url: str, timeout: int = 6, tries: int = 1) -> bytes | None:
    last = None
    for _ in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
    return None


def image_size(blob: bytes) -> tuple[int, int] | None:
    from PIL import Image
    try:
        with Image.open(io.BytesIO(blob)) as im:
            return im.size
    except Exception:
        return None


def site_icon_urls(domain: str) -> list[tuple[str, str]]:
    """사이트 HTML 이 주는 아이콘 링크(가장 큰 sizes 우선)."""
    out: list[tuple[str, str]] = []
    html = get(f"https://{domain}/", timeout=6)
    if html:
        try:
            text = html.decode("utf-8", "ignore")
        except Exception:
            text = ""
        found = []
        for tag in re.findall(r"<link[^>]+>", text, re.I):
            if not re.search(r"rel=[\"'][^\"']*icon", tag, re.I):
                continue
            href = re.search(r"href=[\"']([^\"']+)", tag, re.I)
            if not href:
                continue
            sizes = re.search(r"sizes=[\"'](\d+)x(\d+)", tag, re.I)
            px = int(sizes.group(1)) if sizes else 0
            url = urllib.parse.urljoin(f"https://{domain}/", href.group(1))
            found.append((px, url))
        for px, url in sorted(found, key=lambda x: -x[0])[:4]:
            out.append((url, "site"))
    out.append((f"https://{domain}/favicon.ico", "ico"))
    return out


def convert(blob: bytes, dest: Path) -> tuple[int, int, int] | None:
    from PIL import Image
    try:
        im = Image.open(io.BytesIO(blob))
        im.load()
        im = im.convert("RGBA")
    except Exception:
        return None
    if min(im.size) < 14:
        return None
    alpha = im.getchannel("A")
    bbox = alpha.getbbox()
    if bbox:
        im = im.crop(bbox)
    if im.width > im.height * 1.9 or im.height > im.width * 1.9:
        # 아이콘이 아닌 배너·로고 띠는 쓰지 않는다
        return None
    side = max(im.size)
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.paste(im, ((side - im.width) // 2, (side - im.height) // 2))
    canvas = canvas.resize((64, 64), Image.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    quality = 88
    while quality >= 60:
        canvas.save(dest, "WEBP", quality=quality, method=6)
        if dest.stat().st_size <= MAX_BYTES:
            break
        quality -= 8
    return (64, 64, quality)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only", type=str, default="")
    args = ap.parse_args()

    snap = json.loads((ROOT / "data/market/snapshot.json").read_text())
    cfg = json.loads((ROOT / "config/logo_domains.json").read_text())
    domains = cfg["domains"]
    by_name = cfg.get("by_name", {})

    # 이름 → 심볼: 스냅샷(시세가 있는 종목) + 유니버스(검색·목록에 뜨는 상장 종목)
    items: dict[str, str] = {}
    for it in snap["items"]:
        items[it["y"]] = it.get("name") or ""
    try:
        uni = json.loads((ROOT / "data/market/universe.json").read_text())
        for row in uni.get("items", []):
            code, name, market = row[0], row[1], row[2]
            if market == "KOSPI":
                items.setdefault(f"{code}.KS", name)
            elif market == "KOSDAQ":
                items.setdefault(f"{code}.KQ", name)
    except Exception:
        pass

    targets: list[tuple[str, str, str]] = []
    for sym, name in items.items():
        dom = domains.get(sym) or by_name.get(name)
        if dom and (not args.only or sym in args.only.split(",")):
            targets.append((sym, name, dom))

    prev = {}
    if INDEX.exists():
        try:
            prev = json.loads(INDEX.read_text())
        except Exception:
            prev = {}
    index = {
        **prev,
        "updated_at": "2026-12-04",
        "source": "각 사 공식 웹사이트 아이콘(파비콘·터치 아이콘) — 식별 목적",
        "items": dict(prev.get("items") or {}),
    }
    index.setdefault("apt", {})
    index.setdefault("people", {})

    def one(item: tuple[str, str, str]) -> tuple[str, str, str, str] | None:
        sym, name, dom = item
        dest = OUT / f"{safe(sym)}.webp"
        if dest.exists() and not args.force:
            return ("kept", sym, name, dom)
        picked: tuple[bytes, str] | None = None
        best_px = 0

        def consider(url: str, kind: str) -> bool:
            nonlocal picked, best_px
            blob = get(url)
            if not blob or len(blob) < 80:
                return False
            size = image_size(blob)
            if not size or min(size) < 14:
                return False
            px = min(size)
            if px > best_px:
                picked, best_px = (blob, kind), px
            return px >= 96

        hosts = [dom] if dom.startswith("www.") else [dom, "www." + dom]
        for host in hosts:
            g = "https://www.google.com/s2/favicons?" + urllib.parse.urlencode({"sz": "256", "domain": host})
            if consider(g, "google"):
                break
        if best_px < 96:
            for host in hosts:
                for url, kind in site_icon_urls(host):
                    if consider(url, kind):
                        break
                if best_px >= 96:
                    break
        if best_px < 96:
            for host in hosts:
                for url, kind in ((f"https://{host}/apple-touch-icon.png", "touch"),
                                  (f"https://{host}/favicon.ico", "ico")):
                    if consider(url, kind):
                        break
                if best_px >= 96:
                    break
        if not picked or not convert(picked[0], dest):
            return None
        return ("new", sym, name, dom, picked[1])  # type: ignore[return-value]

    from concurrent.futures import ThreadPoolExecutor
    todo = targets[: args.limit] if args.limit else targets
    done = kept = missing = 0
    with ThreadPoolExecutor(max_workers=6) as pool:
        for res in pool.map(one, todo):
            if not res:
                missing += 1
                continue
            kind, sym, name, dom = res[:4]
            dest = OUT / f"{safe(sym)}.webp"
            if not dest.exists():
                missing += 1
                continue
            entry = {"f": dest.name, "n": name, "d": dom, "b": dest.stat().st_size}
            if len(res) > 4:
                entry["s"] = res[4]
            index["items"][sym] = entry
            done += 1
            if kind == "kept":
                kept += 1

    INDEX.parent.mkdir(parents=True, exist_ok=True)
    index["count"] = len(index["items"])
    INDEX.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    total = sum(1 for _ in OUT.glob("*.webp"))
    size = sum(p.stat().st_size for p in OUT.glob("*.webp"))
    print(f"logo: 대상 {len(targets)} · 확보 {done}(유지 {kept}) · 실패 {missing} · 파일 {total}개 / {size/1024:.0f}KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
