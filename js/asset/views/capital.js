// 자본·공시 — DART 기록을 원문 링크와 함께. 판단하지 않고 누가 사고팔았는지만 적는다.
import { disclosures, insiders, richList, lawyers, snapshot, interestsIndex, interestBrief, imageIndex } from '../data.js';
import { sec, bar, srcLink, empty, tag, avatar, setImgIndex } from '../ui.js';
import { n, pct, pctS, wonShort, dDot, dd, esc, icon, big } from '../fmt.js';

export async function render(root) {
  const [disc, ins, rich, law] = await Promise.all([
    disclosures().catch(() => null), insiders().catch(() => null),
    richList().catch(() => null), lawyers().catch(() => null),
  ]);
  const [ii, img] = await Promise.all([interestsIndex().catch(() => null), imageIndex().catch(() => null)]);
  setImgIndex(img);
  const ib = ii?.days?.length ? await interestBrief(ii.days[0].date).catch(() => null) : null;
  if (!disc) { root.innerHTML = '<div class="err"><b>공시 자료를 불러오지 못했습니다.</b></div>'; return; }

  const m5 = ins?.major_5pct || [];
  const it = ins?.insider || [];
  // 임원 본인의 매매(시장 신호)와 10% 이상·사실상 지배주주의 보유 변동(블록딜·지분 이전·기업 행위 포함)을 나눈다
  const isHolder = (t) => t.major_holder && t.major_holder !== '-';
  const traded = it.filter((t) => t.value_krw);
  const buys = traded.filter((t) => t.change > 0 && !isHolder(t));
  const sells = traded.filter((t) => t.change < 0 && !isHolder(t));
  const holderMoves = traded.filter(isHolder).sort((a, b) => Math.abs(b.value_krw) - Math.abs(a.value_krw));
  const holderNet = holderMoves.reduce((a, b) => a + b.value_krw, 0);
  const buySum = buys.reduce((a, b) => a + b.value_krw, 0);
  const sellSum = Math.abs(sells.reduce((a, b) => a + b.value_krw, 0));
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
    <div class="kick"><span>자본 · 공시</span><span class="now">공시 ${dDot(disc.updated_at.slice(0, 10))} ${disc.updated_at.slice(11, 16)} · DART</span></div>
    <h1 class="big">누가 사고,<br>누가 팔았나.</h1>
    <p class="lede">금융감독원 DART에 올라온 <b>${disc.items.length}건</b>의 공시, 최근 45일 <b>${it.length}건</b>의 임원·주요주주 매매,
      5% 대량보유 <b>${m5.length}건</b>을 원문 링크와 함께 모았습니다. 누가 옳았는지는 판단하지 않습니다.</p>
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

  ${ib ? `${sec('00', '이해관계 × 경제 흐름', `${dDot(ib.date)} 편 · 렛츠피플 관계 × DART`,
    `<div class="iteaser-wrap">
      <a class="iteaser" href="#/interests/${ib.date}">
        <span class="k">${esc(ib.theme.type_label)} · ${esc(ib.theme.label)}</span>
        <b>${esc(ib.title)}</b>
        <span class="d">${esc(ib.lede.replace(/<\/?b>/g, ''))}</span>
        <span class="go">관계망 보기 →</span>
      </a>
      <div class="iminibox">
        ${ib.graph.nodes.filter((x) => x.kind === 'person').slice(0, 4).map((p) => `<a class="iminichip" href="#/interests/${ib.date}">
          ${avatar(p.name, 'xs')}<b>${esc(p.name)}</b><i>${p.cap_krw ? wonShort(p.cap_krw) : esc(p.role || '관계')}</i></a>`).join('')}
        <p class="note">관계 ${ib.stats.edges}개 · 인물 ${ib.stats.people}명 · 매일 1편 자동 생성</p>
      </div>
    </div>`)}` : ''}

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
      <p class="note" style="margin-top:12px">5%를 넘으면 보유 목적·수량을 신고해야 합니다. ‘변동’은 직전 보고 대비 지분율 변화입니다.</p>`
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
      <td><span class="nm">${esc(t.corp)}</span><div class="sub">${esc(t.reporter)} · ${esc(t.major_holder)} · ${dDot(t.date)}</div></td>
      <td class="n r">${t.change > 0 ? '+' : '−'}${wonShort(Math.abs(t.value_krw))}</td>
      <td class="r">${srcLink(t.url, '')}</td></tr>`).join('')}</table>` : empty('주주 보유 변동 기록이 없습니다.')}
    <p class="note" style="margin-top:14px">10% 이상·사실상 지배주주의 보고는 시장 매매가 아니라 블록딜·특수관계인 간 지분 이전·상속·증여·기업 행위일 수 있어 <b>임원 매매와 합치지 않았습니다.</b> 값은 증감 주식 수에 전일 종가를 곱한 추정치입니다.</p>`)}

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
    <p class="note" style="margin-top:12px">${esc(rich?.method || '')}</p>`)}

  ${sec('05', '전관, 그리고 취업심사', lawC.judicial_people ? `판검사 경력 ${n(lawC.judicial_people)}명 · 로펌 확인 ${n(lawC.with_firm)}명` : '자료 없음',
    lawC.judicial_people ? `<div class="grid2">
      <div><h3 class="h3">로펌별 인원</h3>
        <table class="tbl mini">${(law.firms || []).slice(0, 8).map((f) => `<tr>
          <td><span class="nm">${esc(f.firm)}</span></td><td class="n r">${n(f.count)}명</td></tr>`).join('')}</table></div>
      <div><h3 class="h3">세는 기준</h3>
        <p class="note">${esc(law.definition || '')}</p>
        <p class="note" style="margin-top:10px">${(law.caveats || []).map((c) => '· ' + esc(c)).join('<br>')}</p>
        <p class="note" style="margin-top:10px">출처: ${(law.sources || []).map(esc).join(' · ')}</p></div>
    </div>
    <p class="note" style="margin-top:14px">부정·예우 여부는 판단하지 않습니다. 인사혁신처 취업심사 결과는 해외 IP 차단으로 자동 수집이 멈춰 있어 이 화면에 넣지 않았습니다. 1,367건 같은 문서 수치는 원천 게시판을 다시 확인해야 합니다.</p>`
      : empty('법조 경력 자료가 아직 없습니다.'))}

  <p class="note" style="padding:20px 0 30px">공시 ${disc.items.length}건 · 임원매매 ${it.length}건 · 5% ${m5.length}건 · 부자 ${people.length}명 · ${dDot(disc.updated_at.slice(0, 10))} 갱신. 모든 값은 DART 원문으로 돌아갈 수 있습니다.</p>`;
}
