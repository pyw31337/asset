// 시세가 언제 어떤 값인지 한 줄로 밝힌다(장중 값을 종가라고 적지 않는다).
import { dDot } from './core.js';

export function quoteBasis(item) {
  if (!item || !item.asof) return '직전 시세';
  const day = dDot(item.asof); const at = String(item.fetched_at || '').match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  switch (item.quote_status) {
    case 'closed': case 'previous': return `${day} 종가 기준`;
    case 'intraday': return at ? `${dDot(at[1])} ${at[2]} 장중 시세` : `${day} 장중 시세`;
    case 'calculated': return `${day} 시세로 계산한 값`;
    default: return `${day} 시세 · 마감 여부 미확인`;
  }
}
