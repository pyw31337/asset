// 내 단지 호가 — 로그인(서버 검증) 후 비공개 서버의 호가 기록을 그래프로 본다. 실거래(공개 자료)와 같은 축에 잇는다.
import { linkTrades, dupGroups, days } from './match.js';
import { syncTargets } from '../js/asset/sync.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eok = (v) => (v == null ? '-' : v >= 10000 ? `${+(v / 10000).toFixed(2)}억` : `${v.toLocaleString()}만`);
const pctTxt = (p) => (p == null ? '' : `<span class="${p > 0 ? 'up' : p < 0 ? 'down' : ''}">${p > 0 ? '▲' : p < 0 ? '▼' : ''}${Math.abs(p).toFixed(1)}%</span>`);
const TRADE = { A1: '매매', B1: '전세', B2: '월세' };
const md = (d) => String(d || '').slice(5).replace('-', '.');

let API = localStorage.getItem('ls_api') || '';
let TOKEN = localStorage.getItem('ls_token') || '';
const main = $('#main');

async function api(path, opt = {}) {
  const r = await fetch(API.replace(/\/+$/, '') + path, { ...opt, headers: { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {}), ...(opt.headers || {}) } });
  if (r.status === 401 && TOKEN) { logout(); throw new Error('로그인이 필요합니다'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `HTTP ${r.status}`), { status: r.status });
  return j;
}
function logout() { TOKEN = ''; localStorage.removeItem('ls_token'); $('#out').hidden = true; location.hash = '#/'; boot(); }
$('#out').onclick = logout;

// ---------- 로그인 ----------
async function gate(msg = '') {
  if (!API) { try { API = (await (await fetch('config.json', { cache: 'no-cache' })).json()).api || ''; } catch { /* 설정 없음 */ } }
  main.innerHTML = `<form class="gate card" id="f"><h1>내 단지 호가</h1><p class="muted small">비공개 화면입니다. 서버가 비밀번호를 확인합니다.</p>
    ${API ? '' : '<label class="small">서버 주소<input id="api" placeholder="https://….workers.dev" required></label>'}
    <label class="small">비밀번호<input id="pw" type="password" autocomplete="current-password" required autofocus></label>
    <button class="btn" type="submit">들어가기</button><p class="err" id="e">${esc(msg)}</p></form>`;
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    if ($('#api')) API = $('#api').value.trim();
    try {
      const j = await api('/api/login', { method: 'POST', body: JSON.stringify({ password: $('#pw').value }) });
      TOKEN = j.token; localStorage.setItem('ls_token', TOKEN); localStorage.setItem('ls_api', API); syncTargets(); boot();
    } catch (err) { $('#e').textContent = err.status === 429 ? '시도가 너무 많습니다. 잠시 후 다시 해 주세요.' : err.status === 401 ? '비밀번호가 맞지 않습니다.' : '서버에 연결하지 못했습니다.'; }
  };
}

// ---------- 차트 ----------
function chart({ series, dots = [], links = [], w = 720, h = 260 }) {
  const P = { l: 52, r: 14, t: 14, b: 26 };
  const xs = [...series.flatMap((s) => s.pts.map((p) => p[0])), ...dots.map((d) => d.x)].map((d) => Date.parse(d));
  const ys = [...series.flatMap((s) => s.pts.map((p) => p[1])), ...dots.map((d) => d.y)].filter((v) => v != null);
  if (!xs.length) return '<p class="muted small">그릴 자료가 아직 없습니다.</p>';
  let x0 = Math.min(...xs), x1 = Math.max(...xs); if (x1 === x0) { x0 -= 86400000 * 3; x1 += 86400000 * 3; }
  let y0 = Math.min(...ys), y1 = Math.max(...ys); const pad = (y1 - y0) * 0.12 || y1 * 0.03; y0 -= pad; y1 += pad;
  const X = (d) => P.l + ((Date.parse(d) - x0) / (x1 - x0)) * (w - P.l - P.r);
  const Y = (v) => P.t + (1 - (v - y0) / (y1 - y0)) * (h - P.t - P.b);
  let g = '';
  for (let i = 0; i <= 4; i++) { const v = y0 + ((y1 - y0) * i) / 4; g += `<line x1="${P.l}" x2="${w - P.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eee"/><text x="${P.l - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="#6b7280">${eok(Math.round(v / 100) * 100)}</text>`; }
  for (let i = 0; i <= 3; i++) { const d = new Date(x0 + ((x1 - x0) * i) / 3).toISOString().slice(0, 10); g += `<text x="${X(d)}" y="${h - 8}" text-anchor="middle" font-size="11" fill="#6b7280">${md(d)}</text>`; }
  for (const l of links) g += `<line x1="${X(l.a[0])}" y1="${Y(l.a[1])}" x2="${X(l.b[0])}" y2="${Y(l.b[1])}" stroke="${l.color}" stroke-dasharray="4 3"/>`;
  for (const s of series) {
    const pts = s.pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ');
    g += `<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2"${s.dash ? ' stroke-dasharray="5 3"' : ''}/>`;
    if (s.pts.length < 40) g += s.pts.map((p) => `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="2.6" fill="${s.color}"/>`).join('');
  }
  for (const d of dots) g += `<circle cx="${X(d.x)}" cy="${Y(d.y)}" r="${d.r || 3}" fill="${d.fill ?? d.color}" stroke="${d.color}" opacity="${d.o ?? 0.85}"><title>${esc(d.label || '')}</title></circle>`;
  const leg = series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('') + (dots.length ? '<span><i style="background:#9ca3af;border-radius:50%"></i>실거래</span>' : '');
  return `<svg class="ch" viewBox="0 0 ${w} ${h}" role="img">${g}</svg><div class="small muted" style="display:flex;gap:14px;margin:4px 2px">${leg}</div>`;
}
const spark = (pts, color = '#1d4ed8') => {
  if (pts.length < 2) return '';
  const ys = pts.map((p) => p[1]), lo = Math.min(...ys), hi = Math.max(...ys), w = 70, h = 20;
  const p = pts.map((q, i) => `${((i / (pts.length - 1)) * w).toFixed(1)},${(hi === lo ? h / 2 : h - 2 - ((q[1] - lo) / (hi - lo)) * (h - 4)).toFixed(1)}`).join(' ');
  return `<svg width="${w}" height="${h}"><polyline points="${p}" fill="none" stroke="${color}" stroke-width="1.5"/></svg>`;
};

// ---------- 실거래(공개 자료) ----------
const tradeCache = new Map();
async function loadTrades(key) {
  if (!key) return [];
  const [code, apt, umd] = key.split('|');
  if (!tradeCache.has(code)) tradeCache.set(code, fetch(`../data/realestate/apt/${code}.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  const data = await tradeCache.get(code);
  const rows = (data && data[apt]) || [];
  return rows.filter((r) => !umd || !r[6] || r[6] === umd).map((r) => ({ date: String(r[0]).length === 8 ? `${r[0].slice(0, 4)}-${r[0].slice(4, 6)}-${r[0].slice(6)}` : r[0], area: +r[1], floor: +r[2] || null, price: +r[3], cancel: +r[4] || 0 }))
    .filter((r) => r.date && r.price).sort((a, b) => (a.date < b.date ? -1 : 1));
}
async function aptOptions(code) {
  if (!tradeCache.has(code)) tradeCache.set(code, fetch(`../data/realestate/apt/${code}.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  const data = await tradeCache.get(code);
  if (!data) return [];
  return Object.entries(data).map(([apt, rows]) => `${code}|${apt}|${rows[0]?.[6] || ''}`);
}

// ---------- 화면: 단지 목록 ----------
async function overview() {
  const [o, st] = await Promise.all([api('/api/overview'), api('/api/status').catch(() => ({ rows: [] }))]);
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
  const doneToday = st.rows.filter((r) => r.day === today && r.complete).length;
  $('#meta').textContent = o.last_crawl ? `마지막 수집 ${o.last_crawl} · 오늘 ${doneToday}/${o.complexes.length}단지` : '';
  const prev = new Map(o.week_ago.map((r) => [`${r.complex_no}|${r.trade}|${r.area_key}`, r]));
  const cnt = {}; for (const c of o.counts) (cnt[c.complex_no] ||= {})[c.status] = c.n;
  const waiting = (o.targets || []).filter((t) => !o.complexes.some((c) => c.molit_key === t.key));
  const waitHtml = waiting.length ? `<h2>수집 대기 (${waiting.length})</h2><div class="grid">${waiting.map((t) => `<div class="card"><b>${esc(t.apt)}</b> <span class="muted small">${esc(t.region)} ${esc(t.umd)}</span><div class="muted small">${t.complex_no ? '네이버 단지 확인됨 · 다음 수집 때 기록' : '네이버 단지를 찾는 중'}</div></div>`).join('')}</div>` : '';
  if (!o.complexes.length) { main.innerHTML = `<h1>내 단지 호가</h1><div class="note">${o.targets?.length ? '렛츠에셋에서 ★ 한 단지를 곧 기록합니다.' : '렛츠에셋 내 동네에서 아파트의 ★ 를 누르면 여기에 나타나고, 매일 자동으로 기록됩니다.'}</div>${waitHtml}`; return; }
  main.innerHTML = `<h1>내 단지 호가</h1><p class="muted small">관심단지 ${o.complexes.length}곳 · 매일 아침 기록 · 이 화면은 로그인한 사람만 봅니다</p><div class="grid">` + o.complexes.map((c) => {
    const rows = o.latest.filter((r) => r.complex_no === c.no && r.trade === 'A1').sort((a, b) => b.n - a.n).slice(0, 3);
    const lines = rows.map((r) => {
      const p = prev.get(`${c.no}|A1|${r.area_key}`);
      const ch = p && p.median ? ((r.median / p.median) - 1) * 100 : null;
      return `<div class="row small"><span>${r.area_key}㎡ · 매물 ${r.n}</span><span class="num">최저 <b>${eok(r.min)}</b> · 중위 ${eok(r.median)} ${pctTxt(ch)}</span></div>`;
    }).join('') || '<div class="muted small">매매 호가 기록 없음</div>';
    const k = cnt[c.no] || {};
    return `<a class="card" href="#/c/${c.no}"><div class="row"><b>${esc(c.name)}</b><span class="muted small">판매중 ${k.active || 0} · 사라짐 ${k.gone || 0}</span></div>${lines}</a>`;
  }).join('') + '</div>' + waitHtml;
}

// ---------- 화면: 단지 상세 ----------
const FACT_LABEL = { units: '세대수', dongs: '동수', use_date: '사용승인', parking: '주차', parking_per_unit: '세대당 주차', far: '용적률', bcr: '건폐율', builder: '시공사', heat: '난방', fuel: '연료', floor_max: '최고층', floor_min: '최저층' };
// 네이버 단지 사진·정보: 사진은 복사하지 않고 네이버 주소를 그대로 불러온다(비공개 열람 전용).
function metaHtml(m) {
  if (!m) return '<p class="muted small">단지 사진·정보는 다음 수집 때 함께 채워집니다.</p>';
  const ph = (m.photos || []).map((u) => `<img src="${esc(u)}" alt="단지 사진" loading="lazy" referrerpolicy="no-referrer" style="height:120px;border-radius:8px;margin-right:6px">`).join('');
  const pl = (m.plans || []).map((u) => `<img src="${esc(u)}" alt="평면도" loading="lazy" referrerpolicy="no-referrer" style="height:120px;border-radius:8px;margin-right:6px;background:#fff">`).join('');
  const f = Object.entries(m.facts || {}).filter(([k]) => FACT_LABEL[k]).map(([k, v]) => `<span><b>${esc(FACT_LABEL[k])}</b> ${esc(v)}</span>`).join(' · ');
  return `${ph ? `<div style="overflow-x:auto;white-space:nowrap;margin:8px 0">${ph}</div>` : ''}${pl ? `<p class="muted small" style="margin:6px 0 0">평면도</p><div style="overflow-x:auto;white-space:nowrap;margin:4px 0">${pl}</div>` : ''}${f ? `<p class="small">${f}</p>` : ''}<p class="muted small"><button class="lds-i" type="button" aria-label="사진·정보 출처" aria-expanded="false" data-tip="사진·정보 출처: 네이버 부동산(비공개 열람용 · 사진은 복사하지 않고 원본 주소로 표시)"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.7" r=".9" fill="currentColor" stroke="none"/></svg></button></p>`;
}
async function detail(no, q) {
  const [o, S, L] = await Promise.all([api('/api/overview'), api('/api/series?complex=' + no), api('/api/listings?complex=' + no)]);
  const cx = o.complexes.find((c) => c.no === no);
  if (!cx) { main.innerHTML = '<p class="muted">단지를 찾지 못했습니다. <a href="#/">목록으로</a></p>'; return; }
  const trade = q.get('t') || 'A1';
  const rowsT = S.rows.filter((r) => r.trade === trade);
  const areas = [...new Set(rowsT.map((r) => r.area_key))].sort((a, b) => a - b);
  const lastDay = Math.max(...rowsT.map(() => 0), 0);
  const areaCnt = {}; for (const r of rowsT) areaCnt[r.area_key] = r.n;
  const area = +q.get('a') || areas.sort((a, b) => (areaCnt[b] || 0) - (areaCnt[a] || 0))[0] || null;
  areas.sort((a, b) => a - b);
  const ser = rowsT.filter((r) => r.area_key === area);
  const trades = trade === 'A1' ? await loadTrades(cx.molit_key) : [];
  const near = trades.filter((x) => area && Math.abs(x.area - area) <= 1 && !x.cancel);
  const ls = L.listings.filter((l) => l.trade === trade && (!area || Math.round(l.area || 0) === area));
  const links = trade === 'A1' ? linkTrades(ls, trades) : new Map();
  const dup = dupGroups(ls);
  const lo = ser.length ? Date.parse(ser[0].day) - 86400000 * 365 : 0;
  const dots = near.filter((x) => Date.parse(x.date) >= lo).map((x) => ({ x: x.date, y: x.price, color: '#6b7280', fill: '#fff', label: `${x.date} ${eok(x.price)} ${x.floor || ''}층` }));
  const last = ser[ser.length - 1], first = ser[0];
  const chg = (a, b) => (a && b ? (b / a - 1) * 100 : null);
  const act = ls.filter((l) => l.status === 'active');
  const sold = [...links.values()];
  const avgGap = sold.length ? sold.reduce((s, x) => s + x.gapPct, 0) / sold.length : null;

  const chips = (arr, key, cur, lab) => arr.map((v) => `<button class="chip${v === cur ? ' on' : ''}" data-k="${key}" data-v="${v}">${lab(v)}</button>`).join('');
  main.innerHTML = `<p class="small"><a href="#/">← 단지 목록</a></p><h1>${esc(cx.name)}</h1><p class="muted small">${esc(cx.addr || '')} 기록 ${cx.first_day || ''} ~ ${cx.last_day || ''}</p>${metaHtml(L.meta)}
    <div class="chips">${chips(['A1', 'B1', 'B2'], 't', trade, (v) => TRADE[v])}</div>
    <div class="chips">${chips(areas, 'a', area, (v) => v + '㎡')}</div>
    <div class="kpis"><div class="kpi"><span class="muted small">최저 호가</span><b class="num">${eok(last?.min)}</b>${pctTxt(chg(first?.min, last?.min))}</div>
      <div class="kpi"><span class="muted small">중위 호가</span><b class="num">${eok(last?.median)}</b>${pctTxt(chg(first?.median, last?.median))}</div>
      <div class="kpi"><span class="muted small">판매중 매물</span><b class="num">${act.length}건</b><span class="muted small">사라진 ${ls.filter((l) => l.status === 'gone').length}건</span></div>
      ${trade === 'A1' ? `<div class="kpi"><span class="muted small">연결된 실거래</span><b class="num">${sold.length}건</b><span class="muted small">${avgGap == null ? '연결 없음' : `호가 대비 평균 ${avgGap.toFixed(1)}%`}</span></div>` : ''}</div>
    ${chart({ series: [{ name: '최저 호가', color: '#1d4ed8', pts: ser.map((r) => [r.day, r.min]) }, { name: '중위 호가', color: '#f59e0b', pts: ser.map((r) => [r.day, r.median]) }], dots })}
    ${trade === 'A1' ? `<div id="molit" class="small muted" style="margin:6px 2px"></div>` : ''}
    <h2>매물별 호가 (${ls.length}건)</h2>
    <table class="stack"><thead><tr><th>상태</th><th>동·층</th><th>호가 변화</th><th>기간</th><th>추이</th><th>실거래 연결</th></tr></thead><tbody>${ls.map((l) => {
      const h = (L.history[l.no] || []).map((r) => [r[0], r[1]]);
      const m = links.get(l.no);
      const st = m ? '<span class="tag sold">거래 추정</span>' : l.status === 'gone' ? '<span class="tag gone">사라짐</span>' : '<span class="tag act">판매중</span>';
      const d = chg(l.first_price, l.last_price);
      return `<tr class="l" data-no="${l.no}"><td>${st}${dup.get(l.no) ? `<div class="muted small">중복 ${dup.get(l.no)}</div>` : ''}</td><td>${esc(l.dong || '')} ${l.floor ?? ''}${l.floor_total ? '/' + l.floor_total : ''}층<div class="muted small">${esc(l.area_name || '')} ${esc(l.dir || '')}</div></td>
        <td class="num">${eok(l.first_price)} → <b>${eok(l.last_price)}</b> ${d ? pctTxt(d) : ''}</td><td class="small">${md(l.first_day)} ~ ${md(l.status === 'gone' ? l.gone_day : l.last_day)}</td><td class="sp">${spark(h)}</td>
        <td class="small">${m ? `${eok(m.trade.price)} (${m.gapPct > 0 ? '+' : ''}${m.gapPct}%) · ${m.trade.date.slice(5)}<div class="muted">${{ high: '높음', mid: '보통', low: '낮음' }[m.conf]}</div>` : '<span class="muted">-</span>'}</td></tr>
        <tr class="x" id="x${l.no}" hidden><td colspan="6"></td></tr>`;
    }).join('') || '<tr><td colspan="6" class="muted">매물 기록이 없습니다.</td></tr>'}</tbody></table>
    ${trade === 'A1' ? '<p class="small muted">실거래 연결은 사라진 매물을 국토부 실거래(같은 층·면적·비슷한 가격·전후 기간)와 맞춰 본 추정입니다. 신고 지연으로 최근 거래는 아직 없을 수 있습니다.</p>' : ''}`;

  main.querySelectorAll('.chip').forEach((b) => { b.onclick = () => { const p = new URLSearchParams(location.hash.split('?')[1] || ''); p.set(b.dataset.k, b.dataset.v); if (b.dataset.k === 't') p.delete('a'); location.hash = `#/c/${no}?${p}`; }; });
  main.querySelectorAll('tr.l').forEach((tr) => {
    tr.onclick = () => {
      const x = $('#x' + tr.dataset.no); x.hidden = !x.hidden;
      if (x.hidden || x.dataset.done) return; x.dataset.done = 1;
      const l = ls.find((v) => v.no === tr.dataset.no); const m = links.get(l.no);
      const h = (L.history[l.no] || []).map((r) => [r[0], r[1]]);
      const dd = m ? [{ x: m.trade.date, y: m.trade.price, color: '#15803d', r: 5, label: '실거래' }] : [];
      const lk = m && h.length ? [{ a: h[h.length - 1], b: [m.trade.date, m.trade.price], color: '#15803d' }] : [];
      x.firstElementChild.innerHTML = chart({ series: [{ name: '이 매물 호가', color: '#1d4ed8', pts: h }], dots: dd, links: lk, h: 200 }) + (l.desc ? `<p class="small muted">${esc(l.desc)} · ${esc(l.realtor || '')}</p>` : '');
    };
  });
  molitEditor(cx);
}

async function molitEditor(cx) {
  const box = $('#molit'); if (!box) return;
  box.innerHTML = cx.molit_key ? `실거래 연결: ${esc(cx.molit_key.split('|').slice(1, 3).join(' · '))} <button class="link small" id="mchg">바꾸기</button>`
    : '<b>실거래를 같은 그래프에 잇으려면</b> 이 단지의 국토부 단지를 한 번 골라 주세요. <button class="link small" id="mchg">고르기</button>';
  $('#mchg').onclick = async () => {
    const sum = await fetch('../data/realestate/summary.json').then((r) => r.json()).catch(() => null);
    const regions = (sum?.regions || []).map((r) => `<option value="${r.code}">${esc(r.name)}</option>`).join('');
    box.innerHTML = `<select id="mr">${regions}</select> <input id="ma" list="ml" placeholder="단지 이름 검색" style="width:220px"><datalist id="ml"></datalist> <button class="btn o small" id="ms">저장</button> <span id="me" class="err"></span>`;
    const fill = async () => { const o = await aptOptions($('#mr').value); $('#ml').innerHTML = o.map((v) => `<option value="${esc(v)}"></option>`).join(''); };
    $('#mr').onchange = fill; fill();
    $('#ms').onclick = async () => {
      const v = $('#ma').value.trim(); if (!/^\d+\|.+/.test(v)) { $('#me').textContent = '목록에서 골라 주세요'; return; }
      await api('/api/complex/' + cx.no, { method: 'PUT', body: JSON.stringify({ molit_key: v }) }); route();
    };
  };
}

// ---------- 라우터 ----------
async function route() {
  if (!TOKEN) return gate();
  $('#out').hidden = false;
  const [path, qs] = location.hash.replace(/^#/, '').split('?');
  const m = path.match(/^\/c\/(\d+)/);
  try { m ? await detail(m[1], new URLSearchParams(qs || '')) : await overview(); window.scrollTo(0, 0); }
  catch (e) { if (TOKEN) main.innerHTML = `<div class="note">불러오지 못했습니다: ${esc(e.message)}</div>`; }
}
function boot() { if (TOKEN) syncTargets(); TOKEN ? route() : gate(); }
window.addEventListener('hashchange', route);
boot();
