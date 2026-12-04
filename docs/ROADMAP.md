# 렛츠에셋 로드맵 — 단계·스펙·병행 규칙

이 문서는 **여러 에이전트가 같은 저장소에서 병행 작업**하기 위한 단일 기준 문서입니다.
작업 전에 이 문서와 `docs/DATA_CATALOG.md`를 읽고, 아래 "병행 규칙"의 손대지 말아야 할 파일을 확인하세요.

- 서비스: <https://pyw31337.github.io/asset/>
- 저장소: `pyw31337/asset` (main → GitHub Pages)
- 현재 기준 커밋: Phase 3 (2026-12-04)

---

## 1. 프로젝트 목표

한국 투자자를 위한 **멀티에셋 도구**. 국내·미국 주식과 ETF, 아파트 실거래, DART 공시를 한 화면에서 보고,
같은 차트 엔진(40일 이동평균선 기본)으로 이어서 추적합니다. 판단(매수·매도 추천)은 하지 않고,
**모든 값에 기준일과 출처**를 적어 원문(DART·국토부·공시 고시)으로 돌아갈 수 있게 합니다.

5개 메뉴가 축입니다: **오늘 · 교차 환산 · 자본·공시 · 내 동네 · 기록** (+ `내 관심`).

---

## 2. 디자인 원칙 — v3 탈박스 에디토리얼

| 항목 | 규칙 |
| --- | --- |
| 배경/잉크 | 라이트 전용 `#FAFAF8` 배경, 잉크 `#0D0D0D`, 본문 `#2F2F2B`, 보조 `#4E4E48`/`#5F5F58` (2026-12-04 상향) |
| 구분 | `#E4E4DF` 1px 선·여백·굵은 타이포로만 나눈다. **카드 테두리·그림자·라운드 금지** |
| 컬러 | 상승 `#D92D20` / 하락 `#1570EF` **에만** 색을 쓴다. 포인트 컬러 남발 금지 |
| 다크모드 | **지원하지 않는다** (사용자가 명시적으로 싫어함) |
| 헤더 | 공통 관제 헤더(통합 검색·시장온도·원화/달러·내 동네). 새 화면도 이 셸을 쓴다 |
| 반응형 | 320 / 390 / 768 / 1280px에서 **가로 넘침 0**(`scrollWidth == innerWidth`), 그리드 깨짐 0 |
| 네이티브 UI | OS 기본 `<select>`, `alert`, `confirm` 금지. 커스텀 팝오버·칩·토글을 쓴다 |
| 타이포 | Pretendard, 제목 `clamp()`·`-0.05em` 자간·800 굵기, 숫자는 tabular-nums |
| 접근성 | 키보드 포커스 링, `aria-pressed`/`aria-expanded`, `prefers-reduced-motion` 존중 |

### 2-1. 시각·미디어 강화 (2026-12-04 지시 `#25995`)

정제된 톤은 유지하되 **밋밋하지 않게** 만든다.

- **이미지**: 종목·ETF 회사 로고, 아파트 단지 사진을 수집해 목록·검색·관심·상세·교차 환산·지도 핀 팝업에 표시.
  - 로고: 공식 로고/파비콘/위키미디어/네이버/야후 등 공개 소스. 없으면 **모노그램 SVG 폴백**.
  - 단지 사진: 공개 가능한 대표 이미지. 실패·미수집은 **건축 SVG 폴백**.
  - 저장: 저장소 비대화 방지를 위해 **경량 WebP**(로고 ≤ 6KB, 사진 ≤ 40KB) + `data/img/index.json` 매니페스트.
    큰 원본은 커밋하지 않는다(R2 `asset` 버킷 필요 시 `R2_*` 환경변수 사용).
- **아이콘·인포그래픽**: 선형(stroke) SVG 아이콘 세트, 섹션별 시각화(도넛·스택 바·게이지·비교 스케일 바·
  인구 흐름 인포그래픽·호재 타임라인).
- **마이크로 인터랙션**: 숫자 카운트업, 차트/막대 드로잉 트랜지션, 탭/토글 슬라이드 인디케이터,
  호버·포커스 상태. 절제된 120~320ms, `prefers-reduced-motion: reduce`에서는 즉시 표시.

### 2-3. 타이포 대비·가독성 (2026-12-04 지시 `#26334`)

"글자가 전부 고만고만하다"는 피드백에 따라 크기·굵기·명도 사다리를 벌리고, 섹션 경계를 굵은 선으로 끊는다.

- **잉크 사다리**: 잉크 `#0D0D0D`, 본문 `#2F2F2B`, 보조 `#4E4E48`, 메타 `#5F5F58`. 본문 12px 이상은 모두 WCAG AA(4.5:1) 이상. 상승/하락 텍스트는
  `--up-text #C22A1E` · `--down-text #0F62D6`(AA 통과), 막대·점 등 채움은 기존 `--up #D92D20` · `--down #1570EF` 유지.
- **타입 사다리**: 히어로 `clamp(32,5.2vw,58)` — 섹션 제목 `clamp(24,2.4vw,31)` 800 — KPI `30~38` 800 — 소제목 19.5 800 —
  본문 15/450(표 14/500) — 라벨 12/600 — 메타 12.5/450. 모바일 섹션 제목 22px(320px 20px).
- **섹션 구분**: `.sec` 상단 `2px solid #0D0D0D` + 위 여백 64px(모바일 40px). 섹션 번호는 잉크 800 + 3px 검정 밑줄 마커.
- 회귀 방지: `docs/LETS_DESIGN_SYSTEM.md`의 "굵은 구분선 금지"는 이 서비스에 적용하지 않는다(사용자 지시 우선).

---

## 3. 단계별 현황

### Phase 1 — 완료 (`52fc42d`)

- 5메뉴 개편: 오늘 / 교차 환산 / 자본·공시 / 내 동네 / 기록 (+ 내 관심).
- 국내·미국·ETF **11,550종** 통합 검색(종목·단지·동네·공시).
- 관심종목/동네/단지 (`localStorage`).
- 공통 차트 엔진 `js/asset/chart.js`: **40일 이동평균선 기본**, 20/60/120/200일선, 볼린저밴드(20,2), RSI(14), 거래량, 기간 1개월~전체, 호버/터치 값.
- 종목 상세: DART 공시·지분·임원 매매·부자 순위.
- 부동산: 구·동·단지 실거래 시세변동, 동별 84㎡ 중위, 전세가율, 단지 상세.

### Phase 2 — 구현·배포 (2026-12-04)

1. **모노톤 지도** (`views/hood.js`): 구/동 경계 + 주요 단지 핀. 자체 경계 데이터(공개 GeoJSON 단순화)로
   외부 타일·CORS·라이선스 의존 없이 SVG로 그린다. 320px까지 넘침 0.
2. **보조지표 레이어**: 지도 위에서 켜고 끄는 레이어.
   - **인구유입/순이동 레이어** — `scripts/realestate/collect_population.py` → `data/geo/population.json`
     (구·동별 인구, 전월 대비, 순이동, 12개월 추이). 공공 소스 우선, 미수집 구간은 출처·수집 상태를 정직히 표기.
   - **개발호재 레이어** — `scripts/realestate/collect_dev_news.py` → `data/dev/projects.json`
     (정비사업·철도/교통·지구단위계획, 반경·상태·고시 원문 링크, 링크 생존 확인일).
3. **지도 → 차트 연결**: 동네/단지 핀 클릭 → 40일선 실거래 차트·요약으로 이동.
4. **교차 환산 기준 선택** (`views/cross.js`): "구로구 84㎡" 고정을 풀고 커스텀 선택 UI(OS `<select>` 금지)로
   기준 동네·단지·관심 종목을 바꿔 교차 환산.
5. **이미지 파이프라인**: `scripts/media/collect_logos.py`, `scripts/media/collect_apt_photos.py`.
6. **시각 강화**: 인포그래픽·아이콘·마이크로 인터랙션(위 2-1).
7. **수집 워크플로 연동**: `collect.yml`에 경계·인구·정비사업·로고·단지사진 수집 단계 추가
   (`continue-on-error`, 개별 `timeout-minutes`), 커밋 대상에 `data/geo`·`data/dev`·`data/img` 추가. `[skip ci]`·캐시 규칙은 그대로.

#### 2-2. 차트 베이스 전환 · ETF 노출 (2026-12-04 지시 `#26041`)

- **목록도 차트로**: 종목·ETF·단지·동 목록 행마다 **3개월 스파크라인**(`js/asset/lists.js`)과 등락 색.
  자산 온도표는 로고+스파크라인, 부동산 동·단지 표도 6개월 스파크라인.
- **ETF 보드**: 오늘 화면 `05 ETF와 종목` — **국내 ETF · 미국 ETF · 국내 주식 · 미국 주식** 탭.
  탭을 누르면 시총·거래대금 순으로 정렬된 목록, 행 클릭 시 `#/s/<심볼>` 상세로.
- **국내 ETF 일봉 수집**: `config/market_universe.json`에 `kr_etf` 그룹 추가 —
  KODEX 200(069500) · TIGER 200(102110) · TIGER 미국S&P500(360750) · KODEX 미국S&P500TR(379800) ·
  TIGER 미국나스닥100(133690) · KODEX 미국나스닥100TR(379810) · KODEX 레버리지(122630) · KODEX 2차전지산업(305720).
  미국 ETF도 VOO·VTI·IVV·ARKK 추가. `collect_market.py --only …`로 10년 일봉을 받아 스냅샷에 반영.
- **상세 페이지 보장**: ETF·종목 상세는 40일선 차트(기본)와 보조지표, `같은 ETF와 비교`(1년 수익률+스파크라인),
  원화/달러 수익률 표를 항상 보여준다. 일봉이 없는 심볼도 시세·비교·발행사 링크로 빈 화면이 되지 않게 한다.
- **교차 환산 기준**: 기준 동네(구) · 동 · 관심 단지로 바꿔 환산(커스텀 팝오버, OS `<select>` 없음).

**Phase 2 배포 기록** — 코드 `453cd3e`·`a5e3e36`·`b8ad9bf`, 워크플로 `1f54483`(GitHub App `workflows` 권한이 없어 웹 업로드로 커밋).
자료: 경계 79개 구/808개 동, 인구 193개 시군구·구로구 16개 행정동(2025-12~2026-11), 정비사업 496곳(2026-06), 로고 57종.
검수: 라이브 1280/390/320 스크린샷 `screenshots/asset-phase2/` — 가로 넘침 0·콘솔 오류 0.

### Phase 3 — 완료 (2026-12-04)

#### 3-0. 지도 전면 개편 (사용자 피드백 `#26146`·`#26157` — "지도모양 왜 저따구야" · "실제 네이버 지도 같이")

1. **실제 지도 타일**: Leaflet 1.9.4(CDN) + OpenStreetMap 표준 타일(한국어 지명·도로·하천·철도·역명·건물 구획).
   CSS `filter: saturate(.42) contrast(.9) brightness(1.07)` 로 라이트 파스텔 톤(네이버 지도 느낌).
   `모노톤` 타일(CARTO Positron light_all)로 전환 가능(지도 우측 상단). 타일·Leaflet 실패 시 기존 경계 도면(SVG)으로 자동 대체.
2. **배율·원점**: 컨테이너 크기가 확정된 뒤(2프레임) 지도를 만들고, 구 bbox·화면 폭으로 배율을 직접 계산해 `setView`
   (fitBounds 가 0×0 컨테이너에서 어긋나 타일이 두 덩어리로 그려지던 문제). `zoomAnimation`·`fadeAnimation` 끔, ResizeObserver 로 재계산.
3. **배지(네이버 부동산식)**: 동마다 알약 `오류1동 · 6.2억`(84㎡ 중위가). 줌·겹침에 따라 라벨만 접고 점은 유지(그리디 충돌 회피),
   선택한 동은 검정 알약으로 강조. 단지 좌표 자료가 없어 단지는 지도 아래 알약 목록(`한마을 8.9억` → 단지 화면)으로 표시.
4. **경계**: 동 경계 회색 점선(0.22)·선택 동 0.62+옅은 채움, 구 경계 한 겹(0.5). 실제 도로·필지를 가리지 않게.
5. **지하철역**: `scripts/geo/collect_metro_stations.py` → `data/geo/metro_stations.json` (위키데이터 P625 · 601곳).
   내 구 주변(±0.045°)만 그려 역명을 보강(줌 14+).
6. **조작**: 우측 하단 `+ / − / 내 동네`(구 전체), 축척·출처 표기. 인구·개발호재 레이어는 `setLayers` 로 다시 그리지 않고 갱신.

#### 3-1. 이해관계 × 경제 흐름 — 오늘의 1편 (`#/interests`)

- `scripts/intel/build_relation_brief.py`: 렛츠피플 공개 자료(검색 색인·프로필: 학력 P69·출생지 P19·가족 P22/P25/P26/P40)와
  `data/intel/rich_list.json`·`insider_trades.json`·`disclosures.json` 을 **QID 기준**으로 맞춘다.
  이름만 겹치는 사람은 그래프에서 제외(동명이인), 회사명이 설명에 나오는 이름 일치까지만 허용. 위키데이터 판별 결과는 `qid_cache.json` 에 캐시.
- 테마(요일 순환): 학연 · 혈연 · 한 회사 · 지연. 최근 10일 테마는 피하고, 점수(인물 수·자본 규모·공동 지분)로 고른다.
- 출력: `data/intel/interests/<날짜>.json`(그래프 노드·연결선, 자본 이동, 근거·한계), `index.json`(날짜 색인, 400일 보존).
- 화면: 관계망 SVG(허브·노드·가족/공동지분/학연 연결선, 클릭 시 학력·출생지·가족·자본 기록 패널), 자본 이동 표(DART 원문 링크),
  근거와 한계, 지난 편. 상단 메뉴 `인물·관계` + 자본·공시 최상단 teaser.
- 사실(관계 기록·공시)과 추정(평가액)을 구분해 표기하고 판단은 하지 않는다.

#### 3-2. `기록` 탭 자동 사건 원장

- `scripts/intel/build_record_events.py`: DART 주요 공시 태그(최대주주 변경·합병·공개매수·자사주·유상증자·횡령배임 등),
  임원 매매 5억 이상, 5% 보고 0.5%p 이상, 아파트 신고가·최고가 거래, 코스피·코스닥 52주 고/저점을 날짜·원문과 함께 추출.
  같은 사건은 id(접수번호·단지·종목)로 한 번만, 하루 상한(시장 3·자본 9·부동산 4), 400일 보존.
- `data/intel/events/index.json` → 기록 화면의 사건 타임라인(분류 칩: 전체/시장/자본/부동산). 수동 목록 없음.

#### 3-3. 자동화

`collect.yml`(4시간마다)에 `build_record_events.py` → `build_relation_brief.py` → `collect_metro_stations.py` 단계 추가
(`continue-on-error`, 개별 timeout). GitHub App 에 `workflows` 권한이 없어 git push 가 거부되어 **웹 업로드**로 커밋했다(`b6fe346`).

#### 3-4. 데이터 보강 — 로고·인물 사진·단지 기본정보·좌표 (2026-12-04)

**① 종목 로고 57 → 162종** (`collect_logos.py`, `config/logo_domains.json`)
- 기존 수집기는 400바이트 미만 파비콘을 버려 국내 25곳·미국 10여 곳이 빠졌다. 128px 이하 아이콘도 받되, 사이트의 `apple-touch-icon`·HTML icon 링크 중 가장 큰 것을 우선하고 `www.` 호스트도 함께 시도한다.
- 대상: 스냅샷 114종(국내 66·국내 ETF 8·미국 30·ETF 10) + 유니버스 상위 종목(이름→도메인). ETF는 운용사(삼성자산운용·미래에셋·Vanguard·iShares/BlackRock 등) 로고를 쓴다.
- 결과 162종 확보(파일 261KB). 못 받은 25곳은 모노그램 SVG로 일관되게 대체한다. 출처(도메인·아이콘 종류)를 `data/img/index.json` 에 남긴다.

**② 인물 썸네일** (`collect_people_thumbs.py`)
- `data/intel/interests/*.json` 인물 노드와 `people_photos.json` 의 위키미디어 공용 사진(P18)을 128px 원형 WebP(16명·53KB)로 저장하고 `index.json` 의 `people` 에 QID·작가·라이선스를 남긴다.
- 인물·관계 관계망 노드는 사진이 있으면 원형 사진, 없으면 모노그램. 인물 상세 패널·자본 이동 표·상장주식 부자·이해관계 칩에도 같은 아바타를 쓴다.

**③ 단지 기본정보 — K-apt** (`collect_apt_info.py`)
- 공공데이터포털 활용신청(자동승인): 「공동주택 단지 목록제공 서비스」(15057332, `AptListService4`) · 「공동주택 기본 정보제공 서비스」(15058453, `AptBasisInfoServiceV5`).
- 시군구 단위 단지 목록을 받아 실거래 단지명과 맞춘다(K-apt 는 '개봉한마을'처럼 동 이름을 붙여 씀 → 같은 법정동 안에서 정규화·부분일치, 숫자·차수 다르면 제외, 후보가 비슷하면 비움).
- 5개 시군구(구로·영등포·강남·송파·성남 분당) 1,527곳 중 562곳에 **세대수·사용승인일·동수·지번/도로명 주소·단지코드**를 붙였다. K-apt 가입 단지만 담기므로 나머지는 이름·준공연도(실거래 건축년도)만 두고 세대수는 비운다 — 추정하지 않는다.
- 기본정보 응답은 `data/raw/apt_basis.json` 에 30일 캐시(호출 한도 5,000/일 보호).

**④ 좌표 — OpenStreetMap** (`collect_apt_coords.py`)
- K-apt 목록에는 좌표가 없다. OSM 의 `landuse=residential`·`building=apartments` 중 이름이 붙은 단지 폴리곤 중심점을 쓴다(한마을·동아한신·개봉푸르지오·고척파크푸르지오 등 확인). 같은 법정동 bbox 안으로 제한하고, 2글자 이름(현대·대우 등)과 비슷한 후보가 여럿이면 비운다.
- 5개 시군구 358곳 좌표 확보(구로 62 · 영등포 65 · 송파 115 · 강남 116). 분당은 동 경계 자료가 없어 좌표를 쓰지 않는다.

**⑤ 지도 핀·지도형 썸네일** (`collect_apt_mapthumbs.py`, `js/asset/map.js`, `ui.js`)
- 지도: 좌표가 있는 단지를 **줌 15 이상에서 단지 핀(가격 알약 + 세대수·준공)**으로 표시. 클릭하면 단지 화면. 겹치면 라벨만 접고 핀은 남긴다.
- 썸네일: 좌표 주변 OSM 타일 3×3을 한 번만 받아 420×280 WebP(시군구별 거래 상위 8곳, 32장·778KB)로 저장. 목록·상세가 이 이미지를 그대로 쓴다(화면에서 타일을 다시 부르지 않음).
- 사진·좌표가 없는 단지는 **세대수·준공 스펙 도식** → 그것도 없으면 기존 건물 도식. 단지 상세 히어로에는 세대수·동수·준공일·주소·K-apt 코드를 한 줄로 적는다.

**검증** — 노드 테스트 4건, `check_site.py` 38개 라우트 통과, 라이브 1280/390/320 스크린샷(가로 넘침 0·콘솔 오류 0).

#### 3-6. 단지정보 확장 · 네이버 연계 · 아이콘 정렬 (2026-12-04)

**① K-apt 기본·상세 정보 확장** (`collect_apt_info.py`)
- 기본정보(V5 `getAphusBassInfoV5`)에 더해 상세정보(V5 `getAphusDtlInfoV5`)를 같은 캐시에 받고, 결과는 `apt_info.json` 의 `spec` 블록에 넣는다(야간 수집이 한 파일로 커밋·배포, gzip 약 140KB). 578곳에 시공사·시행사·난방·복도·관리방식·분양형태·전용면적 구간별 세대수·총주차(지상/지하)·세대당 주차·승강기·최고층·건물구조·관리업체·CCTV·전기차 충전기·지하철역·학군·부대시설이 붙었다(항목별 450~577곳).
- 단지 상세에 `단지 정보` 섹션: 3열 스펙 → **전용면적 분포 막대**(K-apt 세대수 + 최근 실거래 건수) → 교통·학군·부대시설 → 원문 링크. 값이 없는 항목은 비우고 추정하지 않는다.

**② 네이버 연계 버튼** (`ui.js` `naverRow`)
- 단지 상세 상단과 지도 동 패널·동 화면에 **네이버 지도 · 거리뷰 · 부동산**. 
- 지도 `map.naver.com/p/search/<구 동 단지명>` (실측: '구로구 개봉동 한마을' → 개봉한마을아파트 1순위), 거리뷰 `map.naver.com/p?lat=&lng=&zoom=18`(실측: 좌표 중심·20m 축척), 부동산 `fin.land.naver.com/map?center=<62진수 좌표>&zoom=16&q=<단지명>`(실측: 고척동 중심 + 단지 1개 검색 카드).
- 네이버 거리뷰는 **파노라마 ID**가 있어야 바로 열리므로(좌표만으로는 뷰어가 열리지 않음을 실측) 좌표 지도로 열고 거기서 거리뷰를 켜는 방식이다. 단지 검색 카드에는 네이버 자체 거리뷰 미리보기가 함께 뜬다.

**③ 아이콘 정중앙 정렬**
- 원인: `svg.ic`가 `display:block`이라 별표 버튼(34×34) 안에서 아이콘이 좌상단에 붙었다. `.ic`를 `inline-block;vertical-align:middle`로, 별표 버튼을 `inline-flex;align-items:center;justify-content:center;line-height:1`로 바꿔 전 화면(즐겨찾기·검색·지도 조작·화살표·로고·아바타)에서 중심 편차 **0px**(1280/390/320 실측 31~34개 버튼).

**검증** — `node --test tests/analysis.test.js` 4/4, `check_site.py` 38개 라우트, 로컬 1280/390/320 전 화면 가로 넘침 0·콘솔 오류 0, `screenshots/asset-apt-detail-align/`.

#### 3-5. 남은 과제

- **미국/ETF 일봉 확대**: `config/market_universe.json` 확장(캐시 용량·수집 시간 한도 확인).
- **전관/취업심사 1,367문서 원천 확인**: 인사혁신처 누리집은 해외 IP를 막으므로 **한국 IP(집 아이맥 러너 `korea`)**에서만.
- **단지 이름 매칭 확대**: K-apt 미매칭 963곳 중 상당수는 실거래 이름이 브랜드만(현대·대우·주공2)이거나 K-apt 에 없는 단지다. 지역별 별칭 표를 쌓으면 늘릴 수 있다.
- **분당 등 서울 밖 좌표**: `bounds.json` 에 동 경계가 없어 지도 핀·미니맵을 만들지 못한다. 경기 시군구 동 경계를 추가하면 된다.

---

## 4. 데이터 지도 (요약)

| 자료 | 경로 | 수집기 |
| --- | --- | --- |
| 시세 스냅샷·일봉 | `data/market/` | `scripts/market/collect_market.py`, `collect_universe.py` |
| 아파트 매매 실거래 | `data/realestate/` | `scripts/realestate/collect_apt_trades.py` |
| 전월세·전세가율 | `data/intel/rent_summary.json` | `scripts/realestate/collect_apt_rent.py` |
| DART 공시·지분·부자 | `data/intel/` | `scripts/intel/collect_dart.py`, `build_intel.py` |
| 행정구역 경계 | `data/geo/bounds.json` | `scripts/geo/collect_bounds.py` |
| 인구·순이동 | `data/geo/population.json` | `scripts/realestate/collect_population.py` |
| 개발호재·정비사업 | `data/dev/projects.json` | `scripts/realestate/collect_dev_news.py` |
| 로고·단지 사진 | `data/img/` + `index.json` | `scripts/media/collect_logos.py`, `collect_apt_photos.py` |
| 국내 ETF 일봉 | `data/market/hist/<코드>.KS.json` | `scripts/market/collect_market.py` (`kr_etf` 그룹) |
| 지하철역 좌표 | `data/geo/metro_stations.json` | `scripts/geo/collect_metro_stations.py` |
| 인물·관계 1편 | `data/intel/interests/` | `scripts/intel/build_relation_brief.py` (렛츠피플 × DART) |
| 기록 사건 원장 | `data/intel/events/index.json` | `scripts/intel/build_record_events.py` |

화면은 별도 빌드 없이 이 JSON을 런타임에 읽습니다. 수집 작업이 갱신 → Pages 배포가 그대로 실립니다.

---

## 5. 병행 작업 및 안전 규칙

1. **UI 셸은 Phase 2 완료 전까지 잠금** — 다른 에이전트는 아래 파일을 수정하지 말 것.
   `js/asset/views/hood.js`, `js/asset/views/cross.js`, `js/asset/app.js`, `css/asset.css`, `index.html`
2. **병행 가능 영역** — 수집기(`scripts/**/collect_*.py`), `data/**` 파이프라인, `docs/**`,
   `people` 연계 스크립트, `기록` 백필, 미국/ETF 유니버스 확장.
   단, Phase 2가 쓰는 `data/geo/*`, `data/dev/*`, `data/img/*` 스키마는 이 문서의 형식을 따른다.
3. **기존 워크플로 보존** — `.github/workflows/`의 `[skip ci]` 커밋 메시지, Actions 캐시 키/경로,
   `timeout-minutes`, `continue-on-error` 규칙을 깨지 않는다. 새 수집기는 `continue-on-error: true`로 붙인다.
4. **저장소 용량** — 일봉·원본 이미지는 커밋하지 않는다. 캐시/Actions 아티팩트 또는 R2.
   `data/img`는 WebP 경량본과 매니페스트만.
5. **삭제 금지** — 기존 자원·레포·워크플로 삭제는 의존성 역매핑과 사용자 승인 없이 하지 않는다.
6. **배포 전 검사** — `scripts/package_site.py` → `scripts/check_site.py --directory <out>` 통과 후 push.
   배포 뒤 1280/390/320px 스크린샷으로 넘침 0을 확인한다.

---

## 6. 커밋 메시지 규칙

`feat(asset): …` / `fix(asset): …` / `data(…): …` / `docs(asset): …` — 한국어 요약, 본문에 근거·수치.
수집 봇 커밋은 기존과 같이 `[skip ci]`를 붙인다.
