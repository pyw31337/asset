// 내 좋아요 — 종목·ETF와 동네·단지를 한곳에. 브라우저(localStorage)에 저장되고 로그인하면 계정에도 남습니다.
import { snapshot, universe, reSummary, rentSummary, reApt, median, uniBase, dongStats } from '../data.js';
import { sec, star, empty, logo, aptThumb, btnDone, btnLoading } from '../ui.js?v=20261220a';
import { spark } from '../lists.js';
import { n, pctS, eok, dDot, esc, money, big, icon, cssv, tip } from '../fmt.js';
import { watch, saveWatch, toggleSymbol, toggleHood, toggleApt, sameSymbol, sameHood, sameApt } from '../store.js';
import { itemCur } from '../data.js';

export async function render(root) {
  const [snap, uni, sum, rent] = await Promise.all([snapshot(), universe(), reSummary().catch(() => null), rentSummary().catch(() => null)]);
  const rows = [];
  for (const s of watch.symbols) {
    const item = snap._idx.get(s.k) || snap._byCode.get(String(s.k).replace(/\.(KS|KQ)$/, '')) || null;
    const u = uni._rows.find((r) => r.k === s.k) || uni._byBase?.get(uniBase(s.k)) || null;
    const cur = item ? itemCur(item) : (u && (u.m === 'KOSPI' || u.m === 'KOSDAQ') ? 'KRW' : 'USD');
    rows.push({ ...s, item, u, cur, name: item?.name || u?.n || s.n, market: item?.group === 'etf' || u?.t === 'etf' ? (cur === 'KRW' ? '국내 ETF' : 'ETF') : (u?.m || (item && item.group === 'kr_stock' ? 'KOSPI' : '')) });
  }

  // 좋아요 단지 — 지역별로 한 번만 받는다
  const codes = [...new Set([...watch.apts.map((a) => a.code), ...watch.hoods.map((h) => h.code)])];
  const apts = {};
  await Promise.all(codes.map(async (c) => { apts[c] = await reApt(c).catch(() => null); }));
  const aptRows = watch.apts.map((a) => {
    const data = apts[a.code];
    const list = data?.[a.apt] || [];
    const prices = list.filter((r) => !r[4] && r[3] && r[1] >= 80 && r[1] <= 95).map((r) => r[3]);
    const last = list[list.length - 1];
    return { ...a, latest: last ? last[3] : null, date: last ? last[0] : null, med: prices.length >= 2 ? Math.round(median(prices)) : null, n: list.length };
  });

  const hoodRows = watch.hoods.map((h) => {
    const r = sum?.regions.find((x) => x.code === h.code) || null;
    const rr = rent?.regions.find((x) => x.code === h.code) || null;
    const st = h.umd ? dongStats(apts[h.code], h.umd) : { med84: null, last: null, n: 0 };
    return { ...h, region: r, ratio: rr?.ratio84, med84: st.med84, last: st.last, n: st.n };
  });

  const total = rows.length + hoodRows.length + aptRows.length;

  root.innerHTML = `
  <section class="hero">
    <div class="kick"><span>♥ 내 좋아요</span>${tip('이 브라우저에 저장됩니다. 로그인하면 계정에도 함께 저장됩니다.', 'tip-r', '저장 위치')}</div>
    <h1 class="big">${total ? `담아 둔 ${total}가지.` : '아직 담은 것이 없다.'}</h1>
    ${total ? '' : '<p class="lede">아직 담은 것이 없습니다.</p>'}
    <div class="sig">
      <div><span class="k">종목·ETF</span><span class="v"><span data-roll="${n(rows.length)}">0</span><small>개</small></span><span class="d">국내·미국·ETF</span></div>
      <div><span class="k">동네</span><span class="v"><span data-roll="${n(hoodRows.length)}">0</span><small>곳</small></span><span class="d">구·동 단위</span></div>
      <div><span class="k">단지</span><span class="v"><span data-roll="${n(aptRows.length)}">0</span><small>곳</small></span><span class="d">아파트</span></div>
    </div>
  </section>

  ${rows.length ? sec('01', '종목 · ETF', `${rows.length}개`,
    `<div class="tw"><table class="tbl">
      <thead><tr><th class="s"></th><th>이름</th><th class="r">현재</th><th class="r">1일</th><th class="r hide-s">1년</th><th class="r hide-m">시총</th><th class="spkcell">3개월</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td class="s">${star(true, `data-star="symbol" data-k="${esc(r.k)}" data-n="${esc(r.name)}" data-m="${esc(r.market)}"`, r.name)}</td>
        <td><div class="cellico">${logo(r.k, r.name)}<div class="tx"><a href="#/s/${encodeURIComponent(r.k)}"><span class="nm">${esc(r.name)}</span></a>
          <div class="sub">${esc(r.market || '')} · ${esc(uniBase(r.k))}</div></div></div></td>
        <td class="n r">${r.item ? money(r.item.last, r.cur) : (r.u ? money(r.u.p, r.cur) : '—')}</td>
        <td class="n r">${pctS(r.item?.chg1d ?? r.u?.c)}</td>
        <td class="n r hide-s">${r.item ? pctS(r.item.chg1y) : '—'}</td>
        <td class="dim r hide-m">${r.u && r.u.cap ? big(r.u.cap * (r.u.m === 'KOSPI' || r.u.m === 'KOSDAQ' ? 1e8 : 1e6), r.cur === 'KRW' ? 'KRW' : 'USD') : '—'}</td>
        <td class="spkcell">${r.item ? spark(r.item.spark, { w: 84, h: 24 }) : '—'}</td></tr>`).join('')}</tbody></table></div>`
    ) : ''}

  ${hoodRows.length ? sec('02', '동네', `${hoodRows.length}곳`,
    `<div class="tw"><table class="tbl">
      <thead><tr><th class="s"></th><th>동네</th><th class="r">84㎡ 중위</th><th class="r">전세가율</th><th class="r hide-m">최근 거래</th></tr></thead>
      <tbody>${hoodRows.map((h) => `<tr>
        <td class="s">${star(true, `data-star="hood" data-code="${h.code}" data-name="${esc(h.name)}" data-group="${esc(h.group || '')}" data-umd="${esc(h.umd || '')}"`, h.umd || h.name)}</td>
        <td><a href="#/hood/r/${h.code}${h.umd ? '/' + encodeURIComponent(h.umd) : ''}"><span class="nm">${esc(h.umd || h.name)}</span></a>
          <div class="sub">${esc(h.group || '')} ${esc(h.name)}</div></td>
        <td class="n r">${h.umd ? (h.med84 ? eok(h.med84) : '—') : (h.region ? eok(h.region.p84_3) : '—')}</td>
        <td class="dim r">${h.ratio ? n(h.ratio, 1) + '%' : '—'}</td>
        <td class="dim r hide-m">${dDot(h.last || h.region?.last_trade || '')}</td></tr>`).join('')}</tbody></table></div>`
    ) : ''}

  ${aptRows.length ? sec('03', '단지', `${aptRows.length}곳`,
    `<div class="tw"><table class="tbl">
      <thead><tr><th class="s"></th><th>단지</th><th class="r">최근 거래</th><th class="r">84㎡ 중위</th><th class="r hide-m">거래</th><th class="r hide-m">최근</th></tr></thead>
      <tbody>${aptRows.map((a) => `<tr>
        <td class="s">${star(true, `data-star="apt" data-code="${a.code}" data-region="${esc(a.region || '')}" data-apt="${esc(a.apt)}" data-umd="${esc(a.umd || '')}"`, a.apt)}</td>
        <td><div class="cellico">${aptThumb(a.code, a.apt, 'xs')}<div class="tx"><a href="#/hood/a/${a.code}/${encodeURIComponent(a.apt)}"><span class="nm">${esc(a.apt)}</span></a>
          <div class="sub">${esc(a.region || '')} ${esc(a.umd || '')}</div></div></div></td>
        <td class="n r">${a.latest ? eok(a.latest) : '—'}</td>
        <td class="dim r">${a.med ? eok(a.med) : '—'}</td>
        <td class="dim r hide-m">${n(a.n)}</td>
        <td class="dim r hide-m">${a.date ? dDot(a.date) : '—'}</td></tr>`).join('')}</tbody></table></div>`
    ) : ''}

  ${total === 0 ? `<section class="sec"><div class="empty">아직 담은 것이 없습니다.<br>
    <a href="#/today" style="border-bottom:1px solid var(--line-2)">오늘</a>에서 종목을, <a href="#/hood" style="border-bottom:1px solid var(--line-2)">내 동네</a>에서 동네·단지를 골라 ♥를 누르면 여기에 모입니다.</div></section>` : ''}

  ${rows.length > 1 ? `<p class="toollinks"><a href="compare.html?assets=${rows.slice(0, 6).map((r) => encodeURIComponent(r.k || r.y || '')).join(',')}&period=1y">좋아요 종목 비교 · 원화/달러 · CSV 내려받기 ${icon.arrow}</a></p>` : ''}
  <p class="toollinks"><button type="button" id="w-export" class="linkbtn">좋아요 내보내기(JSON)</button> · <button type="button" id="w-seed" class="linkbtn">관심 단지 목록 담기</button> · <label class="linkbtn">좋아요 가져오기<input type="file" id="w-import" accept="application/json" hidden></label></p>
  <p class="note" style="padding:20px 0 30px">♥ 좋아요는 이 브라우저에 저장되고, 로그인하면 렛츠 계정에도 남아 다른 기기와 이어집니다. 👍👎 취향 표시는 취향 분석에만 쓰입니다.</p>`;

  // 기기를 바꾸거나 브라우저 데이터를 지우기 전에 백업·복원할 수 있게
  root.querySelector('#w-export')?.addEventListener('click', (e) => {
    const blob = new Blob([JSON.stringify({ v: 1, watch }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `lets-asset-watch-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    btnDone(e.currentTarget, { resetAfter: 1600 }); // §32-9 체크로 끝내기
  });
  // 저장소의 관심 단지 목록(config/watch_apts.json)을 ♥로 한꺼번에 담는다. 이미 담은 단지는 건너뛴다.
  root.querySelector('#w-seed')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btnLoading(btn, true); // §32-8 버튼 안 로딩
    try {
      const j = await (await fetch('config/watch_apts.json', { cache: 'no-cache' })).json();
      let n = 0;
      for (const a of j.apts || []) {
        if (watch.apts.some((x) => sameApt(x, a))) continue;
        toggleApt({ code: a.code, apt: a.apt, umd: a.umd || '', region: a.region || '', q: a.q || '' });
        n++;
      }
      btnLoading(btn, false);
      btnDone(btn, { resetAfter: 1400 }); // §32-9
      (window.LDSC ? LDSC.toast : alert)(n ? `관심 단지 ${n}곳을 담았습니다.` : '이미 모두 담겨 있습니다.');
      if (n) setTimeout(() => location.reload(), 560);
    } catch { btnLoading(btn, false); (window.LDSC ? LDSC.toast : alert)('관심 단지 목록을 읽지 못했습니다.'); }
  });
  root.querySelector('#w-import')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      const w = j.watch || j;
      for (const k of ['symbols', 'hoods', 'apts']) if (Array.isArray(w[k])) { watch[k].length = 0; watch[k].push(...w[k]); }
      saveWatch();
      location.reload();
    } catch { (window.LDSC ? LDSC.toast : alert)('좋아요 파일을 읽지 못했습니다. 내보내기로 받은 JSON인지 확인해 주세요.'); }
  });
}
