#!/usr/bin/env python3
"""거시 흐름 글의 카드뉴스(세로 1080×1920) HTML 을 만든다.

글 JSON 의 cards 배열을 읽어 카드마다 독립 HTML 을 쓰고, 차트는 사실 묶음의 실제 시계열로 SVG 를 그린다.
캡처(PNG/WebP)는 render_cards.js(Playwright) 또는 맥의 Chrome headless 가 맡는다.
  python3 scripts/macro/cards.py STORY.json FACTPACK.json OUTDIR
"""
import datetime as dt, html, json, os, sys

W, H = 1080, 1920
WD = '월화수목금토일'
UP, DOWN = '#f87171', '#60a5fa'   # 한국식: 상승 빨강, 하락 파랑
ACC = '#a5b4fc'                   # 렛츠에셋 인디고(어두운 배경용 밝은 톤)
esc = html.escape


def dot(d):
    d = dt.date.fromisoformat(d[:10])
    return f'{d:%Y.%m.%d} ({WD[d.weekday()]})'


def fmt(v):
    return f'{v:,.2f}'.rstrip('0').rstrip('.') if abs(v) < 1000 else f'{v:,.0f}' if v == int(v) else f'{v:,.2f}'


def line_chart(series, marks=(), w=960, h=640, color=ACC):
    xs = [v for _, v in series]
    lo, hi = min(xs), max(xs)
    pad = (hi - lo) * 0.12 or 1
    lo, hi = lo - pad, hi + pad
    X = lambda i: 40 + i * (w - 80) / max(1, len(series) - 1)
    Y = lambda v: 30 + (hi - v) * (h - 90) / (hi - lo)
    pts = ' '.join(f'{X(i):.1f},{Y(v):.1f}' for i, (_, v) in enumerate(series))
    area = f'40,{h - 60} {pts} {X(len(series) - 1):.1f},{h - 60}'
    out = [f'<svg viewBox="0 0 {w} {h}" width="{w}" height="{h}">',
           f'<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{color}" stop-opacity=".35"/><stop offset="1" stop-color="{color}" stop-opacity="0"/></linearGradient></defs>',
           f'<polygon points="{area}" fill="url(#g)"/>',
           f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="5" stroke-linejoin="round"/>']
    months = {}
    for i, (d, _) in enumerate(series):
        months.setdefault(d[:7], i)
    for m, i in list(months.items())[::2]:
        out.append(f'<text x="{X(i):.0f}" y="{h - 18}" class="ax">{int(m[5:])}월</text>')
    for label, d, v, col, below in marks:
        i = next((k for k, (dd, _) in enumerate(series) if dd == d), None)
        if i is None:
            continue
        x, y = X(i), Y(v)
        anchor = 'end' if x > w * 0.7 else 'start' if x < w * 0.3 else 'middle'
        ty = y + 62 if below else y - 34
        if label == '최근' and x > w * 0.7:  # 오른쪽 끝 최근값은 선과 겹치지 않게 점 위쪽 빈 공간에 둠
            ty = min(ty, y - 250)
            out.append(f'<line x1="{x:.0f}" y1="{ty + 12:.0f}" x2="{x:.0f}" y2="{y - 16:.0f}" stroke="{col}" stroke-width="2" stroke-dasharray="4 6"/>')
        out.append(f'<circle cx="{x:.0f}" cy="{y:.0f}" r="12" fill="{col}" stroke="#0b1020" stroke-width="4"/>')
        out.append(f'<text x="{x:.0f}" y="{ty:.0f}" text-anchor="{anchor}" class="mk" fill="{col}" stroke="#0b1020" stroke-width="10" paint-order="stroke">{esc(label)} {fmt(v)}</text>')
    out.append('</svg>')
    return ''.join(out)


def bar_chart(series, scale, unit, w=960, h=560):
    xs = [v * scale for _, v in series]
    top = max(xs) * 1.15
    bw = (w - 40) / len(series)
    out = [f'<svg viewBox="0 0 {w} {h}" width="{w}" height="{h}">']
    mx = max(range(len(xs)), key=lambda i: xs[i])
    for i, ((d, _), v) in enumerate(zip(series, xs)):
        bh = (h - 110) * max(v, 0) / top
        x = 20 + i * bw
        col = ACC if i == mx else '#334155'
        out.append(f'<rect x="{x + bw * .15:.0f}" y="{h - 60 - bh:.0f}" width="{bw * .7:.0f}" height="{bh:.0f}" rx="8" fill="{col}"/>')
        if i == mx:
            out.append(f'<text x="{x + bw * .85:.0f}" y="{h - 78 - bh:.0f}" text-anchor="end" class="mk" fill="{ACC}">{int(v):,}{esc(unit)}</text>')  # 본문과 같은 절사 표기
        if i % 3 == len(xs) % 3 - 1 or i == mx:
            out.append(f'<text x="{x + bw / 2:.0f}" y="{h - 18}" text-anchor="middle" class="ax">{d[2:4]}.{d[5:7]}</text>')
    out.append('</svg>')
    return ''.join(out)


CSS = f"""
@import url('https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable.min.css');
*{{box-sizing:border-box;margin:0;padding:0}}
html,body{{width:{W}px;height:{H}px;background:#0b1020;color:#f1f5f9;font-family:'Pretendard Variable',Pretendard,-apple-system,sans-serif;word-break:keep-all}}
.card{{position:relative;width:{W}px;height:{H}px;padding:120px 60px 100px;display:flex;flex-direction:column;
  background:radial-gradient(1200px 700px at 85% -10%,rgba(99,102,241,.35),transparent 60%),radial-gradient(900px 600px at -10% 110%,rgba(14,165,233,.18),transparent 60%),#0b1020}}
.top{{position:absolute;top:56px;left:60px;right:60px;display:flex;justify-content:space-between;align-items:center;font-size:30px;color:#94a3b8}}
.brand{{font-weight:800;color:#e0e7ff;letter-spacing:-.5px}} .brand b{{color:{ACC}}}
.prog{{display:flex;gap:10px}} .prog i{{width:34px;height:8px;border-radius:4px;background:#1e293b}} .prog i.on{{background:{ACC}}}
.badge{{display:inline-block;align-self:flex-start;padding:10px 26px;border-radius:999px;background:rgba(165,180,252,.15);color:{ACC};font-size:34px;font-weight:700;margin-bottom:34px}}
.badge.warn{{background:rgba(251,191,36,.14);color:#fbbf24}}
h1{{font-size:110px;line-height:1.12;font-weight:850;letter-spacing:-3px}}
h2{{font-size:76px;line-height:1.18;font-weight:800;letter-spacing:-2px;margin-bottom:44px}}
.sub{{font-size:46px;line-height:1.4;color:#cbd5e1;margin-top:30px;font-weight:500}}
.kicker{{font-size:38px;color:#94a3b8;margin-bottom:16px}}
.big{{font-size:170px;font-weight:900;letter-spacing:-5px;line-height:1;font-variant-numeric:tabular-nums}}
.big.down{{color:{DOWN}}} .big.up{{color:{UP}}} .big.acc{{color:{ACC};font-size:118px;white-space:nowrap}}
.bl{{font-size:40px;color:#94a3b8;margin-top:18px}}
.rows{{margin-top:40px;display:flex;flex-direction:column;gap:18px}}
.row{{background:rgba(30,41,59,.7);border-radius:28px;padding:30px 36px}}
.row .l{{font-size:34px;color:#94a3b8}} .row .v{{font-size:52px;font-weight:800;margin-top:6px;font-variant-numeric:tabular-nums}}
.tiles{{display:grid;grid-template-columns:1fr 1fr;gap:24px}}
.tile{{background:rgba(30,41,59,.75);border-radius:32px;padding:48px 34px;min-height:520px;display:flex;flex-direction:column}}
.tile .l{{font-size:36px;color:#94a3b8}} .tile .v{{font-size:84px;font-weight:850;color:{UP};margin:22px 0 14px;letter-spacing:-2px;font-variant-numeric:tabular-nums}}
.tile .s{{font-size:34px;color:#cbd5e1;line-height:1.35}}
.chain{{display:flex;flex-direction:column;gap:0}}
.step{{background:rgba(30,41,59,.8);border-radius:28px;padding:40px 36px;font-size:46px;font-weight:700;line-height:1.3}}
.arrow{{text-align:center;color:{ACC};font-size:52px;line-height:64px}}
.note{{font-size:34px;line-height:1.5;color:#cbd5e1;margin-top:36px}}
.list{{display:flex;flex-direction:column;gap:26px}}
.li{{display:flex;gap:28px;align-items:center;background:rgba(30,41,59,.75);border-radius:30px;padding:56px 36px;font-size:52px;font-weight:750;line-height:1.3}}
.li b{{flex:none;width:84px;height:84px;border-radius:50%;background:{ACC};color:#0b1020;display:flex;align-items:center;justify-content:center;font-size:44px}}
.outro{{margin-top:120px;text-align:center;font-size:44px;font-weight:800;color:{ACC}}}
.chart{{margin-top:20px}}
.body{{flex:1;display:flex;flex-direction:column;justify-content:center;padding-bottom:40px}}
svg .ax{{font-size:28px;fill:#64748b}} svg .mk{{font-size:36px;font-weight:800}}
.cap{{font-size:32px;color:#94a3b8;margin-top:10px}}
.foot{{position:absolute;left:60px;right:60px;bottom:46px;font-size:26px;color:#64748b;line-height:1.4}}
"""


def page(i, n, body, foot):
    prog = ''.join(f'<i class="{"on" if k <= i else ""}"></i>' for k in range(n))
    return (f'<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>{CSS}</style></head><body><div class="card">'
            f'<div class="top"><span class="brand">렛츠에셋 <b>오늘의 거시 흐름</b></span><span class="prog">{prog}</span></div>'
            f'<div class="body">{body}</div><div class="foot">ⓘ {esc(foot)}</div></div></body></html>')


def main():
    story = json.load(open(sys.argv[1], encoding='utf-8'))
    facts = json.load(open(sys.argv[2], encoding='utf-8'))['facts']
    out = sys.argv[3]
    os.makedirs(out, exist_ok=True)
    cards, manifest = story['cards'], []
    src = story.get('sources', {})
    for i, c in enumerate(cards):
        t = c['type']
        foot_src = set()
        if t == 'cover':
            f = facts[c['chart']['ref']]
            ser = [x for x in f['recent'] if x[0] >= c['chart']['from']]
            body = (f'<span class="badge">{esc(story["series"])} · {dot(story["date"])}</span><h1>{esc(story["title"])}</h1>'
                    f'<div class="sub">{esc(story["subtitle"])}</div><div style="margin-top:auto"><div class="big down">{esc(c["big"])}</div>'
                    f'<div class="bl">{esc(c["big_label"])}</div><div class="chart">{line_chart(ser, h=520, color=DOWN)}</div></div>')
            foot_src.add(f['source'])
        elif t == 'chart':
            f = facts[c['ref']]
            ser = [x for x in f['recent'] if x[0] >= c['from']]
            names = {'year_high': ('고점', UP), 'low_after_high': ('저점', DOWN), 'last': ('최근', ACC)}
            marks = [(names[m][0], f[m]['date'], f[m]['value'], names[m][1], m == 'low_after_high') for m in c['marks']]
            rows = ''.join(f'<div class="row"><div class="l">{esc(r["label"])}</div><div class="v" style="color:{DOWN}">{esc(r["value"])}</div></div>' for r in c['rows'])
            body = (f'<h2>{esc(c["title"])}</h2><div class="cap">{esc(f["name"])} · {dot(ser[0][0])} ~ {dot(ser[-1][0])}</div>'
                    f'<div class="chart">{line_chart(ser, marks)}</div><div class="rows">{rows}</div>')
            foot_src |= {f['source'], facts['hist.000660.KS']['source']}
        elif t == 'big':
            rows = ''.join(f'<div class="row"><div class="l">{esc(r["label"])}</div><div class="v">{esc(r["value"])}</div></div>' for r in c['rows'])
            outlets = ' · '.join(src[k]['outlet'] for k in c['sources'])
            body = (f'<div class="kicker">{esc(c["kicker"])}</div><h2>{esc(c["title"])}</h2><div class="big acc">{esc(c["big"])}</div>'
                    f'<div class="rows">{rows}</div><div class="note">교차 확인한 보도: {esc(outlets)}</div>')
            foot_src |= {'언론 보도 ' + str(len(c['sources'])) + '곳', facts['ecos.kospi']['source']}
        elif t == 'stats':
            tiles = ''.join(f'<div class="tile"><div class="l">{esc(x["label"])}</div><div class="v">{esc(x["value"])}</div><div class="s">{esc(x["sub"])}</div></div>' for x in c['tiles'])
            body = f'<h2>{esc(c["title"])}</h2><div class="tiles">{tiles}</div>'
            foot_src |= {facts[x['ref']]['source'] for x in c['tiles']}
        elif t == 'chain':
            blk = next(b for b in story['blocks'] if b['type'] == 'chain')
            steps = '<div class="arrow">↓</div>'.join(f'<div class="step">{esc(s["text"])}</div>' for s in blk['steps'])
            body = (f'<span class="badge warn">해석</span><h2>{esc(c["title"])}</h2><div class="chain">{steps}</div>'
                    f'<div class="note">같은 시기에 함께 움직인 숫자들로 세운 해석입니다. 요인별 비중은 이 숫자만으로 가를 수 없습니다.</div>')
            foot_src.add('렛츠에셋 해석 — 사실과 구분해 표시합니다')
        elif t == 'bars':
            f = facts[c['ref']]
            ser = f['recent'][-c['n']:]
            rows = ''.join(f'<div class="row"><div class="l">{esc(r["label"])}</div><div class="v">{esc(r["value"])}</div></div>' for r in c['rows'])
            body = (f'<h2>{esc(c["title"])}</h2><div class="chart">{bar_chart(ser, c["scale"], c["unit"])}</div>'
                    f'<div class="cap">{esc(c["caption"])}</div><div class="rows">{rows}</div>')
            foot_src.add(f['source'])
        elif t == 'list':
            items = ''.join(f'<div class="li"><b>{k + 1}</b><span>{esc(x)}</span></div>' for k, x in enumerate(c['items']))
            body = f'<h2>{esc(c["title"])}</h2><div class="list">{items}</div><div class="outro">{esc(c["outro"])}</div>'
            foot_src.add('렛츠에셋 · pyw31337.github.io/asset')
        else:
            raise SystemExit(f'알 수 없는 카드 형식: {t}')
        name = f'card_{i + 1:02d}.html'
        open(os.path.join(out, name), 'w', encoding='utf-8').write(page(i, len(cards), body, '출처: ' + ' · '.join(sorted(foot_src))))
        manifest.append(dict(file=name, narration=c.get('narration', [])))
    json.dump(dict(date=story['date'], cards=manifest, narration=story.get('narration', [])),
              open(os.path.join(out, 'manifest.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'{len(cards)} cards → {out}')


if __name__ == '__main__':
    main()
