#!/usr/bin/env python3
"""단지 지도 썸네일 — 확보한 좌표 주변의 카카오 정적 지도로 작은 미리보기를 만든다.

외부 부동산 사이트 사진을 가져오지 않고, 카카오 정적 지도 API로 '어디에 있는 단지인지'를
보여준다. 한 번 만들어 저장소에 넣으므로 화면은 지도를 다시 부르지 않는다(전송·정책 부담 없음).

- 대상: `data/realestate/apt_info.json` 중 좌표가 있는 단지, 시군구별 거래 많은 순 `--per-gu`곳
  (수도권은 `--per-gu-priority`곳까지 — 서울·인천·경기 단지를 먼저·많이 만든다)
- 저장: `data/img/aptmap/<시군구>-<해시>.webp` (420×280, 45KB 이하) + `data/img/index.json` 의 `aptmap`
- 표기: 카카오 CI 로고는 정적 지도 이미지에 이미 포함돼 있다(별도 표기 불필요).
- 인증: `KAKAO_REST_API_KEY` 환경 변수(카카오 REST 키). 워크플로(collect.yml)에서 주입한다.
  키 값은 코드·커밋·로그에 적지 않는다.

사용: python3 scripts/media/collect_apt_mapthumbs.py [--per-gu 12] [--zoom 16] [--force]
  (기존 OSM 타일 방식에서 카카오 정적 지도로 바꿈. --zoom은 카카오 레벨로 환산한다: lv = 19 - zoom.)
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data/img/aptmap"
INDEX = ROOT / "data/img/index.json"
INFO = ROOT / "data/realestate/apt_info.json"
UA = "LetsAsset/1.0 (static neighbourhood preview; contact pyw213@naver.com)"
W, H = 420, 280
STATICMAP_URL = "https://dapi.kakao.com/v2/maps/staticmap"


def kakao_level(zoom: int) -> int:
    # OSM 줌 → 카카오 레벨 근사 (레벨 = 19 - 줌). 기본 줌 16 → 레벨 3.
    return max(1, min(15, 19 - zoom))


def fetch_staticmap(lat: float, lon: float, lv: int, api_key: str) -> bytes | None:
    url = f"{STATICMAP_URL}?center={lon},{lat}&lv={lv}&size={W}x{H}&scale=1"
    for _ in range(2):
        try:
            req = urllib.request.Request(url, headers={
                "Authorization": f"KakaoAK {api_key}",
                "User-Agent": UA,
            })
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read()
        except Exception:  # noqa: BLE001
            time.sleep(0.8)
    return None


def make(lat: float, lon: float, z: int, dest: Path, api_key: str) -> bool:
    from PIL import Image, ImageDraw
    lv = kakao_level(z)
    blob = fetch_staticmap(lat, lon, lv, api_key)
    if not blob:
        return False
    try:
        im = Image.open(io.BytesIO(blob)).convert("RGB")
    except Exception:
        return False
    # 정적 지도는 이미 420×280 · 중심이 단지다. 크기가 다르면 중앙 기준으로 맞춘다.
    if im.size != (W, H):
        im = im.resize((W, H))
    crop = im.copy()
    d = ImageDraw.Draw(crop, "RGBA")
    cx, cy = W // 2, H // 2
    d.ellipse((cx - 9, cy - 9, cx + 9, cy + 9), fill=(255, 255, 255, 235))
    d.ellipse((cx - 5.5, cy - 5.5, cx + 5.5, cy + 5.5), fill=(13, 13, 13, 255))
    # 카카오 CI 로고는 정적 지도 이미지에 이미 포함돼 있다.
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

    api_key = os.environ.get("KAKAO_REST_API_KEY", "").strip()
    if not api_key:
        print("KAKAO_REST_API_KEY가 없습니다. 카카오 정적 지도를 부를 수 없습니다.")
        return 1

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
            if make(v["lat"], v["lon"], args.zoom, dest, api_key):
                index["aptmap"][short] = {"f": dest.name, "lat": v["lat"], "lon": v["lon"],
                                        "z": args.zoom, "b": dest.stat().st_size,
                                        "src": "© Kakao"}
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
