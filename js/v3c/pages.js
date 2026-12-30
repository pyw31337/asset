// 렛츠에셋 v3-C — 페이지 조립(오늘 · 환산 · 흐름 · 내 동네 · 기록 · 내 자산)
import { $, $$, esc, comma, pct, cls, eok, int, num, tablist, toast, reveal, openSearch } from './core.js';
import * as B from './blocks.js';
const { IMG } = B;

const PHOTO = (f) => `assets/v3c/photos/${f}`;

/* ---------- 공통 조각 ---------- */
function secHead(ey, h2, lead = '') {
  return `<div class="sec-hd"><div><div class="ey">${ey}</div><h2>${h2}</h2></div>${lead ? `<p class="lead">${lead}</p>` : ''}</div>`;
}

function runBlocks(root, D, skip) {
  const cleanups = [];
  $$('[data-block]', root).forEach((el) => {
    const t = el.getAttribute('data-block');
    if (skip && skip.includes(t)) return;
    if (B.REG[t]) {
      try { const out = B.REG[t](el, D); if (typeof out === 'function') cleanups.push(out); } catch (err) { console.error('[v3c block] ' + t, err); }
    }
  });
  cleanups.push(reveal(root));
  return () => { cleanups.forEach((f) => { try { f(); } catch { /* 정리 실패는 무시 */ } }); };
}

/* 오늘 화면에서 첫 페인트 뒤에 도착한 무거운 자료(종목 수·법안·로펌)를 쓰는 블록만 다시 그린다. */
export function refreshToday(root, D) {
  ['hero', 'bento', 'laws', 'lawyers', 'menu'].forEach((t) => {
    const el = root.querySelector(`[data-block="${t}"]`);
    if (el && B.REG[t]) { try { B.REG[t](el, D); } catch (err) { console.error('[v3c refresh] ' + t, err); } }
  });
  const ey = $('#mkt-ey', root);
  if (ey && D.market.counts.universe != null) ey.textContent = `오늘 시장 — ${int(D.market.counts.universe)}종목`;
}

/* =========================================================
   오늘 (메인 스토리 피드 = v3-C 시안 전체)
   ========================================================= */
function todayHtml() {
  return `
<section class="hero hero--slim" data-block="hero" id="today" aria-roledescription="carousel" aria-label="오늘의 렛츠에셋">
  <div class="hslides"></div>
  <div class="hero-in">
    <div class="hero-top"><div class="wrap"><span class="hbadge">렛츠에셋 · 오늘의 장면</span><span class="hdate"></span></div></div>
    <div class="wrap hero-copy"><div class="kicker"></div><h1></h1><p></p><div class="hero-stats"></div></div>
  </div>
  <span class="hero-credit"></span>
  <div class="hero-ctrl"><div class="wrap">
    <div class="thumbs" role="tablist" aria-label="오늘의 장면 고르기"></div>
    <div class="hero-dots"><span class="cnt"><b class="hidx">01</b> / <span class="htotal">05</span></span><button type="button" class="hpause" aria-label="자동 넘김 멈춤"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg></button></div>
  </div></div>
</section>
<section class="wrap dockwrap" data-block="dock" aria-label="통합 검색">
  <div class="dock">
    <form class="dock-form" role="search">
      <svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
      <input class="dock-q" type="search" autocomplete="off" placeholder="종목·단지·지역·공시를 사진 위에서 찾기 — 삼성전자, 구로구, 한마을" aria-label="통합 검색">
      <button class="btn" type="button" data-search-open>찾기</button>
    </form>
    <div class="dock-quick"></div>
    <div class="dock-res" hidden></div>
  </div>
</section>
<section class="sec wrap" data-block="bento" id="atlas">
  ${secHead('ATLAS — 슬림 포토 캐러셀 아래 8개의 문', '사진으로 먼저 들어가고, 이야기로 이어갑니다', '포토 아틀라스 — 오늘의 숫자를 사진 위에 올렸습니다. 이제 오늘 가격을 만든 이야기부터 따라갑니다.')}
  <div class="bento"></div>
</section>
<section class="sec wrap" data-block="pins" id="record">
  ${secHead('이야기 — 가격×사건', '가격은 무엇을 기억하나 — 사건 핀과 최근 사건 스트립', '코스피 270거래일 위에 그날의 사건을 사진·로고 핀으로 꽂았습니다. 점을 올리면 날짜와 사건이 열리고, 아래 스트립은 최근 사건 10건입니다.')}
  <div class="tl-wrap"><div class="tl-inner"><div class="tl-chart"></div><div class="tl-pins"></div></div></div>
  <div class="ev-strip" aria-label="최근 사건 스트립"></div>
  <p class="sec-note"></p>
</section>
<section class="sec wrap" data-block="rec-strip" id="record-strip">
  ${secHead('기록 — 1년의 고점과 저점', '1년의 고점과 저점, 그리고 그 사이의 사건들', '가격·거래·지분·법이 움직인 순간을 한 줄 스트립으로. 옆으로 밀어 보세요.')}
  <div class="rec-strip"></div>
  <p class="sec-note"></p>
</section>
<section class="sec wrap" data-block="rich" id="rich">
  ${secHead('인물 — 상장주식 부자 10', '부자 10 — 실사진·로고 배지·거대 숫자', 'DART 정기보고서 최대주주·특수관계인 지분 × 시세. 상장주식만(비상장·부동산·현금 제외)이며 같은 이름은 합쳤습니다.')}
  <div class="rich-grid"><div class="rich-main"><div class="people"></div></div></div>
  <p class="sec-note"></p>
</section>
<section class="sec wrap" data-block="graph" id="graph">
  ${secHead('흐름 — 인물 관계', '인물 관계 — 누가 누구와 얽혀 있나', '실제 인물 사진(위키데이터)과 회사 로고로 이어진 관계 지도. 노드를 누르면 오른쪽 패널이 그 사람의 지분 흐름·가족 기록·공시로 바뀝니다.')}
  <div class="graph-grid">
    <div class="gpanel">
      <div class="gtop"><b class="gtitle"></b><div class="glegend"></div></div>
      <div class="graph-wrap"><svg class="gsvg" viewBox="0 0 900 560" role="img" aria-label="인물 관계 네트워크"></svg></div>
    </div>
    <aside class="gdpanel" aria-live="polite"></aside>
  </div>
  <p class="sec-note"></p>
</section>
<section class="sec wrap" data-block="capital" id="capital">
  ${secHead('흐름 — 공시 · 지분', '오늘의 DART 공시 · 임원 매매 · 5% 대량보유', 'DART 공시는 로고·태그와 함께, 임원·주요주주 매매는 금액 순으로, 5% 대량보유는 지분 변동폭(%p) 순으로.')}
  <div class="cap2">
    <div class="fbox">
      <div class="fbox-h"><b>오늘의 DART 공시</b><span></span></div>
      <div class="disc-rows"></div>
      <p class="sec-note in"></p>
    </div>
    <div class="cap2-r">
      <div class="fbox">
        <div class="fbox-h"><b>임원·주요주주 매매</b><span></span></div>
        <div class="insider-rows"></div>
      </div>
      <div class="fbox">
        <div class="fbox-h"><b>5% 대량보유 지분 변동</b><span></span></div>
        <div class="major-rows"></div>
        <p class="sec-note in">금액 = 증감 주식 수 × 전일 종가(추정) · DART 임원·주요주주 특정증권 소유 보고 · 대량보유 상황 보고.</p>
      </div>
    </div>
  </div>
</section>
<section class="sec wrap" data-block="lawyers" id="lawyers">
  ${secHead('흐름 — 판검사 출신 로펌', '판검사 경력 → 로펌', '위키백과에 문서가 있는 판검사 출신 인물과 현재 재직 로펌을 교차 확인했습니다. 로펌별 인원 상위 6곳입니다.')}
  <div class="lawyers wide">
    <div class="fbox-h"><b>판검사 경력 → 로펌</b><span></span></div>
    <div class="lawyer-big"></div>
    <div class="firmrows"></div>
    <p class="sec-note in">위키백과 문서가 있는 사람만(고위직 위주) · 현재 재직 표시가 있는 로펌만 · 부정·예우 여부는 판단하지 않습니다.</p>
  </div>
</section>
<section class="sec wrap" data-block="laws" id="laws">
  ${secHead('법안 — 오늘의 소식', '국회에서 지금 움직이는 부동산 법안', '발의부터 시행까지 9개 분류. 세로 국회의사당 사진 옆에서 시행·가결·공포·최근 발의를 상태별로 봅니다.')}
  <div class="feedgrid2">
    <figure class="feedpic">
      <img src="${PHOTO('assembly.jpg')}" alt="국회의사당" loading="lazy" width="1600" height="900">
      <figcaption class="cap"><b>부동산 법안</b><span>사진: Wikimedia Commons · Cjb8293 · CC BY-SA 4.0</span></figcaption>
    </figure>
    <div class="laws-r">
      <div class="law-top"><div class="law-big"></div><div class="alertstats"></div></div>
      <div class="catbars"></div>
      <div class="feedtabs" role="tablist" aria-label="법안 상태"></div>
      <div class="lawcards"></div>
      <div class="story-list">
        <h4>오늘의 소식</h4>
        <div class="stories"></div>
      </div>
    </div>
  </div>
</section>
<section class="sec wrap" data-block="guro-dong" id="hood">
  ${secHead('내 동네 — 구로 16개 동', '구로 16개 동 SGIS 지도 + 카카오 정적지도 3단지', '통계청 SGIS 행정동 경계로 그린 구로구 16개 동. 동을 눌러 보세요. 오른쪽은 84㎡ 중위·전세가율·월세 비중·평당가 KPI와 단지 위치 지도(© Kakao)입니다.')}
  <div class="guro-grid">
    <div class="panel guro-map">
      <div class="cap"><span class="gcap">오류1동</span><b>· 16개 동</b></div>
      <svg class="guro-svg" viewBox="0 0 520 480" preserveAspectRatio="xMidYMid meet" role="img" aria-label="구로구 행정동 경계 지도"></svg>
    </div>
    <div class="guro-side">
      <div class="gstats"></div>
      <div class="mapcards"></div>
    </div>
  </div>
</section>
<section class="sec wrap" data-block="gu-rank" id="gu-rank">
  ${secHead('내 동네 — 서울 25구', '서울 25개 구 가로 바 랭킹 — 구를 누르면 사진이 바뀝니다', '호갱노노가 지도로 보여주는 것을 가로 바로 먼저 정리했습니다. 구를 누르면 아파트 사진과 호가 vs 실거래가 함께 바뀝니다.')}
  <div class="gu-grid">
    <div class="gu-left">
      <div class="dist-head"><b>서울 25개 구 — 84㎡ 중위 매매가</b>
        <div class="seg" role="group" aria-label="정렬 기준"><button type="button" data-sort="price" class="on">가격순</button><button type="button" data-sort="yoy">1년 상승률순</button></div>
      </div>
      <div class="dist-rows"></div>
      <p class="sec-note"></p>
    </div>
    <div class="gu-detail"></div>
  </div>
</section>
<section class="sec wrap" data-block="hoga" id="hoga">
  ${secHead('내 동네 — 호가 vs 실거래', '호가 vs 실거래 사진 카드 & 단지별 월별 실거래', '집주인은 호가로, 국토부는 실거래로 말합니다.')}
  <div class="hoga-cards"></div>
  <p class="sec-note"></p>
  <div class="cxtabs" role="tablist" aria-label="단지 고르기"></div>
  <div class="cxpanel"></div>
  <p class="sec-note">84㎡ 월별 실거래 중위 · 최근 15개월 · K-apt·호가 기본정보 결합 · 막대에 올리면 값이 보입니다.</p>
</section>
<section class="sec wrap" data-block="bubble" id="bubble">
  ${secHead('흐름 — 전세가율 × 평당가', '전세가율 × 평당가 — 서울 25개 구의 두 좌표', '가로는 평당가, 세로는 전세가율(84㎡), 원 크기는 최근 3개월 거래 건수. 점선은 서울 중위입니다.')}
  <div class="bub-wrap">
    <svg class="bub-svg" viewBox="0 0 1000 520" role="img" aria-label="서울 25구 전세가율 대비 평당가 버블 차트"></svg>
    <div class="bub-tip"></div>
  </div>
</section>
<section class="photohdr" id="market" aria-label="오늘 시장">
  <img src="${PHOTO('yeouido-skyline.jpg')}" alt="여의도 스카이라인과 한강철교" loading="lazy" width="1600" height="1067">
  <div class="in">
    <div class="ey" id="mkt-ey">오늘 시장</div>
    <h2>오늘 시장, 사진 한 장처럼 한눈에</h2>
    <p id="mkt-lede"></p>
  </div>
  <span class="cr">사진: Wikimedia Commons · TurnOnTheNight · CC BY-SA 4.0</span>
</section>
<div class="wrap market-body" data-block="market-cards">
  <div class="idx-cards"></div>
  <div class="rates"></div>
  <p class="sec-note"></p>
</div>
<section class="sec wrap" data-block="flow-chart" id="flow">
  ${secHead('오늘 — 40일선', '40일선 위 큰 면적 차트 + 4개 지수 스파크라인', '한국·미국·금·환율을 같은 축에서 270거래일. 주황 점선이 40일선이고, 오른쪽은 코스닥·S&P 500·닛케이·다우 4개 지수 스파크라인입니다.')}
  <div class="flow">
    <div class="chart-card">
      <div class="chart-top">
        <div class="cnum"><b>—</b><span class="chip flat">—</span></div>
        <div class="ctabs" role="tablist" aria-label="차트 지표">
          <button class="ctab on" type="button" data-k="kospi">코스피</button>
          <button class="ctab" type="button" data-k="samsung">삼성전자</button>
          <button class="ctab" type="button" data-k="hynix">SK하이닉스</button>
          <button class="ctab" type="button" data-k="gold">금</button>
          <button class="ctab" type="button" data-k="usdkrw">원/달러</button>
        </div>
      </div>
      <div class="chwrap"></div>
      <div class="legend"><span><i></i><span class="chname">코스피</span> 종가</span><span><i class="ma"></i>40일선</span><span class="chrange"></span></div>
    </div>
    <div class="minis"></div>
  </div>
</section>
<section class="sec wrap menu-sec" data-block="menu" id="convert">
  ${secHead('환산 — 메뉴를 누르면 이렇게 이어집니다', '5+1 메뉴의 하위 콘텐츠를 한 번에 미리 보기', '오늘의 가격 이야기 끝에, 5+1 IA에서 이어지는 메뉴별 콘텐츠를 탭으로 정리했습니다.')}
  <div class="menu-tabs" role="tablist" aria-label="메뉴 고르기"></div>
  <div class="menu-panel" aria-live="polite"></div>
</section>
<section class="ctaphoto" id="me-cta" aria-label="내 자산 시작">
  <img src="${PHOTO('apt-blossom.jpg')}" alt="벚꽃과 아파트 단지" loading="lazy" width="1600" height="1200">
  <div class="in">
    <div class="ck">내 동네 · 관심 단지 — 렛츠 통합 로그인 뒤 비공개 원장</div>
    <h2>내 동네·관심 단지를<br>사진 위에 담아두세요.</h2>
    <p>관심 단지를 담으면 이 페이지의 숫자가 내 것으로 다시 계산됩니다. 개인 자산·대출·보유 수량은 로그인한 본인에게만 보입니다.</p>
    <div class="acts">
      <a class="bt" href="#/me">내 자산 시작</a>
      <a class="bt gh" href="#/hood">관심 단지 담기</a>
    </div>
  </div>
</section>`;
}

export async function renderToday(root, D) {
  root.innerHTML = `<div class="v3c-page" data-page="today">${todayHtml()}</div>`;
  /* 법안·로펌 자료는 첫 페인트 뒤에 도착한다 — 그때 refreshToday 가 두 블록을 그린다. */
  const cleanup = runBlocks(root, D, ['laws', 'lawyers']);
  // 시장 배너 문구
  const S = D.market.S; const ks = S.get('^KS11') || {}; const spx = S.get('^GSPC') || {}; const usd = S.get('KRW=X') || {}; const gd = B.goldDon(D);
  const ey = $('#mkt-ey', root); if (ey && D.market.counts.universe != null) ey.textContent = `오늘 시장 — ${int(D.market.counts.universe)}종목`;
  const lede = $('#mkt-lede', root);
  if (lede) lede.textContent = `코스피 ${num(ks.last, 2)}(${pct(ks.chg1d)}) · S&P 500 ${num(spx.last, 2)}(${pct(spx.chg1d)}) · 원/달러 ${num(usd.last, 2)} · 금 1돈 ${gd ? int(gd) + '원' : '—'}. 모든 지표에 40일선과 스파크라인이 붙습니다.`;
  const note = $('.market-body .sec-note', root);
  if (note) note.textContent = `${String(D.meta.market_asof || '').slice(0, 10)} 기준 시세 · 스파크라인 최근 62거래일 · 40일선은 종가 40거래일 단순이동평균 직접 계산 · 배당·세금 제외.`;
  return cleanup;
}

/* =========================================================
   환산 페이지 (#/convert)
   ========================================================= */
export async function renderConvert(root, D) {
  const conv = B.convertRows(D);
  const { bases, targets } = conv;
  const rc = D.realestate; const S = D.market.S;
  const seoul = rc.seoulByCode; const gang = seoul['11680']; const guro = seoul['11530']; const geumcheon = seoul['11510'];
  const sam = S.get('005930.KS') || {}; const gold = S.get('GC=F') || {}; const btc = S.get('BTC-USD') || {}; const usd = S.get('KRW=X') || {};
  const gd = conv.gd;
  const salary = 3000000;
  const minuteWage = salary / (22 * 8 * 60);
  const perPyeong = c => (c ? c.p84_3 / 34.4 : null); // 84㎡ ≈ 25.4평 → 평당가 (만원)
  const rows = [
    gang && guro ? { label: '강남 1채 = 구로', v: gang.p84_3 / guro.p84_3, unit: '채' } : null,
    gang && geumcheon ? { label: '강남 1채 = 금천', v: gang.p84_3 / geumcheon.p84_3, unit: '채' } : null,
    guro && gang ? { label: '구로 1채 = 강남', v: guro.p84_3 / gang.p84_3, unit: '채' } : null,
  ].filter(Boolean);

  root.innerHTML = `<div class="v3c-page" data-page="convert">
    <section class="sec wrap" style="padding-top:40px">
      ${secHead('환산 — 이 돈은 다른 단위로 얼마인가', '집 한 채, 월급, 1억 — 다른 단위로 바꿔 봅니다', '기준 칩(서울 84㎡ 중위 / 강남 84㎡ / 구로 84㎡)을 누르면 금 몇 돈 · 삼성전자 몇 주 · KODEX 200 몇 주 · S&P 500 몇 주 · 비트코인 몇 개 · 월급 300만원 몇 개월이 바로 다시 계산됩니다.')}
      <div class="conv-wrap" data-block="conv-home">
        <div class="conv-l">
          <div class="basing" role="group" aria-label="환산 기준">${bases.map((b, i) => `<button type="button" data-b="${b.k}" class="${i === 0 ? 'on' : ''}">${esc(b.label)}</button>`).join('')}</div>
          <div class="conv-base"></div>
          <div class="conv-row"></div>
          <p class="sec-note in">${String(D.meta.market_asof || '').slice(0, 10)} 기준 종가 · S&amp;P 500·비트코인은 원/달러 ${num(usd.last, 2)}원 환산 · 배당·세금 제외 · 월급 300만원은 설명용 가정.</p>
        </div>
        <div class="conv-r">
          <h4>같은 돈, 다른 집 수</h4>
          <p>같은 돈이면 강남 84㎡ 한 채로 구로 84㎡를 몇 채 살 수 있을까요. 국토교통부 84㎡ 최근 3개월 중위가 비율입니다.</p>
          <div class="mcards" style="grid-template-columns:1fr">
            ${rows.map((r) => `<div class="mcard"><span class="mi">↔</span><div class="mc-b"><b>${esc(r.label)}</b><p>84㎡ 중위가 비율</p></div><span class="mv">${r.v.toFixed(2)}${r.unit}</span></div>`).join('')}
          </div>
        </div>
      </div>
    </section>
    <section class="sec wrap">
      ${secHead('환산 — 더 해 보기', '월급 · 자산 1억 · 1년 전 같은 돈 · 시간으로 환산', '모든 값은 위 기준 금액과 라이브 시세·실거래에서 바로 계산합니다.')}
      <div class="mcards conv-more" id="conv-more"></div>
    </section>
    <section class="sec wrap">
      ${secHead('메뉴 — 이어지는 콘텐츠', '다른 메뉴의 오늘 카드', '')}
      <div class="mcards">
        <a class="mcard" href="#/today"><span class="mi">01</span><div class="mc-b"><b>오늘</b><p>시장 온도계 · 40일선 차트 · 오늘의 스토리</p></div><span class="mv">보기 →</span></a>
        <a class="mcard" href="#/flow"><span class="mi">02</span><div class="mc-b"><b>흐름</b><p>DART 공시 · 임원 매매 · 인물 관계 · 법안</p></div><span class="mv">보기 →</span></a>
        <a class="mcard" href="#/hood"><span class="mi">03</span><div class="mc-b"><b>내 동네</b><p>구로 16동 · 서울 25구 · 호가 vs 실거래</p></div><span class="mv">보기 →</span></a>
        <a class="mcard" href="#/record"><span class="mi">04</span><div class="mc-b"><b>기록</b><p>가격×사건 타임라인 · 고점과 저점</p></div><span class="mv">보기 →</span></a>
      </div>
    </section>
  </div>`;

  let curBase = bases[0] ? bases[0].k : 'seoul';
  const fc = (n) => (n >= 100 ? int(n) : n >= 1 ? n.toFixed(2) : n.toFixed(4));
  function drawConvert() {
    const b = bases.find((x) => x.k === curBase) || bases[0];
    $('.conv-row', root).innerHTML = targets.map((t) => `<div class="crow">${t.logo ? `<img src="${IMG.logo(t.logo)}" alt="" loading="lazy">` : '<span class="cd"></span>'}<span class="cl">${esc(t.n)}</span><b>${fc(b.krw / t.p)}<small>${t.u}</small></b></div>`).join('');
    $('.conv-base', root).innerHTML = `<small>${esc(b.label)}</small><b>${eok(b.krw / 10000, 2)}원</b><span>${esc(b.note)}</span>`;
    $$('.basing button', root).forEach((x) => { const on = x.dataset.b === curBase; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    drawMore(b);
  }
  function drawMore(b) {
    const krw = b.krw;
    const ks = S.get('^KS11') || {};
    const cards = [];
    cards.push(['월급 300만원이면', `서울 84㎡ 중위까지 월급 ${int(krw / salary)}개월 · 금 ${gd ? int(salary / gd) : '—'}돈 · 삼성전자 ${sam.last ? int(salary / sam.last) : '—'}주`, `${int(krw / salary)}개월`]);
    cards.push(['자산 1억의 환산', `1억 = 금 ${gd ? int(1e8 / gd) : '—'}돈 = 삼성전자 ${sam.last ? int(1e8 / sam.last) : '—'}주 = 서울 84㎡ ${(1e8 / krw).toFixed(2)}채`, '1억']);
    if (sam.last && sam.chg1y != null) cards.push(['1년 전 같은 돈 (삼성전자)', `1년 전 ${num(sam.last / (1 + sam.chg1y / 100), 0)}원이었다면 오늘 ${num(sam.last, 0)}원 · 1년 ${pct(sam.chg1y)}`, pct(sam.chg1y)]);
    if (gold.last && gold.chg1y != null) cards.push(['1년 전 같은 돈 (금)', `금 1톤(1,000g) 1년 전 대비 ${pct(gold.chg1y)} · 원/달러 ${pct(usd.chg1y)}`, pct(gold.chg1y)]);
    if (btc.last && btc.chg1y != null) cards.push(['1년 전 같은 돈 (비트코인)', `비트코인 1년 수익률 ${pct(btc.chg1y)} · 현재 $${num(btc.last, 0)}`, pct(btc.chg1y)]);
    cards.push(['시간으로 환산', ks.last ? `코스피 1포인트는 월급 300만원의 ${(1 / ks.last * 100).toFixed(2)}% (약 ${int(salary / ks.last)}원) — 월 22일·하루 8시간 근무 가정` : '코스피 자료 없음', '시간']);
    $('#conv-more', root).innerHTML = cards.map((c, i) => `<div class="mcard"><span class="mi">${String(i + 1).padStart(2, '0')}</span><div class="mc-b"><b>${esc(c[0])}</b><p>${esc(c[1])}</p></div><span class="mv">${esc(c[2])}</span></div>`).join('');
  }
  $('.basing', root).addEventListener('click', (e) => { const x = e.target.closest('button[data-b]'); if (x) { curBase = x.dataset.b; drawConvert(); } });
  drawConvert();
}

/* =========================================================
   흐름 페이지 (#/flow)
   ========================================================= */
export async function renderFlow(root, D) {
  const C = D.capital;
  const tags = C.tags.slice(0, 12);
  root.innerHTML = `<div class="v3c-page" data-page="flow">
    <section class="sec wrap" style="padding-top:40px">
      ${secHead('흐름 — 누가 사고팔고, 어떤 법·사람이 움직이나', '공시 · 임원 매매 · 인물 관계 · 법안을 한 흐름으로', 'DART 공시는 태그로 좁혀 보고, 임원·주요주주 매매와 5% 대량보유는 금액·변동폭 순으로 봅니다.')}
      <div class="fbox" data-block="flow-disc">
        <div class="fbox-h"><b>DART 공시 탐색</b><span>${int(C.disclosure_count)}건 · 태그 ${C.tags.length}개</span></div>
        <div class="tagchips" id="tagchips" role="tablist" aria-label="공시 태그"><button type="button" class="on" data-tag="전체">전체 ${int(C.disclosure_count)}</button>${tags.map(([t, n]) => `<button type="button" data-tag="${esc(t)}">${esc(t)} ${int(n)}</button>`).join('')}</div>
        <div class="disc-table" id="disctable"></div>
        <p class="sec-note in">DART(금융감독원 전자공시) · 최근 공시 ${int(C.disclosure_count)}건 · 원문 링크는 새 창으로 열립니다.</p>
      </div>
    </section>
    <section class="sec wrap">
      <div class="cap2">
        <div class="fbox" data-block="flow-insider">
          <div class="fbox-h"><b>임원·주요주주 매매</b><span>최근 45일 · ${int(C.insider_count)}건 중 금액 상위 8</span></div>
          <div class="flow-rows" id="flow-insider"></div>
        </div>
        <div class="fbox">
          <div class="fbox-h"><b>5% 대량보유 지분 변동</b><span>${int(C.major5_count)}건 중 변동 상위 6</span></div>
          <div class="flow-rows" id="flow-major"></div>
          <p class="sec-note in">금액 = 증감 주식 수 × 전일 종가(추정) · DART 대량보유 상황 보고.</p>
        </div>
      </div>
    </section>
    <section class="sec wrap" data-block="graph" id="graph">
      ${secHead('흐름 — 인물 관계', '인물 관계 — 누가 누구와 얽혀 있나', '실제 인물 사진(위키데이터)과 회사 로고로 이어진 관계 지도. 노드를 누르면 오른쪽 패널이 바뀝니다.')}
      <div class="graph-grid">
        <div class="gpanel"><div class="gtop"><b class="gtitle"></b><div class="glegend"></div></div>
          <div class="graph-wrap"><svg class="gsvg" viewBox="0 0 900 560" role="img" aria-label="인물 관계 네트워크"></svg></div></div>
        <aside class="gdpanel" aria-live="polite"></aside>
      </div>
      <p class="sec-note"></p>
    </section>
    <section class="sec wrap" data-block="rich" id="rich">
      ${secHead('인물 — 상장주식 부자 10', '부자 10 — 실사진·로고 배지·거대 숫자', 'DART 정기보고서 최대주주·특수관계인 지분 × 시세. 상장주식만이며 같은 이름은 합쳤습니다.')}
      <div class="rich-grid"><div class="rich-main"><div class="people"></div></div></div>
      <p class="sec-note"></p>
    </section>
    <section class="sec wrap" data-block="lawyers" id="lawyers">
      ${secHead('흐름 — 판검사 출신 로펌', '판검사 경력 → 로펌', '위키백과에 문서가 있는 판검사 출신 인물과 현재 재직 로펌을 교차 확인했습니다.')}
      <div class="lawyers wide">
        <div class="fbox-h"><b>판검사 경력 → 로펌</b><span></span></div>
        <div class="lawyer-big"></div>
        <div class="firmrows"></div>
        <p class="sec-note in">위키백과 문서가 있는 사람만(고위직 위주) · 현재 재직 표시가 있는 로펌만 · 부정·예우 여부는 판단하지 않습니다.</p>
      </div>
    </section>
    <section class="sec wrap" data-block="laws" id="laws">
      ${secHead('법안 — 오늘의 소식', '국회에서 지금 움직이는 부동산 법안', '발의부터 시행까지 9개 분류. 상태별 탭으로 봅니다.')}
      <div class="feedgrid2">
        <figure class="feedpic"><img src="${PHOTO('assembly.jpg')}" alt="국회의사당" loading="lazy" width="1600" height="900"><figcaption class="cap"><b>부동산 법안</b><span>사진: Wikimedia Commons · Cjb8293 · CC BY-SA 4.0</span></figcaption></figure>
        <div class="laws-r">
          <div class="law-top"><div class="law-big"></div><div class="alertstats"></div></div>
          <div class="catbars"></div>
          <div class="feedtabs" role="tablist" aria-label="법안 상태"></div>
          <div class="lawcards"></div>
          <div class="story-list"><h4>오늘의 소식</h4><div class="stories"></div></div>
        </div>
      </div>
    </section>
    <section class="sec wrap" id="dev">
      ${secHead('흐름 — 정비사업', '서울 정비사업 추진현황', '서울시 「정비사업 추진현황」 분기 자료. 단계별·구별 현황과 구로구 사업 목록입니다.')}
      <div id="dev-body"></div>
    </section>
  </div>`;

  // 공시 태그 필터
  let curTag = '전체';
  let discList = D.capital.disclosures.slice(0, 30);
  function drawDisc() {
    const box = $('#disctable', root);
    const list = discList.filter((d) => curTag === '전체' || d.tag === curTag).slice(0, 12);
    box.innerHTML = `<div class="scroll-x"><table class="dtbl"><thead><tr><th>날짜</th><th>회사</th><th>보고서</th><th>태그</th><th>시총</th><th></th></tr></thead><tbody>${list.map((d) => `<tr><td>${String(d.date).slice(4, 6)}.${String(d.date).slice(6)}</td><td><b>${esc(d.corp)}</b></td><td class="mut">${esc(d.report)}</td><td><span class="tagpill">${esc(d.tag)}</span></td><td>${eok(d.cap_eok, 1)}</td><td>${d.url ? `<a class="ll" href="${esc(d.url)}" target="_blank" rel="noopener">원문 ↗</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  }
  // 전체 500건 중 표본은 data.js가 16건만 추려 두었으므로, 태그 필터는 disclosures.json 원본을 따로 읽는다.
  try {
    const raw = await fetch(new URL('../../data/intel/disclosures.json', import.meta.url).href).then((r) => r.json());
    const logoForCode = D.capital.logoForCode;
    discList = (raw.items || []).slice(0, 500).map((it) => ({ date: it.date, corp: it.corp, code: it.code, report: it.report, tag: it.tag, filer: it.filer, cap_eok: Math.round((it.cap_krw || 0) / 1e8), url: it.url, logo: logoForCode(it.code) }));
  } catch (e) { console.warn('[v3c] disclosures 원본', e); }
  drawDisc();
  $('#tagchips', root).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tag]'); if (!b) return;
    curTag = b.dataset.tag;
    $$('#tagchips button', root).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
    drawDisc();
  });
  $('#flow-insider', root).innerHTML = C.insider_top.map((x) => `<div class="frow">${x.logo ? `<img class="logo" src="${IMG.logo(x.logo)}" alt="" loading="lazy">` : `<span class="mono">${esc(x.corp.slice(0, 1))}</span>`}<div class="fm"><b>${esc(x.corp)} · ${esc(x.reporter)}</b><small>${esc(x.position && x.position !== '-' ? x.position : '기관')} · ${x.change > 0 ? '매수' : '매도'} ${int(Math.abs(x.change))}주 · 지분 ${x.pct_after}%</small></div><div class="fv ${cls(x.change)}">${x.change > 0 ? '+' : ''}${num(x.value_eok, 0)}억<small>${String(x.date).slice(5)}</small></div></div>`).join('');
  $('#flow-major', root).innerHTML = C.major5.map((x) => `<div class="frow">${x.logo ? `<img class="logo" src="${IMG.logo(x.logo)}" alt="" loading="lazy">` : `<span class="mono">${esc(x.corp.slice(0, 1))}</span>`}<div class="fm"><b>${esc(x.corp)} · ${esc(x.reporter)}</b><small>${esc((x.reason || '').slice(0, 44))}${(x.reason || '').length > 44 ? '…' : ''}</small></div><div class="fv">${x.pct}%<small class="${cls(x.pct_change)}">${x.pct_change > 0 ? '+' : ''}${Number(x.pct_change).toFixed(2)}%p · ${String(x.date).slice(5)}</small></div></div>`).join('');
  // 정비사업
  const dev = D.dev;
  const devBody = $('#dev-body', root);
  if (dev && devBody) {
    const stages = Object.entries(dev.by_stage || {}).sort((a, b) => b[1] - a[1]);
    const total = stages.reduce((s, [, v]) => s + v, 0) || 1;
    const gus = Object.entries(dev.by_gu || {}).sort((a, b) => b[1] - a[1]);
    const gmax = gus.length ? gus[0][1] : 1;
    devBody.innerHTML = `<div class="conv-wrap">
      <div class="conv-l"><div class="fbox"><div class="fbox-h"><b>단계별</b><span>${esc(dev.as_of || '')} · 서울 ${int(dev.count)}곳</span></div>
        <div class="catbars">${stages.map(([k, v]) => `<div class="catbar"><span>${esc(k)}</span><span class="b"><i style="width:${(v / total * 100).toFixed(1)}%"></i></span><b>${int(v)}</b></div>`).join('')}</div></div></div>
      <div class="conv-r"><div class="fbox"><div class="fbox-h"><b>구별</b><span>구로 ${int(dev.guro_count)}곳</span></div>
        <div class="catbars">${gus.slice(0, 12).map(([k, v]) => `<div class="catbar"><span>${esc(k)}</span><span class="b"><i style="width:${(v / gmax * 100).toFixed(1)}%"></i></span><b>${int(v)}</b></div>`).join('')}</div></div></div>
    </div>
    <div class="fbox" style="margin-top:14px"><div class="fbox-h"><b>구로구 정비사업</b><span>${int(dev.guro_count)}곳</span></div>
      <div class="scroll-x"><table class="dtbl"><thead><tr><th>단지</th><th>동</th><th>유형</th><th>단계</th><th>세대수</th></tr></thead><tbody>${dev.guro.slice(0, 20).map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${esc(p.dong)}</td><td class="mut">${esc(p.kind || '')}</td><td><span class="tagpill">${esc(p.stage)}</span></td><td>${p.units ? int(p.units) : '—'}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  return runBlocks(root, D);
}

/* =========================================================
   내 동네 페이지 (#/hood)
   ========================================================= */
export async function renderHood(root, D) {
  const rc = D.realestate; const dev = D.dev;
  const guro = rc.guro || {};
  root.innerHTML = `<div class="v3c-page" data-page="hood">
    <section class="sec wrap" style="padding-top:40px" data-block="guro-dong" id="guro-dong">
      ${secHead('내 동네 — 구로 16개 동', '구로 16개 동 SGIS 지도 + 카카오 정적지도', '통계청 SGIS 행정동 경계로 그린 구로구 16개 동. 동을 눌러 보세요. 오른쪽은 KPI와 단지 위치 지도(© Kakao)입니다.')}
      <div class="guro-grid">
        <div class="panel guro-map"><div class="cap"><span class="gcap">오류1동</span><b>· 16개 동</b></div>
          <svg class="guro-svg" viewBox="0 0 520 480" preserveAspectRatio="xMidYMid meet" role="img" aria-label="구로구 행정동 경계 지도"></svg></div>
        <div class="guro-side"><div class="gstats"></div><div class="mapcards"></div></div>
      </div>
    </section>
    <section class="sec wrap" data-block="gu-rank" id="gu-rank">
      ${secHead('내 동네 — 서울 25구', '서울 25개 구 가로 바 랭킹', '구를 누르면 아파트 사진과 호가 vs 실거래가 함께 바뀝니다.')}
      <div class="gu-grid">
        <div class="gu-left">
          <div class="dist-head"><b>서울 25개 구 — 84㎡ 중위 매매가</b>
            <div class="seg" role="group" aria-label="정렬 기준"><button type="button" data-sort="price" class="on">가격순</button><button type="button" data-sort="yoy">1년 상승률순</button></div></div>
          <div class="dist-rows"></div><p class="sec-note"></p>
        </div>
        <div class="gu-detail"></div>
      </div>
    </section>
    <section class="sec wrap" data-block="hoga" id="hoga">
      ${secHead('내 동네 — 호가 vs 실거래', '호가 vs 실거래 사진 카드 & 단지별 월별 실거래', '집주인은 호가로, 국토부는 실거래로 말합니다.')}
      <div class="hoga-cards"></div><p class="sec-note"></p>
      <div class="cxtabs" role="tablist" aria-label="단지 고르기"></div><div class="cxpanel"></div>
      <p class="sec-note">84㎡ 월별 실거래 중위 · 최근 15개월 · 막대에 올리면 값이 보입니다.</p>
    </section>
    <section class="sec wrap" data-block="bubble" id="bubble">
      ${secHead('내 동네 — 전세가율 × 평당가', '전세가율 × 평당가 — 서울 25개 구의 두 좌표', '가로는 평당가, 세로는 전세가율(84㎡), 원 크기는 최근 3개월 거래 건수.')}
      <div class="bub-wrap"><svg class="bub-svg" viewBox="0 0 1000 520" role="img" aria-label="서울 25구 전세가율 대비 평당가 버블 차트"></svg><div class="bub-tip"></div></div>
    </section>
    <section class="sec wrap">
      ${secHead('내 동네 — 재건축·정비사업', dev ? `구로구 정비사업 ${int(dev.guro_count)}곳 · 서울 ${int(dev.count)}곳` : '정비사업', '서울시 정비사업 추진현황과 구로구 사업 목록입니다.')}
      <div id="hood-dev"></div>
    </section>
    <section class="sec wrap">
      ${secHead('내 동네 — 외부 딥링크', '단지·지역을 더 깊게 보기', '아래 서비스에서 같은 동네를 이어 볼 수 있습니다.')}
      <div class="mcards">
        <a class="mcard" href="https://m.land.naver.com/" target="_blank" rel="noopener"><span class="mi">↗</span><div class="mc-b"><b>네이버부동산</b><p>호가·시세·매물</p></div><span class="mv">열기</span></a>
        <a class="mcard" href="https://hogangnono.com/" target="_blank" rel="noopener"><span class="mi">↗</span><div class="mc-b"><b>호갱노노</b><p>실거래·시세 지도</p></div><span class="mv">열기</span></a>
        <a class="mcard" href="https://www.zigbang.com/" target="_blank" rel="noopener"><span class="mi">↗</span><div class="mc-b"><b>직방</b><p>매물·호가</p></div><span class="mv">열기</span></a>
        <a class="mcard" href="https://asil.kr/" target="_blank" rel="noopener"><span class="mi">↗</span><div class="mc-b"><b>아실</b><p>아파트 실거래가</p></div><span class="mv">열기</span></a>
        <a class="mcard" href="https://www.realestate.co.kr/" target="_blank" rel="noopener"><span class="mi">↗</span><div class="mc-b"><b>리치고</b><p>단지 분석</p></div><span class="mv">열기</span></a>
        <a class="mcard" href="https://www.s-map.go.kr/" target="_blank" rel="noopener"><span class="mi">↗</span><div class="mc-b"><b>S-MAP</b><p>서울 도시계획</p></div><span class="mv">열기</span></a>
      </div>
    </section>
  </div>`;
  const hoodDev = $('#hood-dev', root);
  if (dev && hoodDev) {
    const stages = Object.entries(dev.by_stage || {}).sort((a, b) => b[1] - a[1]);
    const total = stages.reduce((s, [, v]) => s + v, 0) || 1;
    hoodDev.innerHTML = `<div class="fbox"><div class="fbox-h"><b>서울 정비사업 ${int(dev.count)}곳</b><span>${esc(dev.as_of || '')} 기준</span></div>
      <div class="catbars">${stages.map(([k, v]) => `<div class="catbar"><span>${esc(k)}</span><span class="b"><i style="width:${(v / total * 100).toFixed(1)}%"></i></span><b>${int(v)}</b></div>`).join('')}</div>
      <div class="mapcards" style="margin-top:14px">${dev.guro.slice(0, 6).map((p) => `<div class="mc-b" style="padding:12px 14px;background:var(--soft);border-radius:var(--r-sm)"><b>${esc(p.name)}</b><div class="p" style="font-size:13px;font-weight:700">${esc(p.stage)}</div><small>${esc(p.dong)} · ${esc(p.kind || '')}${p.units ? ' · ' + int(p.units) + '세대' : ''}</small></div>`).join('')}</div></div>`;
  }
  void guro;
  return runBlocks(root, D);
}

/* =========================================================
   기록 페이지 (#/record)
   ========================================================= */
export async function renderRecord(root, D) {
  const rec = D.record; const prime = D.prime;
  root.innerHTML = `<div class="v3c-page" data-page="record">
    <section class="sec wrap" style="padding-top:40px">
      ${secHead('기록 — 가격은 무엇을 기억하나', rec ? `가격×사건 타임라인 ${int(rec.count)}건` : '가격×사건 타임라인', rec ? `부동산 ${rec.categories['부동산'] || 0} · 자본 ${rec.categories['자본'] || 0} · 시장 ${rec.categories['시장'] || 0} · ${rec.range.from || ''}~${rec.range.to || ''}` : '')}
      <div class="fbox">
        <div class="fbox-h"><b>사건 원장</b><span id="reccnt"></span></div>
        <div class="tagchips" id="recfilters" role="tablist" aria-label="사건 분류"><button type="button" class="on" data-cat="전체">전체</button><button type="button" data-cat="부동산">부동산</button><button type="button" data-cat="자본">자본</button><button type="button" data-cat="시장">시장</button></div>
        <div class="rec-list" id="reclist"></div>
      </div>
    </section>
    <section class="sec wrap" data-block="rec-strip" id="record-strip">
      ${secHead('기록 — 1년의 고점과 저점', '1년의 고점과 저점', '가격·거래·지분·법이 움직인 순간을 한 줄 스트립으로. 옆으로 밀어 보세요.')}
      <div class="rec-strip"></div><p class="sec-note"></p>
    </section>
    <section class="sec wrap" data-block="pins" id="pins">
      ${secHead('기록 — 가격 곡선 위 사건 핀', '가격 곡선 위 사건 핀', '코스피 위에 그날의 사건을 사진·로고 핀으로 꽂았습니다.')}
      <div class="tl-wrap"><div class="tl-inner"><div class="tl-chart"></div><div class="tl-pins"></div></div></div>
      <div class="ev-strip" aria-label="최근 사건 스트립"></div>
      <p class="sec-note"></p>
    </section>
    <section class="sec wrap">
      ${secHead('기록 — 최고가 거래 · 신고가', '최고가 거래 TOP · 신고가 갱신', '국토교통부 아파트 매매 실거래가에서 뽑은 최근 최고가 거래와 신고가 갱신입니다.')}
      <div class="conv-wrap">
        <div class="conv-l"><div class="fbox"><div class="fbox-h"><b>최고가 거래 TOP</b><span>${prime ? prime.trades.length + '건' : ''}</span></div>
          <div class="flow-rows">${prime ? prime.trades.map((t) => `<div class="frow"><span class="mono">${esc(t.apt.slice(0, 1))}</span><div class="fm"><b>${esc(t.apt)} <span class="tagpill">${esc(String(t.region || '').split(' ').slice(-1)[0])}</span></b><small>${esc(t.date)} · ${t.area}㎡ · ${t.floor}층 · ${esc(t.umd || '')}</small></div><div class="fv">${eok(t.price_man, 1)}</div></div>`).join('') : '<p class="ax-empty">자료가 없습니다.</p>'}</div></div></div>
        <div class="conv-r"><div class="fbox"><div class="fbox-h"><b>신고가 갱신</b><span>${prime ? prime.highs.length + '건' : ''}</span></div>
          <div class="flow-rows">${prime ? prime.highs.map((t) => `<div class="frow"><span class="mono">${esc(t.apt.slice(0, 1))}</span><div class="fm"><b>${esc(t.apt)} <span class="tagpill up">+${Number(t.jump_pct).toFixed(1)}%</span></b><small>${esc(t.date)} · ${esc(t.region || '')} · 이전 최고 ${eok(t.prev_max_man, 1)}</small></div><div class="fv">${eok(t.price_man, 1)}</div></div>`).join('') : '<p class="ax-empty">자료가 없습니다.</p>'}</div></div></div>
      </div>
    </section>
  </div>`;
  // 사건 리스트
  const all = (rec && rec.all) || [];
  let curCat = '전체';
  function drawList() {
    const list = all.filter((e) => curCat === '전체' || e.category === curCat).slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.value || 0) - (a.value || 0))).slice(0, 40);
    const cnt = $('#reccnt', root); if (cnt) cnt.textContent = `${int(all.filter((e) => curCat === '전체' || e.category === curCat).length)}건 중 최근 40건`;
    $('#reclist', root).innerHTML = list.map((e) => `<div class="recrow"><time>${esc(e.date)}</time><span class="rk">${esc(e.category)} · ${esc(e.kind)}</span><div><b>${esc(e.title)}</b><small>${esc(e.sub || '')}</small></div>${e.url ? `<a class="ll" href="${esc(e.url)}" target="_blank" rel="noopener">원문 ↗</a>` : ''}</div>`).join('') || '<p class="ax-empty">사건이 없습니다.</p>';
  }
  drawList();
  $('#recfilters', root).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cat]'); if (!b) return;
    curCat = b.dataset.cat;
    $$('#recfilters button', root).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); });
    drawList();
  });
  return runBlocks(root, D);
}

/* =========================================================
   내 자산 페이지 (#/me) — 전용 마이페이지
   ========================================================= */
const ME_FEATURES = [
  ['01', '비공개 원장', '렛츠 통합 로그인 뒤에만 열리는 나만의 원장. 순자산·부채·런웨이를 한 화면에.', '본인만'],
  ['02', '자산 배분', '부동산 · 국내주식 · 해외주식 · 현금 · 금을 도넛과 비중 바로 봅니다.', '도넛'],
  ['03', '관심 단지 호가 추적', '관심 단지의 오늘 중위 호가와 실거래 갭 변동을 기록합니다.', '관심 단지'],
  ['04', '관심 종목', '52주 고점 대비 위치와 40일선 이탈을 확인합니다.', '확인'],
  ['05', '런웨이·연금 경고', '생활비 대비 런웨이 개월과 위험자산 비중을 점검합니다.', '경고'],
  ['06', '맞춤 리서치', '내 자산·내 동네 기준으로 다시 계산한 오늘의 환산.', '매일'],
];

export function meGateHtml() {
  return `<div class="v3c-page" data-page="me">
    <section class="sec wrap" style="padding-top:40px">
      ${secHead('내 자산 — 오늘 변화가 내 자산에 어떻게 닿나', '내 자산은 렛츠 통합 로그인 뒤에만 열립니다', '이 화면은 렛츠에셋 전용 비공개 원장입니다. 개인 자산·대출·보유 수량·실명·주소는 로그인한 본인에게만 보이며, 공개 페이지에는 어떤 개인 값도 담지 않습니다.')}
      <div class="me-gate">
        <div class="me-gate-main">
          <div class="me-lock" aria-hidden="true"><svg class="ic" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></div>
          <h3>통합 로그인으로 내 원장을 엽니다</h3>
          <p>로그인하면 이 기기와 계정에 저장된 관심 종목·관심 단지·거래 기록이 이어집니다. 지금은 아무 개인 자료도 표시하지 않습니다.</p>
          <div class="me-gate-acts">
            <button class="bt" type="button" data-lauth="login" id="me-login">렛츠 통합 로그인</button>
            <a class="bt gh" href="#/today">오늘 시장 먼저 보기</a>
          </div>
          <p class="sec-note in" id="me-login-hint">로그인 창이 열리지 않으면 페이지를 새로 고친 뒤 다시 눌러 주세요. 로그인 없이도 시장·공시·실거래는 모두 볼 수 있습니다.</p>
        </div>
        <div class="me-gate-side">
          <div class="fbox">
            <div class="fbox-h"><b>로그인하면 열리는 것</b><span>6가지</span></div>
            <div class="flow-rows">${ME_FEATURES.map(([i, t, d]) => `<div class="frow"><span class="mono">${i}</span><div class="fm"><b>${esc(t)}</b><small>${esc(d)}</small></div><div class="fv">${esc(d === '본인만' ? '' : '')}${esc(t === '비공개 원장' ? '🔒' : '')}</div></div>`).join('')}</div>
          </div>
        </div>
      </div>
    </section>
    <section class="sec wrap">
      ${secHead('내 자산 — 준비된 도구', '원장에서 쓸 수 있는 것', '')}
      <div class="mcards">${ME_FEATURES.map(([i, t, d, v]) => `<div class="mcard"><span class="mi">${i}</span><div class="mc-b"><b>${esc(t)}</b><p>${esc(d)}</p></div><span class="mv">${esc(v)}</span></div>`).join('')}</div>
    </section>
  </div>`;
}

export function isSignedIn() {
  const A = window.LetsAuth;
  return !!(A && A.token);
}

export function renderMeGate(root) {
  root.innerHTML = meGateHtml();
  const btn = $('#me-login', root);
  if (btn) btn.addEventListener('click', () => {
    if (window.LetsAuth && typeof window.LetsAuth.open === 'function') { try { window.LetsAuth.open('login'); return; } catch { /* 아래 전역 위임 */ } }
    // 계정 SDK가 전역 클릭 위임으로 로그인 창을 연다.
    const b = document.createElement('button'); b.setAttribute('data-lauth', 'login'); b.hidden = true; document.body.appendChild(b); b.click(); b.remove();
  });
}
