"""Assemble the public Pages tree from the checkout and restored data snapshots."""

import argparse
import subprocess
import sys
from pathlib import Path
from shutil import copy2, copytree

ROOT = Path(__file__).resolve().parents[1]


def build_taste_pool() -> None:
    """배포 직전, 시세·재무·실거래에서 내 취향 후보 색인을 다시 만든다(실패해도 배포는 계속)."""
    script = ROOT / "scripts" / "taste" / "build_pool.py"
    if not script.exists():
        return
    try:
        r = subprocess.run([sys.executable, str(script)], capture_output=True, text=True, timeout=180)
        print((r.stdout or r.stderr or "").strip()[:400])
    except Exception as ex:  # noqa: BLE001 — 색인 실패가 배포를 막지 않는다
        print(f"taste pool skipped: {ex}")


def package(target: Path):
    build_taste_pool()
    target.mkdir(parents=True, exist_ok=False)
    for name in ("index.html", "history.html", "compare.html", "me.html", "404.html", "sw.js", "manifest.webmanifest",
                 "favicon.ico", "favicon.svg", "favicon-16.png", "favicon-32.png", "favicon-48.png",
                 "favicon-64.png", "apple-touch-icon-180.png", "icon-192.png", "icon-512.png",
                 "maskable-512.png", "og-1200x630.png", "og-1200x630.jpg", "search-index.json"):
        copy2(ROOT / name, target / name)
    for name in ("css", "js", "config", "data", "docs", "admin", "listings"):
        copytree(
            ROOT / name,
            target / name,
            ignore=lambda source, _: {"trades", "rent"}
            if Path(source) == ROOT / "data" / "realestate" else set(),
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    package(parser.parse_args().directory)
