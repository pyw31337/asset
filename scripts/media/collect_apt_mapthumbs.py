#!/usr/bin/env python3
"""단지 지도 썸네일 — 확보한 좌표 주변의 OpenStreetMap 타일을 이어 붙여 작은 미리보기를 만든다.

외부 부동산 사이트 사진을 가져오지 않고, 공개 지도 타일(OpenStreetMap)로 '어디에 있는 단지인지'를
보여준다. 한 번 만들어 저장소에 넣으므로 화면은 타일을 다시 부르지 않는다(전송·정책 부담 없음).

- 대상: `data/realestate/apt_info.json` 중 좌표가 있는 단지, 시군구별 거래 많은 순 `--per-gu`곳
  (수도권은 `--per-gu-priority`곳까지 — 서울·인천·경기 단지를 먼저·많이 만든다)
- 저장: `data/img/aptmap/<시군구>-<해시>.webp` (420×280, 45KB 이하) + `data/img/index.json` 의 `aptmap`
- 표기: © OpenStreetMap contributors (ODbL). 타일 서버 예절: 0.15초 간격, 실패 시 재시도 1회.

사용: python3 scripts/media/collect_apt_mapthumbs.py [--per-gu 12] [--zoom 16] [--force]
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data/img/aptmap"
INDEX = ROOT / "data/img/index.json"
INFO = ROOT / "data/realestate/apt_info.json"
UA = "LetsAsset/1.0 (static neighbourhood preview; contact pyw213@naver.com)"
W, H = 420, 280


def tile_url(z: int, x: int, y: int) -> str:
    return f"https://tile.openstreetmap.org/{z}/{x}/{y}.png"


def fetch(url: str) -> bytes | None:
    for _ in range(2):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": "https://pyw31337.github.io/asset/"})
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read()
        except Exception:  # noqa: BLE001
            time.sleep(0.8)
    return None


def deg2num(lat: float, lon: float, z: int) -> tuple[float, float]:
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n
    return x, y


def make(lat: float, lon: float, z: int, dest: Path) -> bool:
    from PIL import Image, ImageDraw
    xf, yf = deg2num(lat, lon, z)
    # 화면에 필요한 타일 범위: 420×280 + 여유 → 3×2 타일
    tx0, ty0 = int(xf) - 1, int(yf) - 1
    cols, rows = 3, 3
    canvas = Image.new("RGB", (cols * 256, rows * 256), "#EEEEE9")
    got = 0
    for ty in range(rows):
        for tx in range(cols):
            blob = fetch(tile_url(z, tx0 + tx, ty0 + ty))
            time.sleep(0.15)
            if not blob:
                continue
            try:
                im = Image.open(io.BytesIO(blob)).convert("RGB")
            except Exception:
                continue
            canvas.paste(im, (tx * 256, ty * 256))
            got += 1
    if got < 4:
        return False
    # 단지 지점을 화면 중앙에 두고 자른다
    px = (xf - tx0) * 256
    py = (yf - ty0) * 256
    left = int(max(0, min(canvas.width - W, px - W / 2)))
    top = int(max(0, min(canvas.height - H, py - H / 2)))
    crop = canvas.crop((left, top, left + W, top + H))
    d = ImageDraw.Draw(crop, "RGBA")
    cx, cy = px - left, py - top
    d.ellipse((cx - 9, cy - 9, cx + 9, cy + 9), fill=(255, 255, 255, 235))
    d.ellipse((cx - 5.5, cy - 5.5, cx + 5.5, cy + 5.5), fill=(13, 13, 13, 255))
    label = "© OpenStreetMap"
    tw = d.textlength(label)
    d.rectangle((W - tw - 8, H - 15, W - 2, H - 2), fill=(255, 255, 255, 200))
    d.text((W - tw - 5, H - 14), label, fill=(70, 70, 66, 255))
    dest.parent.mkdir(parents=True, exist_ok=True)
    q = 78
    while q >= 50:
        crop.save(dest, "WEBP", quality=q, method=6)
        if dest.stat().st_size <= 45_000:
            return True
        q -= 6
    return True


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--per-gu", type=int, default=12)
    ap.add_argument("--per-gu-priority", type=int, default=0, help="수도권(서울·인천·경기) 시군구별 상한(0이면 --per-gu와 같음)")
    ap.add_argument("--zoom", type=int, default=16)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

    info = json.loads(INFO.read_text())
    prev = {}
    if INDEX.exists():
        try:
            prev = json.loads(INDEX.read_text())
        except Exception:
            prev = {}
    index = {**prev, "aptmap": dict(prev.get("aptmap") or {})}
    index["aptmap"] = {k: v for k, v in index["aptmap"].items() if k.count("|") == 1}

    by_region: dict[str, list] = {}
    for key, v in info["items"].items():
        if v.get("lat") and v.get("lon"):
            code = key.split("|")[0]
            by_region.setdefault(code, []).append((key, v))
    # 수도권 우선: 서울·인천·경기 시군구부터, 수도권은 더 많은 단지를 만든다
    try:
        _cfg = json.loads((ROOT / "config/realestate_regions.json").read_text())
        _prio = {g: i for i, g in enumerate(_cfg.get("priority_groups", ["seoul", "incheon", "gyeonggi"]))}
        _group_of = {str(c): g["id"] for g in _cfg.get("groups", []) for c, _n in g.get("regions", [])}
        _rank = lambda c: _prio.get(_group_of.get(c, ""), len(_prio))  # noqa: E731
    except Exception:
        _prio, _rank = {}, lambda c: 0  # noqa: E731
    per_gu_priority = args.per_gu_priority or args.per_gu
    made = kept = failed = 0
    for code, items in sorted(by_region.items(), key=lambda kv: _rank(kv[0])):
        items.sort(key=lambda kv: -(kv[1].get("trades") or 0))
        favs = set()
        try:
            favs = {f"{a['code']}|{a['apt']}" for a in json.loads((ROOT / "config/watch_apts.json").read_text()).get("apts", [])}
        except Exception:
            pass
        cap = per_gu_priority if _rank(code) < len(_prio) else args.per_gu
        top = items[:cap]
        top += [kv for kv in items[cap:] if f"{code}|{kv[1]['name']}" in favs]  # ★ 단지는 순위 밖이어도 포함
        for key, v in top:
            short = f"{code}|{v['name']}"  # 화면은 시군구|단지명 으로 찾는다
            h = hashlib.sha1(key.encode()).hexdigest()[:8]
            dest = OUT / f"{code}-{h}.webp"
            if dest.exists() and not args.force:
                index["aptmap"][short] = {**(index["aptmap"].get(short) or {}), "f": dest.name,
                                        "lat": v["lat"], "lon": v["lon"], "z": args.zoom}
                kept += 1
                continue
            if make(v["lat"], v["lon"], args.zoom, dest):
                index["aptmap"][short] = {"f": dest.name, "lat": v["lat"], "lon": v["lon"],
                                        "z": args.zoom, "b": dest.stat().st_size,
                                        "src": "© OpenStreetMap contributors"}
                made += 1
            else:
                failed += 1

    index["count"] = len(index.get("items") or {})
    INDEX.write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")))
    total = len(index["aptmap"])
    size = sum(p.stat().st_size for p in OUT.glob("*.webp")) if OUT.exists() else 0
    print(f"aptmap: 새로 {made} · 유지 {kept} · 실패 {failed} · 매니페스트 {total}곳 / {size/1024:.0f}KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
