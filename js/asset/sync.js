// 렛츠에셋 ♥ 아파트 목록을 비공개 호가 서버로 맞춘다(수집 대상이 된다).
// /listings/ 에서 한 번 로그인한 브라우저에서만 동작한다 — 로그인 정보가 없으면 아무것도 하지 않는다.
const W_KEY = 'letsasset.watch.v1';
let timer = 0;

export function syncTargets() {
  clearTimeout(timer);
  timer = setTimeout(run, 800);
}

async function run() {
  const api = localStorage.getItem('ls_api'), token = localStorage.getItem('ls_token');
  if (!api || !token) return;
  let apts = [];
  try { apts = JSON.parse(localStorage.getItem(W_KEY) || '{}').apts || []; } catch { return; }
  const items = apts.map((a) => ({ code: a.code, apt: a.apt, umd: a.umd || '', region: a.region || '', q: a.q || '' }));
  try {
    await fetch(api.replace(/\/+$/, '') + '/api/targets', {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ items }),
    });
  } catch { /* 네트워크 문제는 다음 ♥ 변경 때 다시 */ }
}
