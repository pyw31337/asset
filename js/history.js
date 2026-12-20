(() => {
  const $ = (s) => document.querySelector(s);
  /* 본문에 섞인 ISO·점 표기 날짜(2026-12-18 · 2026.12.18)도 LDS §27 표기로 바꾼다 */
  function ldsify(text) {
    let t = String(text).replace(/\((\d{4})[-.](\d{2})[-.](\d{2})\)/g, (m, y, mo, d) => dateOnly(`${y}-${mo}-${d}`) || m);
    return t.replace(/\b(\d{4})[-.](\d{2})[-.](\d{2})\b(?!\s*\()/g, (m) => dateOnly(m) || m);
  }
  const esc = (value) => ldsify(String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]));
  /* ⓘ — lds-tip.js(문서 단위 위임)가 동작을 맡는다. fmt.js tip()과 같은 마크업. */
  const tipBtn = (text, label) => `<button class="lds-i tip-d" type="button" aria-label="${esc(label || '자세히 보기')}" aria-expanded="false" data-tip="${esc(text)}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.7" r=".9" fill="currentColor" stroke="none"/></svg></button>`;
  function link(label, value) {
    if (typeof value !== 'string' || !value) return '';
    try {
      const url = new URL(value, location.href);
      if (url.protocol !== 'https:' && url.origin !== location.origin) return '';
      return `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
    } catch { return ''; }
  }
  const dart = (id) => /^\d{14}$/.test(id || '') ? `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${id}` : '';
  const realEstate = 'https://rt.molit.go.kr/';
  function dowOf(iso) {
    const m = String(iso).match(/^(\d{4})[-.](\d{2})[-.](\d{2})/);
    if (!m) return '';
    return ['일', '월', '화', '수', '목', '금', '토'][new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()];
  }
  function dateOnly(value) {
    const s = String(value || '');
    if (!s) return '';
    if (window.LdsDate && window.LdsDate.dateOnly(s)) return window.LdsDate.dateOnly(s);
    const m = s.match(/^(\d{4})[-.](\d{2})[-.](\d{2})/);
    return m ? `${m[1]}.${m[2]}.${m[3]} (${dowOf(s)})` : s;
  }
  const formatDate = (value) => {
    const s = String(value || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    if (!s) return '기준일 미제공';
    if (window.LdsDate && window.LdsDate.format(s)) return window.LdsDate.format(s);
    const m = s.match(/^(\d{4})[-.](\d{2})[-.](\d{2})[T ]?(\d{2}:\d{2}(?::\d{2})?)?/);
    if (!m) return s;
    return `${m[1]}.${m[2]}.${m[3]} (${dowOf(s)})` + (m[4] ? ` ${m[4].length === 5 ? m[4] + ':00' : m[4]}` : '');
  };
  const number = (value, suffix = '') => Number.isFinite(value) ? `${value.toLocaleString('ko-KR')}${suffix}` : '—';
  const countLabel = (n) => `${n.toLocaleString('ko-KR')}건`;
  const jsonCache = new Map();
  async function read(file) {
    if (!jsonCache.has(file)) {
      jsonCache.set(file, fetch(`data/intel/${file}.json`).then((r) => {
        if (!r.ok) throw new Error('자료 갱신 후 이 기록을 확인할 수 있습니다.');
        return r.json();
      }).catch((error) => { jsonCache.delete(file); throw error; }));
    }
    return jsonCache.get(file);
  }

  const sources = (items) => items.filter(Boolean).length
    ? `<p class="hint source-line">ⓘ ${items.filter(Boolean).join(' · ')}</p>` : '';
  function card({ title, date, basis, body, refs }) {
    return `<article class="card history-card"><p class="history-basis">${esc(basis)} · ${esc(formatDate(date))}</p>
      <h2>${esc(title)}</h2>${body || ''}${sources(refs || [])}</article>`;
  }
  const factList = (rows) => `<dl class="history-facts">${rows.map(([label, value]) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`;

  function stories(records, day) {
    return records.filter((s) => s.sources?.some(({ url }) => link('원문', url))).map((s) => card({
      title: s.title, date: s.generated_at || s.date, basis: s.kind === 'disclosure' ? '공시 집계' : '공개 데이터 집계',
      body: `<p>${esc(s.lede)}</p>${factList((s.facts || []).map((f) => [f.label, f.value]))}`,
      refs: [...s.sources.map((x) => link(x.name, x.url)),
        ...(s.entities || []).map((x) => link(x.dart ? `${x.name} 공시 원문` : x.name, x.dart || x.naver || x.naver_land)),
        link('게시된 데이터', `data/intel/stories/${day}.json`)],
    }));
  }

  const sections = {
    disclosures: {
      file: 'disclosures',
      rows: (data) => data.items,
      render: (x) => card({ title: `${x.corp} · ${x.report}`, date: x.date, basis: 'DART 제출 기록',
        body: factList([['시장', x.market], ['제출인', x.filer], ['공시 유형', x.tag]]),
        refs: [link('DART 공시 원문', x.url || dart(x.rcept_no))] }),
    },
    holdings: {
      file: 'insider_trades',
      rows: (data) => [...(data.insider || []), ...(data.major_5pct || [])].sort((a, b) => b.date.localeCompare(a.date)),
      render: (x) => card({ title: `${x.corp} · ${x.reporter}`, date: x.date, basis: x.type ? '대량보유 공시' : '임원·주요주주 소유 공시',
        body: factList([['보고된 증감', number(x.change, '주')], ['변경 비율', number(x.pct_change, '%p')], ['시세로 환산한 증감 추정액', number(x.value_krw, '원')]]),
        refs: [link('DART 공시 원문', x.url), link('가격 출처', x.naver)] }),
    },
    wealth: {
      file: 'rich_list',
      rows: (data) => data.people,
      note: (data) => `수집 대상 ${data.companies_covered ?? '—'}개사 · ${data.method || ''}`,
      render: (x, data) => card({ title: `${x.rank}위 · ${x.name}`, date: data.updated_at, basis: '상장주식 평가 추정',
        body: factList([['평가 추정액', number(x.value_krw, '원')], ['주요 보유 회사', x.top_corp],
          ['식별 기준', x.homonym_risk ? '동명이인 가능 · 원자료 확인 필요' : '공시의 이름을 기준으로 집계']])
          + `<ul class="history-evidence">${(x.holdings || []).map((h) => `<li>${esc(h.corp)} · ${esc(h.report)} · ${esc(number(h.shares, '주'))} × ${esc(number(h.price, '원'))}
          ${sources([link('DART 원문', dart(h.rcept_no)), link('DART 기업 검색', 'https://dart.fss.or.kr/dsab002/main.do'),
    link('가격 출처', h.naver)])}</li>`).join('')}</ul>`,
        refs: [link('게시된 집계', 'data/intel/rich_list.json')] }),
    },
    property: {
      file: 'prime_land',
      rows: (data) => data.top_trades_90d,
      note: (data) => `수집된 ${data.regions_with_data ?? '—'}개 지역 내 최근 3개월 거래 · ${data.note || ''}`,
      render: (x) => card({ title: `${x.apt} · ${x.region}`, date: x.date, basis: '국토교통부 매매 신고',
        body: factList([['거래가', number(x.price_man, '만원')], ['전용 면적', number(x.area, '㎡')], ['층', number(x.floor, '층')]]),
        refs: [link('국토교통부 실거래가 공개시스템', realEstate), link('단지 검색', x.naver_land),
          link('게시된 거래 집계', 'data/intel/prime_land.json')] }),
    },
    careers: {
      file: 'lawyers',
      rows: (data) => data.people.filter((x) => x.wikipedia && (x.firm_evidence || x.top_post)),
      note: () => '위키백과와 위키데이터의 공개 경력 기록입니다. 법무법인 언급에는 과거 경력이 포함됩니다.',
      render: (x, data) => card({ title: x.name, date: data.updated_at, basis: '공개 문서 기재',
        body: factList([['공개 경력', x.top_post], ['문서에 언급된 로펌', x.firm || '—']])
          + (x.firm_evidence ? `<blockquote>${esc(x.firm_evidence)}</blockquote>` : ''),
        refs: [link('근거 문장 · 위키백과 (CC BY-SA 4.0)', x.wikipedia), link('위키데이터 항목', x.wikidata)] }),
    },
  };

  let request = 0;
  async function render() {
    const id = ++request;
    const key = location.hash.slice(1);
    const tab = key in sections && Object.hasOwn(sections, key) ? key : 'stories';
    document.querySelectorAll('#history-tabs a').forEach((a) => {
      const active = a.hash === `#${tab}`;
      a.classList.toggle('on', active);
      if (active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    const controls = $('#history-controls');
    const status = $('#history-status');
    const results = $('#history-results');
    controls.replaceChildren();
    results.replaceChildren();
    /* §32-6 뼈대 먼저 보이기 */
    results.innerHTML = '<div class="lds-skeleton-group" aria-busy="true" aria-label="불러오는 중" style="padding:8px 0"><span class="lds-skeleton lds-skeleton--title" aria-hidden="true"></span><span class="lds-skeleton lds-skeleton--text" aria-hidden="true"></span><span class="lds-skeleton lds-skeleton--text" aria-hidden="true"></span><span class="lds-skeleton lds-skeleton--text" aria-hidden="true"></span></div>';
    status.textContent = '자료를 불러오고 있습니다.';
    try {
      if (tab === 'stories') {
        const index = await read('stories/index');
        if (id !== request) return;
        const days = [...new Set(index.stories.map((s) => s.date).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)))].sort().reverse();
        if (!days.length) { status.textContent = '공개된 시장 기록이 없습니다.'; return; }
        controls.innerHTML = `<label class="field">기록 날짜 <select class="btn">${days.map((d) => `<option value="${d}" data-short="${esc(dateOnly(d))}">${esc(dateOnly(d))}</option>`).join('')}</select></label>`;
        let dayRequest = 0;
        const showDay = async (day) => {
          const current = ++dayRequest;
          try {
            const records = await read(`stories/${day}`);
            if (id !== request || current !== dayRequest) return;
            const cards = stories(records, day);
            status.textContent = cards.length ? `${dateOnly(day)} 기록 ${countLabel(cards.length)}` : '출처가 연결된 기록이 없습니다.';
            results.innerHTML = cards.join('');
          } catch (error) {
            if (id === request && current === dayRequest) {
              status.textContent = error.message;
              results.replaceChildren();
            }
          }
        };
        controls.querySelector('select').addEventListener('change', (e) => showDay(e.target.value));
        await showDay(days[0]);
        return;
      }
      const section = sections[tab];
      const data = await read(section.file);
      if (id !== request) return;
      const rows = section.rows(data) || [];
      let visible = 24;
      const showRows = (query = '') => {
        const q = query.trim().toLowerCase();
        const selected = rows.filter((r) => [r.name, r.corp, r.report, r.reporter, r.apt, r.region, r.firm, r.top_corp]
          .some((value) => String(value || '').toLowerCase().includes(q)));
        status.innerHTML = `검색 결과 ${countLabel(selected.length)} ${tipBtn(`기준: ${formatDate(data.updated_at)}${section.note ? ` · ${section.note(data)}` : ''}`, '자료 기준')}`;
        results.innerHTML = selected.slice(0, visible).map((row) => section.render(row, data)).join('');
        if (selected.length > visible) {
          const more = document.createElement('button');
          more.className = 'btn';
          more.textContent = '24건 더 보기';
          more.onclick = () => {
            const previous = visible;
            visible += 24;
            showRows(query);
            results.children[previous]?.setAttribute('tabindex', '-1');
            results.children[previous]?.focus();
          };
          results.append(more);
        }
      };
      controls.innerHTML = '<label class="search"><input type="search" aria-label="기록 검색" placeholder="이름으로 찾기"></label>';
      controls.querySelector('input').addEventListener('input', (e) => { visible = 24; showRows(e.target.value); });
      showRows();
    } catch (error) {
      if (id === request) status.textContent = error.message;
    }
  }
  window.addEventListener('hashchange', render);
  /* §32-7 당기면 늘어나기 — 맨 위에서 당기면 기록을 다시 불러온다 */
  (function pull() {
    const m = window.LDSMotion || window.LdsMotion;
    if (m && m.bindPull) { const el = document.documentElement; if (!el.__ldsPullBound) m.bindPull(el, { threshold: 64, content: el, onRefresh: () => location.reload() }); return; }
    let tries = 0; const t = setInterval(() => { const mm = window.LDSMotion || window.LdsMotion; if (mm || ++tries > 80) { clearInterval(t); if (mm && mm.bindPull) { const el = document.documentElement; if (!el.__ldsPullBound) mm.bindPull(el, { threshold: 64, content: el, onRefresh: () => location.reload() }); } } }, 80);
  })();
  render();
})();
