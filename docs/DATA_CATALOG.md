# 렛츠에셋 데이터 카탈로그 (2026-12-02 점검)

화면(디자인 리뉴얼)에서 쓸 수 있는 **실데이터**와, 쓰면 안 되는 **예전 고정값** 목록입니다.
모든 파일은 배포 주소 `https://pyw31337.github.io/asset/<경로>` 로 그대로 읽을 수 있습니다.
수집 주기 (한 번에 다 못 받는 자료는 하루 한도 안에서 이어 받기 — 진행률은 `data/observability/backfill.json`):
- `collect_market.yml`: 시장 일봉과 종목 목록을 평일 07:30·16:40 KST, 주말 12:10 KST에 수집
- `collect.yml`: 4시간마다 매매 실거래·DART·가공을 이어서 처리
- `pages.yml`: 변경과 수집 완료에 맞춰 캐시와 공개 자료를 검증하고 배포
- `collect_rent.yml`: 4시간마다 — 전월세(한 번 1,500회)·전세가율
- `collect_lawyers.yml`: 매주 월요일 — 전관 원장 / `collect_ethics.yml`: 매주 수요일 — 취업심사 결과(인사혁신처 누리집이 해외 IP 를 막아 GitHub 에서는 멈춤 → 한국 IP 실행 필요)

## 1. 실데이터 (수집기 · 출처 · 갱신)

| 경로 | 내용 | 수집기 | 출처 | 커밋 |
|---|---|---|---|---|
| `data/market/snapshot.json` | 수집된 자산의 기준일·마감 상태·수집 시각과 지표: 1일~10년 수익률, 52주 고저, 이동평균 대비, RSI, 변동성, 최대낙폭, 스파크라인 | `scripts/market/collect_market.py` | Yahoo Finance 일봉, 네이버 증권(국내 시총 상위) | X (Actions 캐시) |
| `data/market/hist/<심볼>.json` | 위 종목 10년 일봉 `{d:[[날짜,가격,거래량,조정종가,마감상태]…]}`. 이전 3열 배열도 지원 | 〃 | 〃 | X |
| `data/market/corr.json` | 주요 자산 90일 상관계수 | 〃 | 〃 | X |
| `data/market/universe.json` | **수집된 국내·미국 종목 목록과 하루치 시세**: `items[[키, 이름, 시장, 종류, 현재가, 등락률, 시총, 거래대금, 영문명/업종, NAV, 3개월]]` — 국내 코스피·코스닥(ETF·ETN 포함), 미국 나스닥·뉴욕·아멕스, 미국 주요 ETF 148 | `scripts/market/collect_universe.py` | 네이버 증권 | X |
| `data/geo/bounds.json` · `data/geo/dong/<코드>.json` | 전국 256개 시군구 경계 · 행정동 3,559곳 경계(법정동 이름 후보 포함) | 통계청 SGIS · vuski/admdongkor(CC BY 4.0) |
| `data/realestate/summary.json` | 전국 255개 시군구 × 월: 거래 수·평당 중위가·59/84㎡ 중위가, 지역 요약(최근 3개월·1년 전 대비) | `scripts/realestate/collect_apt_trades.py` | 국토교통부 아파트 매매 실거래가 | X |
| `data/realestate/recent/<시군구>.json` | 최근 6개월 거래 `[일, 단지, 법정동, 전용, 층, 거래가(만원), 건축, 해제, 동, 직거래]` | 〃 | 〃 | X |
| `data/realestate/apt/<시군구>.json` | 단지별 전체 기간 거래 `{단지:[[일, 전용, 층, 거래가, 해제, 동, 법정동]…]}` | 〃 | 〃 | X |
| `data/realestate/apt_index.json` | 단지 찾기 색인 `[[시군구, 단지, 법정동, 거래 수, 마지막 거래일]]` | 〃 | 〃 | X |
| `data/realestate/ls/index.json` | **매물 호가 색인**: 직방 단지별 매매·전세 호가 요약 `items{"시군구\|단지\|법정동": {z(직방 단지), n, umd, lat, lon, hh(세대수), bd(준공), dn(동수), img, t{면적대: {n,min,med,max}}, j{…}}}` — 부동산 탐색 카드·지도 배지의 호가 | `scripts/realestate/collect_apt_listings.py discover/scan/enrich` | 직방 공개 매물(apis.zigbang.com) | O |
| `data/realestate/ls/<단지>.json` | **매물별 호가 원장**(관심 단지·우리집): `info`(세대수·준공·난방·용적률·규제지역), `days[{d, A1/B1/B2{면적대: {n,min,med,max}}}]`, `ls[{i(매물번호), t, a(전용), s(공급), dg(동), fl, p(호가), fd(첫 기록), ld(마지막), st(active/gone), ob[[날짜,값]…]}]` | `collect_apt_listings.py track` (매일 05:20 · `🏠-렛츠에셋-관심단지-호가-수집`) | 〃 | O |
| `data/realestate/ls/danjis.json` | 직방 단지 찾기 결과(구·동 → 단지 번호·좌표) — 수집 대상 목록 | `collect_apt_listings.py discover` | 〃 | O |
| `data/dart/holders/<종목코드>.json` | 회사별 최대주주·특수관계인 보유 주식 `rows[[이름, 관계, 주식 종류, 주식 수, 지분율]]` | `scripts/intel/collect_dart.py` | 금융감독원 OpenDART | X (캐시) |
| `data/dart/disclosures/<YYYYMMDD>.json` | 그날 전체 공시 목록 | 〃 | 〃 | X |
| `data/intel/rich_list.json` | **상장주식 부자 순위 300명**: 평가액 = DART 보유 주식 × 전일 종가, 하루 변동, 연간 배당 추정, 보유 회사별 내역(최근 임원 소유 보고와 교차 확인 `check_insider`), 사진·위키데이터·렛츠피플 링크, `verified` | `scripts/intel/build_intel.py` | DART + 네이버 증권 + 위키데이터 | O |
| `data/intel/people_photos.json` | 인물 사진 캐시(위키미디어 공용 · 회사명/기업인 설명이 맞을 때만, 아니면 null) | 〃 | 위키데이터 P18 | O |
| `data/intel/prime_land.json` | 전국 최근 3개월 최고가 거래 100, 최근 30일 신고가 200, 시도별 평당가 상위 단지 10 (네이버 부동산 링크 포함) | 〃 | 국토교통부 실거래가 | O |
| `data/intel/disclosures.json` | 최근 7일 주요 공시(최대주주 변경·5% 대량보유·임원 소유·공개매수·합병·자사주·유상증자·횡령배임…) + DART 원문 링크 | 〃 | DART | O |
| `data/intel/stories/<날짜>.json` | **그날의 이야기** (매 실행 최소 1편, 보통 5~9편): `{id, date, kind(market·macro·wealth·land·disclosure), title, lede, facts[], entities[], sources[], score}` | 〃 | 위 실데이터만 (모든 수치에 출처) | O (날마다 쌓임) |
| `data/intel/stories/index.json` | 전체 이야기 목록(최신순) | 〃 | | O |
| `data/intel/insider_trades.json` | 최근 45일 임원·주요주주 지분 매매(증감 × 전일 종가) · 5% 대량보유 변동 + DART 원문 링크 | `build_intel.py` (`collect_dart.py` 의 elestock·majorstock, 시총 상위 400곳 7일마다) | DART | O |
| `data/intel/lawyers.json` | **전관 변호사 원장**: 판검사 경력(최고 직위·직위 목록) + 공개 자료에 적힌 법무법인 + 근거 문장 + 위키백과·위키데이터 링크, 로펌별 집계 | `scripts/intel/collect_lawyers.py` (주 1회 `collect_lawyers.yml`) | 한국어 위키백과(CC BY-SA)·위키데이터 | O |
| `data/intel/validation.json` | **교차검증 보고서**: Yahoo↔네이버 종가 비교, 정기보고서 보유 주식↔최근 임원 소유 보고, 부동산 중복·이상치(지역 평당가 5배 초과), 사진 매칭 근거, 전관 원장 위키백과↔위키데이터 | `build_intel.py` | 서로 다른 출처 | O |
| `data/dart/dividends/<종목코드>.json` | 사업보고서 배당(주당 현금배당금 등) → 부자 순위 `dividend_krw`(연간 배당 추정) | `collect_dart.py` | DART | X |
| `data/intel/rent_summary.json` | **전월세·전세가율**: 시군구별 최근 6개월 전세 중위가(59/84㎡)·월세 비중·갱신 비중, 같은 면적대 매매 중위가와 맞춘 전세가율, 전세가율 높은 단지·100% 초과 단지 | `scripts/realestate/collect_apt_rent.py` (매일 `collect_rent.yml`) | 국토교통부 전월세·매매 실거래가 | O |
| `data/intel/sec_profiles.json` | **미국 상장사 개요 ~2,000곳(점차 ~1만 곳)**: 업종(SEC SIC)·거래소·결산 월일·본사 소재지·홈페이지. 해외 종목 상세의 '회사 개요' | `scripts/intel/collect_sec_profiles.py` (`collect_sec.yml`, 하루 150곳) | SEC EDGAR submissions | O |
| `data/intel/fundamentals.json` | **상장사 재무 지표 ~2,700곳**: 매출·영업이익·순이익·자본·부채(직전 사업연도, 연결 우선) + PER·PBR·ROE·영업이익률·부채비율, 최신 분기 누적 매출·영업이익 전년 대비 증가율 | `collect_dart.py` 다중회사 주요계정(100곳씩) → `build_intel.py` | DART + 네이버 시가총액 | O |
| `data/realestate/apt_info.json` | **단지 기본정보·스펙·좌표**: `items{시군구\|단지\|법정동: {name, umd, trades, build, kapt, code, units(세대수), use_date(사용승인일), dongs, addr(지번), road(도로명), lat, lon, geo}}` + `spec{같은 키: {kapt, code, apt_type, sale_type(분양형태), heat_type(난방), hall_type(복도), mgr_type(관리방식), builder(시공사), developer(시행사), size_le60·size_60_85·size_85_135·size_gt135(전용면적 구간별 세대수), park_ground·park_under·park_total·park_per_unit(주차), elev_cnt, structure, mgr_company, cctv_cnt, subway_line·subway_station·subway_time, education, welfare, convenience, ev_charger}}` (578곳) | `scripts/realestate/collect_apt_info.py` (K-apt 기본·상세 V5) · `collect_apt_coords.py` (OSM) | 국토교통부 K-apt · © OpenStreetMap contributors | O (K-apt 호출 한도 보호용 `data/raw/apt_basis.json` 캐시 포함) |
| `data/realestate/apt_bldg.json` | **단지 건축물대장 표제부**: `items{"시군구\|단지\|법정동": {dong_n(동수), bcr(건폐율), far(용적률), floor_up·floor_down(지상·지하 층), households(세대수), parking, elevators, tot_area, use_date}}` + `stats`(대상·새로 받음·보유·호출). 단지 상세 '노후도·재건축 참고'의 용적률·건폐율·층수 | `scripts/realestate/collect_apt_bldg.py` (★ 단지 우선 → `apt_info` 거래 상위 `--limit`곳까지 매 실행 조금씩·멱등) | 국토교통부 건축HUB 건축물대장 표제부 (공공데이터포털) | O |
| `data/dev/projects.json` | **정비사업·철도**: 서울시 정비사업 추진현황 496곳(`projects`: 구역명·동·유형·단계·단계 indexes·기존/계획 세대수·지정일 등, 동 중심 근사 좌표) + 전국 재개발·재건축 표준데이터(활용신청 후, 시도·시군구명으로 지역코드 연결) + 철도 링크 생존 확인. 단지 상세 '노후도·재건축 참고'의 같은 동 정비구역·최근접 거리 | `scripts/realestate/collect_dev_news.py` | 서울 열린데이터광장 OA-22856 · 공공데이터포털 15155703(전국 표준데이터) | O |
| `data/img/logo/*.webp` | 종목·ETF 로고 162종(64px WebP, 각 사 공식 아이콘) | `scripts/media/collect_logos.py` | 각 사 공식 사이트 파비콘·터치 아이콘 | O |
| `data/img/people/*.webp` | 인물 썸네일 16명(128px 원형 WebP) | `scripts/media/collect_people_thumbs.py` | 위키미디어 공용 (위키데이터 P18) | O |
| `data/img/aptmap/*.webp` | 단지 위치 미니 지도 32장(420×280, 좌표 주변 OSM 타일) | `scripts/media/collect_apt_mapthumbs.py` | © OpenStreetMap contributors (ODbL) | O |
| `data/observability/*.json` | 수집기별 실제 호출·성공·실패·건수 (RULE #75 실측) | 각 수집기 | | 일부 |

참고:
- 단지 세대수·사용승인일은 K-apt 가입 단지만 있다. 단지명이 실거래 이름과 달라(예: '개봉한마을' ↔ '한마을') 자동 매칭이 안 되면 값을 비우며, 추정으로 채우지 않는다.
- 매물 호가는 **값만** 남긴다(사진·매물 설명문은 복제하지 않고, 화면에서는 직방 주소로 그대로 불러온다). 요청 간격 1.8초·하루 1회·403/429면 그날 중단.
- 단지 사진은 위키미디어 공용(자유 라이선스)과 OSM 위치 미니 지도만 저장한다. 네이버 부동산·호갱노노 등의 사진·평면도·실거주 후기는 저작권이 있어 복제·재호스팅하지 않고, 화면의 **네이버 연계 버튼**(지도·거리뷰·부동산)으로 원문을 연다.
- 부동산 단지 상세(`#/hood/a/<시군구>/<단지>`)와 단지 비교(`#/hood/cmp?a=<시군구>|<단지>|<법정동>&b=…`)는 위 자료를 그대로 견준다. 노후도·정비 참고는 **근거 항목만 세고 점수·확률을 만들지 않는다**(안전진단·정비구역 지정 여부는 공개 자료로 확정 불가). 실거래 지표는 84㎡ 기준, 84㎡ 거래가 없는 단지는 그 단지에서 가장 많이 거래된 평형으로 내려간다.
- 외부 딥링크(2026-12-16 실측): 직방 `https://www.zigbang.com/home/apt/danjis/<단지번호>` (이름 검색 주소는 없다 → 단지 번호가 있을 때만), 호갱노노 `https://hogangnono.com/search?q=<단지명>`, S-MAP `https://smap.seoul.go.kr/#<x>,<y+100000>,<회전>,<기울임>,<거리>&encode=no&3D` (x·y = EPSG:5186 중부원점, 서울 단지만).
- 바로가기 주소 규칙: 국내 종목 `https://m.stock.naver.com/domestic/stock/<6자리>`, 미국 `…/worldstock/stock/<reutersCode>`, 아파트 검색 `https://map.naver.com/p/search/<구 동 단지명>` · 위치 `https://map.naver.com/p?lat=&lng=&zoom=18` · 매물 `https://fin.land.naver.com/map?center=<경도62진수>-<위도62진수>&zoom=16&q=<단지명>`, 공시 `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=<접수번호>`.
- 부자 순위는 **상장주식 평가액만**(비상장·부동산·현금 제외)이며 같은 이름은 한 사람으로 합칩니다(`homonym_risk`).
- 전국 부동산·DART 최대주주는 하루 호출 한도 안에서 며칠에 걸쳐 채워집니다(최근 달·시총 큰 회사부터). 진행은 `data/observability/realestate.json`, `dart.json` 에서 확인.

## 2. 쓰면 안 되는 예전 고정값 (실데이터 아님)

아래 파일은 예전 스크립트에 손으로 적은 값입니다(외부 호출 0건 — 세계은행 GDP 제외). 2026-12-02 부터 갱신하지 않으며 파일 맨 앞에 `_notice`, `_genuine: false` 를 달았습니다.
현재 역사·사건 화면은 위의 `data/intel/` 공개 자료를 읽습니다.

| 파일 | 화면에서 쓰던 곳 | 바꿀 실데이터 |
|---|---|---|
| `data/asset_ontology.json` | 심층 서사 5편(고정), 블룸버그 리더(Unsplash 남의 사진·고정 숫자), 전관예우(가칭 인물), 프라임 부동산(빈 항목) | 이야기 → `intel/stories`, 부자 → `intel/rich_list`, 부동산 → `intel/prime_land`, 공시 → `intel/disclosures`. 전관예우는 공개 실데이터가 없어 내리는 것을 권함 |
| `data/global_billionaires_intelligence_db.json`, `collection_health_pulse.json`, `century_macro_and_wealth_db.json`, `sec_tickers_index.json` | (매일 커밋되던 가짜 '실데이터' 표시 — 코스피 2,520 등) | `market/snapshot.json`, `market/universe.json`, `intel/rich_list.json` |
| `data/krx_top_universe.json`, `krx_universe_summary.json`, `krx_universe.db`, `macro_assets.json`, `global_*.json`, `all_dimensions_dossier.json` | — | `market/universe.json`, `market/snapshot.json` |

`.github/workflows/daily_ingest.yml`(위 고정값을 매일 커밋하던 작업)은 지웠습니다.
