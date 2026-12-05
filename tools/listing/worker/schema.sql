-- 렛츠에셋 · 내 관심단지 매물 호가 추적 (비공개 · Cloudflare D1)
-- 단지 → 매물 → 날짜별 호가(obs) → 날짜별 요약(day_summary). 매물이 사라지면 gone, 실거래 연결은 열람 화면이 계산한다.
CREATE TABLE IF NOT EXISTS complex (
  no TEXT PRIMARY KEY,            -- 네이버 단지 번호
  name TEXT NOT NULL,
  addr TEXT,
  molit_key TEXT,                 -- 실거래 연결 키 '11530|단지명|법정동' (열람 화면에서 지정)
  first_day TEXT, last_day TEXT
);
CREATE TABLE IF NOT EXISTS listing (
  no TEXT PRIMARY KEY,            -- 네이버 매물 번호
  complex_no TEXT NOT NULL,
  trade TEXT NOT NULL,            -- A1 매매 · B1 전세 · B2 월세
  area REAL, area_sup REAL, area_name TEXT,
  dong TEXT, floor INTEGER, floor_total INTEGER, dir TEXT,
  desc TEXT, realtor TEXT, confirm_ymd TEXT,
  first_day TEXT NOT NULL, last_day TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',   -- active | gone
  gone_day TEXT,
  first_price INTEGER, last_price INTEGER, min_price INTEGER, max_price INTEGER,
  rent INTEGER                     -- 월세(만원)
);
CREATE INDEX IF NOT EXISTS idx_listing_complex ON listing(complex_no, status);
CREATE TABLE IF NOT EXISTS obs (
  article_no TEXT NOT NULL, day TEXT NOT NULL,
  price INTEGER NOT NULL, rent INTEGER,
  PRIMARY KEY (article_no, day)
);
CREATE TABLE IF NOT EXISTS day_summary (
  complex_no TEXT NOT NULL, day TEXT NOT NULL, trade TEXT NOT NULL, area_key INTEGER NOT NULL,
  n INTEGER NOT NULL, min INTEGER, median INTEGER, max INTEGER,
  PRIMARY KEY (complex_no, day, trade, area_key)
);
CREATE TABLE IF NOT EXISTS crawl_log (
  day TEXT NOT NULL, complex_no TEXT NOT NULL, n INTEGER, complete INTEGER, at TEXT, note TEXT,
  PRIMARY KEY (day, complex_no)
);
CREATE TABLE IF NOT EXISTS login_fail (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, at INTEGER NOT NULL);

-- 렛츠에셋에서 ★ 한 아파트(수집 대상). complex_no 는 네이버 단지 번호(확장이 찾아 채움)
CREATE TABLE IF NOT EXISTS target (
  key TEXT PRIMARY KEY,           -- '지역코드|단지명|법정동' (실거래 연결 키와 같음)
  code TEXT, apt TEXT, umd TEXT, region TEXT,
  complex_no TEXT, updated TEXT
);
-- 확장이 본 네이버 응답의 '모양'(값 아님) — 파서를 실제 응답에 맞추는 데 쓴다
CREATE TABLE IF NOT EXISTS diag (key TEXT PRIMARY KEY, at TEXT, body TEXT);
