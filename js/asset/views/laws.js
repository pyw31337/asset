// 부동산 법안 — 역대 부동산 관련 법안을 분야·정부·부처·상태로 걸러 보고, 법안별 타임라인과
// 개정이유·처벌 조항·계도기간·관련 판례를 한 화면에서 확인한다. 원장은 렛츠로(law)의 부동산 법안 원장.
import { lawIndex, lawDetail, lawVotes, krDate, lawUrl, newsUrl, CAT_HINT, STATUS_TONE } from '../lawsdata.js?v=20261219b';
import { empty, errBox, btnDone, btnLoading, flipOpen, rollNumbers, skel } from '../ui.js?v=20261220a';
import { esc, icon, tip, n } from '../fmt.js?v=20261219b';

const PAGE = 40;
const STATUS_F = [['', '상태 전체'], ['live', '공포·시행'], ['passed', '가결·공포 대기'], ['hold', '계류'], ['end', '종료']];
const SPECIAL_F = [['', '특별법 전체'], ['1', '특별법만'], ['0', '일반법만']];
const SORT_F = [['recent', '최근 활동순'], ['propose', '발의일순'], ['eff', '시행일순'], ['name', '이름순']];

const S = {
  q: '', cat: '', gov: '', ministry: '', minister: '', status: '', special: '', sort: 'recent',
  shown: PAGE, openNo: '', pendingNo: '',
};

// 화면에 그린 법안(색인 행) — 상세를 열 때 번호로 다시 찾는다.
const shownRows = new Map();

const statusKey = (st) => (st === '공포·시행' ? 'live' : st === '가결·공포 대기' ? 'passed' : st === '계류' ? 'hold' : st === '종료(폐기·철회)' ? 'end' : '');

export async function render(root, route = {}) {
  let idx;
  try {
    idx = await lawIndex();
  } catch (e) {
    root.innerHTML = `<section class="hero"><div class="kick"><span>부동산 · 법안</span></div>
      <h1 class="big">부동산 법안 원장</h1></section>${errBox(e)}`;
    return;
  }
  if (route.cat && idx.cats.some(([c]) => c === route.cat)) S.cat = route.cat;
  if (route.q) S.q = route.q;
  if (route.no) { S.pendingNo = route.no; }

  const stats = statsOf(idx);
  const stamp = idx.generatedAt ? krDate(idx.generatedAt) : '—';
  root.innerHTML = `
    <section class="hero lw-hero">
      <div class="kick"><span>내 동네 · 부동산 · 법안</span>${tip(`렛츠로 부동산 법안 원장 ${n(idx.count)}건(기준 ${stamp}). 발의·가결·공포·시행과 개정이유·처벌 조항·관련 판례를 함께 싣습니다.`, 'tip-r', '자료 기준일과 출처')}</div>
      <div class="dtitle" style="margin-top:12px"><h1>부동산 법안 원장</h1></div>
      <p class="lead" style="margin-top:12px">전세·재건축·세금·청약·건축 허가까지, <b>내 집과 내 돈에 닿는 법</b>이 지금 어디까지 왔는지 봅니다. 발의에서 시행까지 단계와 날짜를 그대로 싣고, 법안마다 원문과 관련 사건으로 넘어갈 수 있습니다.</p>
      <div class="rt-sig lw-sig">
        <div><span class="k">역대 법안</span><span class="v" data-roll="${n(idx.count)}">0</span><span class="d">국회 의안정보 · 법령정보센터</span></div>
        <div><span class="k">공포·시행</span><span class="v" data-roll="${n(stats.live)}">0</span><span class="d">법이 된 법안</span></div>
        <div><span class="k">계류 중</span><span class="v" data-roll="${n(stats.hold)}">0</span><span class="d">국회 심사 중</span></div>
        <div><span class="k">가결 대기</span><span class="v" data-roll="${n(stats.passed)}">0</span><span class="d">본회의 통과 · 공포 전</span></div>
        <div><span class="k">최근 30일 발의</span><span class="v" data-roll="${n(stats.recent)}">0</span><span class="d">아직 심사 중</span></div>
      </div>
    </section>
    <div id="lw-body"></div>`;
  const body = root.querySelector('#lw-body');
  body.innerHTML = `
    <section class="sec lw-sec lw-gov">
      <div class="sh"><span class="no">01</span><h2>정부별 부동산 입법 연혁</h2><span class="meta">특별법 중 공포·시행된 법안 · 정부를 누르면 아래 목록이 좁혀집니다</span></div>
      <div class="v4-govwrap"><div class="v4-govline" data-govline>${govLine(idx)}</div></div>
    </section>
    <section class="sec lw-sec">
      <div class="sh"><span class="no">02</span><h2>법안 찾기</h2><span class="meta">${n(idx.count)}건 · 분야 ${idx.cats.length}개</span></div>
      <div class="lw-f">
        <label class="search lw-q"><svg class="ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>
          <input type="search" data-f="q" placeholder="법안·부처·장관 찾기" aria-label="법안 검색" value="${esc(S.q)}" autocomplete="off"></label>
        <div class="chips lw-cats" data-cats>
          <button type="button" data-cat="" class="${S.cat ? '' : 'on'}">분야 전체<span class="count">${n(idx.count)}</span></button>
          ${idx.cats.map(([c, k]) => `<button type="button" data-cat="${esc(c)}" class="${S.cat === c ? 'on' : ''}">${esc(c)}<span class="count">${n(k)}</span></button>`).join('')}
        </div>
        <div class="lw-frow">
          <label class="lw-sel"><span>정부</span><select data-f="gov">${opts([['', '전체 정부'], ...idx.govs], S.gov)}</select></label>
          <label class="lw-sel"><span>소관부처</span><select data-f="ministry">${opts([['', '전체 부처'], ...idx.ministries], S.ministry)}</select></label>
          <label class="lw-sel"><span>장관</span><select data-f="minister">${opts([['', '전체 장관'], ...idx.ministers], S.minister)}</select></label>
          <label class="lw-sel"><span>상태</span><select data-f="status">${opts(STATUS_F, S.status)}</select></label>
          <label class="lw-sel"><span>특별법</span><select data-f="special">${opts(SPECIAL_F, S.special)}</select></label>
          <label class="lw-sel"><span>정렬</span><select data-f="sort">${opts(SORT_F, S.sort)}</select></label>
        </div>
        <div class="lw-sum" data-sum></div>
        <button type="button" class="v4-csv" data-csv>현재 목록 CSV 내려받기</button>
      </div>
      <div class="lw-focus" data-focus hidden></div>
      <div class="lw-list" data-list aria-live="polite">${skel(4, { title: false })}</div>
    </section>`;
  const list = body.querySelector('[data-list]');
  const sumEl = body.querySelector('[data-sum]');
  const focusEl = body.querySelector('[data-focus]');

  const apply = () => {
    const rows = filter(idx);
    sumEl.innerHTML = rows.length
      ? `<b data-roll="${n(rows.length)}">0</b>건${S.q ? ` · ‘${esc(S.q)}’ 검색` : ''}${S.cat ? ` · ${esc(S.cat)}` : ''}${S.minister ? ` · ${esc(S.minister)} 장관` : ''}${S.status ? ` · ${esc(statusLabelOf(S.status))}` : ''}${S.special === '1' ? ' · 특별법만' : S.special === '0' ? ' · 일반법만' : ''}`
      : '조건에 맞는 법안이 없습니다';
    rollNumbers(sumEl);
    body.querySelectorAll('[data-gov]').forEach((b) => b.classList.toggle('on', !!S.gov && b.dataset.gov === S.gov));
    drawRows(list, rows);
  };

  body.addEventListener('click', (e) => {
    const gv = e.target.closest('[data-gov]');
    if (gv) {
      S.gov = S.gov === gv.dataset.gov ? '' : gv.dataset.gov;
      const sel = body.querySelector('select[data-f="gov"]'); if (sel) sel.value = idx.govs.some(([g]) => g === S.gov) ? S.gov : '';
      S.shown = PAGE; S.openNo = ''; apply(); return;
    }
    if (e.target.closest('[data-csv]')) { downloadCsv(filter(idx)); btnDone(e.target.closest('[data-csv]'), { resetAfter: 1600 }); return; }
    const chip = e.target.closest('[data-cat]');
    if (chip) {
      S.cat = chip.dataset.cat;
      body.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('on', b === chip));
      S.shown = PAGE; S.openNo = ''; apply(); return;
    }
    if (e.target.closest('[data-more]')) { S.shown += PAGE; apply(); return; }
    const retry = e.target.closest('[data-shard-retry]');
    if (retry) { btnLoading(retry, true); toggleDetail(list, retry.dataset.shardRetry, true); return; }
    const row = e.target.closest('[data-no]');
    if (row) {
      const no = row.dataset.no;
      const opening = S.openNo !== no;
      /* §32-2 그 자리에서 펼치기 — 누른 법안 행의 자리에서 상세가 이어서 펼쳐진다 */
      if (opening) flipOpen(row, () => { toggleDetail(list, no); return list.querySelector('.lw-det'); });
      else toggleDetail(list, no);
    }
  });
  body.addEventListener('input', (e) => {
    const f = e.target.closest('[data-f="q"]');
    if (!f) return;
    clearTimeout(body._qt);
    body._qt = setTimeout(() => { S.q = f.value.trim(); S.shown = PAGE; S.openNo = ''; apply(); }, 200);
  });
  body.addEventListener('change', (e) => {
    const f = e.target.closest('select[data-f]');
    if (!f) return;
    S[f.dataset.f] = f.value;
    S.shown = PAGE; S.openNo = '';
    apply();
  });

  apply();

  // ?no=로 들어온 법안(배너·공유 링크) — 목록 위에 그 법안만 펼쳐 보여 준다.
  if (S.pendingNo) {
    const no = S.pendingNo; S.pendingNo = '';
    const fact = idx.byNo.get(no);
    if (fact) showFocus(focusEl, fact);
  }
}

function showFocus(el, fact) {
  el.hidden = false;
  el.innerHTML = `<div class="lw-focus-h"><span>알림에서 연 법안</span><button type="button" data-focus-close>닫기</button></div><div class="lw-focus-b">${skel(3, { title: false })}</div>`;
  // 배너·공유 링크로 들어왔으면 그 법안이 바로 보이게 — 머리말(고정 높이)만큼 띄운다.
  try {
    const top = el.getBoundingClientRect().top + window.scrollY - 150;
    window.scrollTo(0, Math.max(0, top));
  } catch { /* 이동 실패는 화면을 막지 않는다 */ }
  el.querySelector('[data-focus-close]').addEventListener('click', () => {
    el.hidden = true;
    el.innerHTML = '';
    if (location.hash.includes('no=')) history.replaceState(null, '', '#/hood/laws');
  });
  lawDetail(fact.no).then((d) => {
    const box = el.querySelector('.lw-focus-b');
    if (!box) return;
    if (!d) {
      box.innerHTML = `<p class="note">이 법안의 상세 자료가 아직 원장에 없습니다. <a href="${lawUrl(fact.no)}" target="_blank" rel="noopener">렛츠로에서 원문 보기 ↗</a></p>`;
      return;
    }
    box.innerHTML = detailHTML(fact, d);
  }).catch(() => {
    const box = el.querySelector('.lw-focus-b');
    if (box) box.innerHTML = '<p class="note">상세를 불러오지 못했습니다. 잠시 후 다시 열어 주세요.</p>';
  });
}

function opts(list, cur) {
  return list.map(([v, label]) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(label)}</option>`).join('');
}

function cssEscape(s) { return String(s).replace(/["\\]/g, '\\$&'); }

function statusLabelOf(key) {
  return { live: '공포·시행', passed: '가결·공포 대기', hold: '계류', end: '종료' }[key] || key;
}

const GOV_ORDER = ['전두환', '노태우', '김영삼', '김대중', '노무현', '이명박', '박근혜', '문재인', '윤석열', '이재명'];
const govBase = (g) => String(g || '').replace(/\(.*$/, '').trim();

// 정부별 연혁 — 그 정부 때 발의된 법안 가운데 '공포·시행된 특별법'을 최근 공포순으로 둘만 보여 준다(이름은 원장 그대로).
function govLine(idx) {
  const by = new Map();
  for (const r of idx.rows) {
    const b = govBase(r.gov);
    if (!b) continue;
    if (!by.has(b)) by.set(b, { n: 0, live: 0, sp: [] });
    const o = by.get(b);
    o.n += 1;
    if (r.status === '공포·시행') { o.live += 1; if (r.special) o.sp.push(r); }
  }
  const order = [...by.keys()].sort((a, b) => {
    const ia = GOV_ORDER.findIndex((g) => a.startsWith(g)); const ib = GOV_ORDER.findIndex((g) => b.startsWith(g));
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  return order.map((b) => {
    const o = by.get(b);
    const top = o.sp.sort((x, y) => String(y.prom || y.propose).localeCompare(String(x.prom || x.propose))).slice(0, 2);
    const full = idx.govs.map(([g]) => g).find((g) => g === b) || b;
    return `<button type="button" class="v4-gov" data-gov="${esc(full)}">
      <b>${esc(b)}</b>
      ${top.map((r) => `<span>${esc(r.short || r.name)}</span>`).join('') || '<span class="none">시행된 특별법 없음</span>'}
      <small>법안 ${n(o.n)} · 시행 ${n(o.live)}</small></button>`;
  }).join('');
}

const csvCell = (v) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
function downloadCsv(rows) {
  const head = ['의안번호', '법안명', '분야', '정부', '소관부처', '장관', '상태', '발의일', '본회의', '공포일', '시행일', '특별법', '원문'];
  const lines = [head.join(',')].concat(rows.map((r) => [r.no, r.name, r.cat, r.gov, r.ministry, r.minister, r.status, r.propose, r.proc, r.prom, r.eff, r.special ? 'Y' : '', lawUrl(r.no)].map(csvCell).join(',')));
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `부동산법안_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function statsOf(idx) {
  const live = idx.rows.filter((r) => r.status === '공포·시행').length;
  const passed = idx.rows.filter((r) => r.status === '가결·공포 대기').length;
  const from = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const recent = idx.rows.filter((r) => r.propose >= from).length;
  const hold = idx.rows.filter((r) => r.status === '계류').length;
  return { live, passed, recent, hold };
}

function filter(idx) {
  const q = S.q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = idx.rows.filter((r) => {
    if (S.cat && r.cat !== S.cat) return false;
    if (S.gov && r.gov !== S.gov && !r.gov.startsWith(S.gov + '(')) return false;
    if (S.ministry && r.ministry !== S.ministry) return false;
    if (S.minister && r.minister !== S.minister) return false;
    if (S.status && statusKey(r.status) !== S.status) return false;
    if (S.special === '1' && !r.special) return false;
    if (S.special === '0' && r.special) return false;
    if (q.length && !q.every((w) => r.hay.includes(w))) return false;
    return true;
  });
  const sorters = {
    recent: (a, b) => String(b.recent).localeCompare(String(a.recent)),
    propose: (a, b) => String(b.propose).localeCompare(String(a.propose)),
    eff: (a, b) => String(b.eff || '0000').localeCompare(String(a.eff || '0000')),
    name: (a, b) => String(a.name).localeCompare(String(b.name), 'ko'),
  };
  return rows.sort(sorters[S.sort] || sorters.recent);
}

function whereLine(r) {
  const bits = [];
  if (r.propose) bits.push(`${krDate(r.propose)} 발의`);
  if (r.proc) bits.push(r.status === '가결·공포 대기' ? `${krDate(r.proc)} 가결` : r.status.startsWith('종료') ? `${krDate(r.proc)} ${r.result || '종료'}` : `${krDate(r.proc)} 본회의`);
  if (r.prom && r.status === '공포·시행') bits.push(`${krDate(r.prom)} 공포`);
  if (r.eff) bits.push(`${krDate(r.eff)} 시행`);
  return bits.join(' · ');
}

function drawRows(list, rows) {
  shownRows.clear();
  rows.forEach((r) => shownRows.set(r.no, r));
  if (!rows.length) {
    list.innerHTML = empty('조건에 맞는 법안이 없습니다. 분야·상태를 넓히거나 검색어를 줄여 보세요.');
    return;
  }
  const show = rows.slice(0, S.shown);
  list.innerHTML = show.map((r) => `
    <article class="lw-row${S.openNo === r.no ? ' open' : ''}" data-no="${esc(r.no)}" tabindex="0" role="button" aria-expanded="${S.openNo === r.no}">
      <span class="lw-st ${STATUS_TONE[r.status] || ''}">${esc(r.statusLabel)}</span>
      <span class="lw-main">
        <b class="lw-name">${esc(r.short || r.name)}</b>
        <span class="lw-meta">${esc(r.cat || '분류 없음')}${r.ministry ? ` · ${esc(r.ministry)}` : ''}${r.special ? ' · 특별법' : ''}${whereLine(r) ? ` · ${esc(whereLine(r))}` : ''}</span>
      </span>
      <span class="lw-go" aria-hidden="true">${S.openNo === r.no ? '접기' : '열기'}${icon.chev}</span>
    </article>`).join('') + (rows.length > show.length
    ? `<div class="lw-more"><button type="button" data-more>${n(Math.min(PAGE, rows.length - show.length))}건 더 보기 <span>(${n(show.length)}/${n(rows.length)})</span></button></div>`
    : `<p class="note lw-end">${n(rows.length)}건을 모두 봤습니다.</p>`);
  list.querySelectorAll('.lw-row').forEach((el) => {
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleDetail(list, el.dataset.no); }
    });
  });
  if (S.openNo) {
    const row = list.querySelector(`[data-no="${cssEscape(S.openNo)}"]`);
    if (row) fillDetail(list, S.openNo, row);
  }
}

function toggleDetail(list, no, force = false) {
  const row = list.querySelector(`[data-no="${cssEscape(no)}"]`);
  if (!row) return;
  const open = list.querySelector('.lw-det');
  if (S.openNo === no && !force) {
    S.openNo = '';
    if (open) open.remove();
    row.classList.remove('open');
    row.setAttribute('aria-expanded', 'false');
    const go = row.querySelector('.lw-go');
    if (go) go.innerHTML = `열기${icon.chev}`;
    return;
  }
  list.querySelectorAll('.lw-row.open').forEach((el) => {
    el.classList.remove('open'); el.setAttribute('aria-expanded', 'false');
    const g = el.querySelector('.lw-go'); if (g) g.innerHTML = `열기${icon.chev}`;
  });
  if (open) open.remove();
  S.openNo = no;
  row.classList.add('open');
  row.setAttribute('aria-expanded', 'true');
  const go = row.querySelector('.lw-go');
  if (go) go.innerHTML = `접기${icon.chev}`;
  fillDetail(list, no, row);
}

function fillDetail(list, no, row) {
  const box = document.createElement('div');
  box.className = 'lw-det';
  box.dataset.det = no;
  box.innerHTML = skel(3, { title: false }); // §32-6
  row.after(box);
  Promise.all([lawDetail(no), lawVotes()]).then(([d, votes]) => {
    if (S.openNo !== no) return;
    const fact = shownRows.get(no);
    box.innerHTML = d && fact ? detailHTML(fact, d, votes && votes[no]) : `<p class="note">이 법안의 상세 자료가 아직 원장에 없습니다. <a href="${lawUrl(no)}" target="_blank" rel="noopener">렛츠로에서 원문 보기 ↗</a></p>`;
  }).catch((e) => {
    box.innerHTML = `<p class="note">상세를 불러오지 못했습니다. <button type="button" class="lw-retry" data-shard-retry="${esc(no)}">다시 시도</button>${e && e.timeout ? ' (응답이 늦어 멈췄습니다)' : ''}</p>`;
  });
}

// 국회 본회의 표결 — 찬성률은 표결에 참여한 의원(찬성+반대+기권) 중 찬성 비율, 불참은 따로 센다.
function voteHTML(v) {
  if (!v || v.none || v.y == null) return '';
  const vote = v.y + v.n + v.a;
  if (!vote) return '';
  const pct = (x) => (x / (vote + v.x)) * 100;
  const rate = Math.round((v.y / vote) * 1000) / 10;
  const parties = Object.entries(v.p || {}).sort((a, b) => b[1].reduce((s, x) => s + x, 0) - a[1].reduce((s, x) => s + x, 0));
  return `<div class="lw-vote">
    <h3>국회 본회의 표결 <span class="lw-src">${v.d ? `${krDate(v.d)} · ` : ''}열린국회정보 의원별 표결 집계</span></h3>
    <div class="lw-vote-sum"><b>찬성 ${rate}%</b><span>찬성 ${n(v.y)} · 반대 ${n(v.n)} · 기권 ${n(v.a)} · 불참 ${n(v.x)}</span></div>
    <div class="lw-vbar" role="img" aria-label="찬성 ${v.y}명, 반대 ${v.n}명, 기권 ${v.a}명, 불참 ${v.x}명">
      <i class="y" style="width:${pct(v.y)}%"></i><i class="n" style="width:${pct(v.n)}%"></i><i class="a" style="width:${pct(v.a)}%"></i><i class="x" style="width:${pct(v.x)}%"></i>
    </div>
    ${parties.length ? `<table class="lw-vparty"><thead><tr><th>정당</th><th>찬성</th><th>반대</th><th>기권</th><th>불참</th></tr></thead><tbody>${parties.map(([nm, c]) => `<tr><th>${esc(nm)}</th><td>${n(c[0])}</td><td>${n(c[1])}</td><td>${n(c[2])}</td><td>${n(c[3])}</td></tr>`).join('')}</tbody></table>` : ''}
  </div>`;
}

function detailHTML(fact, d, vote) {
  const steps = [['발의', fact.propose], ['본회의', fact.proc], ['공포', fact.prom], ['시행', fact.eff]];
  const doneTill = fact.eff ? 4 : fact.prom ? 3 : fact.proc ? 2 : fact.propose ? 1 : 0;
  const summary = (d.summary || '').trim();
  const penalty = normalizeList(d.penalty);
  const grace = normalizeList(d.grace);
  const cases = Array.isArray(d.cases) ? d.cases : [];
  const links = [
    `<a href="${lawUrl(fact.no)}" target="_blank" rel="noopener">렛츠로 원문·상세 ↗</a>`,
    `<a href="${newsUrl(newsQuery(fact.name))}" target="_blank" rel="noopener">렛츠뉴스에서 관련 사건 찾기 ↗</a>`,
    d.link ? `<a href="${esc(d.link)}" target="_blank" rel="noopener">국회 의안정보 원문 ↗</a>` : '',
  ].filter(Boolean).join('');
  const people = [fact.gov, d.committee || fact.ministry, fact.minister].filter(Boolean);
  return `
    <div class="lw-det-in">
      <div class="lw-det-head">
        <span class="lw-st ${STATUS_TONE[fact.status] || ''}">${esc(fact.statusLabel || '')}</span>
        <b>${esc(fact.name)}</b>
        ${fact.special ? '<span class="tag">특별법</span>' : ''}
        ${fact.cases ? `<span class="tag">관련 판례 ${n(fact.cases)}건</span>` : ''}
      </div>
      <ol class="lw-tl">
        ${steps.map(([k, v], i) => `<li class="${i < doneTill ? 'done' : ''}${i === doneTill - 1 ? ' now' : ''}"><span class="k">${k}</span><b>${v ? krDate(v) : '—'}</b></li>`).join('')}
      </ol>
      <p class="lead lw-where">${whereSentence(fact, d)}</p>
      ${voteHTML(vote)}
      <div class="lw-blocks">
        <div>
          <h3>내 생활에 어떻게 닿나</h3>
          <p>${esc(fact.cat || '부동산')} 분야 법안입니다 — ${esc(CAT_HINT[fact.cat] || '부동산 거래·보유 전반')}에 관한 규정을 바꾸려는 법안입니다.${fact.status === '계류' || fact.status === '가결·공포 대기' ? ' 아직 법으로 확정되지 않았습니다.' : ''}</p>
        </div>
        <div>
          <h3>개정이유 <span class="lw-src">국가법령정보센터 · 같은 법의 최근 개정 이유</span></h3>
          ${summary ? `<p>${esc(summary)}</p>` : '<p class="note">원장에 개정이유가 실려 있지 않습니다. 아래 원문에서 직접 확인하세요.</p>'}
          ${summary && (fact.status === '계류' || fact.status === '가결·공포 대기') ? '<p class="note">아직 법이 되기 전이라, 이 법안의 내용과 다를 수 있습니다. 아래 원문과 함께 보세요.</p>' : ''}
        </div>
        ${penalty.length ? `<div><h3>처벌 조항</h3><ul class="lw-ul">${penalty.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
        ${grace.length ? `<div><h3>계도기간·경과조치</h3><ul class="lw-ul">${grace.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
        ${cases.length ? `<div><h3>관련 판례 <span class="lw-src">같은 법 조항이 문제 된 사건${fact.cases ? ` · ${n(fact.cases)}건 중 ${cases.length}건` : ''}</span></h3>
          <ul class="lw-cases">${cases.map((c) => `<li><a href="${esc(c[4] || '#')}" target="_blank" rel="noopener"><b>${esc(c[0])}</b> ${esc(c[1] || '')}<span>${esc(c[2] || '')}${c[3] ? ` · ${esc(c[3])}` : ''}</span></a></li>`).join('')}</ul></div>` : ''}
      </div>
      <div class="lw-det-meta">
        ${people.length ? `<span>${esc(people.join(' · '))}</span>` : ''}
        ${d.ministerNote ? `<span>장관 기록: ${esc(d.ministerNote)}</span>` : ''}
        ${d.proposer ? `<span>발의 ${esc(d.proposer)}</span>` : ''}
        ${d.promLaw && d.promLaw !== fact.name ? `<span>공포 법령 ${esc(d.promLaw)}</span>` : ''}
        ${d.statuteStatus ? `<span>현행 법령 ${esc(d.statuteStatus)}</span>` : ''}
      </div>
      <div class="lw-links">${links}</div>
    </div>`;
}

function normalizeList(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).filter(Boolean);
  return [String(v)];
}

function newsQuery(name) {
  return String(name || '').replace(/\s*(일부개정법률안|전부개정법률안|제정법률안|법률안)\s*(\(대안\))?\s*$/, '').trim() || '부동산';
}

function whereSentence(fact, d) {
  const st = fact.status || '';
  const at = fact.proc || fact.prom;
  if (st === '계류') {
    return `${krDate(fact.propose)} 국회에 발의되어${d.committee ? ` ${esc(d.committee)}에서` : ''} 심사 중입니다. 아직 법이 아닙니다.`;
  }
  if (st === '가결·공포 대기') {
    return `${krDate(at)} 국회 본회의를 통과했습니다${fact.result ? `(${esc(fact.result)})` : ''}. 공포와 시행일이 남아 있습니다.`;
  }
  if (st === '공포·시행') {
    const eff = fact.eff ? `${krDate(fact.eff)}부터 시행됩니다.` : '시행일은 부칙에서 확인된 값이 없습니다.';
    return `${fact.prom ? `${krDate(fact.prom)} 공포되어 ` : ''}${eff}`;
  }
  if (st.startsWith('종료')) {
    return `${krDate(at)} ${esc(fact.result || '처리')}로 끝난 법안입니다. 지금은 법이 아닙니다.`;
  }
  return '';
}
