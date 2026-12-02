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
