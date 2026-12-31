"""Assemble the public Pages tree from the checkout and restored data snapshots."""

import argparse
import subprocess
import sys
from pathlib import Path
from shutil import copy2, copytree

ROOT = Path(__file__).resolve().parents[1]


def build_law_digest() -> None:
    """배포 직전, 렛츠로(law) 부동산 법안 원장을 이 서비스 형식으로 줄여 받는다.

    원장이 갱신되지 않았으면 파일을 건드리지 않는다(내용이 같으면 쓰지 않음).
    실패하면 저장소에 든 지난 요약본을 그대로 배포한다 — 법안 화면이 마지막 자료로 열린다.
    """
    script = ROOT / "scripts" / "law" / "build_law_digest.py"
    if not script.exists():
        return
    try:
        r = subprocess.run([sys.executable, str(script)], capture_output=True, text=True, timeout=300)
        print((r.stdout or r.stderr or "").strip()[:600])
    except Exception as ex:  # noqa: BLE001 — 요약본 실패가 배포를 막지 않는다
        print(f"law digest skipped: {ex}")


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
    build_law_digest()
    target.mkdir(parents=True, exist_ok=False)
    for name in ("index.html", "history.html", "compare.html", "me.html", "entity-links.html", "missing.html", "404.html", "sw.js", "manifest.webmanifest",
                 "favicon.ico", "favicon.svg", "favicon-16.png", "favicon-32.png", "favicon-48.png",
                 "favicon-64.png", "apple-touch-icon-180.png", "icon-192.png", "icon-512.png",
                 "maskable-512.png", "og-1200x630.png", "og-1200x630.jpg", "search-index.json"):
        copy2(ROOT / name, target / name)
    for name in ("css", "js", "assets", "config", "data", "docs", "admin", "listings", "ledger"):
        copytree(
            ROOT / name,
            target / name,
            ignore=lambda source, _: {"trades", "rent"}
            if Path(source) == ROOT / "data" / "realestate" else set(),
        )


    for rel in ("js/plain-linkify.js", "data/missing-queue.json"):
        dest = target / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        copy2(ROOT / rel, dest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    package(parser.parse_args().directory)
