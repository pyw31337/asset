/* 시세 기준 시각 — 화면마다 다른 '장중/마감'을 만들지 않기 위한 한 곳.
   스냅샷 수집 시각(SNAP.updated_at)만 보면 15:30 이후에 열어도 14:01 스냅샷을 '장중'으로 남긴다.
   그래서 지금 KST 시각과 수집 시각을 함께 본다.

   phase
     open    장중 (지금 15:30 이전 · 오늘 값)
     closed  확정 종가 (수집기가 장 마감 뒤에 closed 로 확인)
     stale   장은 닫혔는데 수집값이 장중 값 → '장중 스냅샷 · 14:01' 처럼 수집 시각을 함께 적는다
     prev    오늘 값이 아님(주말·휴장·이전 거래일)
     foreign 해외·환율·원자재·가상자산 — 거래소 시간대가 달라 KR 규칙을 쓰지 않는다
*/
(function () {
  'use strict';
  const KR = ['kr_index', 'kr_stock'];
  const CLOSE_HM = '15:30';

  function kstNow() {
    const d = new Date(Date.now() + 9 * 3600 * 1000);
    const iso = d.toISOString();
    return { date: iso.slice(0, 10), hm: iso.slice(11, 16), dow: d.getUTCDay() };
  }
  function snapParts(snap) {
    const u = (snap && snap.updated_at) || '';
    return { date: u.slice(0, 10), hm: u.slice(11, 16) };
  }

  /** 국내 시세의 기준 상태 */
  function phase(it, snap) {
    if (!it) return 'foreign';
    if (!KR.includes(it.group)) return 'foreign';
    const now = kstNow();
    const sp = snapParts(snap);
    if (it.quote_status === 'cached') return 'cached';
    if (it.derived) return 'calculated';
    if (it.asof !== now.date) return 'prev';
    if (it.quote_status === 'closed' && (!sp.hm || sp.hm >= CLOSE_HM)) return 'closed';
    return now.hm >= CLOSE_HM ? 'stale' : 'open';
  }

  /** 표 셀 라벨 — 수집 시각이 장 마감 전이면 그 시각을 라벨에 함께 적는다 */
  function label(it, snap) {
    const sp = snapParts(snap);
    switch (phase(it, snap)) {
      case 'open': return '장중 일봉';
      case 'closed': return '정규장 마감 후 일봉';
      case 'stale': return sp.hm ? `장중 스냅샷 · ${sp.hm}` : '장중 스냅샷';
      case 'cached': return '이전 수집값';
      case 'calculated': return '계산값';
      case 'prev': return '이전 거래일 일봉';
      default: {
        const labels = { closed: '정규장 마감 후 일봉', previous: '이전 거래일 일봉', intraday: '장중 일봉',
          unconfirmed: '마감 미확인', cached: '이전 수집값', calculated: '계산값' };
        if (it.quote_status) return labels[it.quote_status] || labels.unconfirmed;
        if (it.derived) return labels.calculated;
        return it.asof < sp.date ? labels.previous : labels.unconfirmed;
      }
    }
  }

  /** 머리말·리드 문장용 — 마감/장중 판단과 기준 시각을 한 값으로 */
  function headline(it, snap) {
    const p = phase(it, snap);
    const sp = snapParts(snap);
    const at = sp.hm || '';
    return {
      phase: p,
      at,
      word: p === 'closed' ? '마감' : p === 'open' ? '장중' : p === 'stale' ? '장중' : p === 'prev' ? '이전 거래일' : '수집',
      // 리드 문장에 붙일 기준 시각 — '14:01 기준'
      basis: at ? `${at} 기준` : '',
      // 마감한 시장인데 종가가 아직이면 참
      stale: p === 'stale',
    };
  }

  window.LetsQuote = { KR, CLOSE_HM, kstNow, snapParts, phase, label, headline };
})();
