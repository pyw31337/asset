const $ = (id) => document.getElementById(id);
const send = (m) => new Promise((r) => chrome.runtime.sendMessage(m, r));
async function load() {
  const r = await send({ kind: 'status' });
  if (!r?.srv) { $('st').textContent = '설정 파일(config.local.json)이 없습니다.\n설치 안내를 다시 확인해 주세요.'; return; }
  const t = r.targets || [], done = r.run?.done || {};
  const ready = t.filter((x) => x.complex_no);
  $('st').textContent = [
    `렛츠에셋 ★ 단지 ${t.length}개 (네이버 단지 찾음 ${ready.length}개)`,
    `오늘 수집 완료 ${ready.filter((x) => done[x.complex_no]).length}개 · 상태 ${r.run?.status || '대기'}`,
    r.run?.blockedUntil > Date.now() ? '⚠ 네이버가 막아 오늘은 쉬는 중입니다(자동 재개).' : '',
    r.outbox ? `서버 전송 대기 ${r.outbox}건` : '',
    t.length ? '' : '렛츠에셋 내 동네에서 ★ 를 누르면 여기에 나타납니다.',
  ].filter(Boolean).join('\n');
}
$('run').onclick = async () => { await send({ kind: 'runNow' }); $('st').textContent = '수집을 시작했습니다. 탭이 잠깐씩 열렸다 닫힙니다.'; };
$('refresh').onclick = async () => { await send({ kind: 'refresh' }); await load(); };
load();
