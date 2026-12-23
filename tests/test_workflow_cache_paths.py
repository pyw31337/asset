"""전월세 작업이 매매 캐시를 읽는 경로 목록이 collect.yml 이 저장하는 목록과 같은지 본다.

목록이 다르면 캐시 version 이 달라 예전 캐시가 조용히 읽힌다 — 2026-12-03 부터 12-24 까지
전세가율이 12월 2일 매매 자료로 계산됐고 광주·전남은 매매가가 비었다.
"""
import re
from pathlib import Path

WF = Path(__file__).resolve().parents[1] / ".github" / "workflows"


def cache_paths(name: str, key: str) -> list[str]:
    text = (WF / name).read_text(encoding="utf-8")
    m = re.search(r"path: \|\n((?:\s+data/\S+\n)+)\s+key: " + re.escape(key) + r"\n", text)
    assert m, f"{name} 에 {key} 캐시가 없습니다"
    return m.group(1).split()


def test_rent_reads_what_collect_saves():
    saved = cache_paths("collect.yml", "market-hist-${{ github.run_id }}")
    assert cache_paths("collect_rent.yml", "market-hist-none") == saved
    assert cache_paths("pages.yml", "market-hist-current") == saved
