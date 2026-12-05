// MAIN 세계 → 확장 프로그램 배경으로 전달
window.addEventListener('message', (e) => {
  if (e.source !== window || e.data?.src !== 'lets-listing') return;
  const { src, ...m } = e.data;
  try { chrome.runtime.sendMessage({ kind: 'page', ...m, page: location.href }); } catch { /* 확장 새로고침 중 */ }
});
