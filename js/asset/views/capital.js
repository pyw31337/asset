// 자본·공시 — DART 기록을 원문 링크와 함께. 판단하지 않고 누가 사고팔았는지만 적는다.
import { disclosures, insiders, richList, lawyers, snapshot, imageIndex, secFilings } from '../data.js';
import { sec, bar, srcLink, empty, tag, avatar, logo, setImgIndex } from '../ui.js?v=20261220a';
import { splitInsiders } from '../calc.js';
import { n, pct, pctS, wonShort, dDot, dd, esc, icon, big, tip } from '../fmt.js';

export async function render(root) {
  const [disc, ins, rich, law] = await Promise.all([
    disclosures().catch(() => null), insiders().catch(() => null),
    richList().catch(() => null), lawyers().catch(() => null),
  ]);
  const sf = await secFilings().catch(() => null);
  const img = await imageIndex().catch(() => null);
  setImgIndex(img);
  if (!disc) { root.innerHTML = '<div class="err"><b>공시 자료를 불러오지 못했습니다.</b></div>'; return; }

  const m5 = ins?.major_5pct || [];
  const it = ins?.insider || [];
  // 임원 본인의 매매(시장 신호)와 10% 이상·지배주주 보유 변동(블록딜·지분 이전·기업 행위 포함)을 나눈다
  const { buys, sells, holders: holderMoves0, buySum, sellSum, holderNet } = splitInsiders(it);
  const holderMoves = [...holderMoves0].sort((a, b) => Math.abs(b.value_krw) - Math.abs(a.value_krw));
  const net = buySum - sellSum;
  const newM5 = [...m5].sort((a, b) => (b.pct_change || 0) - (a.pct_change || 0));
  const topBuy = [...buys].sort((a, b) => b.value_krw - a.value_krw).slice(0, 7);
  const topSell = [...sells].sort((a, b) => a.value_krw - b.value_krw).slice(0, 7);
  const tags = {};
  for (const d of disc.items) tags[d.tag] = (tags[d.tag] || 0) + 1;
  const tagRows = Object.entries(tags).sort((a, b) => b[1] - a[1]);
  const tagMax = tagRows[0]?.[1] || 1;
  const people = rich?.people || [];
  const top8 = people.slice(0, 8);
  const richest = people[0];
  const lawC = law?.counts || {};

  root.innerHTML = `
  <section class="hero">
    <div class="kick"><span>자본 · 공시</span>${tip(`공시 ${dDot(disc.updated_at.slice(0, 10))} ${disc.updated_at.slice(11, 16)} · DART`, 'tip-r', '자료 기준일')}</div>
    <h1 class="big">누가 사고, 누가 팔았나.</h1>
    <div class="sig q4">
      <div><span class="k">5% 대량보유</span><span class="v">${n(m5.length)}<small>건</small></span>
        <span class="d">신규·증가 ${m5.filter((x) => x.pct_change > 0).length} · 감소 ${m5.filter((x) => x.pct_change < 0).length}</span></div>
      <div><span class="k">임원·주주 매매</span><span class="v">${n(it.length)}<small>건</small></span>
        <span class="d">임원 매수 ${buys.length} · 매도 ${sells.length} · 주주 변동 ${holderMoves.length} (45일)</span></div>
      <div><span class="k">임원 순매수 (추정)</span><span class="v">${net >= 0 ? '+' : ''}${wonShort(net)}</span>
        <span class="d">매수 ${wonShort(buySum)} · 매도 ${wonShort(sellSum)} · 주주 보유 변동 ${holderNet >= 0 ? '+' : ''}${wonShort(holderNet)} 별도</span></div>
      <div><span class="k">상장주식 부자</span><span class="v">${n(people.length)}<small>명</small></span>
        <span class="d">${richest ? `1위 ${esc(richest.name)} ${wonShort(richest.value_krw)}` : '—'}</span></div>
    </div>
  </section>


  ${sec('01', '5%를 새로 넘은 자리', `최근 ${dDot(m5[m5.length - 1]?.date || '')} – ${dDot(m5[0]?.date || '')} · 변동 큰 순`,
    m5.length ? `<div class="tw"><table class="tbl flow">
      <thead><tr><th>회사</th><th>보고자</th><th class="r">지분</th><th class="r hide-m">변동</th><th class="r hide-m">사유</th><th class="r"></th></tr></thead>
      <tbody>${newM5.slice(0, 10).map((x) => `<tr>
        <td><span class="nm">${esc(x.corp)}</span><div class="sub">${esc(x.code)} · ${dDot(x.date)}<span class="only-m"> · ${pct(x.pct_change, 2)}p</span></div></td>
        <td data-l="보고자">${esc(x.reporter)}</td>
        <td class="n r" data-l="지분">${n(x.pct, 2)}%</td>
        <td class="n r hide-m" data-l="변동">${pct(x.pct_change, 2)}p</td>
        <td class="dim r hide-m" style="max-width:220px;white-space:normal" data-l="사유">${esc((x.reason || '').slice(0, 40))}</td>
        <td class="r" data-l="원문">${srcLink(x.url, 'DART')}</td></tr>`).join('')}</tbody></table></div>
      <div style="margin-top:10px">${tip('5%를 넘으면 보유 목적·수량을 신고해야 합니다. ‘변동’은 직전 보고 대비 지분율 변화입니다.', 'tip-d', '5% 보고 기준')}</div>`
      : empty('5% 대량보유 공시가 아직 없습니다.') )}

  ${sec('02', '임원은 어디로', '최근 45일 · 임원 본인의 매매 · 증감 주식 수 × 전일 종가(추정)',
    `<div class="grid2 even">
      <div><h3 class="h3">많이 산 곳</h3>
        ${topBuy.length ? `<table class="tbl mini">${topBuy.map((t) => `<tr>
          <td><div class="nmrow">${avatar(t.reporter, 'xs')}<div><span class="nm">${esc(t.corp)}</span><div class="sub">${esc(t.reporter)} · ${dDot(t.date)}</div></div></div></td>
          <td class="n r">${wonShort(t.value_krw)}</td>
          <td class="r">${srcLink(t.url, '')}</td></tr>`).join('')}</table>` : empty('매수 기록이 없습니다.')}</div>
      <div><h3 class="h3">많이 판 곳</h3>
        ${topSell.length ? `<table class="tbl mini">${topSell.map((t) => `<tr>
          <td><div class="nmrow">${avatar(t.reporter, 'xs')}<div><span class="nm">${esc(t.corp)}</span><div class="sub">${esc(t.reporter)} · ${dDot(t.date)}</div></div></div></td>
          <td class="n r">${wonShort(t.value_krw)}</td>
          <td class="r">${srcLink(t.url, '')}</td></tr>`).join('')}</table>` : empty('매도 기록이 없습니다.')}</div>
    </div>
    <h3 class="h3" style="margin-top:30px">주요주주 보유 변동 <small class="dim">매매가 아닐 수 있음</small></h3>
    ${holderMoves.length ? `<table class="tbl mini">${holderMoves.slice(0, 6).map((t) => `<tr>
      <td><div class="nmrow">${logo(null, t.corp)}<div><span class="nm">${esc(t.corp)}</span><div class="sub">${esc(t.reporter)} · ${esc(t.major_holder)} · ${dDot(t.date)}</div></div></div></td>
      <td class="n r">${t.change > 0 ? '+' : '−'}${wonShort(Math.abs(t.value_krw))}</td>
      <td class="r">${srcLink(t.url, '')}</td></tr>`).join('')}</table>` : empty('주주 보유 변동 기록이 없습니다.')}
    <div style="margin-top:12px">${tip('10% 이상·사실상 지배주주의 보고는 시장 매매가 아니라 블록딜·특수관계인 간 지분 이전·상속·증여·기업 행위일 수 있어 임원 매매와 합치지 않았습니다. 값은 증감 주식 수에 전일 종가를 곱한 추정치입니다.', 'tip-d', '임원 매매 집계 기준')}</div>`)}

  ${sec('03', '공시의 구성', `최근 ${disc.items.length}건`,
    `<div class="tw"><table class="tbl">
      ${tagRows.map(([t, c]) => `<tr><td style="width:190px"><span class="nm">${esc(t)}</span></td>
        <td style="width:52%">${bar(c, tagMax)}</td><td class="n r">${n(c)}</td></tr>`).join('')}
    </table></div>
    <h3 class="h3" style="margin-top:30px">최근 공시</h3>
    <div>${disc.items.slice(0, 12).map((d) => `<div class="disc">
      <span class="dt">${dd(d.date)}</span>
      <span class="tt">${tag(d.tag)}${esc(d.corp)} <small>${esc(d.report)}${d.filer ? ' · ' + esc(d.filer) : ''}</small></span>
      <span class="lnk">${srcLink(d.url, '원문')}</span></div>`).join('')}</div>`)}

  ${sec('04', '상장주식 부자', `${rich?.companies_covered ? n(rich.companies_covered) + '개 회사 정기보고서 · ' : ''}상장주식만, ${dDot(rich?.updated_at?.slice(0, 10) || '')} 종가`,
    `<div class="tw"><table class="tbl">
      <thead><tr><th>순위</th><th>이름</th><th>대표 보유</th><th class="r">평가액</th><th class="r hide-m">전일</th></tr></thead>
      <tbody>${top8.map((p, i) => `<tr>
        <td class="dim">${i + 1}</td>
        <td><div class="nmrow">${avatar(p.name, 'xs')}<div><span class="nm">${esc(p.name)}</span><div class="sub">${p.homonym_risk ? '동명이인 위험' : ''}</div></div></div></td>
        <td>${esc(p.top_corp || '')}</td>
        <td class="n r">${wonShort(p.value_krw)}</td>
        <td class="dim r hide-m">${p.chg1d_pct === null || p.chg1d_pct === undefined ? '' : pct(p.chg1d_pct, 2)}</td></tr>`).join('')}</tbody>
    </table></div>
`)}

  ${sec('05', '전관, 그리고 취업심사', lawC.judicial_people ? `판검사 경력 ${n(lawC.judicial_people)}명 · 로펌 확인 ${n(lawC.with_firm)}명` : '자료 없음',
    lawC.judicial_people ? `<table class="tbl mini">${(law.firms || []).slice(0, 8).map((f) => `<tr>
        <td><span class="nm">${esc(f.firm)}</span></td><td class="n r">${n(f.count)}명</td></tr>`).join('')}</table>
    <div style="margin-top:10px">${tip(`세는 기준: ${law.definition || ''} ${(law.caveats || []).join(' ')}`.trim(), 'tip-d', '세는 기준')}${tip(`출처: ${(law.sources || []).join(' · ')}`, 'tip-d', '출처')}</div>`
      : empty('법조 경력 자료가 아직 없습니다.'))}
  ${secSection(sf)}
  `;
  wireSec(root);
}

/* 미국 SEC 공시 — 시가총액 상위 일반주의 최근 주요 서식(10-K·10-Q·8-K 등). 자료가 없으면 구역 자체를 그리지 않는다. */
const SEC_KIND = [['all', '전체'], ['annual', '연간·분기 보고서'], ['event', '수시 공시'], ['holder', '지분·주총']];
const SEC_OF = { '10-K': 'annual', '10-Q': 'annual', '20-F': 'annual', '8-K': 'event', '6-K': 'event', 'S-1': 'event', 'DEF 14A': 'holder', 'SC 13D': 'holder', 'SC 13G': 'holder', 'SC 13D/A': 'holder', 'SC 13G/A': 'holder' };
const SEC_NAME = { '10-K': '연간 보고서', '10-Q': '분기 보고서', '20-F': '연간 보고서(외국 기업)', '8-K': '수시 보고', '6-K': '수시 보고(외국 기업)', 'S-1': '증권 신고서', 'DEF 14A': '주주총회 안건', 'SC 13D': '5% 지분 보유', 'SC 13G': '5% 지분 보유', 'SC 13D/A': '5% 지분 변경', 'SC 13G/A': '5% 지분 변경' };
function secUrl(cik, acc, doc) { return `https://www.sec.gov/Archives/edgar/data/${cik}/${String(acc).replace(/-/g, '')}/${doc}`; }
function secRows(sf, kind) {
  return (sf.feed || []).filter((f) => kind === 'all' || SEC_OF[f[3]] === kind).slice(0, 40).map(([date, tk, name, form, acc, doc, cik, , key]) => `<div class="disc">
      <span class="dt">${dd(date)}</span>
      <span class="tt">${tag(form)}<a href="#/s/${encodeURIComponent(key)}">${esc(name)}</a> <small>${esc(tk)} · ${esc(SEC_NAME[form] || form)}</small></span>
      <span class="lnk">${srcLink(secUrl(cik, acc, doc), 'SEC 원문')}</span></div>`).join('');
}
function secSection(sf) {
  if (!sf || !(sf.feed || []).length) return '';
  return sec('06', '미국 SEC 공시', `${esc(sf.universe)} · 최근 ${sf.window_days}일 · 접수일 ${dDot((sf.updated_at || '').slice(0, 10))} 수집`,
    `<div class="chips" id="sec-kind">${SEC_KIND.map(([k, l]) => `<button type="button" data-k="${k}" class="${k === 'all' ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="sec-rows">${secRows(sf, 'all')}</div>
    <div class="rt-fine" style="margin-top:10px">${tip('SEC EDGAR가 접수한 서식입니다. 제목만 옮기고 해석은 붙이지 않습니다. 시가총액 상위 일반주만 다루며 ETF와 소형주는 빠져 있습니다.', 'tip-d', '범위')}</div>`);
}
function wireSec(root) {
  const bar = root.querySelector('#sec-kind');
  if (!bar) return;
  secFilings().then((sf) => {
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-k]');
      if (!b) return;
      bar.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      root.querySelector('#sec-rows').innerHTML = secRows(sf, b.dataset.k) || '<p class="note">이 종류의 공시가 없습니다.</p>';
    });
  }).catch(() => {});
}
