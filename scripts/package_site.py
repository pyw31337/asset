"""Assemble the public Pages tree from the checkout and restored data snapshots."""

import argparse
from pathlib import Path
from shutil import copy2, copytree

ROOT = Path(__file__).resolve().parents[1]


def package(target: Path):
    target.mkdir(parents=True, exist_ok=False)
    for name in ("index.html", "history.html", "compare.html", "sw.js", "manifest.webmanifest",
                 "favicon.ico", "favicon.svg", "favicon-16.png", "favicon-32.png", "favicon-48.png",
                 "favicon-64.png", "apple-touch-icon-180.png", "icon-192.png", "icon-512.png",
                 "maskable-512.png", "og-1200x630.png", "og-1200x630.jpg"):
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
