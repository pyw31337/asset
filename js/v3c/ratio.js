// v3-C 전세가율 경계 가드 — 단일 진입점.
// 100% 초과는 자료 이상으로 보고 null 로 바꿔 중위·순위·차트에서 제외하고,
// 화면에는 숫자 대신 '확인 필요' 로 표시한다. 100 은 정상 경계값이다.
export function ratioState(v) {
  if (v == null || v === '') return 'missing';
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 'missing';
  return n > 100 ? 'check' : 'ok';
}

export function safeRatio(v) {
  return ratioState(v) === 'ok' ? Number(v) : null;
}

export function ratioLabel(v) {
  const s = safeRatio(v);
  if (s != null) return `${s}%`;
  return ratioState(v) === 'check' ? '확인 필요' : '—';
}

// 건수 정합: total === ok + check + missing 이 항상 성립한다.
export function ratioCounts(values) {
  const c = { total: 0, ok: 0, check: 0, missing: 0 };
  for (const v of values || []) { c.total += 1; c[ratioState(v)] += 1; }
  return c;
}
