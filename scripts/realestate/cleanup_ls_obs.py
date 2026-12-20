#!/usr/bin/env python3
"""렛츠에셋 호가 추적 원장 — 같은 날짜 중복 관측 줄 일회성 정제.

배경
  직방 카탈로그의 매물 키로 쓰는 `areaHoId` 가 매매(A1)·전세(B1)·월세(B2) 서로 다른
  거래 유형에서 같은 값으로 오는 경우가 있다
  (예: 6051 현대아이파크 1619213 — 매매 37500 / 전세 30000, 89781 17976194 — 매매 108400 / 전세 70000).
  2026-12-21 이전 수집기는 같은 날짜에 두 값이 번갈아 들어오면 `ob` 에 그날 줄을 계속 쌓아
  「동일 날짜 중복 관측 줄」이 생겼다(수집기 수정 d9864e4 이후로는 새로 늘지 않는다).

정제 규칙
  · `ob` 에서 같은 날짜가 여러 번 나오면 그날 한 줄만 남긴다.
  · 남길 값은 그 매물의 현재 가격 `p` 와 같은 값(현재 행의 거래 유형·가격과 일관).
    그날 값들 중 `p` 와 같은 것이 없으면 마지막 값을 남긴다.
  · `ls` 행·`days`·`info` 등 다른 필드는 건드리지 않는다.

쓰는 법
  python3 scripts/realestate/cleanup_ls_obs.py            # 드라이런(변경 없음)
  python3 scripts/realestate/cleanup_ls_obs.py --write    # 정제 후 저장
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LS = os.path.join(ROOT, 'data', 'realestate', 'ls')
SKIP = {'danjis.json', 'index.json'}


def collapse(ob, cur_price):
    """같은 날짜 줄을 하나로 합친다. 반환: (새 ob, 지운 줄 수, 날짜별 선택 내역)."""
    order = []
    by_date = {}
    for row in ob or []:
        if not (isinstance(row, list) and len(row) == 2):
            continue
        day, price = row
        if day not in by_date:
            by_date[day] = []
            order.append(day)
        by_date[day].append(price)
    out = []
    removed = 0
    picks = []
    for day in order:
        vals = by_date[day]
        if len(vals) > 1:
            removed += len(vals) - 1
            keep = cur_price if cur_price in vals else vals[-1]
            picks.append((day, vals, keep))
        else:
            keep = vals[0]
        out.append([day, keep])
    return out, removed, picks


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--write', action='store_true', help='정제 결과를 파일에 저장')
    args = ap.parse_args()

    files = 0
    listings = 0
    removed_total = 0
    for path in sorted(glob.glob(os.path.join(LS, '*.json'))):
        name = os.path.basename(path)
        if name in SKIP:
            continue
        with open(path, encoding='utf-8') as f:
            doc = json.load(f)
        changed = 0
        for ls in doc.get('ls') or []:
            ob = ls.get('ob') or []
            dates = [x[0] for x in ob if isinstance(x, list) and len(x) == 2]
            if len(dates) == len(set(dates)):
                continue
            new_ob, removed, picks = collapse(ob, ls.get('p'))
            if removed:
                ls['ob'] = new_ob
                changed += removed
                listings += 1
                print(f"{name} [{doc.get('n')}] 매물 {ls.get('i')} ({ls.get('t')}) — 줄 {len(ob)} → {len(new_ob)}"
                      f" (현재가 {ls.get('p')})")
                for day, vals, keep in picks:
                    print(f"    {day}: {vals} → {keep}")
        if changed:
            files += 1
            removed_total += changed
            if args.write:
                tmp = path + '.tmp'
                with open(tmp, 'w', encoding='utf-8') as f:
                    json.dump(doc, f, ensure_ascii=False, separators=(',', ':'))
                    f.write('\n')
                os.replace(tmp, path)

    mode = 'WROTE' if args.write else 'DRY-RUN'
    print(f'[{mode}] 파일 {files}개 · 매물 {listings}건 · 중복 관측 줄 {removed_total}줄 정리')
    return 0


if __name__ == '__main__':
    sys.exit(main())
