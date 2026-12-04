// 인물·관계 — 렛츠피플의 관계 기록과 렛츠에셋의 지분·공시를 교차한 '오늘의 1편'.
// 관계망은 노드·연결선으로, 자본 이동은 원문(DART) 링크와 함께. 판단은 하지 않는다.
import { interestsIndex, interestBrief, snapshot, imageIndex } from '../data.js';
import { sec, srcLink, empty, avatar, avatarUrl, hasAvatar, setImgIndex } from '../ui.js';
import { n, dDot, esc, wonShort, icon } from '../fmt.js';

const TYPE_KO = { school: '학연', family: '혈연', corp: '한 회사', region: '지연' };

export async function render(root, route = {}) {
  const idx = await interestsIndex().catch(() => null);
  if (!idx || !idx.days?.length) {
    root.innerHTML = `<div class="empty"><b>아직 오늘의 편이 없습니다.</b><br>
      관계 자료(렛츠피플)와 지분·공시(DART)를 교차한 글이 매일 한 편씩 쌓입니다. 자료 수집이 끝난 뒤 다시 열어 주세요.</div>`;
    return;
  }
  const date = route.date && idx.days.some((d) => d.date === route.date) ? route.date : idx.days[0].date;
  const brief = await interestBrief(date).catch(() => null);
  if (!brief) {
    root.innerHTML = `<div class="empty"><b>${esc(date)} 편을 불러오지 못했습니다.</b><br>잠시 뒤 다시 열어 주세요.</div>`;
    return;
  }
  const days = idx.days.slice(0, 12);
  const t = brief.theme?.type;
  const img = await imageIndex().catch(() => null);
  setImgIndex(img);

  root.innerHTML = `
  <section class="hero">
    <div class="kick"><span>인물 · 관계 — 이해관계 × 경제 흐름</span><span class="now">${dDot(brief.date)} 편 · 렛츠피플 × DART</span></div>
    <h1 class="big">${esc(brief.title)}</h1>
    <p class="lede">${brief.lede}</p>
    <div class="sig q4">
      <div><span class="k">관계로 묶인 사람</span><span class="v">${n(brief.stats.people)}<small>명</small></span><span class="d">${esc(TYPE_KO[t] || '')} · ${esc(brief.theme.label)}</span></div>
      <div><span class="k">신고된 상장주식</span><span class="v">${wonShort(brief.stats.cap_krw)}</span><span class="d">DART 정기보고서 × 종가</span></div>
      <div><span class="k">공시 기록</span><span class="v">${n(brief.stats.dated_flows)}<small>건</small></span><span class="d">최근 45일 · 날짜가 있는 이동</span></div>
      <div><span class="k">연결선</span><span class="v">${n(brief.stats.edges)}<small>개</small></span><span class="d">가족 ${brief.stats.family_pairs} · 공동지분 ${brief.stats.corp_pairs}</span></div>
    </div>
    ${brief.backfill ? `<p class="note" style="margin-top:14px">첫 공개를 위해 ${dDot(brief.generated_at.slice(0, 10))} 자료로 채운 편입니다.</p>` : ''}
  </section>

  ${sec('01', '관계망', `${brief.graph.nodes.filter((x) => x.kind === 'person').length}명 · 연결선 ${brief.graph.edges.length}개 · 노드를 누르면 근거`,
    `<div class="igrid">
      <div class="igraph" id="igraph"></div>
      <aside class="iside" id="iside"></aside>
    </div>
    <div class="ileg">
      <span><i class="ln solid"></i>공동 지분</span>
      <span><i class="ln family"></i>가족 기록</span>
      <span><i class="ln tie"></i>${esc(TYPE_KO[t] || '관계')} 연결</span>
      <span class="dim">테두리·점선 = 자본 자료가 없는 참고 인물</span>
    </div>`)}

  ${sec('02', '이해관계 속 자본 이동', `${brief.flows.length}건 · 금액은 추정치 · 원문 DART`,
    brief.flows.length ? `<div class="tw"><table class="tbl flow">
      <thead><tr><th>인물 · 회사</th><th>구분</th><th class="r">지분·변동</th><th class="r hide-m">평가액·금액</th><th class="r hide-m">신고일</th><th class="r"></th></tr></thead>
      <tbody>${brief.flows.map((f) => `<tr>
        <td><div class="nmrow">${avatar(f.person, 'xs')}<div><span class="nm">${esc(f.person)}</span><div class="sub">${esc(f.corp || '')}${f.code ? ' · ' + esc(f.code) : ''}</div></div></div></td>
        <td data-l="구분">${esc(f.kind)}<div class="sub">${esc((f.basis || '').slice(0, 46))}</div></td>
        <td class="n r" data-l="지분">${f.pct === null || f.pct === undefined ? '—' : n(f.pct, 2) + '%'}${f.pct_change ? `<div class="sub">${f.pct_change > 0 ? '+' : ''}${n(f.pct_change, 2)}p</div>` : ''}</td>
        <td class="n r hide-m" data-l="금액">${f.value_krw ? wonShort(f.value_krw) : (f.shares ? n(f.shares) + '주' : '—')}</td>
        <td class="dim r hide-m" data-l="신고일">${f.date ? dDot(f.date) : '정기보고'}</td>
        <td class="r" data-l="원문">${f.dart ? srcLink(f.dart, 'DART') : (f.naver ? srcLink(f.naver, '시세') : '')}</td>
      </tr>`).join('')}</tbody></table></div>
      <p class="note" style="margin-top:14px">지분은 정기보고서(최대주주·특수관계인)의 보유 주식 수 × 종가, 임원 매매는 증감 주식 수 × 전일 종가로 계산한 <b>추정 평가액</b>입니다. 5% 대량보유는 신고된 지분율을 그대로 적었습니다.</p>`
      : empty('이 편의 인물에게서 확인된 지분·매매 기록이 없습니다.') )}

  ${sec('03', '근거와 한계', '사실과 추정을 나눠 적습니다',
    `<div class="cols3">
      <div><h3 class="h3">① 관계의 출처</h3><p class="note">${esc(brief.theme.basis)}. 렛츠피플이 공개한 인물 기록을 그대로 썼습니다.</p></div>
      <div><h3 class="h3">② 동명이인</h3><p class="note">${esc(matchNote(brief))}</p></div>
      <div><h3 class="h3">③ 읽는 법</h3><p class="note">관계가 곧 공동 행동은 아닙니다. 누가 무엇을 들고 언제 신고했는지만 적고, 좋고 나쁨은 판단하지 않습니다.</p></div>
    </div>
    <ul class="inotes">${(brief.caveats || []).map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
    <p class="note" style="margin-top:16px">출처: ${(brief.sources || []).map((s) => `<a class="src" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)} ${icon.ext}</a>`).join(' · ')}</p>`)}

  ${sec('04', '지난 편', `${idx.count}편 누적 · 매일 1편 자동`,
    `<div class="itolist">${days.map((d) => `<a class="itol${d.date === brief.date ? ' on' : ''}" href="#/interests/${d.date}">
      <span class="dt">${dDot(d.date)}</span>
      <span class="tt">${esc(d.title)}</span>
      <span class="tag2">${esc(TYPE_KO[d.theme_type] || '')}</span>
      <span class="vv">${n(d.people)}명 · ${wonShort(d.cap_krw)}</span></a>`).join('')}</div>
    <p class="note" style="margin-top:12px">매일 04:17·08:17 등 수집 주기마다 렛츠피플 관계 기록과 DART 지분·공시를 다시 맞춰 새 편을 만듭니다. 지난 편은 그날 만든 그대로 남습니다.</p>`)}

  <p class="note" style="padding:20px 0 30px">관계는 렛츠피플, 자본은 DART. 렛츠에셋은 둘을 겹쳐 보여주기만 하고 판단하지 않습니다.</p>`;

  mountGraph(root.querySelector('#igraph'), root.querySelector('#iside'), brief);
}

function matchNote(brief) {
  const ps = brief.graph.nodes.filter((x) => x.kind === 'person');
  return `${ps.length}명 모두 위키데이터 항목(QID)이나 회사명이 설명에 나오는 기록으로 확인했습니다. 그래도 같은 이름의 다른 사람일 수 있어, 각 인물의 근거를 노드에서 확인할 수 있게 했습니다.`;
}

// ---------- 관계망 ----------
function mountGraph(box, side, brief) {
  if (!box) return;
  const W = 820, H = 520;
  const nodes = brief.graph.nodes.map((x, i) => ({ ...x, i }));
  const byId = new Map(nodes.map((x) => [x.id, x]));
  const hub = nodes.find((x) => x.kind === 'hub');
  const people = nodes.filter((x) => x.kind === 'person');
  const ctxs = nodes.filter((x) => x.kind === 'context');

  // 배치 — 허브를 가운데, 사람은 원 위에, 참고 인물은 연결된 사람 바깥에
  const cx = W / 2, cy = H / 2 - 6;
  const pos = new Map();
  if (hub) pos.set(hub.id, { x: cx, y: cy });
  const r1 = people.length > 6 ? 168 : people.length > 3 ? 150 : 128;
  people.forEach((p, i) => {
    const a = (i / people.length) * Math.PI * 2 - Math.PI / 2 + (people.length === 2 ? Math.PI / 6 : 0);
    pos.set(p.id, { x: cx + Math.cos(a) * r1, y: cy + Math.sin(a) * r1 });
  });
  ctxs.forEach((c, i) => {
    const link = brief.graph.edges.find((e) => e.b === c.id || e.a === c.id);
    const anchor = pos.get(link ? (link.a === c.id ? link.b : link.a) : '');
    const base = anchor || { x: cx, y: cy };
    const ang = Math.atan2(base.y - cy, base.x - cx) + (i % 2 ? 0.42 : -0.42);
    pos.set(c.id, { x: base.x + Math.cos(ang) * 92, y: base.y + Math.sin(ang) * 92 });
  });
  if (!hub) {
    // 허브가 없으면(가족 편) 사람을 원 위에만
    people.forEach((p, i) => {
      const a = (i / people.length) * Math.PI * 2 - Math.PI / 2;
      pos.set(p.id, { x: cx + Math.cos(a) * 150, y: cy + Math.sin(a) * 150 });
    });
  }

  const maxCap = Math.max(...people.map((p) => p.cap_krw || 0), 1);
  const rad = (p) => (p.kind === 'hub' ? 42 : p.kind === 'context' ? 15 : 20 + Math.round(Math.sqrt((p.cap_krw || 0) / maxCap) * 8));

  const edgeSvg = brief.graph.edges.map((e, i) => {
    const a = pos.get(e.a), b = pos.get(e.b);
    if (!a || !b) return '';
    const isFam = e.type === '가족';
    const isCorp = e.type === '공동 지분';
    const cls = isFam ? 'family' : isCorp ? 'solid' : 'tie';
    return `<line class="edge ${cls}" data-a="${esc(e.a)}" data-b="${esc(e.b)}" x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" style="--i:${i}"></line>`;
  }).join('');

  const nodeSvg = nodes.map((p) => {
    const q = pos.get(p.id);
    if (!q) return '';
    const r = rad(p);
    const cls = p.kind === 'person' ? 'pnode' : p.kind === 'hub' ? 'hnode' : 'cnode';
    const label = p.kind === 'hub' ? p.name : p.kind === 'context' ? `${p.name}` : p.name;
    const sub = p.kind === 'person' ? wonShort(p.cap_krw) : p.kind === 'context' ? p.rel : `${p.count}명`;
    const labelY = q.y + r + 15;
    const ph = p.kind === 'person' ? avatarUrl(p.name) : null;
    const cx = q.x.toFixed(1), cy = q.y.toFixed(1);
    return `<g class="${cls}" data-id="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(p.name)} 상세 보기" style="--i:${p.i}">
      ${p.kind === 'hub'
        ? `<circle class="ring" cx="${cx}" cy="${cy}" r="${r + 7}"></circle>
           <circle class="dot" cx="${cx}" cy="${cy}" r="${r}"></circle>
           <text class="hl" x="${cx}" y="${(q.y + 4).toFixed(1)}" text-anchor="middle">${esc(p.name.length > 5 ? p.name.slice(0, 5) : p.name)}</text>
           <text class="sb" x="${cx}" y="${(q.y + r + 17).toFixed(1)}" text-anchor="middle">${esc(sub || '')}</text>`
        : `${ph ? `<defs><clipPath id="pav${p.i}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath></defs>
             <circle class="dot photo" cx="${cx}" cy="${cy}" r="${r}"></circle>
             <image class="pimg" href="${ph}" x="${(q.x - r).toFixed(1)}" y="${(q.y - r).toFixed(1)}" width="${r * 2}" height="${r * 2}"
               clip-path="url(#pav${p.i})" preserveAspectRatio="xMidYMid slice"></image>`
           : `<circle class="dot" cx="${cx}" cy="${cy}" r="${r}"></circle>
              <text class="ini" x="${cx}" y="${(q.y + 4).toFixed(1)}" text-anchor="middle">${esc(p.name.slice(0, 1))}</text>`}
           <text class="lb" x="${cx}" y="${labelY.toFixed(1)}" text-anchor="middle">${esc(label)}</text>
           <text class="sb" x="${cx}" y="${(labelY + 13).toFixed(1)}" text-anchor="middle">${esc(sub || '')}</text>`}
    </g>`;
  }).join('');

  box.innerHTML = `<div class="igraph-in">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="관계망 — ${esc(brief.theme.label)}">
      <g class="edges">${edgeSvg}</g><g class="nodes">${nodeSvg}</g>
    </svg>
  </div>`;

  const svg = box.querySelector('svg');
  const paint = (id) => {
    svg.querySelectorAll('g[data-id]').forEach((g) => g.classList.toggle('sel', g.dataset.id === id));
    const near = new Set([id]);
    brief.graph.edges.forEach((e) => { if (e.a === id) near.add(e.b); if (e.b === id) near.add(e.a); });
    svg.querySelectorAll('g[data-id]').forEach((g) => g.classList.toggle('dim', !near.has(g.dataset.id)));
    svg.querySelectorAll('line.edge').forEach((l) => l.classList.toggle('hl', l.dataset.a === id || l.dataset.b === id));
  };
  const show = (id) => {
    paint(id);
    const p = byId.get(id);
    if (!p) return;
    side.innerHTML = detail(p, brief);
    side.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => show(b.dataset.id)));
  };

  svg.addEventListener('click', (e) => {
    const g = e.target.closest('g[data-id]');
    if (g) show(g.dataset.id);
  });
  svg.addEventListener('keydown', (e) => {
    const g = e.target.closest('g[data-id]');
    if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); show(g.dataset.id); }
  });

  const first = people[0]?.id || nodes[0]?.id;
  side.innerHTML = detail(byId.get(first), brief, true);
  paint(first);
}

function detail(p, brief, overview = false) {
  if (!p) return '';
  if (p.kind === 'hub') {
    return `<div class="is-h"><span class="k">${esc(p.type)}</span><b>${esc(p.name)}</b>
        <p class="note">${esc(p.desc)}${p.total ? ` · 렛츠피플 집계 <b>${n(p.total)}명</b>` : ''}</p></div>
      <div class="is-rel">${brief.graph.edges.filter((e) => e.a === p.id || e.b === p.id).length}개 연결</div>
      <p class="note">연결선을 따라가면 이 관계에 속한 사람과 그들이 신고한 지분이 나옵니다. 노드를 누르면 근거가 여기에 표시됩니다.</p>`;
  }
  const flows = brief.flows.filter((f) => f.person === p.name);
  const edges = brief.graph.edges.filter((e) => e.a === p.id || e.b === p.id);
  const rel = edges.map((e) => {
    const otherId = e.a === p.id ? e.b : e.a;
    const other = brief.graph.nodes.find((x) => x.id === otherId);
    return `<button class="irel" type="button" data-id="${esc(otherId)}"><span class="t">${esc(e.type)}</span>
      <b>${esc(other?.name || '')}</b><em>${esc(e.label)}</em></button>`;
  }).join('');
  if (p.kind === 'context') {
    return `<div class="is-h withav">${avatar(p.name, 'md')}<div class="tx"><span class="k">가족 · 참고 인물</span><b>${esc(p.name)}</b>
      <p class="note">${esc(p.desc)}</p></div></div>
      <div class="is-rel">${rel}</div>
      <p class="note">이 사람은 가족 기록에만 있어 지분·매매 자료가 없습니다. 관계를 보여주기 위해 함께 표시했습니다.</p>`;
  }
  return `<div class="is-h withav">${avatar(p.name, 'md')}<div class="tx"><span class="k">${esc(p.role || '인물')}</span><b>${esc(p.name)}</b>
      <p class="note">${esc(p.desc || '')}</p></div></div>
    <div class="is-kv">
      <div><span>신고 지분</span><b>${p.cap_krw ? wonShort(p.cap_krw) : '—'}</b></div>
      <div><span>대표 보유</span><b>${esc(p.top_corp || '—')}</b></div>
    </div>
    ${p.educations?.length ? `<div class="is-row"><span class="k">학력</span><div>${p.educations.map(esc).join(' · ')}</div></div>` : ''}
    ${p.birth?.length ? `<div class="is-row"><span class="k">출생지</span><div>${p.birth.map(esc).join(' · ')}</div></div>` : ''}
    ${Object.keys(p.family || {}).length ? `<div class="is-row"><span class="k">가족</span><div>${Object.entries(p.family).map(([k, v]) => `<em>${esc({ father: '부', mother: '모', spouse: '배우자', children: '자녀', sibling: '형제·자매' }[k] || k)}</em> ${v.map(esc).join(', ')}`).join(' · ')}</div></div>` : ''}
    ${rel ? `<div class="is-rel">${rel}</div>` : ''}
    ${flows.length ? `<div class="is-fl"><span class="k">자본 기록</span>${flows.slice(0, 4).map((f) => `<div class="r">
        <b>${esc(f.corp || '')}</b><span>${esc(f.kind)}${f.pct ? ' · ' + n(f.pct, 2) + '%' : ''}</span>
        <i>${f.value_krw ? wonShort(f.value_krw) : (f.shares ? n(f.shares) + '주' : '')}</i>
        ${f.dart ? `<a href="${esc(f.dart)}" target="_blank" rel="noopener">원문 ${icon.ext}</a>` : ''}</div>`).join('')}</div>` : ''}
    <div class="is-foot">
      ${p.people ? `<a href="${esc(p.people)}" target="_blank" rel="noopener">렛츠피플에서 보기 ${icon.ext}</a>` : ''}
      ${p.source ? `<a href="${esc(p.source)}" target="_blank" rel="noopener">위키데이터 근거 ${icon.ext}</a>` : ''}
    </div>`;
}

export function interestTeaser(brief) {
  if (!brief) return '';
  return `<a class="iteaser" href="#/interests/${brief.date}">
    <span class="k">오늘의 이해관계 · ${esc(TYPE_KO[brief.theme.type] || '')}</span>
    <b>${esc(brief.title)}</b>
    <span class="d">${esc(brief.theme.label)} · ${n(brief.stats.people)}명 · ${wonShort(brief.stats.cap_krw)} · 관계 ${brief.stats.edges}개</span>
    <span class="go">관계망 보기 ${icon.arrow}</span></a>`;
}
