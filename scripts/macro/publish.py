#!/usr/bin/env python3
"""검증을 통과한 거시 흐름 글을 발행용으로 묶고 목차(index.json)를 갱신한다.

- 차트 블록에 사실 묶음의 실제 시계열을 넣는다(화면이 따로 계산하지 않게).
- 검증 결과(verify.py)·보조 검토(애플 온디바이스 AI)의 실측 건수를 글에 붙인다.
- index.json 에는 몰아보기에 필요한 가벼운 정보만 남긴다(최신순).
  python3 scripts/macro/publish.py STORY.json FACTPACK.json VERIFY.json [--review REVIEW.json] [--media MEDIA.json]
"""
import argparse, json, os


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('story')
    ap.add_argument('factpack')
    ap.add_argument('verify')
    ap.add_argument('--review')
    ap.add_argument('--media', help='영상·카드 정보(맥에서 만든 것)')
    a = ap.parse_args()
    story = json.load(open(a.story, encoding='utf-8'))
    facts = json.load(open(a.factpack, encoding='utf-8'))['facts']
    ver = json.load(open(a.verify, encoding='utf-8'))
    if not ver.get('ok'):
        raise SystemExit('검증을 통과하지 못한 글은 발행하지 않습니다: ' + '; '.join(ver.get('problems', [])))
    for b in story['blocks']:
        if b['type'] == 'chart':
            f = facts[b['ref']]
            b['data'] = [x for x in f['recent'] if x[0] >= b.get('from', '0')]
            b['marks'] = {k: f[k] for k in ('year_high', 'low_after_high', 'last') if k in f}
            b['source'] = f['source']
    check = {k: ver[k] for k in ('numbers_checked', 'numbers_from_news', 'facts_in_pack', 'news_sources', 'outlets', 'checked_at')}
    if a.review and os.path.exists(a.review):
        r = json.load(open(a.review, encoding='utf-8'))
        check['second_review'] = dict(reviewer=r['reviewer'], checked=r['checked'], flagged=r['flagged'], advisory=True)
    story['check'] = check
    if a.media and os.path.exists(a.media):
        story['media'] = json.load(open(a.media, encoding='utf-8'))
    json.dump(story, open(a.story, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    idx_path = os.path.join(os.path.dirname(os.path.abspath(a.story)), 'index.json')
    idx = json.load(open(idx_path, encoding='utf-8')) if os.path.exists(idx_path) else {'items': []}
    item = dict(date=story['date'], series=story['series'], title=story['title'], subtitle=story.get('subtitle', ''),
                tags=story.get('tags', []), lede=story['lede'][:160], numbers_checked=check['numbers_checked'],
                has_video=bool(story.get('media', {}).get('video')))
    idx['items'] = [item] + [x for x in idx['items'] if x['date'] != story['date']]
    idx['items'].sort(key=lambda x: x['date'], reverse=True)
    idx['count'] = len(idx['items'])
    idx['updated'] = check['checked_at']
    json.dump(idx, open(idx_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'발행 {story["date"]} · 목차 {idx["count"]}편')


if __name__ == '__main__':
    main()
