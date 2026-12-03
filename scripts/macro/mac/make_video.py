#!/usr/bin/env python3
"""카드 이미지 + 내레이션 → 세로 영상(1080×1920, mp4)과 자막(srt).

카드마다 연결된 내레이션 문장 길이만큼 보여 주고, 아주 느린 확대(켄 번스)와 0.4초 교차 전환을 넣는다.
  python3 scripts/macro/mac/make_video.py CARDS_DIR NARRATION_DIR OUT.mp4
"""
import json, os, subprocess, sys, tempfile


def srt_time(t):
    h, r = divmod(t, 3600)
    m, s = divmod(r, 60)
    return f'{int(h):02d}:{int(m):02d}:{int(s):02d},{int(round((s - int(s)) * 1000)):03d}'


def main():
    cards_dir, nar_dir, out = sys.argv[1:4]
    man = json.load(open(os.path.join(cards_dir, 'manifest.json'), encoding='utf-8'))
    nar = json.load(open(os.path.join(nar_dir, 'narration.json'), encoding='utf-8'))
    by_i = {x['i']: x for x in nar['lines']}
    xf, fps = 0.4, 30
    tmp = tempfile.mkdtemp()
    # 1) 오디오: 문장 wav 를 순서대로 이어 붙임
    lst = os.path.join(tmp, 'a.txt')
    order = [i for c in man['cards'] for i in c['narration']]
    with open(lst, 'w') as f:
        for i in order:
            f.write(f"file '{os.path.abspath(os.path.join(nar_dir, by_i[i]['file']))}'\n")
    audio = os.path.join(tmp, 'a.wav')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', audio], check=True)
    # 2) 카드별 길이(전환 겹침만큼 앞 카드를 늘려 오디오와 맞춤)
    durs = [sum(by_i[i]['sec'] for i in c['narration']) for c in man['cards']]
    durs = [d + (xf if k < len(durs) - 1 else 0.6) for k, d in enumerate(durs)]
    inputs, filters = [], []
    for k, (c, d) in enumerate(zip(man['cards'], durs)):
        png = os.path.join(cards_dir, c['file'].replace('.html', '.png'))
        inputs += ['-loop', '1', '-t', f'{d:.3f}', '-i', png]
        n = int(d * fps)
        filters.append(f"[{k}:v]scale=1188:2112,zoompan=z='1+0.04*on/{n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={n}:s=1080x1920:fps={fps},setsar=1[v{k}]")
    chain, t = '[v0]', durs[0]
    for k in range(1, len(durs)):
        filters.append(f'{chain}[v{k}]xfade=transition=fade:duration={xf}:offset={t - xf:.3f}[x{k}]')
        chain, t = f'[x{k}]', t + durs[k] - xf
    cmd = ['ffmpeg', '-v', 'error', '-y', *inputs, '-i', audio, '-filter_complex', ';'.join(filters),
           '-map', chain, '-map', f'{len(durs)}:a', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
           '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', out]
    subprocess.run(cmd, check=True)
    # 3) 자막(srt)
    srt, t0 = [], 0.0
    for n, i in enumerate(order, 1):
        x = by_i[i]
        srt.append(f"{n}\n{srt_time(t0)} --> {srt_time(t0 + x['sec'] - 0.2)}\n{x['text']}\n")
        t0 += x['sec']
    open(os.path.splitext(out)[0] + '.srt', 'w', encoding='utf-8').write('\n'.join(srt))
    print(f'영상 {out} · {t0:.1f}초 · 카드 {len(durs)}장')


if __name__ == '__main__':
    main()
