// 홈 — 시장 한눈에 · 투자지표 · 부동산 소식. 개인 자산·관심 목록은 마이페이지에서만 보인다.
import { esc, n, pct, tone, snapshot, universe, curOf, reSummary, eok, ago, isKR, dDot } from '../core.js';
import { spark } from '../chart.js';
import { quoteCard, px } from '../ui.js';

const HEAD = ['^KS11', '^KQ11', '^GSPC', '^IXIC', 'KRW=X', 'GC=F', 'CL=F', 'BTC-USD'];

function movers(uni, mk) {
  const base = uni._rows.filter((r) => r.t === 'stock' && r.p && r.c !== null && (mk === 'KR' ? isKR(r.m) : !isKR(r.m)));
  const top = base.sort((a, b) => (b.cap || 0) - (a.cap || 0)).slice(0, mk === 'KR' ? 300 : 400);
  const up = [...top].sort((a, b) => b.c - a.c).slice(0, 5); const dn = [...top].sort((a, b) => a.c - b.c).slice(0, 5);
  const row = (r) => `<a class="rowlink" href="#/s/${encodeURIComponent(r.k)}"><div class="grow"><span class="nm">${esc(r.n)}</span><span class="meta">${esc(r.k.replace(/\..*$/, ''))} · ${esc(r.m)}</span></div><div class="r"><b>${px(r.p, isKR(r.m) ? 'KRW' : 'USD')}</b><br><span class="${tone(r.c)}">${pct(r.c)}</span></div></a>`;
  return `<div class="grid g2"><div><p class="sub" style="font-weight:700;margin-bottom:2px">상승 TOP 5</p><div class="rows">${up.map(row).join('')}</div></div><div><p class="sub" style="font-weight:700;margin-bottom:2px">하락 TOP 5</p><div class="rows">${dn.map(row).join('')}</div></div></div>`;
}

export async function render(root) {
  const [snap, uni, re] = await Promise.all([snapshot(), universe(), reSummary().catch(() => null)]);
  const heads = HEAD.map((k) => snap._idx.get(k)).filter(Boolean);
  const regs = re ? [...re.regions].filter((r) => r.p84_3 && r.n3 >= 30 && r.ppy3_yoy !== null).sort((a, b) => b.ppy3_yoy - a.ppy3_yoy) : [];
  root.innerHTML = `<div class="page">
    <div class="page-hd"><div><h1>오늘의 자산</h1><p class="mob-hide">${dDot(String(snap.updated_at).slice(0, 10))} 기준 · ${esc(ago(snap.fetched_at || snap.updated_at))} 갱신</p></div></div>
    <div class="ticker" aria-label="주요 시세">${heads.map((it) => `<a class="tk" href="#/i/${encodeURIComponent(it.y)}"><b>${esc(it.name)}</b><span class="v">${curOf(it) ? px(it.last, curOf(it)) : n(it.last, 2)}</span><span class="c ${tone(it.chg1d)}">${pct(it.chg1d)}</span></a>`).join('')}</div>
    <section class="block"><div class="sec-hd"><h2>시장 움직임</h2><div class="seg" id="mvseg" role="tablist"><button class="on" data-mk="KR" type="button">국내 대형주</button><button data-mk="US" type="button">미국 대형주</button></div></div><div class="card" id="mv">${movers(uni, 'KR')}</div><p class="note" style="margin-top:8px">시가총액 상위 종목 중 오늘 등락률 기준. 수집: 네이버 증권.</p></section>
    <section class="block"><div class="sec-hd"><h2>투자지표</h2><a href="#/indicators">전체 지표 →</a></div>
      <div class="qgrid">${['GC=F', 'SI=F', 'CL=F', 'KRW=X', '^TNX', 'BTC-USD'].map((k) => snap._idx.get(k)).filter(Boolean).map((it) => quoteCard(it, spark(it.spark, { w: 70, h: 26 }))).join('')}</div></section>
    <section class="block"><div class="sec-hd"><h2>부동산 — 평당가가 오르는 지역</h2><a href="#/realty">지도에서 보기 →</a></div>
      ${regs.length ? `<div class="card"><div class="scroll-x"><table class="tbl"><thead><tr><th>지역</th><th>84㎡ 중위(3개월)</th><th>평당가 1년 변화</th><th class="hide-m">3개월 거래</th></tr></thead><tbody>${regs.slice(0, 8).map((r) => `<tr class="click" onclick="location.hash='#/realty?c=${r.code}'"><td><span class="nm">${esc(r.group_label)} ${esc(r.name)}</span></td><td>${eok(r.p84_3)}</td><td class="${tone(r.ppy3_yoy)}">${pct(r.ppy3_yoy, 1)}</td><td class="hide-m">${n(r.n3)}건</td></tr>`).join('')}</tbody></table></div><p class="note" style="margin-top:8px">국토교통부 실거래가(공공데이터포털) · 해제 거래 제외 · 거래 30건 이상 지역만.</p></div>` : '<div class="empty">실거래 요약을 아직 받지 못했습니다.</div>'}
    </section></div>`;
  const mv = root.querySelector('#mv');
  root.querySelector('#mvseg').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mk]'); if (!b) return;
    root.querySelectorAll('#mvseg button').forEach((x) => x.classList.toggle('on', x === b));
    mv.innerHTML = movers(uni, b.dataset.mk);
  });
}
