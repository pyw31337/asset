#!/usr/bin/env python3
"""렛츠에셋 부동산 — 매물 호가 수집(직방).

무엇을 하나
  ① 동 단위로 직방 단지 목록을 받아 온다(이름·동·좌표·세대수·준공).
  ② 지역(index) — 단지마다 매매·전세 매물을 한 번 훑어 최저·중위·최고 호가와 건수만 남긴다.
     탐색 화면의 카드·지도 배지가 이 값을 쓴다.
  ③ 추적(track) — 우리집·♥ 단지처럼 계속 보는 단지는 매물 **한 건 한 건**의 가격을 날짜별로 남긴다.
     매물 번호가 같으면 같은 매물로 보고, 가격이 바뀐 날만 한 줄 더한다(관측 원장).
  ④ 원본 JSON 은 남기지 않는다. 뽑은 값만 저장한다(공개 저장소).

예의
  · 요청 사이 간격(기본 1.8초) · 하루 한 번 · 로그인·쿠키 없음 · 403/429 면 그날은 멈춘다(우회하지 않음).
  · 호가는 매물을 낸 쪽이 공개한 값이고, 이 저장소에는 값만 남긴다(사진·설명문은 복사하지 않는다).

쓰는 법
  python3 scripts/realestate/collect_apt_listings.py discover --region 11530
  python3 scripts/realestate/collect_apt_listings.py scan --region 11530 --max 90
  python3 scripts/realestate/collect_apt_listings.py track --targets "11530|천왕역모아엘가트레뷰|오류동"
  python3 scripts/realestate/collect_apt_listings.py track --from-likes --cf-token "$CF_D1_TOKEN"
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
LS = os.path.join(ROOT, 'data', 'realestate', 'ls')
RE = os.path.join(ROOT, 'data', 'realestate')
KST = timezone(timedelta(hours=9))
UA = ('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/131.0 Safari/537.36')
API = 'https://apis.zigbang.com'
TRADE = {'trade': 'A1', 'charter': 'B1', 'rental': 'B2'}
DELAY = float(os.environ.get('LS_DELAY', '1.8'))
KEEP_OBS = 500          # 매물 하나의 관측 줄 상한
GONE_KEEP_DAYS = 400    # 사라진 매물을 남겨 두는 기간
# 통합 로그인(lets-account) 좋아요(♥)의 주인. bookmarks 는 모든 사용자가 함께 쓰는 표라
# user_id 조건 없이 읽으면 다른 사용자의 ♥ 가 섞인다. --user-id 또는 환경변수 LETS_USER_ID 로 바꾼다.
OWNER_USER_ID = os.environ.get('LETS_USER_ID') or 'u_nJjgyIzjUd2QPL5'


class Stop(Exception):
    pass


_last = [0.0]


def today() -> str:
    return datetime.now(KST).strftime('%Y-%m-%d')


def log(*a):
    print(datetime.now(KST).strftime('%H:%M:%S'), *a, flush=True)


def get(url: str):
    wait = DELAY - (time.time() - _last[0])
    if wait > 0:
        time.sleep(wait)
    _last[0] = time.time()
    req = urllib.request.Request(url, headers={
        'User-Agent': UA, 'Accept': 'application/json', 'Accept-Language': 'ko-KR,ko;q=0.9'})
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        if e.code in (403, 429):
            raise Stop(f'HTTP {e.code} — 오늘은 멈춥니다')
        if e.code == 404:
            return None
        raise


# ---------------------------------------------------------------- 이름 맞추기
def norm(s) -> str:
    return re.sub(r'아파트|\s|[()\[\]·.,\-#]', '', str(s or '')).lower()


def dong_root(umd) -> str:
    """법정동 이름을 직방 설명문에 쓰는 읍·면·동 단위로 줄인다: '소흘읍 송우리' → '소흘읍'."""
    s = str(umd or '').strip()
    parts = s.split()
    if len(parts) > 1 and parts[0].endswith(('읍', '면')):
        return parts[0]
    return s


def soft_name(s) -> str:
    """norm 에서 단지 번호 표기만 맞춘 이름: …부영1차아파트 ↔ …부영1단지 → …부영1."""
    return re.sub(r'(단지|차)$', '', norm(s))


def name_score(a, b) -> int:
    """단지 이름이 닮은 정도. 4 이름 같음 · 3 1차↔1단지만 다름 · 2 한쪽이 다른 쪽을 품음 · 1 어순만 다름 · 0 남."""
    na, nb = norm(a), norm(b)
    if not na or not nb:
        return 0
    if na == nb:
        return 4
    sa, sb = soft_name(a), soft_name(b)
    if sa and sa == sb:
        return 3
    if na in nb or nb in na:
        return 2
    if len(sa) >= 4 and len(sb) >= 4 and sorted(re.findall(r'\d+', sa)) == sorted(re.findall(r'\d+', sb)):
        ga = {sa[i:i + 2] for i in range(len(sa) - 1)}
        gb = {sb[i:i + 2] for i in range(len(sb) - 1)}
        if len(ga & gb) / len(ga | gb) >= 0.6:      # 주공1(은동마을) ↔ 은동마을주공1단지 (숫자가 다르면 다른 단지)
            return 1
    return 0


def km(a, b, c, d) -> float:
    p = math.pi / 180
    x = math.sin((c - a) * p / 2) ** 2 + math.cos(a * p) * math.cos(c * p) * math.sin((d - b) * p / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))


def read_json(path, default):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return default


def write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    os.replace(tmp, path)


def load_index():
    return read_json(os.path.join(LS, 'index.json'), {'updated': None, 'source': '직방', 'regions': {}, 'items': {}})


def load_danjis():
    return read_json(os.path.join(LS, 'danjis.json'), {})


def load_molit():
    """국토부 실거래 단지 목록 — (구코드, 단지명, 법정동) → 동·좌표·최근거래."""
    out = {}
    for row in read_json(os.path.join(RE, 'apt_index.json'), []):
        code, apt, umd = str(row[0]), row[1], row[2]
        out[(code, apt, umd)] = {'n': row[3], 'last': row[4]}
    return out


def load_apt_info():
    d = read_json(os.path.join(RE, 'apt_info.json'), {})
    return d.get('items', {})


# ---------------------------------------------------------------- 직방
def search_dong(umd: str, gu: str = '', code: str = ''):
    """동 이름으로 직방 아파트 목록. 같은 이름의 다른 시·도 동은 주소로 걸러 낸다.

    umd 가 비면 호출하지 않는다(직방이 q 빈 값에 400을 준다). '소흘읍 송우리' 처럼 리까지 붙은 이름은
    직방 설명문('경기도 포천시 소흘읍')에 맞게 부모 읍·면으로 거른다. code(시군구 5자리)를 주면 법정동코드
    앞자리로 거른다 — 동 표기가 어긋나도 같은 시군구의 단지를 찾는다.
    """
    umd = str(umd or '').strip()
    if not umd:
        return []
    root = dong_root(umd)
    q = f'{gu} {umd}'.strip()
    j = get(f'{API}/v2/search?q={urllib.parse.quote(q)}&serviceType={urllib.parse.quote("아파트")}')
    items = (j or {}).get('items') or []
    out = []
    for x in items:
        if x.get('type') != 'apartment' or not x.get('id'):
            continue
        src = x.get('_source') or {}
        desc = str(x.get('description') or '')
        bjd = str(src.get('법정동코드') or '')
        local3 = str(src.get('local3') or '')
        if code and bjd:
            if not bjd.startswith(str(code)):
                continue
        else:
            if not (umd in desc or root in desc or root == local3):
                continue
            if gu and gu not in desc:
                continue
        out.append({'z': x['id'], 'name': x['name'], 'umd': umd, 'lat': x.get('lat'), 'lon': x.get('lng')})
    return out


def search_name(name: str, code: str = '', umd: str = ''):
    """단지 이름으로 직방 검색. code 가 있으면 같은 시군구만, 없으면 읍·면·동 이름으로 거른다."""
    name = str(name or '').strip()
    if not name:
        return []
    root = dong_root(umd)
    j = get(f'{API}/v2/search?q={urllib.parse.quote(name)}&serviceType={urllib.parse.quote("아파트")}')
    items = (j or {}).get('items') or []
    out = []
    for x in items:
        if x.get('type') != 'apartment' or not x.get('id'):
            continue
        src = x.get('_source') or {}
        desc = str(x.get('description') or '')
        bjd = str(src.get('법정동코드') or '')
        local3 = str(src.get('local3') or '')
        if code and bjd:
            if not bjd.startswith(str(code)):
                continue
        elif root:
            if not (root in desc or root == local3):
                continue
        out.append({'z': x['id'], 'name': x['name'], 'umd': root or local3, 'lat': x.get('lat'), 'lon': x.get('lng')})
    return out


def name_queries(label: str):
    """♥ 라벨처럼 직방 이름과 다를 수 있는 이름 → 차례대로 검색해 볼 문구."""
    s = str(label or '').strip()
    out = []

    def add(q):
        q = re.sub(r'\s+', ' ', str(q or '')).strip()
        if q and q not in out:
            out.append(q)

    add(s)
    bare = re.sub(r'\s*아파트$', '', s)
    add(bare)
    add(re.sub(r'(\d+)차$', r'\1단지', bare))      # …부영1차아파트 → …부영1단지
    add(re.sub(r'(\d+)단지$', r'\1차', bare))
    m = re.match(r'^(.*?)\((.+)\)\s*$', s)          # 주공1(은동마을) → 은동마을주공1
    if m:
        outer, inner = m.group(1).strip(), m.group(2).strip()
        add(f'{inner}{outer}')
        add(f'{inner} {outer}')
    add(re.sub(r'[()]', ' ', s))
    return out


def danji_detail(danji: int):
    j = get(f'{API}/apt/danjis/{danji}/detail') or {}
    return {
        'hh': j.get('households'), 'bd': (j.get('buildDate') or '')[:7] or None, 'dn': j.get('units'),
        'fl': j.get('maxFloor'), 'pk': j.get('parkingNumberPerHouse'), 'heat': j.get('heatingType'),
        'fuel': j.get('heatingFuel'), 'far': j.get('floorAreaRatio'), 'bcr': j.get('buildingToLandRatio'),
        'bld': j.get('constructionFirm'), 'img': j.get('image') or None,
        'reg': ((j.get('규제지역') or {}).get('규제지역구분') or None),
        'addr': j.get('roadAddress') or j.get('address'), 'bjd': j.get('bjdCode'),
    }


def catalogs(danji: int, tran: str, limit: int = 50):
    """매물 목록. offset 을 넘겨 끝까지 읽는다(한 번에 50건)."""
    out = []
    for off in range(0, 600, limit):
        url = (f'{API}/apt/danjis/{danji}/item-catalogs?tranTypeIn%5B0%5D={tran}'
               f'&includeOfferItem=true&offset={off}&limit={limit}')
        j = get(url) or {}
        rows = j.get('list') or []
        out.extend(rows)
        if len(rows) < limit:
            break
        if off + limit >= int(j.get('totalCount') or 0):
            break
    return out


def num(v):
    try:
        n = float(v)
        return int(n) if n == int(n) else round(n, 2)
    except (TypeError, ValueError):
        return None


def floor_of(v):
    s = str(v or '').strip()
    m = re.match(r'^(\d+)', s)
    if m:
        return int(m.group(1))
    if s in ('중', 'mid', 'middle'):
        return '중'
    return None


def area_of(it):
    a = num(it.get('sizeM2'))
    s = num(it.get('sizeContractM2'))
    if a and s and s < a:      # 필드 이름이 뒤바뀐 응답이 있어 큰 쪽을 공급면적으로 본다
        a, s = s, a
    return a, s


def stats(prices):
    v = sorted(p for p in prices if p)
    if not v:
        return None
    mid = v[len(v) // 2] if len(v) % 2 else (v[len(v) // 2 - 1] + v[len(v) // 2]) / 2
    return {'n': len(v), 'min': v[0], 'med': int(round(mid)), 'max': v[-1]}


# 면적대 — 실거래(국토부)의 전용면적과 같은 칸으로 나눠야 호가와 나란히 놓을 수 있다.
BANDS = (('59', 55, 65), ('74', 65, 80), ('84', 80, 95), ('100', 95, 115), ('big', 115, 400))


def band_of(area):
    if not area:
        return None
    for k, lo, hi in BANDS:
        if lo < area <= hi:
            return k
    return None


def stats_bands(rows):
    """rows: [(area, price)] → {'all':…, '59':…, '84':…}. 빈 칸은 넣지 않는다."""
    out = {}
    allst = stats([p for _, p in rows])
    if allst:
        out['all'] = allst
    for k, _, _ in BANDS:
        st = stats([p for a, p in rows if band_of(a) == k])
        if st and st['n'] >= 2:
            out[k] = st
    return out


# ---------------------------------------------------------------- ① 동 훑기
def priority_rank():
    """시군구 코드 → 우선순위(0 = 서울·인천·경기). config/realestate_regions.json 의 priority_groups 기준."""
    cfg = read_json(os.path.join(ROOT, 'config', 'realestate_regions.json'), {})
    prio = {g: i for i, g in enumerate(cfg.get('priority_groups', ['seoul', 'incheon', 'gyeonggi']))}
    return {str(c): prio.get(g.get('id'), len(prio))
            for g in cfg.get('groups', []) for c, _n in g.get('regions', [])}


def load_regions():
    """구 코드 → 구 이름(국토부 요약)."""
    s = read_json(os.path.join(RE, 'summary.json'), {'regions': []})
    return {str(r['code']): r.get('name') or '' for r in s.get('regions', [])}


def cmd_discover(args):
    dmap = load_danjis()
    idx = load_index()
    regions = load_regions()
    info = load_apt_info()
    for code in args.region:
        gu = regions.get(code, '')
        umds = sorted({k.split('|')[2] for k in info if k.startswith(code + '|')})
        got = 0
        for umd in umds:
            try:
                rows = search_dong(umd, gu)
            except Stop as e:
                log(str(e))
                break
            for r in rows:
                r['code'] = code
                key = str(r['z'])
                if key not in dmap:
                    got += 1
                dmap[key] = {**dmap.get(key, {}), **r}
            idx.setdefault('regions', {})[code] = {'name': gu, 'dongs': umds, 'updated': today()}
            log(f'{gu} {umd}: 직방 단지 {len(rows)}곳')
        log(f'{code} {gu} — 새 단지 {got}곳 · 누적 {len(dmap)}곳')
    idx['updated'] = today()
    write_json(os.path.join(LS, 'danjis.json'), dmap)
    write_json(os.path.join(LS, 'index.json'), idx)


# ---------------------------------------------------------------- ② 지역 호가
def join_key(code, name, umd, molit):
    """직방 단지 → 국토부 단지명. 이름이 같으면 그 이름을, 다르면 직방 이름을 쓴다."""
    if (code, name, umd) in molit:
        return f'{code}|{name}|{umd}'
    n = norm(name)
    cands = [(k[1], v) for k, v in molit.items() if k[0] == code and k[2] == umd and norm(k[1]) == n]
    if len(cands) == 1:
        return f'{code}|{cands[0][0]}|{umd}'
    return f'{code}|{name}|{umd}'


def cmd_scan(args):
    idx = load_index()
    dmap = load_danjis()
    molit = load_molit()
    pool = [d for d in dmap.values() if not args.region or str(d.get('code')) in args.region]
    # 수도권 우선 + 거래 많은 순 — --max 한도에 걸려도 서울·인천·경기 단지의 호가부터 갱신한다
    _rank = priority_rank()
    pool.sort(key=lambda d: (_rank.get(str(d.get('code')), len(_rank)),
                             -(molit.get((str(d['code']), d['name'], d['umd']), {}).get('n') or 0)))
    done = 0
    for d in pool:
        if args.max and done >= args.max:
            break
        key = join_key(str(d['code']), d['name'], d['umd'], molit)
        prev = idx['items'].get(key) or {}
        if prev.get('u') == today() and not args.force:
            continue
        try:
            rows_t = catalogs(int(d['z']), 'trade')
            tr = [(area_of(r)[0], num(r.get('depositMin'))) for r in rows_t if num(r.get('depositMin'))]
            jrows = catalogs(int(d['z']), 'charter')
            jr = [(area_of(r)[0], num(r.get('depositMin'))) for r in jrows if num(r.get('depositMin'))]
        except Stop as e:
            log(str(e))
            break
        if not tr and not jr and not prev:
            continue          # 매물이 없는 단지는 목록에 넣지 않는다
        item = {
            'z': int(d['z']), 'n': d['name'], 'umd': d['umd'], 'lat': d.get('lat'), 'lon': d.get('lon'),
            't': stats_bands(tr), 'j': stats_bands(jr), 'u': today(),
            'hh': prev.get('hh'), 'bd': prev.get('bd'), 'dn': prev.get('dn'), 'img': prev.get('img'),
        }
        idx['items'][key] = {k: v for k, v in item.items() if v}
        done += 1
        if done % 10 == 0:
            idx['updated'] = today()
            write_json(os.path.join(LS, 'index.json'), idx)
            log(f'{done}곳 · 마지막 {d["name"]} 매매 {len(tr)}건')
    idx['updated'] = today()
    write_json(os.path.join(LS, 'index.json'), idx)
    log(f'지역 호가 {done}곳 갱신 · 전체 {len(idx["items"])}곳')


# ---------------------------------------------------------------- ③ 추적 단지
def cmd_enrich(args):
    """단지 기본정보(세대수·준공·동수·사진)만 채운다 — 카드·머리말에 쓴다. 매물은 건드리지 않는다."""
    idx = load_index()
    done = 0
    for key, item in idx['items'].items():
        if item.get('hh') and item.get('bd') and item.get('img'):
            continue
        if args.max and done >= args.max:
            break
        try:
            d = danji_detail(int(item['z']))
        except Stop as e:
            log(str(e))
            break
        for k in ('hh', 'bd', 'dn', 'img'):
            if d.get(k):
                item[k] = d[k]
        done += 1
        if done % 20 == 0:
            write_json(os.path.join(LS, 'index.json'), idx)
            log(f'{done}곳 기본정보 채움')
    write_json(os.path.join(LS, 'index.json'), idx)
    log(f'기본정보 {done}곳 · 전체 {len(idx["items"])}곳')


def tracked_file(danji):
    return os.path.join(LS, f'{danji}.json')


def cmd_track(args):
    molit = load_molit()
    targets = []
    for t in args.targets or []:
        parts = t.split('|')
        if len(parts) >= 2:
            targets.append({'code': parts[0], 'apt': parts[1], 'umd': parts[2] if len(parts) > 2 else ''})
    if args.from_likes:
        targets += likes_targets(molit, args.cf_token, args.user_id or None)
    dmap = load_danjis()
    by_name = {}
    for d in dmap.values():
        by_name.setdefault((str(d.get('code')), d['umd']), []).append(d)

    seen = set()
    for t in targets:
        key = f"{t['code']}|{t['apt']}|{t['umd']}"
        if key in seen:      # 우리집과 ♥가 같은 단지일 수 있다
            continue
        seen.add(key)
        try:
            d = resolve_danji(t, by_name, molit)
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
            log(f'건너뜀(검색 실패) — {key} ({e})')     # 한 건 실패로 전체 track 을 죽이지 않는다
            continue
        if not d:
            log(f'단지 못 찾음 — {key}')
            continue
        try:
            collect_one(d, t['code'], t['apt'], t['umd'])
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
            log(f'건너뜀(수집 실패) — {key} ({e})')
            continue


def pick_danji(t, cands):
    """후보 중 이름이 가장 닮은 직방 단지. 같으면 좌표가 가까운 쪽(좌표가 있으면)."""
    best = None
    for c in cands:
        s = name_score(t['apt'], c.get('name'))
        if not s:
            continue
        dist = km(t['lat'], t['lon'], c.get('lat'), c.get('lon')) if (t.get('lat') and c.get('lat') and c.get('lon')) else 9
        key = (s, -dist)
        if best is None or key > best[0]:
            best = (key, c)
    return best[1] if best else None


def resolve_danji(t, by_name, molit):
    """(구코드, 단지명, 법정동) → 직방 단지. 이름이 정확히 같고 동이 같은 것을 먼저 본다.

    ① 이미 찾아 둔 단지(danjis.json) ② 동 이름 검색 — '소흘읍 송우리' 는 부모 읍·면과 시군구 코드로 거른다
    ③ 이름 직접 검색 — 법정동이 비었거나 ♥ 라벨이 직방 이름과 다를 때(1차↔1단지, 어순 차이).
    검색 실패(HTTP 4xx 등)는 이 항목만 건너뛴다. 403/429 는 Stop 으로 올려보내 그날을 멈춘다.
    """
    code = str(t.get('code') or '')
    umd = str(t.get('umd') or '').strip()
    root = dong_root(umd)
    cands = []
    for u in dict.fromkeys(x for x in (umd, root) if x):
        for c in by_name.get((code, u), []):
            if c not in cands:
                cands.append(c)
    d = pick_danji(t, cands)
    if d:
        return d
    if umd:      # 동 이름으로 새로 찾는다
        try:
            found = [dict(x, code=code) for x in search_dong(umd, '', code)]
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
            log(f'동 검색 실패 — {code}|{t.get("apt")}|{umd}: {e}')
            found = []
        d = pick_danji(t, found)
        if d:
            return d
    for q in name_queries(t.get('apt')):      # 이름 직접 검색(법정동 빈 값·이름 차이)
        try:
            found = [dict(x, code=code) for x in search_name(q, code, root)]
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
            log(f'이름 검색 실패 — {code}|{t.get("apt")}: {e}')
            break
        d = pick_danji(t, found)
        if d:
            return d
    return None


def collect_one(d, code, apt, umd):
    danji = int(d['z'])
    path = tracked_file(danji)
    old = read_json(path, None)
    info = danji_detail(danji)
    day = today()
    hist = {x['d']: x for x in (old or {}).get('days', [])}
    listings = {str(x['i']): x for x in (old or {}).get('ls', [])}
    seen = set()
    today_partial = False
    for tran, kind in TRADE.items():
        try:
            rows = catalogs(danji, tran)
        except Stop:
            if kind == 'trade':
                raise          # 매매는 핵심 — 실패하면 오늘 기록을 남기지 않는다
            today_partial = True
            continue
        for r in rows:
            iid = str(r.get('areaHoId') or (r.get('itemIdList') or [{}])[0].get('itemId') or '')
            if not iid:
                continue
            seen.add((kind, iid))
            price = num(r.get('depositMin'))
            if not price:
                continue
            a, s = area_of(r)
            cur = listings.get(iid) or {'i': iid, 't': kind, 'fd': day, 'ob': []}
            cur.update({'t': kind, 'a': a, 's': s, 'rt': (r.get('roomTypeTitle') or {}).get('m2'),
                        'dg': r.get('dong'), 'fl': floor_of(r.get('floor')),
                        'dir': r.get('itemDirection') or r.get('direction'),
                        'ds': (r.get('itemTitle') or '')[:80] or None,
                        'ag': ((r.get('agentName') or '').strip() or None),
                        'p': price, 'ld': day, 'st': 'active'})
            cur.pop('gd', None)
            ob = cur.get('ob') or []
            if ob and ob[-1][0] == day:
                ob[-1][1] = price      # 같은 날 다시 읽으면 그날 한 줄만 갱신한다(재실행해도 관측 줄이 늘지 않는다)
            elif not ob or ob[-1][1] != price:
                ob.append([day, price])
                cur['ob'] = ob[-KEEP_OBS:]
            listings[iid] = cur
    # 오늘 목록에 없던 매물은 사라진 것으로 표시(같은 종류를 제대로 읽은 날만)
    if not today_partial:
        for lid, ls in listings.items():
            if ls.get('st') == 'active' and (ls.get('t'), lid) not in seen:
                ls['st'] = 'gone'
                ls['gd'] = day
    # 오래된 사라진 매물 정리
    cut = (datetime.now(KST) - timedelta(days=GONE_KEEP_DAYS)).strftime('%Y-%m-%d')
    listings = {k: v for k, v in listings.items() if not (v.get('st') == 'gone' and (v.get('gd') or '') < cut)}
    dayrow = {'d': day}
    for kind in ('A1', 'B1', 'B2'):
        dayrow[kind] = stats_bands([(v.get('a'), v.get('p')) for v in listings.values()
                                    if v.get('t') == kind and v.get('st') == 'active'])
    hist[day] = dayrow
    days = [hist[k] for k in sorted(hist)][-730:]
    out = {
        'z': danji, 'n': apt or d['name'], 'zn': d['name'], 'code': str(code), 'umd': dong_root(umd) or dong_root(d.get('umd') or ''),
        'lat': d.get('lat'), 'lon': d.get('lon'), 'info': info, 'days': days,
        'ls': sorted(listings.values(), key=lambda x: (x['t'], -(x.get('p') or 0))),
        'updated': day,
    }
    write_json(path, out)
    act = [x for x in listings.values() if x.get('st') == 'active']
    t84 = (dayrow['A1'] or {}).get('84') or {}
    log(f'{out["n"]} — 매물 {len(act)}건 · 84㎡ 매매 {t84.get("n", 0)}건 · 파일 {os.path.getsize(path)//1024}KB')


def likes_targets(molit, token, user_id=None):
    """통합 로그인 좋아요(♥)에 담긴 단지 — 로그인한 본인의 기록만 읽는다.

    bookmarks 는 사용자 공용 표라 user_id 로 반드시 걸러야 다른 사람의 ♥ 가 섞이지 않는다.
    대상은 기본적으로 본인 계정(OWNER_USER_ID, pyw213@naver.com)이고 --user-id·LETS_USER_ID 로 바꿀 수 있다.
    """
    token = token or os.environ.get('CF_D1_TOKEN') or ''
    if not token:
        return []
    user_id = str(user_id or os.environ.get('LETS_USER_ID') or OWNER_USER_ID)
    acc = '219da05ef86405073e2fa53d350a7716'
    db = 'e173e760-1e0a-4b94-8e76-f267e164e94b'
    sql = ("select user_id,item_id,subtitle from bookmarks"
           " where app='asset' and item_id like 'a:%' and user_id = ?")
    req = urllib.request.Request(
        f'https://api.cloudflare.com/client/v4/accounts/{acc}/d1/database/{db}/query',
        data=json.dumps({'sql': sql, 'params': [user_id]}).encode(),
        headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=25) as r:
        rows = json.loads(r.read())['result'][0].get('results', [])
    out = []
    for r in rows:
        try:
            _, code, apt = (r['item_id'] or '').split(':', 2)
        except ValueError:
            continue
        apt, _, umd = apt.partition('|')      # 새 형식 a:<구코드>:<단지>|<법정동>. 옛 기록에는 법정동이 없다
        for (c, a, u) in molit:
            if not umd and c == code and a == apt:
                umd = u
                break
        if not umd:      # ♥ 라벨이 국토부 이름과 조금 달라도(…1차아파트 ↔ …1단지) 같은 시군구에서 찾는다
            best = None
            for (c, a, u) in molit:
                if c != code:
                    continue
                s = name_score(apt, a)
                if s >= 3 and (best is None or s > best[0]):
                    best = (s, u)
            if best:
                umd = best[1]
        if not umd:
            sub = str(r.get('subtitle') or '')
            m = re.search(r'([가-힣]+(?:동|읍|면))', sub)
            umd = m.group(1) if m else ''
        out.append({'code': code, 'apt': apt, 'umd': umd})
    log(f'♥ 관심 단지 {len(out)}곳')
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['discover', 'scan', 'enrich', 'track', 'prune'])
    ap.add_argument('--region', nargs='*', default=[])
    ap.add_argument('--max', type=int, default=0)
    ap.add_argument('--force', action='store_true')
    ap.add_argument('--targets', nargs='*', default=[])
    ap.add_argument('--from-likes', action='store_true')
    ap.add_argument('--user-id', default='', help='좋아요를 읽을 lets-account user_id (기본: 본인 계정)')
    ap.add_argument('--cf-token', default='')
    args = ap.parse_args()
    os.makedirs(LS, exist_ok=True)
    try:
        if args.cmd == 'discover':
            cmd_discover(args)
        elif args.cmd == 'scan':
            cmd_scan(args)
        elif args.cmd == 'enrich':
            cmd_enrich(args)
        elif args.cmd == 'track':
            cmd_track(args)
        elif args.cmd == 'prune':
            log('정리할 것이 없습니다')
    except Stop as e:
        log(f'멈춤 — {e}')
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
