// 오늘 — 매일 달라지는 홈.
// 개편(2026-12-12): 고정 2문장 헤드라인을 버리고 데이터에서 고른 "오늘의 한 가지 각도"를
// 날짜 결정 규칙으로 돌린다. 첫 화면은 "오늘 달라진 것" — 당일 이야기, 오늘의 동네,
// 오늘의 움직임, 좋아요 종목 움직임 순이다. 고점 비교는 "1년의 위치" 섹션으로 옮겼다.
// 기준: asset main + 기본기능 검수 A-03(탭 하이라이트 동기화) 포함.
// 주의: 이 파일은 기존 today.js 전체를 교체한다. index.html / data.js / 수집 워크플로는 건드리지 않는다.
import { snapshot, fxSeries, hist, insiders, disclosures, marketTemp, universe, stories, reSummary, primeLand, valueAt, shiftMonths, imageIndex, intradaySnapshot, kstMarketOpen, intraFresh } from '../data.js';
import { sec, srcLink, empty, logo, aptThumb, posBar } from '../ui.js';
import { spark, assetTable, topMovers } from '../lists.js';
import { chart } from '../chart.js';
import { n, pct, pctS, money, big, wonShort, dDot, dKr, dShort, esc, icon, MARKET_LABEL, tip } from '../fmt.js';
import { bigMovers } from '../calc.js';
import { watch } from '../store.js';

const CURATED = [
  { y: '^KS11', label: '코스피' }, { y: '^KQ11', label: '코스닥' }, { y: '^DJI', label: '다우존스' },
  { y: '^GSPC', label: 'S&P 500' }, { y: '^IXIC', label: '나스닥' }, { y: 'GC=F', label: '금' },
  { y: 'CL=F', label: 'WTI 유가' }, { y: 'BTC-USD', label: '비트코인' }, { y: '005930.KS', label: '삼성전자' },
  { y: '000660.KS', label: 'SK하이닉스' }, { y: 'NVDA', label: '엔비디아' },
];
const STORY_KIND = { disclosure: '공시', land: '부동산', market: '시장', wealth: '부자', insider: '내부자' };
const TRADEABLE = new Set(['kr_stock', 'us_stock', 'kr_etf', 'etf', 'commodity', 'crypto']);
const CHG_ROWS = [[1, '1개월', 'chg1m'], [3, '3개월', 'chg3m'], [6, '6개월', 'chg6m'], [12, '1년', 'chg1y']];
/* 두 값 사이의 변화율(%) — pct()는 이미 %인 값 하나만 받는다. */
const chgPct = (a, b) => (a === null || a === undefined || b === null || b === undefined || b === 0 ? null : (a - b) / Math.abs(b) * 100);

/* 날짜 결정 규칙: 같은 날에는 같은 각도, 날마다 바뀐다. */
function dayIndex(dateStr) {
  const d = new Date((dateStr || '').slice(0, 10) + 'T00:00:00+09:00');
  if (Number.isNaN(d.getTime())) return 0;
  return Math.floor(d.getTime() / 86400000);
}

/* 헤드라인 엔진 — 고정 템플릿 대신 후보 각도 중 날짜로 하나를 고른다.
   모든 문장은 데이터 값에서 직접 만든다. 논평·전망·투자 권유 문장은 넣지 않는다. */
function pickHeadline(c) {
  const cands = [];
  if (c.mover) cands.push({
    key: 'mover',
    h1: `오늘 가장 크게 움직인 건 ${c.mover.name}, ${pct(c.mover.chg1d)}.`,
    sub: `${c.mover.groupLabel} · 전일 종가 기준`,
  });
  if (c.streakDays >= 2) cands.push({
    key: 'streak',
    h1: `코스피 ${c.streakDays}거래일 연속 ${c.ks.chg1d >= 0 ? '상승' : '하락'}.`,
    sub: `최근 종가 ${money(c.ks.last, 'KRW')} · 전일 대비 ${pct(c.ks.chg1d)}`,
  });
  if (c.recordHighsToday > 0) cands.push({
    key: 'record',
    h1: `오늘 신고가 ${c.recordHighsToday}건 — 최고 ${c.recordTop.apt} ${wonShort(c.recordTop.price_man * 1e4)}.`,
    sub: `최근 30일 같은 단지·같은 면적보다 비싸게 팔린 거래`,
  });
  if (c.topStory) cands.push({
    key: 'story',
    h1: `${c.topStory.title}`,
    sub: `${STORY_KIND[c.topStory.kind] || '이야기'} · ${dKr(c.topStory.date)}`,
  });
  if (Math.abs(c.usdChg) >= 1) cands.push({
    key: 'fx',
    h1: `원/달러 ${c.usdChg >= 0 ? '상승' : '하락'} ${pct(c.usdChg)} — 원화 ${c.usdChg >= 0 ? '약세' : '강세'}.`,
    sub: `달러당 ${n(c.usdLast, 2)}원 · 전일 종가 기준`,
  });
  if (c.temp <= 25 || c.temp >= 75) cands.push({
    key: 'temp',
    h1: `시장 온도 ${Math.round(c.temp)}° — ${c.temp >= 75 ? '대부분의 자산이 20일선 위' : '대부분의 자산이 20일선 아래'}.`,
    sub: `163개 자산 중 20일 이동평균선 위에 있는 비중`,
  });
  cands.push({
    key: 'kospi',
    h1: `코스피 ${money(c.ks.last, 'KRW')}으로 마감, 전일 대비 ${pct(c.ks.chg1d)}.`,
    sub: `52주 고점과의 비교는 아래 "1년의 위치"에서`,
  });
  const pick = cands[dayIndex(c.lastD) % cands.length];
  return pick;
}

/* 오늘의 동네 — 시그널 점수 상위 5개 중 날짜로 하나를 고른다. */
function pickDongne(summary, prime) {
  const regions = (summary && summary.regions) || [];
  if (!regions.length) return null;
  const highs = ((prime && prime.record_highs_30d) || []).filter((r) => r && r.code);
  const highCount = {};
  for (const r of highs) highCount[r.code] = (highCount[r.code] || 0) + 1;
  const scored = regions.map((r) => ({
    r,
    score: (highCount[r.code] || 0) * 10 + (r.n3 || 0) / 10 + Math.abs(r.ppy3_yoy || 0),
  })).sort((a, b) => b.score - a.score).slice(0, 5);
  const pick = scored[dayIndex(summary.updated_at) % scored.length];
  const series = (summary.series && summary.series[pick.r.code]) || [];
  const sparkVals = series.map((s) => s.ppy).filter((v) => Number.isFinite(v));
  const topHigh = highs.filter((h) => h.code === pick.r.code).sort((a, b) => (b.price_man || 0) - (a.price_man || 0))[0] || null;
  return { region: pick.r, sparkVals, topHigh, series };
}

const usdOf = (snap) => (snap.items || []).find((i) => i.y === 'KRW=X' || i.y === 'USDKRW=X');

export async function render(root, route) {
  const [snap, fx, ins, disc, sto, summ, prime, intra] = await Promise.all([
    snapshot(), fxSeries(),
    insiders().catch(() => null), disclosures().catch(() => null),
    stories().catch(() => null), reSummary().catch(() => null), primeLand().catch(() => null),
    intradaySnapshot().catch(() => null),
  ]);
  /* 장중 값 — 장이 열려 있고 수집이 신선할 때만 쓴다. 아니면 전일 종가 그대로. */
  const mkt = kstMarketOpen();
  const intraOk = !!(intra && mkt.any && intraFresh(intra.updated_at));
  const intraOf = (y) => (intraOk ? intra._idx.get(y) || null : null);
  const intraAt = intraOk ? (intra.updated_at || '').slice(11, 16) : '';
  const ksIntra = intraOf('^KS11');
  const usdIntra = intraOf('KRW=X');
  const intraMovers = intraOk
    ? (snap.items || []).filter((i) => TRADEABLE.has(i.group) && intra._idx.has(i.y) && Number.isFinite(intra._idx.get(i.y).chg))
      .map((i) => ({ name: i.name, y: i.y, chg: intra._idx.get(i.y).chg }))
      .sort((a, b) => b.chg - a.chg)
    : [];
  const ks = (snap.items || []).find((i) => i.y === '^KS11');
  const usd = usdOf(snap);
  const temp = marketTemp(snap).temp ?? 0;
  const lastD = snap.asof || (ks && ks.asof) || '';
  const snapAt = (snap.updated_at || '').replace('T', ' ').slice(0, 16);
  const gainers = (snap.items || []).filter((i) => Number.isFinite(i.chg1d)).sort((a, b) => b.chg1d - a.chg1d);
  const mover = gainers.filter((i) => TRADEABLE.has(i.group))[0] || null;
  const moverLabel = mover ? (MARKET_LABEL[mover.group] || mover.group) : '';
  const upCount = (snap.items || []).filter((i) => (i.chg1d || 0) > 0).length;
  const losers = gainers.slice().reverse();
  const streakDays = Math.abs(ks && ks.streak ? ks.streak : 0);
  const highs = (prime && prime.record_highs_30d) || [];
  const recordHighsToday = highs.filter((h) => h && h.date === lastD).length;
  const recordTop = highs.filter((h) => h && h.date === lastD).sort((a, b) => (b.price_man || 0) - (a.price_man || 0))[0]
    || highs.slice().sort((a, b) => (b.price_man || 0) - (a.price_man || 0))[0] || null;
  const storiesToday = ((sto && sto.stories) || []).filter((s) => s.date === lastD).sort((a, b) => (b.score || 0) - (a.score || 0));
  const storiesShown = storiesToday.length ? storiesToday.slice(0, 5)
    : ((sto && sto.stories) || []).slice().sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 5);
  const changedN = storiesToday.length
    + (snap.items || []).filter((i) => Math.abs(i.chg1d || 0) >= 3).length
    + recordHighsToday;
  const head = pickHeadline({
    ks, mover: mover ? { ...mover, groupLabel: moverLabel } : null,
    streakDays, recordHighsToday, recordTop,
    topStory: storiesToday[0] || null,
    usdChg: usd ? usd.chg1d : 0, usdLast: usd ? usd.last : null,
    temp, lastD,
  });
  const dongne = pickDongne(summ, prime);

  /* 좋아요 종목 중 오늘 3% 이상 움직인 것 — 있을 때만 표시한다. */
  const liked = (watch.symbols || []).map((s) => (snap.items || []).find((i) => i.y === s.k)).filter(Boolean);
  const likedMoved = bigMovers(liked, 3).sort((a, b) => Math.abs(b.chg1d) - Math.abs(a.chg1d));

  const quoteTag = (i) => (i && i.quote_status === 'intraday' ? '장중' : '전일 종가');
  const offHi = ks ? pct(ks.offhi52) : '—';
  const mdd = ks ? ks.mdd1y : null;

  const mv = topMovers(snap.items || [], 5);
  const sig = [];
  if (ins && ins.major_5pct) sig.push({ kind: '공시', label: `5% 대량보유 ${ins.major_5pct.length}건`, href: '#/capital', meta: '최근 공시' });
  if (ins && ins.insider) sig.push({ kind: '매수', label: `임원·주주 매매 ${ins.insider.length}건`, href: '#/capital', meta: '최근 공시' });
  if (disc && disc.items) sig.push({ kind: '공시', label: `DART 공시 ${disc.items.length}건`, href: '#/capital', meta: '오늘' });
  if (gainers.length) {
    sig.push({ kind: '상승', label: `${gainers[0].name} ${pct(gainers[0].chg1d)}`, href: `#/s/${encodeURIComponent(gainers[0].y)}`, meta: '가장 많이 오른 자산' });
    sig.push({ kind: '하락', label: `${losers[0].name} ${pct(losers[0].chg1d)}`, href: `#/s/${encodeURIComponent(losers[0].y)}`, meta: '가장 많이 내린 자산' });
  }
  if (ks) sig.push({ kind: '추세', label: `코스피 20일선 ${pct(ks.dma20)}`, href: '#/today', meta: '추세' });

  root.innerHTML = `
  <section class="hero">
    <div class="kick"><span>오늘 · 시장</span><span class="now">${esc(dKr(lastD))} · ${esc(snapAt)} 갱신 ${tip(`데이터는 매일 아침 최신화됩니다. 시장 수치는 전일 종가 기준입니다. 스냅샷은 Yahoo Finance 일봉과 네이버 증권 시가총액 상위를 씁니다.`, 'tip-r', '기준일')}</span></div>
    <h1>${esc(head.h1)}</h1>
    <p class="fresh">어제와 달라진 것 <b>${changedN}개</b> · 오늘 이야기 ${storiesToday.length}건 · 3% 이상 움직인 자산 ${(snap.items || []).filter((i) => Math.abs(i.chg1d || 0) >= 3).length}개</p>
    <p class="lede">오늘 163개 자산 가운데 <b>${upCount}개 상승</b>${mover ? ` · 가장 많이 오른 건 <b>${esc(mover.name)} ${pct(mover.chg1d)}</b>` : ''}${losers.length ? ` · 가장 많이 내린 건 <b>${esc(losers[0].name)} ${pct(losers[0].chg1d)}</b>` : ''}. ${esc(head.sub)}</p>
    ${likedMoved.length ? `<div class="like-strip">♥ 좋아요한 종목 중 <b>${likedMoved.length}개</b>가 오늘 3% 넘게 움직였습니다 — ${likedMoved.slice(0, 3).map((i) => `<a href="#/s/${encodeURIComponent(i.y)}">${esc(i.name)} ${pct(i.chg1d)}</a>`).join(' · ')} <a href="#/watch">관심 목록 보기 ${icon.arrow}</a></div>` : ''}
    <div class="sig">
      <div><span class="k">코스피</span><span class="v">${ksIntra ? money(ksIntra.last, 'KRW') : ks ? money(ks.last, 'KRW') : '—'}</span><span class="d">${ksIntra ? `${pct(ksIntra.chg)} · 장중 · 15분 지연 · ${intraAt} 수집` : ks ? `${pct(ks.chg1d)} · ${quoteTag(ks)}` : ''}</span></div>
      <div><span class="k">시장 온도</span><span class="v">${Math.round(temp)}°</span><span class="d">${temp >= 75 ? '대부분의 자산이 20일선 위' : temp <= 25 ? '대부분의 자산이 20일선 아래' : '중립'}</span></div>
      <div><span class="k">원/달러</span><span class="v">${usdIntra ? n(usdIntra.last, 2) : usd ? n(usd.last, 2) : '—'}</span><span class="d">${usdIntra ? `${pct(usdIntra.chg)} · 장중 · 15분 지연 · ${intraAt} 수집` : usd ? `${pct(usd.chg1d)} · ${quoteTag(usd)}` : ''}</span></div>
    </div>
    ${intraOk && intraMovers.length >= 6 ? `<div class="like-strip">장중 움직임 <b>15분 지연 · ${intraAt} 수집</b> — 오른 쪽 ${intraMovers.slice(0, 3).map((i) => `<a href="#/s/${encodeURIComponent(i.y)}">${esc(i.name)} ${pct(i.chg)}</a>`).join(' · ')} / 내린 쪽 ${intraMovers.slice(-3).reverse().map((i) => `<a href="#/s/${encodeURIComponent(i.y)}">${esc(i.name)} ${pct(i.chg)}</a>`).join(' · ')}</div>`
      : mkt.any ? `<div class="like-strip">장중 시세 갱신 지연 — 지금은 전일 종가를 보여줍니다.</div>` : ''}
    <div class="hero-cta">
      <a class="cta-primary" href="#/hood">내 동네 부동산 보기 ${icon.arrow}</a>
      <a class="cta-ghost" href="#/watch">관심 종목 보기 ${icon.arrow}</a>
      <a class="cta-ghost" href="#/search">종목·단지 검색 ${icon.arrow}</a>
    </div>
  </section>

  ${sec('01', '오늘 달라진 것', storiesToday.length ? `${dKr(lastD)} · ${storiesToday.length}건` : '오늘 새 이야기 없음 · 최근 이야기', `
    <div class="list">
      ${storiesShown.length ? storiesShown.map((s) => `
        <a class="row" href="#/record">
          <span class="dt">${esc(dShort(s.date))}</span>
          <span class="tt"><span class="kind">${esc(STORY_KIND[s.kind] || '이야기')}</span>${esc(s.title)}<small>${esc(s.date === lastD ? '오늘' : dKr(s.date))} · 자세히는 기록에서</small></span>
          <span class="vv">${icon.arrow}</span>
        </a>`).join('') : empty('오늘 이야기가 아직 없습니다.')}
    </div>
    <p class="note" style="margin-top:12px">이야기는 공시·실거래가·시장·부자·내부자 데이터를 매일 모아서 만든 것입니다. ${srcLink('#/record', '기록 전체 보기')}</p>
  `)}

  ${dongne ? sec('02', '오늘의 동네', `${esc(dongne.region.name)} · ${esc(dongne.region.group_label || '')}`, `
    <div class="grid2">
      <div class="dn-thumb" data-dongne-thumb>${dongne.topHigh ? aptThumb(dongne.topHigh.code, dongne.topHigh.apt, 'lead', null) : `<div class="empty">지도 썸네일이 아직 없습니다.</div>`}</div>
      <div>
        <div class="h3">${esc(dongne.region.name)}</div>
        <p class="note">최근 3개월 거래 <b>${n(dongne.region.n3 || 0)}건</b> · 84㎡ 중위 <b>${dongne.region.p84_3 ? wonShort(dongne.region.p84_3 * 1e4) : '—'}</b> · 평당 3개월 전년비 <b>${pct(dongne.region.ppy3_yoy)}</b> · 최근 거래 ${esc(dongne.region.last_trade || '—')}</p>
        ${dongne.sparkVals.length > 1 ? `<div style="margin-top:12px">${spark(dongne.sparkVals, { w: 320, h: 64 })}</div><p class="note">평당가 월별 추이 (${esc(dongne.series[0]?.ym || '')}–${esc(dongne.series[dongne.series.length - 1]?.ym || '')})</p>` : ''}
        ${dongne.topHigh ? `<p class="note" style="margin-top:10px">최근 30일 신고가 — <b>${esc(dongne.topHigh.apt)}</b> ${esc(dongne.topHigh.area || '')}㎡ ${wonShort((dongne.topHigh.price_man || 0) * 1e4)} (${esc(dongne.topHigh.date || '')})</p>` : ''}
        <p class="toollinks"><a href="#/hood/r/${encodeURIComponent(dongne.region.code)}">${esc(dongne.region.name)} 실거래가 보기 ${icon.arrow}</a></p>
      </div>
    </div>
    <p class="note" style="margin-top:12px">그날의 동네는 신고가·거래·가격 움직임을 점수화해 상위 5곳 중 날짜로 고릅니다. 썸네일이 없는 단지는 사진으로 대신합니다. ${tip('신고가는 같은 단지·같은 면적의 과거 모든 거래보다 비싸게 팔린 경우입니다.', 'tip-r', '신고가란')}</p>
  `) : ''}

  ${sec('03', '오늘의 움직임', `${dKr(lastD)} · 전일 종가 기준`, `
    <div class="grid2 even">
      <div><div class="h3">가장 많이 오른 자산</div>${mv.up.length ? assetTable(mv.up.slice(0, 5)) : empty('오늘 오른 자산이 없습니다.')}</div>
      <div><div class="h3">가장 많이 내린 자산</div>${mv.down.length ? assetTable(mv.down.slice(0, 5)) : empty('오늘 내린 자산이 없습니다.')}</div>
    </div>
    <p class="note" style="margin-top:12px">163개 선별 자산(지수·ETF·주식·원자재·암호화폐·환율·금리) 가운데 전일 등락이 가장 큰 자산입니다. 전체 11,522개 종목은 아래 "ETF와 종목"에서 볼 수 있습니다.</p>
  `)}

  ${sec('04', '1년의 위치', ks ? `코스피 ${money(ks.last, 'KRW')} · 고점 대비 ${offHi}` : '', `
    <div class="grid2">
      <div>
        <div id="kospi-chart"></div>
        <p class="note">고점은 2026년 6월 22일 9,114.55입니다. 차트는 일봉 기준입니다.</p>
      </div>
      <div>
        <table class="tbl mini">
          <tbody>
            <tr><td>52주 고점</td><td class="n r">${ks ? money(ks.hi52, 'KRW') : '—'}</td><td class="dim r">${ks ? dDot(ks.asof) : ''}</td></tr>
            <tr><td>52주 저점</td><td class="n r">${ks ? money(ks.lo52, 'KRW') : '—'}</td><td class="dim r"></td></tr>
            <tr><td>20일선</td><td class="n r">${ks ? money(ks.ma20, 'KRW') : '—'}</td><td class="dim r">${ks ? pct(ks.dma20) : ''}</td></tr>
            <tr><td>60일선</td><td class="n r">${ks ? money(ks.ma60, 'KRW') : '—'}</td><td class="dim r">${ks ? pct(ks.dma60) : ''}</td></tr>
            <tr><td>200일선</td><td class="n r">${ks ? money(ks.ma200, 'KRW') : '—'}</td><td class="dim r">${ks ? pct(ks.dma200) : ''}</td></tr>
            <tr><td>RSI(14일)</td><td class="n r">${ks ? n(ks.rsi14, 1) : '—'}</td><td class="dim r">${ks && ks.rsi14 >= 70 ? '과열' : ks && ks.rsi14 <= 30 ? '침체' : '중립'}</td></tr>
            <tr><td>1년 최대낙폭</td><td class="n r">${mdd === null || mdd === undefined ? '—' : pct(mdd)}</td><td class="dim r"></td></tr>
          </tbody>
        </table>
      </div>
    </div>
  `, 'kospi-sec')}

  ${sec('05', '달러로 번 돈, 원화로 남은 돈', usd ? `원/달러 ${n(usd.last, 2)}원` : '', `
    <div class="grid2">
      <div>
        <table class="tbl mini">
          <tbody>
            ${CHG_ROWS.map(([m, label, field]) => {
              const fxThen = fx && fx.rows ? valueAt(fx.rows, shiftMonths(lastD, m)) : null;
              const usdChg = (usd && fxThen) ? chgPct(usd.last, fxThen) : null;
              return `<tr><td>${label}</td><td class="n r">${ks ? pctS(ks[field]) : '—'}</td><td class="dim r">원/달러 ${usdChg === null ? '—' : pctS(usdChg)}</td></tr>`;
            }).join('')}
          </tbody>
        </table>
        <p class="note">코스피 수익률은 원화 기준, 원/달러는 같은 기간의 환율 움직임입니다.</p>
      </div>
      <div>
        <div class="h3">1,000만원의 1년</div>
        <p class="note">코스피에 1,000만원을 넣었다면, 1년 뒤 <b>${ks ? money(10000000 * (1 + (ks.chg1y || 0) / 100), 'KRW') : '—'}</b>입니다. 원/달러가 ${usd ? pctS(usd.chg1y) : '—'} 움직인 것을 감안하면, 달러로 환산한 수익률은 다릅니다.</p>
      </div>
    </div>
  `)}

  ${sec('06', '오늘의 시그널', `${sig.length}개`, `
    <div class="list">
      ${sig.length ? sig.map((s) => `
        <a class="row" href="${esc(s.href)}">
          <span class="dt">${esc(s.meta || '')}</span>
          <span class="tt"><span class="kind">${esc(s.kind)}</span>${esc(s.label)}</span>
          <span class="vv">${icon.arrow}</span>
        </a>`).join('') : empty('오늘 시그널이 없습니다.')}
    </div>
  `)}

  ${sec('07', 'ETF와 종목', '선별 163개 · 전체 11,522개', `
    <div class="boardhead"><div class="chips" data-tabs>
      <button type="button" data-tab="kr_etf" class="on">국내 ETF</button>
      <button type="button" data-tab="etf">미국 ETF</button>
      <button type="button" data-tab="kr_stock">국내 주식</button>
      <button type="button" data-tab="us_stock">미국 주식</button>
    </div></div>
    <div data-board></div>
    <p class="cov-note">여기에 보이는 것은 시가총액 상위 선별 목록입니다. 전체 상장 종목 11,522개(KOSPI 2,491 · KOSDAQ 1,836 · NASDAQ 3,999 · NYSE 2,755 · AMEX 441)는 각 탭 아래의 "전체 보기"에서 볼 수 있습니다. 일봉 차트는 선별 종목만 수집합니다. ${tip('전 종목 목록은 매일 아침 네이버 증권에서 받아옵니다. 가격은 전일 종가 기준입니다.', 'tip-r', '전체 종목이란')}</p>
  `, 'assets-sec')}

  ${sec('08', '주요 자산 온도표', '52주 위치', `
    <div class="tw"><table class="tbl assets">
      <thead><tr><th class="rankcell"></th><th>자산</th><th class="r">52주 위치</th><th class="r">1일</th><th class="r">1년</th><th class="r">스파크</th></tr></thead>
      <tbody>
        ${CURATED.map((c) => {
          const it = (snap.items || []).find((i) => i.y === c.y);
          if (!it) return '';
          const pos = it.offhi52 === null || it.offhi52 === undefined ? null : 100 + it.offhi52;
          return `<tr class="arow">
            <td class="rankcell">${logo(it.y, it.name)}</td>
            <td><a href="#/s/${encodeURIComponent(it.y)}"><span class="nm">${esc(it.name)}</span></a><div class="sub">${esc(c.label)}</div></td>
            <td class="r">${pos === null ? '—' : posBar(pos)}</td>
            <td class="n r">${pctS(it.chg1d)}</td>
            <td class="n r">${pctS(it.chg1y, 1)}</td>
            <td class="r">${it.spark ? spark(it.spark, { w: 90, h: 26 }) : '—'}</td>
          </tr>`;
        }).join('')}
      </tbody>
    </table></div>
    <p class="note" style="margin-top:12px">52주 위치는 52주 저점을 0, 고점을 100으로 본 자리입니다. ${srcLink('#/cross', '자산 비교 보기')}</p>
  `)}
  `;
  mountToday(root, snap, fx, ks, usd);
  mountAssetBoard(root, snap);
  /* 동네 썸네일 이미지 색인이 아직 안 왔으면, 도착하는 대로 썸네일만 다시 그린다. */
  if (dongne && dongne.topHigh) {
    imageIndex().then(() => {
      const el = root.querySelector('[data-dongne-thumb]');
      if (el && document.body.contains(el)) el.innerHTML = aptThumb(dongne.topHigh.code, dongne.topHigh.apt, 'lead', null);
    }).catch(() => {});
  }
}

export function mountToday(root, snap, fx, ks, usd) {
  const el = root.querySelector('#kospi-chart');
  if (!el || !ks) return;
  hist('^KS11').then((h) => {
    if (!h || !h.rows || !h.rows.length) { el.innerHTML = empty('코스피 차트 자료가 없습니다.'); return; }
    chart(el, { key: 'today-kospi', series: h.rows, height: 260, fmtV: (v) => n(v, 0), source: 'Yahoo Finance 일봉', marks: [{ d: ks.asof, v: ks.hi52, label: '52주 고점 ' + n(ks.hi52, 0) }] });
  }).catch(() => { el.innerHTML = empty('코스피 차트 자료를 불러오지 못했습니다.'); });
}

const UNI_MARKET = {
  kr_etf: { markets: ['KOSPI', 'KOSDAQ'], type: 'etf', label: '국내 ETF' },
  etf: { markets: ['NASDAQ', 'NYSE', 'AMEX'], type: 'etf', label: '미국 ETF' },
  kr_stock: { markets: ['KOSPI', 'KOSDAQ'], type: 'stock', label: '국내 주식' },
  us_stock: { markets: ['NASDAQ', 'NYSE', 'AMEX'], type: 'stock', label: '미국 주식' },
};
const UNI_PAGE = 20;
let uniCache = null;
let uniLoading = null;

function uniKey(r) {
  if (!r) return '';
  return (r.m === 'KOSPI' || r.m === 'KOSDAQ') ? r.k + (r.m === 'KOSPI' ? '.KS' : '.KQ') : r.k;
}
function loadUniverse() {
  if (uniCache) return Promise.resolve(uniCache);
  if (uniLoading) return uniLoading;
  uniLoading = universe().then((u) => { uniCache = u; return u; }).catch((e) => { uniLoading = null; throw e; });
  return uniLoading;
}

/* 종목 보드 — A-03: 탭 하이라이트는 실제 그려지는 탭과 동기화한다. */
export function mountAssetBoard(root, snap) {
  const secEl = root.querySelector('.assets-sec');
  if (!secEl) return;
  const tabs = secEl.querySelector('[data-tabs]');
  const board = secEl.querySelector('[data-board]');
  if (!tabs || !board) return;
  const first = tabs.querySelector('[data-tab]')?.dataset.tab || 'kr_etf';
  let current = first;
  let uniMode = false;
  let uniShown = 0;
  let uniRows = [];

  const paint = (g) => {
    uniMode = false;
    current = g;
    tabs.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === g));
    const items = (snap.items || []).filter((i) => i.group === g);
    board.innerHTML = `
      ${items.length ? assetTable(items) : empty('이 그룹의 종목이 없습니다.')}
      <p class="note" style="margin-top:10px">선별 ${items.length}개 · <button type="button" class="linklike" data-uni="${g}">전체 목록 보기</button></p>`;
    const btn = board.querySelector('[data-uni]');
    if (btn) btn.addEventListener('click', () => paintUniverse(g));
  };
  const paintUniverse = (g) => {
    uniMode = true;
    current = g;
    tabs.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === g));
    const spec = UNI_MARKET[g];
    board.innerHTML = `<p class="note">전체 목록을 불러오는 중입니다…</p>`;
    loadUniverse().then((u) => {
      if (!uniMode || current !== g) return;
      uniRows = u._rows.filter((r) => spec.markets.includes(r.m) && r.t === spec.type)
        .sort((a, b) => (b.cap || 0) - (a.cap || 0));
      uniShown = 0;
      paintUniversePage(g);
    }).catch(() => {
      if (!uniMode || current !== g) return;
      board.innerHTML = empty('전체 목록을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.');
    });
  };
  const paintUniversePage = (g) => {
    const spec = UNI_MARKET[g];
    const slice = uniRows.slice(0, uniShown + UNI_PAGE);
    uniShown = slice.length;
    const snapByKey = {};
    for (const i of (snap.items || [])) snapByKey[i.y] = i;
    board.innerHTML = `
      <div class="tw"><table class="tbl assets">
        <thead><tr><th class="rankcell"></th><th>종목</th><th class="r">현재</th><th class="r">1일</th><th class="r">시총</th></tr></thead>
        <tbody>
          ${slice.map((r) => {
            const key = uniKey(r);
            const it = snapByKey[key];
            return `<tr class="arow">
              <td class="rankcell">${logo(key, r.n)}</td>
              <td><a href="#/s/${encodeURIComponent(key)}"><span class="nm">${esc(r.n)}</span></a><div class="sub">${esc(r.m)} · ${esc(r.k)}${it ? '' : ' · 일봉 미수집'}</div></td>
              <td class="n r">${r.p === null || r.p === undefined ? '—' : money(r.p, (r.m === 'KOSPI' || r.m === 'KOSDAQ') ? 'KRW' : 'USD')}</td>
              <td class="n r">${pctS(r.c)}</td>
              <td class="n r">${r.cap ? big(r.cap * (r.m === 'KOSPI' || r.m === 'KOSDAQ' ? 1e8 : 1e6), (r.m === 'KOSPI' || r.m === 'KOSDAQ') ? 'KRW' : 'USD') : '—'}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table></div>
      <p class="note" style="margin-top:10px">${esc(spec.label)} 전체 ${n(uniRows.length)}개 중 ${n(uniShown)}개 · 시총순 · <button type="button" class="linklike" data-more="${g}">더 보기</button> · <button type="button" class="linklike" data-back="${g}">선별 목록으로</button></p>`;
    const more = board.querySelector('[data-more]');
    if (more) more.addEventListener('click', () => paintUniversePage(g));
    const back = board.querySelector('[data-back]');
    if (back) back.addEventListener('click', () => paint(g));
  };
  tabs.querySelectorAll('[data-tab]').forEach((b) => {
    b.addEventListener('click', () => paint(b.dataset.tab));
  });
  paint(first);
}
