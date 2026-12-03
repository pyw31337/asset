#!/usr/bin/env python3
"""거시 흐름 콘텐츠의 '사실 묶음(fact pack)'을 만든다.

숫자 계산·비교·고점/저점은 전부 여기서 코드로 끝낸다. 글을 쓰는 LLM 은 이 결과에 있는 숫자만 쓸 수 있고,
verify.py 가 본문 숫자를 이 묶음과 대조한다. 값이 없으면 그 사실은 빠진다(지어내지 않음).

입력
  --ecos   뉴스보드 data/ecos_series.json (한국은행 ECOS)
  --hist   렛츠에셋 data/market/hist 디렉터리 (일봉 JSON)
  --fred   FRED CSV 를 받을 디렉터리 (없으면 fredgraph.csv 로 내려받음)
출력
  --out    fact pack JSON
"""
import argparse, csv, datetime as dt, io, json, os, subprocess

FRED_IDS = {  # 미 연준 FRED — 키 없이 받을 수 있는 CSV
    'DGS10': ('미국 10년물 국채 금리', '%'),
    'DGS2': ('미국 2년물 국채 금리', '%'),
    'FEDFUNDS': ('미국 실효 연방기금금리(월평균)', '%'),
    'CPIAUCSL': ('미국 소비자물가지수', '지수'),
    'DCOILBRENTEU': ('브렌트유 현물', '달러/배럴'),
    'DTWEXBGS': ('달러 가치(광의 무역가중)', '지수'),
    'T10Y2Y': ('미국 10년-2년 금리차', '%p'),
    'UNRATE': ('미국 실업률', '%'),
}
ECOS_IDS = ['base', 'ktb3', 'ktb10', 'corp3', 'usd', 'cpi', 'ppi', 'unemp', 'cab', 'kospi', 'kosdaq', 'gdp', 'cli_cyc', 'm2']
HIST_IDS = {'005930.KS': '삼성전자', '000660.KS': 'SK하이닉스', '^GSPC': 'S&P 500', 'GC=F': '금 선물', 'CL=F': 'WTI 원유 선물', 'DX-Y.NYB': '달러 인덱스'}
SRC = {
    'ecos': ('한국은행 경제통계시스템(ECOS)', 'https://ecos.bok.or.kr/'),
    'fred': ('미 세인트루이스 연준 FRED', 'https://fred.stlouisfed.org/series/'),
    'hist': ('렛츠에셋 시세 수집(야후 파이낸스 일봉)', 'https://pyw31337.github.io/asset/'),
}


def fred_series(sid, cache_dir):
    path = os.path.join(cache_dir, f'fred_{sid}.csv') if cache_dir else None
    if path and os.path.exists(path):
        text = open(path, encoding='utf-8').read()
    else:
        # FRED 는 파이썬 기본 요청에 응답을 미루는 경우가 있어(2026.12 확인) 시스템 curl 로 받는다
        url = f'https://fred.stlouisfed.org/graph/fredgraph.csv?id={sid}'
        text = subprocess.run(['curl', '-sfL', '-m', '60', url], check=True, capture_output=True, text=True).stdout
        if path:
            open(path, 'w', encoding='utf-8').write(text)
    rows = list(csv.reader(io.StringIO(text)))[1:]
    return [(d, float(v)) for d, v in rows if v not in ('', '.')]


def on_or_before(series, day):
    xs = [x for x in series if x[0] <= day]
    return xs[-1] if xs else None


def summarize(fid, name, unit, series, src, today, cycle='D', url=''):
    """한 시계열에서 최신값·직전값·1년 전·올해 고점/저점과 변화량을 계산."""
    if not series:
        return None
    last = series[-1]
    prev = series[-2] if len(series) > 1 else None
    year_ago_key = (dt.date.fromisoformat(today) - dt.timedelta(days=365)).isoformat()
    if cycle == 'M':
        ya = on_or_before(series, f'{int(last[0][:4]) - 1}{last[0][4:]}')
    elif cycle == 'Q':
        ya = on_or_before(series, f'{int(last[0][:4]) - 1}{last[0][4:]}')
    else:
        ya = on_or_before(series, year_ago_key)
    year = today[:4]
    ytd = [x for x in series if x[0] >= year] or series
    hi = max(ytd, key=lambda x: x[1])
    lo_after_hi = min([x for x in series if x[0] >= hi[0]], key=lambda x: x[1])
    out = dict(id=fid, name=name, unit=unit, cycle=cycle, source=src[0], url=src[1] + url,
               last=dict(date=last[0], value=last[1]))
    if prev:
        out['prev'] = dict(date=prev[0], value=prev[1])
    if ya:
        out['year_ago'] = dict(date=ya[0], value=ya[1])
    out['year_high'] = dict(date=hi[0], value=hi[1])
    out['low_after_high'] = dict(date=lo_after_hi[0], value=lo_after_hi[1])
    pct = lambda a, b: round((a / b - 1) * 100, 1) if b else None
    if unit in ('%', '%p', '연%'):  # 금리·비율은 %p 차이
        if ya:
            out['chg_year_pp'] = round(last[1] - ya[1], 2)
        out['chg_from_high_pp'] = round(last[1] - hi[1], 2)
    else:
        if ya:
            out['chg_year_pct'] = pct(last[1], ya[1])
        out['chg_from_high_pct'] = pct(last[1], hi[1])
        out['low_from_high_pct'] = pct(lo_after_hi[1], hi[1])
        out['rebound_from_low_pct'] = pct(last[1], lo_after_hi[1])
    out['recent'] = series[-400:] if cycle == 'D' else series[-36:]  # 차트용
    if cycle == 'D':  # 최근 10거래일 일간 등락률(종가 기준)
        tail = series[-11:]
        out['daily_pct'] = [[b[0], pct(b[1], a[1])] for a, b in zip(tail, tail[1:])]
    return out


def changes(series):
    """정책금리처럼 계단식인 시계열의 변경 이력."""
    out, prev = [], None
    for d, v in series:
        if prev is not None and v != prev:
            out.append(dict(date=d, from_=prev, to=v))
        prev = v
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ecos', required=True)
    ap.add_argument('--hist', required=True)
    ap.add_argument('--fred', default='')
    ap.add_argument('--today', default=dt.date.today().isoformat())
    ap.add_argument('--out', required=True)
    a = ap.parse_args()
    facts, missing = {}, []

    ecos = json.load(open(a.ecos, encoding='utf-8'))
    for sid in ECOS_IDS:
        s = ecos.get('series', {}).get(sid)
        if not s or not s.get('data'):
            missing.append(f'ecos:{sid}')
            continue
        unit = '%' if s.get('unit') in ('%', '연%') else s.get('unit', '')
        f = summarize(f'ecos.{sid}', s['name'], unit, [tuple(x) for x in s['data']], SRC['ecos'], a.today, s.get('cycle', 'D'))
        if f:
            facts[f['id']] = f
    if 'ecos.base' in facts:
        facts['ecos.base']['changes'] = changes([tuple(x) for x in ecos['series']['base']['data']])[-8:]

    for sid, (name, unit) in FRED_IDS.items():
        try:
            ser = fred_series(sid, a.fred)
        except Exception as e:  # 수집 실패는 기록만 하고 지어내지 않는다
            missing.append(f'fred:{sid}:{type(e).__name__}')
            continue
        cyc = 'M' if sid in ('FEDFUNDS', 'CPIAUCSL', 'UNRATE') else 'D'
        f = summarize(f'fred.{sid}', name, unit, ser, SRC['fred'], a.today, cyc, sid)
        if sid == 'CPIAUCSL' and f and len(ser) > 12:  # 물가는 지수 대신 전년 같은 달 대비 상승률로
            f['yoy_pct'] = round((ser[-1][1] / ser[-13][1] - 1) * 100, 2)
        if sid == 'FEDFUNDS' and f:
            f['changes'] = changes(ser)[-8:]
        if f:
            facts[f['id']] = f

    for sym, name in HIST_IDS.items():
        p = os.path.join(a.hist, sym.replace('^', '_').replace('=', '_') + '.json')
        if not os.path.exists(p):
            missing.append(f'hist:{sym}')
            continue
        d = json.load(open(p, encoding='utf-8'))['d']
        f = summarize(f'hist.{sym}', name, '원' if sym.endswith('.KS') else '', [(r[0], float(r[1])) for r in d], SRC['hist'], a.today)
        if f:
            facts[f['id']] = f

    pack = dict(today=a.today, built_at=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).isoformat(timespec='seconds'),
                facts=facts, missing=missing, count=len(facts))
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    json.dump(pack, open(a.out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'facts {len(facts)} · missing {len(missing)} {missing}')


if __name__ == '__main__':
    main()
