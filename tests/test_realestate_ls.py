"""렛츠에셋 호가 추적 원장(data/realestate/ls/*.json) 정합성 검사.

  · 단지마다 `days` 날짜는 한 번씩만, 매물마다 `ob` 관측 줄의 날짜도 한 번씩만 있어야 한다
    (직방 `areaHoId` 가 매매·전세에서 공유돼 같은 날짜 줄이 두 번 쌓이던 것을 2026-12-21 정리).
  · 매물의 마지막 관측 값은 현재 호가 `p` 와 같아야 한다.
"""
import glob
import json
import os
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LS = os.path.join(ROOT, 'data', 'realestate', 'ls')
SKIP = {'danjis.json', 'index.json'}


def load_docs():
    docs = []
    for path in sorted(glob.glob(os.path.join(LS, '*.json'))):
        name = os.path.basename(path)
        if name in SKIP:
            continue
        with open(path, encoding='utf-8') as f:
            docs.append((name, json.load(f)))
    return docs


class ListingsLedgerTest(unittest.TestCase):
    def test_days_unique(self):
        bad = []
        for name, doc in load_docs():
            dates = [x.get('d') for x in doc.get('days') or []]
            if len(dates) != len(set(dates)):
                bad.append(name)
        self.assertEqual([], bad, 'days 에 같은 날짜가 두 번 있는 단지')

    def test_observation_dates_unique(self):
        bad = []
        for name, doc in load_docs():
            for ls in doc.get('ls') or []:
                ob = ls.get('ob') or []
                dates = [x[0] for x in ob if isinstance(x, list) and len(x) == 2]
                if len(dates) != len(set(dates)):
                    bad.append(f"{name}:{ls.get('i')}")
        self.assertEqual([], bad, '같은 날짜 관측 줄이 중복된 매물')

    def test_last_observation_matches_price(self):
        bad = []
        for name, doc in load_docs():
            for ls in doc.get('ls') or []:
                ob = ls.get('ob') or []
                if ob and ob[-1][1] != ls.get('p'):
                    bad.append(f"{name}:{ls.get('i')} ob[-1]={ob[-1]} p={ls.get('p')}")
        self.assertEqual([], bad, '마지막 관측 값과 현재 호가가 다른 매물')


if __name__ == '__main__':
    unittest.main()
