// 오늘 — "오늘 내 자산에 무슨 일이 있었나" (리뉴얼 1단계).
// 홈 섹션은 4개만: 오늘의 3가지 카드 · 내 관심 움직임(있을 때만) · 시장 스트립 · 오늘의 동네.
// 표는 홈에서 제거했고, 빈 섹션은 그리지 않는다. 수치는 전부 데이터에서 계산한다
// (자산 개수·종목 수 같은 하드코딩 수치 문자열 금지).
// 헤드라인 각도는 날짜 결정 규칙으로 돌린다.

import { snapshot, marketTemp, stories, reSummary, primeLand, imageIndex, intradaySnapshot, kstMarketOpen, intraFresh } from '../data.js';
import { sec, aptThumb } from '../ui.js';
import { spark } from '../lists.js';

import { n, pct, pctS, wonShort, dKr, esc, icon, MARKET_LABEL, tip } from '../fmt.js';
import { bigMovers } from '../calc.js';
import { watch } from '../store.js';

const STORY_KIND = { disclosure: '공시', land: '부동산', market: '시장', wealth: '부자', insider: '내부자' };
const TRADEABLE = new Set(['kr_stock', 'us_stock', 'kr_etf', 'etf', 'commodity', 'crypto']);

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
    sub: `최근 종가 ${n(c.ks.last, 2)} · 전일 대비 ${pct(c.ks.chg1d)}`,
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
    sub: `${n(c.count)}개 자산 중 20일 이동평균선 위에 있는 비중`,
  });
  cands.push({
    key: 'kospi',
    h1: `코스피 ${n(c.ks.last, 2)}, 전일 대비 ${pct(c.ks.chg1d)}.`,
    sub: c.lastD ? `${dKr(c.lastD)} 종가 기준` : '전일 종가 기준',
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
  const [snap, sto, summ, prime, intra] = await Promise.all([
    snapshot(),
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
    temp, lastD, count: (snap.items || []).length,
  });
  const dongne = pickDongne(summ, prime);

  /* 좋아요 종목 중 오늘 3% 이상 움직인 것 — 있을 때만 표시한다. */
  const liked = (watch.symbols || []).map((s) => (snap.items || []).find((i) => i.y === s.k)).filter(Boolean);
  const likedMoved = bigMovers(liked, 3).sort((a, b) => Math.abs(b.chg1d) - Math.abs(a.chg1d));

  const quoteTag = (i) => (i && i.quote_status === 'intraday' ? '장중' : '전일 종가');


  root.innerHTML = `
  <section class="hero">
    <div class="kick"><span>오늘 내 자산에 무슨 일이 있었나</span><span class="now">${esc(dKr(lastD))} · ${esc(snapAt)} 갱신 ${tip(`데이터는 매일 아침 최신화됩니다. 시장 수치는 전일 종가 기준입니다. 스냅샷은 Yahoo Finance 일봉과 네이버 증권 시가총액 상위를 씁니다.`, 'tip-r', '기준일')}</span></div>
    <h1>${esc(head.h1)}</h1>
    <p class="fresh">어제와 달라진 것 <b>${changedN}개</b> · 오늘 이야기 ${storiesToday.length}건 · 3% 이상 움직인 자산 ${(snap.items || []).filter((i) => Math.abs(i.chg1d || 0) >= 3).length}개</p>
    <p class="lede">선별 자산 ${(snap.items || []).length}개 가운데 <b>${upCount}개 상승</b>${mover ? ` · 가장 많이 오른 건 <b>${esc(mover.name)} ${pct(mover.chg1d)}</b>` : ''}${losers.length ? ` · 가장 많이 내린 건 <b>${esc(losers[0].name)} ${pct(losers[0].chg1d)}</b>` : ''}. ${esc(head.sub)}</p>
    ${intraOk && intraMovers.length >= 6 ? `<div class="like-strip">장중 움직임 <b>15분 지연 · ${intraAt} 수집</b> — 오른 쪽 ${intraMovers.slice(0, 3).map((i) => `<a href="#/s/${encodeURIComponent(i.y)}">${esc(i.name)} ${pct(i.chg)}</a>`).join(' · ')} / 내린 쪽 ${intraMovers.slice(-3).reverse().map((i) => `<a href="#/s/${encodeURIComponent(i.y)}">${esc(i.name)} ${pct(i.chg)}</a>`).join(' · ')}</div>`
      : mkt.any ? `<div class="like-strip">장중 시세 갱신 지연 — 지금은 전일 종가를 보여줍니다.</div>` : ''}
    <div class="hero-cta">
      <a class="cta-primary" href="#/hood">내 동네 부동산 보기 ${icon.arrow}</a>
      <a class="cta-ghost" href="#/watch">관심 종목 보기 ${icon.arrow}</a>
      
    </div>
  </section>

  ${storiesShown.length ? sec('01', '오늘의 3가지', storiesToday.length ? `${dKr(lastD)} · 오늘 이야기 ${storiesToday.length}건 중` : '최근 이야기', `
    <div class="today-cards">
      ${storiesShown.slice(0, 3).map((s) => `
        <article class="today-card">
          <span class="kind">${esc(STORY_KIND[s.kind] || '이야기')}</span>
          <p>${esc(s.title)}</p>
          <small>${esc(s.date === lastD ? '오늘' : dKr(s.date))}</small>
        </article>`).join('')}
    </div>
  `) : ''}

  ${liked.length ? sec('02', '내 관심 움직임', likedMoved.length ? `3% 이상 움직인 관심 종목 ${likedMoved.length}개` : '오늘은 큰 움직임이 없습니다', `
    <div class="move-list">
      ${liked.slice().sort((a, b) => Math.abs(b.chg1d || 0) - Math.abs(a.chg1d || 0)).slice(0, 5).map((i) => `
        <a class="move-row" href="#/s/${encodeURIComponent(i.y)}">
          <span class="nm">${esc(i.name)}</span>
          <span class="sub">${esc(MARKET_LABEL[i.group] || i.group || '')}</span>
          <b>${pctS(i.chg1d)}</b>
        </a>`).join('')}
    </div>
    <p class="toollinks"><a href="#/watch">관심 목록 보기 ${icon.arrow}</a></p>
  `) : ''}

  ${ks || usd ? sec('03', '시장 스트립', `${dKr(lastD)} · ${intraOk ? '장중' : '전일 종가'} 기준`, `
    <div class="sig strip">
      ${ks ? `<div><span class="k">코스피</span><span class="v">${ksIntra ? n(ksIntra.last, 2) : n(ks.last, 2)}</span><span class="d">${ksIntra ? `${pct(ksIntra.chg)} · 장중 · 15분 지연 · ${intraAt} 수집` : `${pct(ks.chg1d)} · ${quoteTag(ks)}`}</span></div>` : ''}
      <div><span class="k">시장 온도</span><span class="v">${Math.round(temp)}°</span><span class="d">${temp >= 75 ? '대부분의 자산이 20일선 위' : temp <= 25 ? '대부분의 자산이 20일선 아래' : '중립'}</span></div>
      ${usd ? `<div><span class="k">원/달러</span><span class="v">${usdIntra ? n(usdIntra.last, 2) : n(usd.last, 2)}</span><span class="d">${usdIntra ? `${pct(usdIntra.chg)} · 장중 · 15분 지연 · ${intraAt} 수집` : `${pct(usd.chg1d)} · ${quoteTag(usd)}`}</span></div>` : ''}
      ${mover ? `<div><span class="k">가장 많이 오른 자산</span><span class="v sm"><a href="#/s/${encodeURIComponent(mover.y)}">${esc(mover.name)}</a></span><span class="d">${pct(mover.chg1d)} · ${esc(moverLabel)}</span></div>` : ''}
      ${losers.length ? `<div><span class="k">가장 많이 내린 자산</span><span class="v sm"><a href="#/s/${encodeURIComponent(losers[0].y)}">${esc(losers[0].name)}</a></span><span class="d">${pct(losers[0].chg1d)} · ${esc(MARKET_LABEL[losers[0].group] || losers[0].group || '')}</span></div>` : ''}
    </div>
    <p class="toollinks"><a href="#/stocks/all">전 종목 보기 ${icon.arrow}</a> · <a href="#/capital">공시 보기 ${icon.arrow}</a></p>
  `) : ''}

  ${sec('01', '오늘 달라진 것', storiesToday.length ? `${dKr(lastD)} · ${storiesToday.length}건` : '오늘 새 이야기 없음 · 최근 이야기', `
    <div class="list">
      ${storiesShown.length ? storiesShown.map((s) => `
        <div class="row">
          <span class="dt">${esc(dShort(s.date))}</span>
          <span class="tt"><span class="kind">${esc(STORY_KIND[s.kind] || '이야기')}</span>${esc(s.title)}<small>${esc(s.date === lastD ? '오늘' : dKr(s.date))} </small></span>
        </div>`).join('') : empty('오늘 이야기가 아직 없습니다.')}
    </div>
    <p class="note" style="margin-top:12px">이야기는 공시·실거래가·시장·부자·내부자 데이터를 매일 모아서 만든 것입니다.</p>
  `)}

  ${dongne && dongne.region.n3 ? sec('04', '오늘의 동네', `${esc(dongne.region.name)} · ${esc(dongne.region.group_label || '')}`, `
    <div class="grid2">
      <div class="dn-thumb" data-dongne-thumb>${dongne.topHigh ? aptThumb(dongne.topHigh.code, dongne.topHigh.apt, 'lead', null) : ''}</div>
      <div>
        <div class="h3">${esc(dongne.region.name)}</div>
        <p class="note">최근 3개월 거래 <b>${n(dongne.region.n3 || 0)}건</b> · 84㎡ 중위 <b>${dongne.region.p84_3 ? wonShort(dongne.region.p84_3 * 1e4) : '—'}</b> · 평당 3개월 전년비 <b>${pct(dongne.region.ppy3_yoy)}</b> · 최근 거래 ${esc(dongne.region.last_trade || '—')}</p>
        ${dongne.sparkVals.length > 1 ? `<div style="margin-top:12px">${spark(dongne.sparkVals, { w: 320, h: 64 })}</div><p class="note">평당가 월별 추이 (${esc(dongne.series[0]?.ym || '')}–${esc(dongne.series[dongne.series.length - 1]?.ym || '')})</p>` : ''}
        ${dongne.topHigh ? `<p class="note" style="margin-top:10px">최근 30일 신고가 — <b>${esc(dongne.topHigh.apt)}</b> ${esc(dongne.topHigh.area || '')}㎡ ${wonShort((dongne.topHigh.price_man || 0) * 1e4)} (${esc(dongne.topHigh.date || '')})</p>` : ''}
        <p class="toollinks"><a href="#/hood/r/${encodeURIComponent(dongne.region.code)}">${esc(dongne.region.name)} 실거래가 보기 ${icon.arrow}</a></p>
      </div>
    </div>
    <p class="note" style="margin-top:12px">그날의 동네는 신고가·거래·가격 움직임을 점수화해 상위 5곳 중 날짜로 고릅니다. ${tip('신고가는 같은 단지·같은 면적의 과거 모든 거래보다 비싸게 팔린 경우입니다.', 'tip-r', '신고가란')}</p>
  `) : ''}

  ${sec('03', '오늘의 움직임', `${dKr(lastD)} · 전일 종가 기준`, `
    <div class="grid2 even">
      <div><div class="h3">가장 많이 오른 자산</div>${mv.up.length ? assetTable(mv.up.slice(0, 5)) : empty('오늘 오른 자산이 없습니다.')}</div>
      <div><div class="h3">가장 많이 내린 자산</div>${mv.down.length ? assetTable(mv.down.slice(0, 5)) : empty('오늘 내린 자산이 없습니다.')}</div>
    </div>
    <p class="note" style="margin-top:12px">163개 선별 자산(지수·ETF·주식·원자재·암호화폐·환율·금리) 가운데 전일 등락이 가장 큰 자산입니다. 전체 11,522개 종목은 아래 "ETF와 종목"에서 볼 수 있습니다.</p>
  `)}

  ${sec('04', '1년의 위치', ks ? `코스피 ${n(ks.last, 2)} · 고점 대비 ${offHi}` : '', `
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
    <p class="note" style="margin-top:12px">52주 위치는 52주 저점을 0, 고점을 100으로 본 자리입니다.</p>
  `)}
  `;
  /* 동네 썸네일 이미지 색인이 아직 안 왔으면, 도착하는 대로 썸네일만 다시 그린다. */
  if (dongne && dongne.topHigh) {
    imageIndex().then(() => {
      const el = root.querySelector('[data-dongne-thumb]');
      if (el && document.body.contains(el)) el.innerHTML = aptThumb(dongne.topHigh.code, dongne.topHigh.apt, 'lead', null);
    }).catch(() => {});
  }
}

