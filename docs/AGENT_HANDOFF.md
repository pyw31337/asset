# Let's Asset (렛츠에셋) 에이전트 공통 인수인계 계약

> 이 문서는 Codex, Claude, Gemini 및 로컬 에이전트가 렛츠에셋 기업·증권·자산 데이터베이스를 이어서 운영하기 위한 단일 계약서입니다.

## 1. 정본 및 저장소 원칙
- **정본 경로**: `/Users/pyw31337/Developer/asset`
- **단일 진실 공급원(SSOT)**: DART 15년 결산재무·등기임원·감사의견·제재공시 및 미국(SEC EDGAR 6,850사), 중국(CSI 300), 일본(Nikkei 225), 러시아(MOEX 50) 등 글로벌 상장사 데이터는 오직 이 레포지토리에서만 수정·확장한다.
- **연합 소비**: 뉴스보드 등 타 서비스는 이 레포지토리의 배포 원장을 온디맨드 fetch하여 표시한다.

## 2. 90% 임계치 자동 확장 프로토콜
1. **Tier 1 (미국, ACTIVE_PRIMARY)**: SEC EDGAR 6,850개사 전수 색인, DOW(100%), NDX(100%), S&P500(63.6%) ➔ 90% 달성 시 차순위 강대국 즉시 활성화.
2. **Tier 2 (중국, QUEUED_PREPARING)**: 상해/심천 CSI 300 및 대형 빅테크·전기차·배터리사.
3. **Tier 3 (일본, QUEUED_STANDBY)**: 도쿄증권거래소(TSE) Prime 니케이 225사.
4. **Tier 4 (러시아, QUEUED_STANDBY)**: 모스크바거래소(MOEX) 50대 에너지/금융사.

## 시장 대시보드 (2026-12-02 · Claude)
- 첫 화면(`index.html`)은 **시장 대시보드**: 국내·미국·해외 지수, 국내 시총 상위(KOSPI 50·KOSDAQ 20), 미국 대형주 30, 대표 ETF, 금·은 등 현물·원자재, 환율, 미국 금리, 가상자산, 비율·스프레드.
  - 탭: 시장(요약 카드·시세 표·상세 차트) · 내 화면(관심 목록·조건 검색 저장) · 비교·분석(수익률 비교·비율 차트·상관계수) · 역사·사건(`history.html` = 예전 첫 화면).
  - 내 설정(관심·열·저장 검색·비교 목록)은 브라우저 localStorage(`lets_asset_*`).
- 수집: `scripts/market/collect_market.py` (Yahoo Finance 일봉 + 네이버 시가총액 상위, 키 없음). 대상은 `config/market_universe.json` 에서 추가·삭제.
  - 결과: `data/market/snapshot.json`(현재가·기간 수익률·52주·이동평균 거리·RSI·변동성·낙폭·스파크라인) · `hist/<심볼>.json`(10년 일봉) · `corr.json` · `data/observability/market.json`(실제 성공/실패 건수).
  - **기록은 저장소에 커밋하지 않는다**(.gitignore). `.github/workflows/pages.yml` 이 Actions 캐시에 이어 붙여 수집 후 바로 Pages 배포(평일 16:40·07:30 KST, 주말 1회, main 푸시 때).
- 주의: `data/macro_assets.json` · `scripts/daily_market_collector.py` 의 시세는 코드에 적은 고정값이다(RULE #75 위반 소지). 새 화면은 쓰지 않는다 — 다른 서비스가 읽는지 확인 후 실데이터로 바꾸거나 정리할 것.

## 부동산 · 차트 지표 (2026-12-02 · Claude)
- 부동산 탭(`#land`): 국토교통부 아파트 매매 실거래가(공공데이터포털, GitHub Secrets `DATA_GO_KR_SERVICE_KEY`).
  - 수집기 `scripts/realestate/collect_apt_trades.py`, 대상 지역 `config/realestate_regions.json`(서울 25구 + 경기 10곳). 처음 36개월, 한 번에 1,200호출까지 → 다음 실행에서 이어서. 최근 3개월은 매번 다시 받음(신고 기한·해제 반영).
  - 결과(커밋 안 함, Actions 캐시): `data/realestate/trades/<코드>/<YYYYMM>.json` · `summary.json`(지역×월 평당·59/84㎡ 중위가·거래 수) · `recent/<코드>.json`(6개월) · `data/observability/realestate.json`(실제 호출·성공·실패).
  - 화면: 지역 시세 흐름(평당·84㎡·59㎡·거래 수) · 지역별 표 · 관심 단지(브라우저 저장) · 최근 거래(단지 검색·면적 필터).
- 차트 지표: 상세 차트 '지표 설정' 또는 머리말 '설정' — 이동평균선(기본 20·40·60·200, n일 추가·삭제), 지수이동평균, 볼린저 밴드, 아래 보조 차트(거래량·RSI·MACD). 설정은 localStorage `lets_asset_ind`.

## 2026-12-02 — 전 종목 · 전국 부동산 · 네이버 바로가기

- **전 종목 (하루치 시세)**: `scripts/market/collect_universe.py` → `data/market/universe.json` (커밋 안 함, Actions 캐시+Pages).
  - 국내 코스피·코스닥(ETF·ETN 포함, 네이버 marketValue) + 국내 ETF NAV·3개월 수익률(etfItemList) + 미국 나스닥·뉴욕·아멕스(api.stock.naver.com) + 미국 ETF(`config/us_etfs.json`, 심볼별 basic 조회).
  - 시세 표의 '전 종목' 칩·찾기 결과에 나온다. 일봉 기록(차트)은 `collect_market.py` 가 고른 종목만 — 나머지는 간단 시트 + 네이버 증권 버튼.
- **네이버 바로가기**: 종목 `m.stock.naver.com/domestic/stock/<코드>` · `worldstock/stock/<reutersCode>`, 지수·원자재·환율은 `js/market.js` `NV_MAP`. 아파트는 `m.land.naver.com/search/result/<단지명>`(단지 번호가 없어 이름 검색).
- **부동산 전국 확장**: `config/realestate_regions.json` 255개 시군구(17개 시도). 한 번에 3,000회까지 받고 최근 달부터 채운다 → 처음 며칠은 일부 지역 기간이 짧다.
  - `legacy`: 화성시 41590(2026.2 구 신설 전)·부천시 41190 거래를 법정동 이름으로 새 구(41591~41597 / 41192~41196)에 나눠 넣는다.
  - 인천 2026.7 개편(제물포·영종·검단구) 새 코드는 확인하지 못해 예전 코드로 받는다. 새 코드를 알게 되면 groups 에 넣고 예전 코드를 legacy 로 옮길 것.
- **지역 고르기**: 모든 지역 필터는 1단 시도(전국·서울·인천·경기…) → 2단 시군구(전체·강남구…) 두 칸 (`rpHTML`, 상태 `lets_asset_land_rp`).

## 2026-12-02 — 데이터 수집 재정비 (DART · 인텔리전스)

- 전체 목록과 가짜 자료 표시는 `docs/DATA_CATALOG.md`.
- `scripts/intel/collect_dart.py`(OPENDART_API_KEY) → `data/dart/`(캐시), `scripts/intel/build_intel.py` → `data/intel/`(봇이 커밋).
- `daily_ingest.yml`(고정값을 매일 커밋) 삭제. 옛 고정값 파일에는 `_notice`·`_genuine:false`.

## 2026-12-08 — 내 자산관리 마이페이지(`#/me`) · 비공개 자산 원장

> **공개 저장소에 개인 값 금지.** 이 화면은 `pyw31337/asset`(공개 GitHub Pages)에 있으므로 개인 보유 자산·주소·계좌 값을
> 정적 JS/JSON/커밋에 절대 적지 않는다. 값은 통합 계정 D1(`user_assets`)에만 두고 `/me/assets`(Bearer 세션)로만 읽는다.

- **백엔드**: `repos/lets/workers/lets-account` — D1 `user_assets`(`schema.sql` · `migrations/2026-12-08-v4-assets.sql`).
  - `GET /me/assets` · `POST /me/assets` · `GET|PUT|PATCH|DELETE /me/assets/:id` (로그인 본인 `user_id` 스코프, 사용자당 200건, `meta_json` 8KB)
  - `category`: `stock | etf | realestate | cash | debt | pension | other`
  - 주식·ETF는 `quantity`·`avg_price`(원화 환산 평단)로 저장하고 평가금액은 **화면에서** `data/market` 시세로 계산한다(서버는 합산하지 않는다).
  - 계정 삭제·`/me/export`에 자산이 함께 지워지고·내보내진다. 배포: `cp src/index.js pages/_worker.js && npx wrangler pages deploy pages --project-name lets-account --branch main`.
- **프론트**: `js/asset/views/me.js`(화면) + `js/asset/portfolio.js`(계산, 순수 함수 — `tests/portfolio-test.mjs` 로 검증).
  - 라우트 `#/me`. 로그인 전에는 기능 소개만(개인 값 0바이트). 로그인 후 `window.LetsAuth.api('/me/assets')` 로 읽는다.
  - 섹션: ①자산 구성 ②내 주식·ETF(11,550종 검색으로 추가·수정·삭제) ③우리집·주담대(같은 면적 실거래·LTV·원금 진척·금리 ±0.5%p) ④맞춤 재산관리(비상자금 런웨이·집중도·연금 위험자산 70%·오늘의 신호) ⑤적어 둔 값(금액 고치기·기준일 경고).
  - 퇴직연금은 순자산 주 수치에서 빼고 '퇴직연금 포함'으로 따로 표시한다(라임리와 같은 기준, 2026-11-21 확정).
  - 맞춤 계산 입력(월 고정지출·목표 개월)은 `settings.data.asset_scenario`(비공개)에 저장한다 — **기본값을 코드에 넣지 않는다**.
  - 입구: 머리말 계정 버튼 → 마이페이지 패널의 `내 자산관리(주식·ETF·우리집)`(`lets/sdk/lets-auth.js` SERVICE_LINKS), 푸터 `내 자산관리`, URL `#/me`.
- **남은 것**: 보유 종목·단지의 목표가/공시/실거래 **푸시·메일 알림**은 서버 스케줄러가 없어 아직 없다(화면의 '오늘의 신호'는 조회 시점 계산). 붙이려면 `notifications`(lets-account)로 넣고 `notification_prefs`를 respect 할 것.

## 2026-12-09 수집 단계 시간 초과 수정 (collect.yml)

- 증상: `주민등록 인구·세대`와 `단지 기본정보(K-apt)` 두 단계가 12-05 이후 확인한 12회 실행 모두 정확히 15분에서 시간 초과로 끝났다. `continue-on-error` 때문에 단계 표시는 성공이었다. 두 수집기 모두 결과를 마지막에 한 번에 써서, 시간 초과가 나면 아무것도 남지 않았다. 그래서 `apt_info.json`은 12-04 이후 갱신되지 않았다. 실행마다 30분이 버려졌다(하루 6회, 약 3시간).
- 인구(`collect_population.py`): 월별 통계라 이미 받은 최신 달이면 네트워크 없이 끝낸다(`--force`로 무시). 시도·구 조회는 `--workers 4`로 동시에 보낸다. 진행 상황을 바로 로그에 찍는다.
- K-apt(`collect_apt_info.py`): 시군구마다 받아야 할 단지를 모아 `--workers 4`로 동시에 조회한다. 시군구마다 캐시(`data/raw/apt_basis.json`)를 저장한다. `--budget-min 12`가 지나면 남은 시군구는 다음 실행으로 넘긴다. 가짜 API로 40단지를 시험했을 때 한 줄 8.1초, 동시 4개 2.1초, 캐시 재실행 0.1초였다.
- `collect_dev_news.py`(정비사업 현황)는 `openpyxl`이 없어 매번 실패했다. 설치 단계를 추가했다.
- 되돌리기: 이 커밋을 되돌리면 이전 동작으로 돌아간다. 세 스크립트의 출력 형식은 바뀌지 않았다.

## 숫자·표시 정확도 규칙 (2026-12-22 · Claude)
- **단지는 구코드 + 이름 + 법정동으로 구분한다.** `data/realestate/apt/<코드>.json`은 이름으로만 묶여 있으므로 화면은 `js/ea/apts.js`(`aptGroups`·`pickApt`)를 거쳐 읽는다. `apt_index.json`은 (이름, 법정동)마다 한 줄이다. ♥ 항목 ID는 `a:<구코드>:<단지>|<법정동>`이고, 법정동이 없는 옛 ID도 읽는다.
- **단지 등락률**(`aptStats`)은 같은 전용면적끼리 비교해 가중 평균하며, 두 기간에 각각 2건이 없으면 ‘표본 부족’으로 적는다.
- **액면분할**: 일봉 파일·스냅샷의 `splits: [[날짜, 비율]]`(야후)을 `js/ea/splits.js`가 계산할 때만 반영한다. 원장에 적힌 거래(`meta.tr`)는 바꾸지 않는다. 일봉을 모으지 않는 종목은 분할 기록이 없어 반영되지 않는다.
- **연금은 총자산·순자산에서 빼고** `summarize().pension`으로 따로 보여 준다.
- 차트 가로축은 실제 날짜 간격이고, 시세 기준 문구는 `js/ea/quote.js`가 `quote_status`로 정한다(장중 값을 종가라고 적지 않는다).
- 회귀 테스트: `node --test tests/ea.test.mjs`, `python3 -m pytest tests`.

## 빈 곳 메우기 (2026-12-22 · Claude)
- **시군구 코드**: 광주·전남은 2026-07-01 통합특별시 출범으로 코드가 `12xxx`로 바뀌었다(`config/realestate_regions.json`). 행정구역이 또 바뀌면 `scripts/geo/collect_bounds.py`의 `VERSION`을 올리고 돌린다 → 경계와 설정의 코드가 다르면 실패하며 목록을 알려 준다. 1년 치를 받고도 0건인 곳은 `data/observability/realestate.json`의 `zero_trade_regions`에 적힌다(옹진군은 실제로 거래가 없다).
- **받는 순서**: `scripts/realestate/fetch_order.py`(매매·전월세 공용). 없는 최근 달 → 오래된 최근 달(이번 달 6시간·지난 두 달 20시간) → 없는 지난 달. 예전에는 최근 3개월만 되풀이하다 한도가 끝나 지난 달이 채워지지 않았다.
- **경계**: `bounds.json`은 시군구만, 행정동은 `data/geo/dong/<코드>.json`으로 나눠 지도에서 볼 때만 읽는다. 원천이 CC BY 4.0이라 화면의 출처 표기를 지우면 안 된다.
- **행정동 ↔ 법정동**: 이름 규칙 `scripts/geo/dongs.py`가 만든 `legal`을 `js/ea/dongs.js`가 쓴다(거래의 약 77% 연결). 봉천동처럼 이름이 바뀐 동은 카카오 주소 검색으로 배지 자리만 찾는다. 못 찾으면 지도에 올리지 않는다.
- **단지 좌표**: `collect_apt_coords.py`가 전국 시군구를 돈다. OSM을 새로 받는 시간은 회차당 12분이고, 남은 곳은 다음 실행에서 이어 받는다. 서버 오류는 빈 결과로 저장하지 않는다. 화면은 좌표가 없는 단지를 카카오로 찾아 그 기기에만 저장한다.
- **일봉 넓히기**: `scripts/market/collect_hist_ext.py`(매시간, 하루 한 바퀴) → `data/market/hist/<심볼>.json`(`ext: 1`, 5년)과 `hist_index.json`. 대상은 시가총액·거래대금 순위로만 정한다. **보유·관심 종목 목록은 비공개라 대상에 넣지 않는다.**
- 외부 의존 지점: 야후 차트(연속 8회 실패 시 그 회차 중단), Overpass, 카카오 지도 SDK. 모두 실패해도 직전 결과로 화면이 뜬다.
