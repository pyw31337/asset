#!/usr/bin/env python3
"""거시 흐름 글의 내레이션을 맥에서 로컬 신경망 음성(Chatterbox)으로 녹음한다. 비용 0원.

렛츠아트가 이미 설치·검증한 엔진(scripts/enrich/generate_docent_audio.py 의 Chatterbox)과
숫자 읽기 변환(scripts/lib/pronounce.py)을 그대로 빌려 쓴다. 문장마다 받아쓰기(faster-whisper)로
발음 일치율을 재고, 가장 잘 읽힌 시도를 고른다.
  ~/.letsart/venv/bin/python scripts/macro/mac/narrate.py STORY.json OUTDIR --art ~/Develop/art
"""
import argparse, json, os, re, sys

FIX = [  # 숫자 읽기 변환 뒤에 남는 어색한 읽기 보정
    (r'육 월', '유월'), (r'십 월', '시월'), (r'([일이삼사오육칠팔구십유시]) 월 ', r'\1월 '), (r'([일이삼사오육칠팔구십]) 일([ ,.])', r'\1일\2'),  # 숫자 뒤 '월·일'만 붙임
    (r'SK', '에스케이'), (r'ECOS', '에코스'), (r'FRED', '프레드'),
]


def speakable(pronounce, text):
    t = pronounce.normalize(text)
    for a, b in FIX:
        t = re.sub(a, b, t)
    return t


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('story')
    ap.add_argument('out')
    ap.add_argument('--art', default=os.path.expanduser('~/Develop/art'))
    ap.add_argument('--pause', type=float, default=0.35, help='문장 사이 쉼(초)')
    a = ap.parse_args()
    sys.path[:0] = [os.path.join(a.art, 'scripts', p) for p in ('lib', '', 'enrich')]
    import numpy as np
    import soundfile as sf
    import pronounce
    import generate_docent_audio as g

    story = json.load(open(a.story, encoding='utf-8'))
    os.makedirs(a.out, exist_ok=True)
    sys.stdout.reconfigure(line_buffering=True)
    cfg = json.load(open(os.path.join(a.art, 'config', 'voice.json'), encoding='utf-8')).get('chatterbox', {})
    eng = g.Chatterbox(cfg)
    lines = []
    for i, text in enumerate(story['narration']):
        said = speakable(pronounce, text)
        done = os.path.join(a.out, f'line_{i:02d}.json')
        if os.path.exists(done) and json.load(open(done, encoding='utf-8')).get('spoken') == said:
            lines.append(json.load(open(done, encoding='utf-8')))  # 이미 녹음한 문장은 건너뜀(중단 후 이어 하기)
            continue
        w, score = eng.sentence(said, 'ko')
        w = np.concatenate([w, np.zeros(int(eng.sr * a.pause), dtype=np.float32)])
        path = os.path.join(a.out, f'line_{i:02d}.wav')
        sf.write(path, w, eng.sr)
        lines.append(dict(i=i, text=text, spoken=said, file=os.path.basename(path), sec=round(len(w) / eng.sr, 3), score=round(float(score), 3)))
        json.dump(lines[-1], open(done, 'w', encoding='utf-8'), ensure_ascii=False)
        print(f'{i:02d} {lines[-1]["sec"]:5.1f}초 발음 {score:.0%}  {said}', flush=True)
    json.dump(dict(engine='chatterbox-multilingual (local, MPS)', sr=eng.sr, lines=lines,
                   total_sec=round(sum(x['sec'] for x in lines), 2),
                   min_score=min(x['score'] for x in lines)), open(os.path.join(a.out, 'narration.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
