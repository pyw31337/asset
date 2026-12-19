// 상단 신규 입법·시행 알림 — 부동산·자산 법안이 시행·가결·공포·발의된 것을 첫 화면 위에 알린다.
// 접고 펼친 상태는 이 브라우저에 기억한다. 자료: data/law/re_laws_alerts.json (build_law_digest.py)
import { lawAlerts, krDate } from './lawsdata.js?v=20261219b';
import { esc, icon, n } from './fmt.js';

const KEY = 'asset.lawbar.open';
const TOP = 8;
const STAGE_TONE = { '시행 예정': 'soon', '시행': 'live', '가결': 'pass', '공포': 'pub', '발의': 'hold' };

function isOpen() {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}
function setOpen(v) {
  try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* 저장 못 해도 화면은 동작 */ }
}

// 단계별로 '언제 무엇이 있었나'를 일상 말로
function whenLine(it) {
  if (it.stage === '시행 예정') return `${krDate(it.apply || it.when)}부터 시행`;
  if (it.stage === '시행') return it.when === todayIso() ? '오늘부터 시행' : `${krDate(it.when)}부터 시행 중`;
  if (it.stage === '가결') return `${krDate(it.when)} 본회의 통과 — 공포 대기`;
  if (it.stage === '공포') return `${krDate(it.when)} 공포`;
  return `${krDate(it.when)} 발의 — 심사 중`;
}

function todayIso() {
  const d = new Date();
  const p = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function summaryLine(items) {
  const c = { '시행 예정': 0, '시행': 0, '가결': 0, '공포': 0, '발의': 0 };
  items.forEach((it) => { if (it.stage in c) c[it.stage] += 1; });
  const parts = [];
  if (c['시행 예정']) parts.push(`시행 예정 ${n(c['시행 예정'])}건`);
  if (c['시행']) parts.push(`최근 시행 ${n(c['시행'])}건`);
  if (c['가결']) parts.push(`가결·공포 대기 ${n(c['가결'])}건`);
  if (c['공포']) parts.push(`공포 ${n(c['공포'])}건`);
  if (c['발의']) parts.push(`새로 발의 ${n(c['발의'])}건`);
  return parts.slice(0, 3).join(' · ') || '새 소식 없음';
}

function headLine(items) {
  const soon = items.find((it) => it.stage === '시행 예정');
  if (soon) return `다음 달부터 바뀌는 부동산 법이 있습니다`;
  const today = items.find((it) => it.stage === '시행' && it.when === todayIso());
  if (today) return `오늘부터 시행되는 부동산 법이 있습니다`;
  const passed = items.find((it) => it.stage === '가결');
  if (passed) return `국회를 통과해 공포를 기다리는 부동산 법이 있습니다`;
  return '부동산 법이 움직였습니다';
}

export function mountLawBar() {
  const host = document.getElementById('lawbar');
  if (!host) return;
  lawAlerts().then((feed) => {
    const items = (feed && feed.items) || [];
    if (!items.length) { host.hidden = true; return; }
    paint(host, feed, items);
  }).catch(() => { host.hidden = true; });
}

function paint(host, feed, items) {
  const open = isOpen();
  const top = items.slice(0, TOP);
  const stamp = feed.generated_at ? ((window.LdsDate && window.LdsDate.dateOnly(feed.generated_at)) || (function(v){const m=String(v).match(/^(\d{4})[-.](\d{2})[-.](\d{2})/); if(!m) return String(v); const w=['일','월','화','수','목','금','토'][new Date(Date.UTC(+m[1],+m[2]-1,+m[3])).getUTCDay()]; return `${m[1]}.${m[2]}.${m[3]} (${w})`;})(feed.generated_at)) : '';
  host.innerHTML = `
    <div class="wrap">
      <div class="lb-bar">
        <span class="lb-k">법</span>
        <p class="lb-txt"><b>${esc(headLine(items))}</b><span>${esc(summaryLine(items))}</span></p>
        <button class="lb-btn" type="button" data-lb-toggle aria-expanded="${open}">${open ? '접기' : '자세히'}${icon.chev}</button>
      </div>
      <div class="lb-body" ${open ? '' : 'hidden'}>
        <ul class="lb-list">
          ${top.map((it) => `<li><a href="#/hood/laws?no=${encodeURIComponent(it.no)}">
            <span class="lb-st ${STAGE_TONE[it.stage] || ''}">${esc(it.stage)}</span>
            <span class="lb-nm">${esc(it.name)}${it.n > 1 ? `<small>외 ${n(it.n - 1)}건</small>` : ''}</span>
            <span class="lb-mt">${esc(whenLine(it))}${it.cat ? ` · ${esc(it.cat)}` : ''}${it.relevance === '자산·세제' ? ' · 자산·세제' : ''}</span>
          </a></li>`).join('')}
        </ul>
        <div class="lb-foot">
          <a href="#/hood/laws">법안 원장에서 ${n(items.length)}건 모두 보기 ${icon.arrow}</a>
          ${stamp ? `<span>원장 기준 ${stamp} · 시행일·계도기간은 부칙에서 확인된 것만</span>` : ''}
        </div>
      </div>
    </div>`;
  host.hidden = false;
  const btn = host.querySelector('[data-lb-toggle]');
  const body = host.querySelector('.lb-body');
  btn.addEventListener('click', () => {
    const next = body.hidden;
    body.hidden = !next;
    btn.setAttribute('aria-expanded', String(next));
    btn.innerHTML = `${next ? '접기' : '자세히'}${icon.chev}`;
    setOpen(next);
  });
  // 법안 원장으로 가면 배너는 그대로 두고, 화면 이동은 앱 라우터가 맡는다.
  host.querySelectorAll('.lb-list a').forEach((a) => a.addEventListener('click', () => {
    if (!isOpen()) setOpen(true);
  }));
}
