"""렛츠에셋 디자인시스템 이행 변환 (2026-12-12).

저장소 루트에서 실행하면 7파일(진입 HTML 3종 + 404 + CSS 3종)을 변환한다.
순서: 진입 HTML 토큰 링크·캐시버스터 → asset.css 루트 브리지·리터럴 치환 →
market.css 매핑·리터럴 치환 → lds-controls 의미 충돌 수정·리터럴 치환 →
404 인라인 style.
각 치환은 횟수를 assert로 검증하고, 마지막에 치환 횟수를 출력한다.
"""
import collections
import pathlib
import re

E = pathlib.Path('.')
counts = collections.Counter()

TOKENS_LINK = '<link rel="stylesheet" href="https://pyw31337.github.io/lets/sdk/lds-tokens.css?v=1.0.0">'
BASE_LINK = '<link rel="stylesheet" href="https://pyw31337.github.io/lets/sdk/lds-base.css?v=1.0.0">'


def exact(path, pairs, label):
    s = path.read_text()
    for old, new, want in pairs:
        got = s.count(old)
        assert got == want, f'{path}: {old!r} count {got} != {want}'
        s = s.replace(old, new)
        counts[label] += got
    path.write_text(s)


HTML_PAGES = {
    'index.html': [
        ('<link rel="stylesheet" href="css/asset.css?v=20261212a">',
         TOKENS_LINK + '\n  ' + BASE_LINK + '\n'
         '  <link rel="stylesheet" href="css/asset.css?v=20261212b">'),
        ('css/lds-controls.css?v=20261211b', 'css/lds-controls.css?v=20261212a'),
    ],
    'compare.html': [
        ('<link rel="stylesheet" href="css/market.css?v=20261211b">',
         TOKENS_LINK + '\n  ' + BASE_LINK + '\n'
         '  <link rel="stylesheet" href="css/market.css?v=20261212a">'),
        ('css/lds-controls.css"', 'css/lds-controls.css?v=20261212a"'),
    ],
    'history.html': [
        ('<link rel="stylesheet" href="css/market.css?v=20261211b">',
         TOKENS_LINK + '\n  ' + BASE_LINK + '\n'
         '  <link rel="stylesheet" href="css/market.css?v=20261212a">'),
        ('css/lds-controls.css"', 'css/lds-controls.css?v=20261212a"'),
    ],
}
for name, pairs in HTML_PAGES.items():
    exact(E / name, [(o, n, 1) for o, n in pairs], 'html token links/cachebuster')

FS = {'12': 'fs-caption, 12', '12.5': 'fs-caption, 12',
      '13': 'fs-sm, 13', '13.5': 'fs-sm, 13',
      '14': 'fs-body, 15', '14.5': 'fs-body, 15', '15': 'fs-body, 15', '15.5': 'fs-body, 15',
      '16': 'fs-lg, 17', '16.5': 'fs-lg, 17', '17': 'fs-lg, 17', '18': 'fs-lg, 17',
      '19': 'fs-h3, 20', '19.5': 'fs-h3, 20', '20': 'fs-h3, 20', '21': 'fs-h3, 20',
      '22': 'fs-h2, 24', '23': 'fs-h2, 24', '24': 'fs-h2, 24', '25': 'fs-h2, 24',
      '26': 'fs-h2, 24', '28': 'fs-h1, 32', '29': 'fs-h1, 32', '30': 'fs-h1, 32',
      '34': 'fs-h1, 32'}
SP = {'4': 'sp-1, 4', '5': 'sp-1, 4',
      '6': 'sp-2, 8', '7': 'sp-2, 8', '8': 'sp-2, 8', '9': 'sp-2, 8',
      '10': 'sp-3, 12', '11': 'sp-3, 12', '12': 'sp-3, 12', '13': 'sp-3, 12',
      '14': 'sp-4, 16', '15': 'sp-4, 16', '16': 'sp-4, 16', '17': 'sp-4, 16',
      '18': 'sp-5, 20', '20': 'sp-5, 20',
      '22': 'sp-6, 24', '24': 'sp-6, 24', '26': 'sp-6, 24', '28': 'sp-6, 24',
      '30': 'sp-8, 32', '32': 'sp-8, 32', '34': 'sp-8, 32', '36': 'sp-8, 32',
      '38': 'sp-10, 40', '40': 'sp-10, 40',
      '44': 'sp-12, 48', '46': 'sp-12, 48', '48': 'sp-12, 48', '50': 'sp-12, 48',
      '52': 'sp-12, 48', '54': 'sp-12, 48', '56': 'sp-16, 64', '60': 'sp-16, 64',
      '64': 'sp-16, 64', '68': 'sp-16, 64'}
RADIUS = {'4': 'r-sm, 6', '5': 'r-sm, 6', '6': 'r-sm, 6',
          '7': 'r-md, 10', '8': 'r-md, 10', '9': 'r-md, 10', '10': 'r-md, 10',
          '12': 'r-lg, 16', '14': 'r-lg, 16', '16': 'r-lg, 16',
          '20': 'r-xl, 24', '99': 'r-full, 999', '999': 'r-full, 999'}
FW = {'450': '400', '650': '600', '750': '800', '900': '800'}


def tok(spec):
    name, val = spec.split(', ')
    return f'var(--lds-{name}, {val}px)'


def decl_sub(s, props, mapping, label):
    def repl(m):
        if 'clamp(' in m.group(2) or 'var(' in m.group(2) or 'calc(' in m.group(2):
            return m.group(0)

        def one(mm):
            v = mm.group(1)
            if v in mapping:
                counts[f'{label} {v}'] += 1
                return tok(mapping[v])
            return mm.group(0)
        return m.group(1) + re.sub(r'(?<![0-9.\-])([0-9]+(?:\.[0-9]+)?)px\b', one, m.group(2))
    return re.sub(r'((?:' + props + r')\s*:\s*)([^;}]+)', repl, s)


def literal_rules(s):
    s = decl_sub(s, r'font-size', FS, 'font-size')
    s = decl_sub(s, r'(?:margin|padding)(?:-[a-z]+)?|gap|row-gap|column-gap', SP, 'spacing')
    s = decl_sub(s, r'border-radius', RADIUS, 'radius')

    def fw(m):
        if m.group(2) in FW:
            counts[f"font-weight {m.group(2)}"] += 1
            return m.group(1) + FW[m.group(2)]
        return m.group(0)
    s = re.sub(r'(font-weight\s*:\s*)([0-9]+)\b', fw, s)
    s, n = re.subn(r'(min-height\s*:\s*)44px\b', r'\g<1>var(--lds-hit, 44px)', s)
    counts['min-height 44'] += n
    return s


CLAMPS = [
    ('font-size:clamp(32px,5.2vw,58px)', 'font-size:var(--lds-fs-display,clamp(32px,5.2vw,48px))', 1),
    ('font-size:clamp(34px,5vw,56px)', 'font-size:clamp(32px,5vw,48px)', 1),
    ('font-size:clamp(38px,5vw,54px)', 'font-size:clamp(32px,5vw,48px)', 1),
    ('font-size:clamp(30px,4.2vw,44px)', 'font-size:clamp(32px,4.2vw,48px)', 1),
    ('font-size:clamp(29px,8.6vw,44px)', 'font-size:clamp(24px,8.6vw,32px)', 1),
    ('font-size:clamp(27px,3.6vw,42px)', 'font-size:clamp(24px,3.6vw,32px)', 1),
    ('font-size:clamp(26px,3.6vw,40px)', 'font-size:clamp(24px,3.6vw,32px)', 1),
    ('font-size:clamp(30px,3.4vw,38px)', 'font-size:clamp(24px,3.4vw,32px)', 1),
    ('font-size:clamp(27px,3.2vw,38px)', 'font-size:clamp(24px,3.2vw,32px)', 1),
    ('font-size:clamp(24px,3vw,36px)', 'font-size:clamp(24px,3vw,32px)', 1),
    ('font-size:clamp(24px,2.4vw,31px)', 'font-size:clamp(24px,2.4vw,32px)', 1),
    ('font-size:clamp(23px,2.5vw,31px)', 'font-size:clamp(20px,2.5vw,24px)', 1),
    ('font-size:clamp(21px,2.4vw,29px)', 'font-size:clamp(20px,2.4vw,24px)', 1),
    ('font-size:clamp(22px,2.3vw,28px)', 'font-size:clamp(20px,2.3vw,24px)', 1),
    ('font-size:clamp(20px,2.6vw,28px)', 'font-size:clamp(20px,2.6vw,24px)', 1),
    ('font-size:clamp(20px,2.1vw,26px)', 'font-size:clamp(20px,2.1vw,24px)', 1),
    ('font-size: clamp(27px, 4vw, 38px)', 'font-size: clamp(24px, 4vw, 32px)', 1),
]


def apply_clamps(s, where):
    for old, new, want in CLAMPS:
        if old in s:
            assert s.count(old) == want, (where, old)
            s = s.replace(old, new)
            counts['clamp bounds'] += want
    return s


p = E / 'css/asset.css'
exact(p, [
    ('  --live-bg:#FFF9E8; --live-ink:#8A5A00; --live-line:#EBD9A8;\n}',
     '  --live-bg:#FFF9E8; --live-ink:#8A5A00; --live-line:#EBD9A8;\n'
     '  /* 디자인시스템 이행: 모노크롬 액센트 배리에이션과 토큰 브리지.\n'
     '     종이색·잉크·선 색은 따뜻한 팔레트 전용이라 리터럴로 유지한다. */\n'
     '  --lds-accent:#191f28; --lds-accent-deep:#000000;\n'
     '  --lds-accent-soft:var(--surface); --lds-focus:var(--ink);\n'
     '  --lds-ink:var(--ink); --lds-ink-2:var(--sub); --lds-ink-3:var(--sub2);\n'
     '  --lds-muted:var(--sub2); --lds-line:var(--line); --lds-line-strong:var(--line-2);\n'
     '  --lds-surface:var(--paper); --lds-surface-2:var(--surface);\n'
     '  --lds-surface-inverse:var(--ink); --lds-ink-inverse:var(--on-ink);\n'
     '  --lds-negative:var(--up);\n'
     '}', 1),
    ('.linklike:focus-visible{outline:2px solid var(--focus);outline-offset:2px}',
     '.linklike:focus-visible{outline:2px solid var(--lds-focus);outline-offset:2px}', 1),
    ('.wrap{max-width:1320px;margin:0 auto;padding:0 48px}',
     '.wrap{max-width:var(--lds-page-max,1320px);margin:0 auto;'
     'padding:0 var(--lds-gutter,clamp(16px,4vw,32px))}', 1),
    ('  font-family:"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,'
     '"Apple SD Gothic Neo","Malgun Gothic",system-ui,sans-serif;\n'
     '  font-size:15px;',
     '  font-family:var(--lds-font-sans,"Pretendard Variable",Pretendard,sans-serif);\n'
     '  font-size:var(--lds-fs-body,15px);', 1),
    ('.search input{border:0;background:none;outline:none;font:inherit;font-size:13px;',
     '.search input{border:0;background:none;outline:none;font:inherit;'
     'font-size:var(--lds-input-fs,16px);', 1),
    ('.basis-pop .q{width:100%;border:0;border-bottom:1px solid var(--ink);'
     'padding:3px 0 5px;font-size:13px;',
     '.basis-pop .q{width:100%;border:0;border-bottom:1px solid var(--ink);'
     'padding:3px 0 5px;font-size:var(--lds-input-fs,16px);', 1),
    ('.me-in{display:block;width:100%;margin-top:6px;padding:7px 0 6px;font-size:15px;',
     '.me-in{display:block;width:100%;margin-top:6px;padding:7px 0 6px;'
     'font-size:var(--lds-input-fs,16px);', 1),
    ('.rt-sort select{font:inherit;font-size:12.5px;',
     '.rt-sort select{font:inherit;font-size:var(--lds-input-fs,16px);', 1),
    ('.me-big b{font-size:42px}',
     '.me-big b{font-size:var(--lds-fs-display,clamp(32px,5vw,48px))}', 1),
], 'asset root/special')
p.write_text(literal_rules(apply_clamps(p.read_text(), 'asset.css')))

p = E / 'css/market.css'
exact(p, [
    ('  --bg: #f7f8fa; --surface: #fff; --subtle: #f2f4f6; --hover: #eef1f4;\n'
     '  --ink: #191f28; --sub: #4e5968; --mute: #5f6773; --line: rgba(0,0,0,.07); --line2: #e5e8eb;',
     '  --bg: var(--lds-bg, #f8fafc); --surface: var(--lds-surface, #ffffff);\n'
     '  --subtle: var(--lds-surface-2, #f1f5f9); --hover: var(--lds-surface-2, #f1f5f9);\n'
     '  --ink: var(--lds-ink, #0f172a); --sub: var(--lds-ink-2, #334155);\n'
     '  --mute: var(--lds-muted, #64748b); --line: rgba(0,0,0,.07);\n'
     '  --line2: var(--lds-line, #e2e8f0);', 1),
    ('  --r-sm: 8px; --r-md: 14px; --r-lg: 20px;\n'
     '  --font: "Pretendard Variable", -apple-system, BlinkMacSystemFont, system-ui, Roboto, sans-serif;',
     '  --r-sm: var(--lds-r-md, 10px); --r-md: var(--lds-r-lg, 16px);\n'
     '  --r-lg: var(--lds-r-xl, 24px);\n'
     '  --font: var(--lds-font-sans, "Pretendard Variable", Pretendard, sans-serif);\n'
     '  /* 디자인시스템 이행: 액센트 배리에이션과 토큰 브리지 */\n'
     '  --lds-accent: #3182f6; --lds-accent-deep: #1b64da;\n'
     '  --lds-accent-soft: var(--primary-wash); --lds-focus: #3182f6;\n'
     '  --lds-surface-2: var(--subtle); --lds-negative: var(--up);', 1),
    ('html, body { background: var(--bg); color: var(--ink); font-family: var(--font); font-size: 15px;',
     'html, body { background: var(--bg); color: var(--ink); font-family: var(--font);'
     ' font-size: var(--lds-fs-body, 15px);', 1),
    ('.top-in { max-width: 1600px;', '.top-in { max-width: var(--lds-page-max, 1320px);', 1),
    ('main { max-width: 1600px;', 'main { max-width: var(--lds-page-max, 1320px);', 1),
    ('.search input { border: 0; outline: 0; background: transparent; width: 100%; font-size: 14px; }',
     '.search input { border: 0; outline: 0; background: transparent; width: 100%;'
     ' font-size: var(--lds-input-fs, 16px); }', 1),
    ('.cond select, .cond input { height: 36px; border: 1px solid var(--line2);'
     ' border-radius: var(--r-sm); padding: 0 10px; background: var(--surface); font-size: 14px; }',
     '.cond select, .cond input { height: 36px; border: 1px solid var(--line2);'
     ' border-radius: var(--r-sm); padding: 0 10px; background: var(--surface);'
     ' font-size: var(--lds-input-fs, 16px); }', 1),
], 'market mapping/special')
p.write_text(literal_rules(apply_clamps(p.read_text(), 'market.css')))

p = E / 'css/lds-controls.css'
s = p.read_text()
s, n = re.subn(r'var\(--lds-muted, #f1f3f6\)', 'var(--lds-surface-2, #f1f5f9)', s)
assert n == 7, f'lds-controls muted semantics: {n}'
counts['lds-controls muted->surface-2'] += n
p.write_text(s)
exact(p, [
    ('/* ---- 렛츠에셋 · 모노크롬 v3 토큰 브리지 ---- */\n'
     ':root {\n'
     '  --lds-accent: #191f28; --lds-accent-deep: #000000;\n'
     '  --lds-ink: var(--ink); --lds-ink-2: var(--sub); --lds-ink-3: var(--mute);\n'
     '  --lds-line: var(--line); --lds-line-strong: var(--line2);\n'
     '  --lds-surface: var(--surface); --lds-muted: var(--subtle);\n'
     '  --lds-surface-inverse: #191f28; --lds-ink-inverse: #ffffff;\n'
     '  --lds-negative: #d92d20;\n'
     '}',
     '/* 토큰 브리지는 서비스 루트(asset.css/market.css)가 정의한다.\n'
     '   구 브리지는 asset.css에 없는 이름(--mute 등)을 참조해 홈에서 무효였다. */', 1),
    ('  font: inherit;\n  font-size: 14px;\n}\n.lds-dialog__input:focus',
     '  font: inherit;\n  font-size: var(--lds-input-fs, 16px);\n}\n.lds-dialog__input:focus', 1),
], 'lds-controls bridge/input')
p.write_text(literal_rules(p.read_text()))

p = E / '404.html'
s = p.read_text()

def style_repl(m):
    counts['inline style blocks'] += 1
    return m.group(1) + literal_rules(m.group(2)) + m.group(3)

s2 = re.sub(r'(<style[^>]*>)(.*?)(</style>)', style_repl, s, flags=re.S)
assert s2 != s, '404.html'
p.write_text(s2)

for k in sorted(counts):
    print(k, counts[k])
print('total', sum(counts.values()))
