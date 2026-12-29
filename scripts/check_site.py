"""Check the expected Pages routes and the data they use, locally or after publication."""

import argparse
import json
import re
import time
import urllib.request
from pathlib import Path


REQUIRED_MARKET = ("^KS11", "^GSPC", "GC=F", "BTC-USD", "KRW=X")
STATIC_PATHS = ("index.html", "admin/index.html", "admin/admin.js", "listings/index.html", "listings/listings.js", "listings/match.js",
                "history.html", "compare.html", "me.html", "css/ea.css", "js/asset/sync.js", "js/ea/main.js", "js/ea/core.js",
                "js/ea/ledger.js", "js/ea/apts.js", "js/ea/dongs.js", "js/ea/splits.js", "js/ea/quote.js", "js/ea/chart.js", "js/ea/stats.js", "js/ea/map.js", "js/ea/ui.js", "js/ea/mine.js", "js/ea/tradeform.js",
                "js/ea/views/home.js", "js/ea/views/market.js", "js/ea/views/detail.js", "js/ea/views/indicators.js",
                "js/ea/views/me.js", "js/ea/views/realty.js", "js/ea/views/apt.js", "js/ea/views/watch.js",
                "css/v3c.css", "css/v3c-legacy.css", "js/v3c/main.js", "js/v3c/core.js", "js/v3c/data.js", "js/v3c/blocks.js", "js/v3c/pages.js",
                "assets/v3c/photos/seoul-dusk.jpg", "assets/v3c/fonts/PretendardVariable.woff2", "assets/v3c/photos-credits.json")
OPTIONAL_DATA = ("data/admin/status.json", "data/market/universe.json", "data/realestate/summary.json",
                 "data/realestate/apt_index.json", "data/realestate/apt_info.json",
                 "data/law/re_laws_alerts.json",
                 "data/intel/stories/index.json",
                 "data/intel/disclosures.json", "data/intel/rich_list.json", "data/intel/people_orgs.json", "data/intel/lawyers.json",
                 "data/intel/insider_trades.json", "data/intel/sec_profiles.json", "data/intel/prime_land.json", "data/intel/rent_summary.json",
                 "data/geo/bounds.json", "data/geo/population.json", "data/geo/metro_stations.json", "data/dev/projects.json",
                 "data/img/index.json")


def history_path(symbol):
    return "data/market/hist/" + re.sub(r"[^A-Za-z0-9._-]", "_", symbol) + ".json"


def check(directory):
    for name in STATIC_PATHS:
        assert (directory / name).stat().st_size, name
    snapshot = json.loads((directory / "data/market/snapshot.json").read_bytes())
    assert snapshot["updated_at"] and snapshot["items"], "empty market snapshot"
    symbols = {item["y"] for item in snapshot["items"]}
    assert set(REQUIRED_MARKET) <= symbols, "missing assets from the default comparison"
    for symbol in REQUIRED_MARKET:
        name = history_path(symbol)
        rows = json.loads((directory / name).read_bytes())["d"]
        assert len(rows) >= 2 and rows[0][0] < rows[-1][0], f"invalid daily prices: {name}"
    for name in OPTIONAL_DATA:
        path = directory / name
        if path.exists():
            assert isinstance(json.loads(path.read_bytes()), (dict, list)), name
        else:
            print(f"Optional data awaiting collection: {name}")
    geo = directory / "data/geo/bounds.json"
    if geo.exists():
        b = json.loads(geo.read_bytes())
        assert len(b["sgg"]) > 200, "empty geo boundaries"
        for s in b["sgg"]:
            assert (directory / f"data/geo/dong/{s['code']}.json").is_file(), f"missing dong boundaries: {s['code']}"
    pop = directory / "data/geo/population.json"
    if pop.exists():
        p = json.loads(pop.read_bytes())
        assert p["months"] and p["regions"], "empty population"
    dev = directory / "data/dev/projects.json"
    if dev.exists():
        d = json.loads(dev.read_bytes())
        assert d["projects"], "empty development projects"
    summary = directory / "data/realestate/summary.json"
    if summary.exists() and any(row.get("months") for row in json.loads(summary.read_bytes())["regions"]):
        assert (directory / "data/realestate/apt_index.json").is_file(), "missing apartment index"
    # 부동산 법안 원장(렛츠로 요약본) — 색인과 상세 조각이 함께 있어야 화면이 열린다.
    # 1.4MB 색인은 배포 대조(바이트 비교)에서 빼고 여기서만 형식을 본다.
    law_index = directory / "data/law/re_laws.json"
    if law_index.exists():
        laws = json.loads(law_index.read_bytes())
        assert len(laws.get("bills") or []) > 1000, "real-estate law index is empty"
        assert (directory / "data/law/re_laws" / "d0.json").is_file(), "missing law detail shards"
    stories = directory / "data/intel/stories/index.json"
    if stories.exists():
        for day in {entry["date"] for entry in json.loads(stories.read_bytes())["stories"]}:
            assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", day), day
            assert (stories.parent / f"{day}.json").is_file(), f"missing stories for {day}"
    return [*STATIC_PATHS, "data/market/snapshot.json", *(history_path(s) for s in REQUIRED_MARKET),
            *(name for name in OPTIONAL_DATA if (directory / name).exists())]


def check_live(url, directory, paths, attempts=18, interval=10):
    """배포 뒤 공개 응답이 이번 배포본과 같아질 때까지 기다린다.

    data/admin/status.json 은 배포할 때마다 아로새기는 generated_at·build.id 가 달라서,
    엣지가 아직 앞 배포본을 주면 이 파일만 어긋난다(2026-12-09 07:07 실패: 36초 기다리고 포기).
    GitHub Pages 전환이 1분 넘게 걸리는 때가 있어 3분까지 다시 본다.
    """
    pending = set(paths)
    for attempt in range(attempts):
        for name in sorted(pending):
            route = "" if name == "index.html" else name
            try:
                address = f"{url.rstrip('/')}/{route}?verify={time.time_ns()}"
                with urllib.request.urlopen(address, timeout=10) as response:
                    if response.read() == (directory / name).read_bytes():
                        pending.remove(name)
            except OSError:
                continue
        if not pending:
            return
        if attempt < attempts - 1:
            time.sleep(interval)
    raise SystemExit("Live responses differ from the deployed files: " + ", ".join(sorted(pending)))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--directory", required=True, type=Path)
    parser.add_argument("--url")
    args = parser.parse_args()
    paths = check(args.directory)
    if args.url:
        check_live(args.url, args.directory, paths)
    print(f"Checked {len(paths)} site routes")
