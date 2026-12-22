"""월별 실거래 파일을 받을 순서 — 매매·전월세 수집기가 함께 쓴다.

예전에는 매번 최근 3개월을 전 지역(256곳 × 3 = 768회) 다시 받아, 한 회차 한도(700회·45분)를 다 쓰고
비수도권과 지난 달은 차례가 오지 않았다. 이제는 이미 받은 파일의 나이를 보고 필요한 것만 받는다.
  1) 최근 3개월 중 아직 없는 달
  2) 오래된 최근 달 — 이번 달은 6시간, 지난 두 달은 20시간이 지나면(신고·해제 반영), 오래된 것부터 돌아가며
  3) 그 밖에 비어 있는 지난 달(최근 달부터)
"""
from __future__ import annotations

FRESH_H = (6, 20, 20)   # 이번 달 · 지난달 · 지지난달


def fetch_order(months: list[str], targets: list[tuple], path_of, now: float, force: bool = False) -> list[tuple]:
    """→ [(YYYYMM, 코드, 이름)]. path_of(코드, 달) 은 저장 파일 경로, now 는 유닉스 초. force 면 최근 달의 나이를 보지 않는다."""
    missing, stale, older = [], [], []
    for i, ym in enumerate(months):
        for code, name in targets:
            p = path_of(code, ym)
            if not p.exists():
                (missing if i < 3 else older).append((ym, code, name))
            elif i < 3:
                at = p.stat().st_mtime
                if force or now - at >= FRESH_H[i] * 3600:
                    stale.append((at, ym, code, name))
    stale.sort(key=lambda x: x[0])   # 안정 정렬 — 나이가 같으면 이번 달·수도권부터
    return missing + [x[1:] for x in stale] + older
