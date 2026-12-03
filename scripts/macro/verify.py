#!/usr/bin/env python3
"""거시 흐름 글의 발행 전 검증 게이트.

사람 검수를 대신해 기계적으로 확인할 수 있는 것은 모두 확인한다.
  1) 숫자 대조  : 본문·표·내레이션의 모든 숫자가 사실 묶음(또는 2곳 이상 언론 제목)에 있는가
  2) 날짜·요일  : 'YYYY.MM.DD (요)' 표기의 요일이 맞는가
  3) 출처 수    : 사건 문단(sources 가 달린 fact 문단)은 서로 다른 언론사 2곳 이상인가
  4) 단정 표현  : 금지어(반드시·무조건·확실히 등)가 없는가
  5) 해석 표시  : 인과·전망 블록에 kind=interpretation 이 달렸는가
결과는 실측 건수만 기록한다(꾸민 점수 없음). 하나라도 실패하면 exit 1 → 발행하지 않고 대체본으로.
"""
import argparse, datetime as dt, json, re, sys

WD = '월화수목금토일'
BANNED = ['반드시', '무조건', '확실히', '틀림없이', '100% ', '폭락할 것', '폭등할 것', '사야 합니다', '팔아야 합니다']
NUM = re.compile(r'(?<![\d.])[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![\d.])[-+]?\d+(?:\.\d+)?')
KMONEY = re.compile(r'(\d+(?:\.\d+)?)\s*조(?:\s*(\d{1,3}(?:,\d{3})*|\d+)\s*억)?|(\d{1,3}(?:,\d{3})*|\d+(?:\.\d+)?)\s*억(?:\s*(\d{1,3}(?:,\d{3})*|\d+)\s*만)?')
# 숫자이지만 대조 대상이 아닌 것: 날짜·순서·기간 표현
SKIP = re.compile(r'(\d{4}\.\d{2}\.\d{2}(?: \([월화수목금토일]\))?|\d{4}-\d{2}-\d{2}|\d{2}\.\d{2}(?=\s*[·→)]|\s*$)|\d{4}년(?: \d{1,2}월)?|\d{1,2}월(?: \d{1,2}일)?|\d{1,2}일|\d분기|\d+년|^\d+\.\s)')


def numbers_of(obj, out):
    if isinstance(obj, bool):
        return
    if isinstance(obj, (int, float)):
        out.add(float(obj))
    elif isinstance(obj, dict):
        for v in obj.values():
            numbers_of(v, out)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            numbers_of(v, out)


def matches(n, allowed, text):
    dec = len(text.split('.')[1]) if '.' in text else 0
    for v in allowed:
        for x in (v, -v):
            if round(x, dec) == n or (dec == 0 and int(x) == n):
                return True
    return False


def to_eok(m):
    """'10조 7,600억' · '614억 5,750만' → 억 단위."""
    if m.group(1):
        return float(m.group(1)) * 10000 + (float(m.group(2).replace(',', '')) if m.group(2) else 0)
    return float(m.group(3).replace(',', '')) + (float(m.group(4).replace(',', '')) / 10000 if m.group(4) else 0)


def money_precision(m):
    """표기된 금액의 마지막 자리 크기(억 단위). '10.7조' → 1000, '10조7600억' → 1."""
    if m.group(1):
        return 1 if m.group(2) else 10000 / 10 ** (len(m.group(1).split('.')[1]) if '.' in m.group(1) else 0)
    if m.group(4):
        return 0.0001
    return 1 / 10 ** (len(m.group(3).split('.')[1]) if '.' in m.group(3) else 0)


def texts(story):
    """(위치, 문장, 블록) 목록."""
    yield 'lede', story['lede'], {}
    for i, b in enumerate(story['blocks']):
        if b['type'] in ('p', 'h'):
            yield f'blocks[{i}]', b['text'], b
        elif b['type'] == 'facts':
            for r in b['rows']:
                yield f'blocks[{i}].{r["label"]}', f'{r["value"]} · {r.get("note", "")}', b
        elif b['type'] == 'list':
            for t in b['items']:
                yield f'blocks[{i}]', t, b
        elif b['type'] == 'chain':
            for s in b['steps']:
                yield f'blocks[{i}]', s['text'], b
    for j, t in enumerate(story.get('narration', [])):
        yield f'narration[{j}]', t, {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('story')
    ap.add_argument('factpack')
    ap.add_argument('--out')
    a = ap.parse_args()
    story = json.load(open(a.story, encoding='utf-8'))
    pack = json.load(open(a.factpack, encoding='utf-8'))
    allowed = set()
    for f in pack['facts'].values():  # 차트용 긴 시계열은 최근 15개만 허용(과거 아무 값과 우연히 맞는 것 방지)
        numbers_of({k: (v[-15:] if k == 'recent' else v) for k, v in f.items()}, allowed)
    allowed |= {v / 100 for v in list(allowed)}  # 백만달러 → 억달러
    sources = story.get('sources', {})
    src_money = []  # (억 단위 값, 표기 정밀도, 언론사) — 언론 제목에 나온 금액
    for s_ in sources.values():
        for m in KMONEY.finditer(s_['title']):
            src_money.append((to_eok(m), money_precision(m), s_['outlet']))
    thresholds = {float(x) for x in story.get('thresholds', [])}

    checked, problems, by_source, by_threshold = 0, [], 0, 0
    for where, text, block in texts(story):
        for w in BANNED:
            if w in text:
                problems.append(f'{where}: 단정 표현 "{w}"')
        for m in re.finditer(r'(\d{4})\.(\d{2})\.(\d{2}) \(([월화수목금토일])\)', text):
            real = WD[dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3))).weekday()]
            if real != m.group(4):
                problems.append(f'{where}: {m.group(0)} 요일 오류 → ({real})')
        body = SKIP.sub(' ', text)
        for m in KMONEY.finditer(body):  # 조·억·만 단위 금액
            checked += 1
            v = round(to_eok(m), 4)
            outlets = {o for sv, pr, o in src_money if 0 <= v - sv < pr or abs(v - sv) <= pr / 2}
            if len(outlets) >= 2:  # 서로 다른 언론사 2곳 이상이 같은 금액(반올림·절사 허용)을 보도
                by_source += 1
            elif not matches(v, allowed, f'{v:g}'):
                problems.append(f'{where}: 금액 "{m.group(0)}" 근거 없음')
        body = KMONEY.sub(' ', body)
        for t in NUM.findall(body):
            v = float(t.replace(',', ''))
            if abs(v) < 10 and '.' not in t and re.search(re.escape(t) + r'\s*(번|차례|종목|가지|곳|개|명)', body):
                continue  # 횟수·개수 표현
            checked += 1
            if v in thresholds:
                by_threshold += 1
                continue
            if not matches(abs(v), allowed, t.lstrip('+-')):
                problems.append(f'{where}: 숫자 "{t}" 근거 없음')
        if block.get('type') == 'p' and block.get('kind') == 'fact' and block.get('sources'):
            outlets = {sources[k]['outlet'] for k in block['sources'] if k in sources}
            if len(outlets) < 2:
                problems.append(f'{where}: 사건 출처 {len(outlets)}곳 (2곳 이상 필요)')
        if block.get('type') == 'chain' and block.get('kind') != 'interpretation':
            problems.append(f'{where}: 연결고리 블록에 해석 표시 없음')

    fact_paras = [b for b in story['blocks'] if b.get('type') == 'p' and b.get('kind') == 'fact']
    interp = [b for b in story['blocks'] if b.get('kind') == 'interpretation']
    report = dict(ok=not problems, numbers_checked=checked, numbers_from_news=by_source, threshold_numbers=by_threshold,
                  facts_in_pack=pack['count'], fact_paragraphs=len(fact_paras), interpretation_blocks=len(interp),
                  news_sources=len(sources), outlets=sorted({s['outlet'] for s in sources.values()}), problems=problems,
                  checked_at=dt.datetime.now(dt.timezone(dt.timedelta(hours=9))).isoformat(timespec='seconds'))
    if a.out:
        json.dump(report, open(a.out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(json.dumps(report, ensure_ascii=False, indent=1))
    sys.exit(0 if report['ok'] else 1)


if __name__ == '__main__':
    main()
