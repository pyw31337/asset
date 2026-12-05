const $ = (id) => document.getElementById(id);
const DEF = { enabled: true, ingestUrl: '', ingestToken: '', complexes: [], urlTemplate: 'https://new.land.naver.com/complexes/{no}', favoritesUrl: '', startHour: 8, discovery: true };
const send = (m) => new Promise((r) => chrome.runtime.sendMessage(m, r));

async function load() {
  const cfg = { ...DEF, ...((await chrome.storage.local.get('cfg')).cfg || {}) };
  $('ingestUrl').value = cfg.ingestUrl; $('ingestToken').value = cfg.ingestToken;
  $('complexes').value = cfg.complexes.map((c) => `${c.no} ${c.name || ''}`.trim()).join('\n');
  $('urlTemplate').value = cfg.urlTemplate; $('favoritesUrl').value = cfg.favoritesUrl;
  $('startHour').value = cfg.startHour; $('discovery').checked = cfg.discovery; $('enabled').checked = cfg.enabled;
  const { run, outbox } = await chrome.storage.local.get(['run', 'outbox']);
  const done = run?.done ? Object.keys(run.done).length : 0;
  $('st').textContent = [
    `단지 ${cfg.complexes.length}개 · 오늘 완료 ${done}개 · 상태 ${run?.status || '대기'}`,
    run?.errors && Object.keys(run.errors).length ? `실패: ${Object.entries(run.errors).map(([k, v]) => `${k}(${v})`).join(', ')}` : '',
    outbox?.length ? `서버 전송 대기 ${outbox.length}건` : '',
    run?.blockedUntil > Date.now() ? '⚠ 네이버가 막아 오늘은 쉬고 있습니다(자동 재개).' : '',
  ].filter(Boolean).join('\n');
}
$('save').onclick = async () => {
  const complexes = $('complexes').value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [no, ...n] = l.split(/\s+/); return { no, name: n.join(' ') };
  }).filter((c) => /^\d{3,12}$/.test(c.no));
  await chrome.storage.local.set({ cfg: { ingestUrl: $('ingestUrl').value.trim(), ingestToken: $('ingestToken').value.trim(), complexes,
    urlTemplate: $('urlTemplate').value.trim() || DEF.urlTemplate, favoritesUrl: $('favoritesUrl').value.trim(),
    startHour: +$('startHour').value || 8, discovery: $('discovery').checked, enabled: $('enabled').checked } });
  await load(); $('st').textContent += '\n저장했습니다.';
};
$('run').onclick = async () => { await send({ kind: 'runNow' }); $('st').textContent = '수집을 시작했습니다. 탭이 잠깐씩 열렸다 닫힙니다.'; };
$('test').onclick = async () => { const r = await send({ kind: 'testUpload' }); $('st').textContent = r?.ok ? '서버 연결 정상' : `연결 실패: ${r?.why}`; };
$('disc').onclick = async () => { const r = await send({ kind: 'saveDiscovery' }); $('st').textContent = `진단 로그 ${r?.n ?? 0}건을 다운로드/lets_listings/discovery.json 에 저장했습니다.`; };
$('reset').onclick = async () => { await send({ kind: 'resetToday' }); await load(); };
load();
