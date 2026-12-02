# 코덱스 인계 — 렛츠에셋 리뉴얼 때 이어 갈 데이터 (2026-12-02, Claude)

아래를 그대로 코덱스에게 붙여 넣으면 됩니다.

---

렛츠에셋(pyw31337/asset) 메인 디자인을 리뉴얼하면서, Claude가 정비한 **실데이터 수집 파이프라인은 그대로 이어서 써 주세요.** 먼저 `docs/DATA_CATALOG.md`(전체 데이터 목록·형식·출처)와 `CLAUDE.md`(에코시스템 규칙, 특히 RULE #75 허수 금지)를 읽어 주세요.

## 1. 반드시 계속 돌릴 수집 (모두 `.github/workflows/pages.yml` 한 작업 · 평일 16:40·07:30, 주말 12:10 KST)

| 순서 | 수집기 | 만드는 자료 | 비고 |
|---|---|---|---|
| 1 | `scripts/market/collect_market.py` | `data/market/snapshot.json`, `hist/`, `corr.json` — 149종 10년 일봉·지표 | Yahoo + 네이버. 기록은 Actions 캐시(`market-hist-`)에 이어 붙임 |
| 2 | `scripts/market/collect_universe.py` | `data/market/universe.json` — 국내·미국 전 종목 11,500여 개 하루치 시세 | 미국 ETF는 `config/us_etfs.json` |
| 3 | `scripts/realestate/collect_apt_trades.py` | `data/realestate/` — 전국 255개 시군구 아파트 실거래(36개월) | 키 `DATA_GO_KR_SERVICE_KEY`. 한 번에 3,000회, 최근 달부터. 화성·부천 구 신설 전 코드는 `legacy` 로 합침 |
| 4 | `scripts/intel/collect_dart.py` | `data/dart/` — 최대주주·특수관계인 보유 주식, 매일 공시 | 키 `OPENDART_API_KEY`. 한 번에 2,500회, 시총 큰 회사부터, 30일마다 갱신 |
| 5 | `scripts/intel/build_intel.py` | `data/intel/` — 부자 순위·인물 사진·프라임 부동산·주요 공시·**그날의 이야기** | 봇이 매일 커밋(스케줄 실행만). 이야기는 날짜별로 쌓임 |

**캐시 주의**: `actions/cache` 는 경로 목록이 바뀌면 다른 캐시로 취급됩니다. `market-hist-` 캐시의 `path` 목록을 바꾸면 10년 일봉과 전국 실거래를 처음부터 다시 받습니다(수천 회 호출). 경로를 더하려면 별도 cache 단계를 추가하세요(DART 캐시처럼).

## 2. 화면에서 바로 쓸 자료 (리뉴얼 우선순위 제안)

1. **그날의 이야기** `data/intel/stories/index.json` → `<날짜>.json` — 홈 첫 화면. `title·lede·facts·entities·sources` 그대로 카드로. 모든 수치에 출처가 있으니 출처 줄(ⓘ 회색 한 줄, RULE #74-5)을 꼭 보여 주세요.
2. **상장주식 부자 순위** `data/intel/rich_list.json` — 예전 '블룸버그 리더'(남의 Unsplash 사진·고정 숫자)를 대체. `photo` 가 null 이면 이니셜. `homonym_risk` 가 true 면 '동명이인 가능' 표시. 평가액은 상장주식만이라는 설명 필수.
3. **프라임 부동산** `data/intel/prime_land.json` — 최고가·신고가·시도별 평당가 상위. 모든 단지에 `naver_land` 링크.
4. **주요 공시** `data/intel/disclosures.json` — 최대주주 변경·공개매수·5% 대량보유 등 + DART 원문 링크.
5. **시세·전 종목·부동산 탭** (`index.html`, `js/market.js`) — 이미 실데이터로 동작 중. 지역 필터는 시도 → 시군구 2단(`rpHTML`), 모든 종목·아파트에 네이버 바로가기(`naverUrl`, `landUrl`).

## 3. 쓰지 말 것

`data/asset_ontology.json` 과 `data/` 바로 아래 예전 JSON 16개는 손으로 적은 고정값입니다(`_genuine:false`). `history.html` 이 아직 읽고 있으니 리뉴얼 때 2번 자료로 바꾸고, 예전 파일은 지워도 됩니다. 고정값을 '실데이터'로 표시해 커밋하던 `daily_ingest.yml` 은 지웠습니다 — 되살리지 마세요.

## 4. 다음에 늘리면 좋은 수집 (제안)

- **전관 변호사 원장**(예전 '전관예우' 메뉴를 실데이터로): 아래 5번 참고.
- **DART 임원·주요주주 소유 보고**(`elestock.json`): 오너 일가 매수·매도를 매일 이야기로.
- **DART 5% 대량보유**(`majorstock.json`): 행동주의 펀드·연기금 지분 변동(예전 '행동주의 펀드 전쟁' 대체).
- **부자 순위 비상장·배당**: DART 배당(`alotMatter.json`)으로 오너 배당 수입 추정.
- **인천 2026.7 신설 구**(제물포·영종·검단) 법정동 코드 확인 후 `config/realestate_regions.json` 에 넣고 예전 코드는 `legacy` 로.

## 5. 전관 변호사 원장 설계 (공개 자료만)

'전관예우'라는 판단 대신 **사실만** 보여 줍니다: "전직 판사·검사 → 현재 소속 로펌", 그리고 그 사람이 대리한 사건이 전 근무 법원·검찰청 사건인지.

| 단계 | 출처 | 얻는 것 |
|---|---|---|
| 1 | 렛츠피플 `data/profiles/*.json` 법조·사법 2,697명(이 중 판사·검사 경력 1,322명), 위키데이터 P39(직위)·P108(소속) | 전직 판검사 명단과 경력 |
| 2 | 대형 로펌 구성원 소개 페이지(김앤장·광장·태평양·세종·율촌·화우·지평·바른·대륙아주·로고스 등) | 현 소속 + 경력 문구("서울중앙지방법원 부장판사" 등). robots.txt 지키고 하루 한도 안에서 천천히 |
| 3 | 공직윤리시스템(peti.go.kr)·인사혁신처 월별 '퇴직공직자 취업심사 결과' | 법무법인 취업 승인·제한 기록(공식) |
| 4 | 법제처 국가법령정보 판례 API(대리인·변호인 이름) | 전 근무지 사건을 맡았는지(회전문 신호) |

이름만으로 합치면 동명이인이 섞이니 **이름 + 경력 기관 + 연도**가 함께 맞을 때만 연결하고, 맞춘 근거(출처 URL)를 행마다 남기세요. 공개된 경력 사실만 적고 '예우'·'카르텔' 같은 평가는 화면 문구에서 빼야 명예훼손 위험이 없습니다.

## 6. 지킬 규칙

- RULE #75: 수치는 실제 호출 결과만. 하드코딩·가짜 증분·가짜 건강 점수 금지. 관측값은 `data/observability/*.json`.
- RULE #76: 하루 한도 안에서 이어 받기(체크포인트).
- 키는 GitHub Secrets 로만(`DATA_GO_KR_SERVICE_KEY`, `OPENDART_API_KEY`). 코드·로그에 키 값 출력 금지.
- 상승 빨강 `#f04452`, 하락 파랑 `#3182f6`. 좁은 화면에서는 줄바꿈 대신 세로로 쌓기.
