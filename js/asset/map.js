// 모노톤 지도 — 구/동 경계(SVG) + 보조지표 레이어(인구·개발호재) + 동·단지 핀.
// 외부 타일 없이 data/geo/bounds.json만으로 그린다. 좌표는 WGS84, 화면은 등장방형(위도 보정).
import { esc, n, pct } from './fmt.js';

const PAD = 22;
const ic_home = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5L12 4l8 6.5V20H4z"/><path d="M9.5 20v-6h5v6"/></svg>';

function projector(area, W, H) {
  const [x0, y0, x1, y1] = area;
  const kx = Math.cos(((y0 + y1) / 2) * Math.PI / 180);
  const gw = (x1 - x0) * kx, gh = (y1 - y0);
  const s = Math.min((W - PAD * 2) / gw, (H - PAD * 2) / gh);
  const ox = (W - gw * s) / 2, oy = (H - gh * s) / 2;
  const fx = (lon) => ox + (lon - x0) * kx * s;
  const fy = (lat) => oy + (y1 - lat) * s;
  fx.scale = s; fx.metersPerPx = 111320 / s;
  return [fx, fy];
}

function path(rings, fx, fy) {
  let d = '';
  for (const ring of rings) {
    d += 'M' + ring.map(([x, y]) => `${fx(x).toFixed(1)},${fy(y).toFixed(1)}`).join('L') + 'Z';
  }
  return d;
}

function rate(pop) {
  if (!pop || pop.length < 2) return null;
  const a = pop[0], b = pop[pop.length - 1];
  if (!a || !b) return null;
  return ((b / a - 1) * 100);
}

function mom(pop) {
  if (!pop || pop.length < 2) return null;
  const a = pop[pop.length - 2], b = pop[pop.length - 1];
  if (!a || !b) return null;
  return { delta: b - a, pct: (b / a - 1) * 100 };
}

function tint(v, cap = 3) {
  if (v === null || v === undefined) return null;
  const a = Math.min(1, Math.abs(v) / cap);
  return v >= 0 ? `rgba(217,45,32,${(0.06 + a * 0.26).toFixed(3)})`
    : `rgba(21,112,239,${(0.06 + a * 0.26).toFixed(3)})`;
}

// 구 중심(전체 보기)에서 호재·인구 밀도 배지
export function mountMap(box, ctx) {
  const {
    bounds, population, dev, regionCode, regionLabel, umd, layers,
    aptsByDong = {}, onPick,
  } = ctx;
  const sgg = bounds.sgg.filter((s) => s.legal);
  const byLegal = new Map(sgg.map((s) => [s.legal, s]));
  const region = byLegal.get(regionCode) || null;
  const dongs = (bounds.dong[regionCode] || []);
  const dongPop = population?.dongs?.[regionCode]?.dongs || {};
  const regionPop = population?.regions || {};

  const popProjects = (regionCode && dev?.projects ? dev.projects.filter((p) => p.region === regionCode && p.lat && p.lon) : []);
  const railNear = (dev?.rail || []).filter((r) => r.lat && r.lon);

  let selected = umd && dongs.some((d) => d.name === umd) ? umd : null;

  box.innerHTML = `<div class="mapwrap"><div class="mapcanvas"></div><div class="maplayers"></div></div>`;
  const wrap = box.querySelector('.mapwrap');
  const canvas = box.querySelector('.mapcanvas');
  const layerBox = box.querySelector('.maplayers');

  function area() {
    if (region) {
      const b = region.bbox;
      const w = b[2] - b[0], h = b[3] - b[1], pad = 0.003;
      return [b[0] - w * 0.035 - pad, b[1] - h * 0.05 - pad, b[2] + w * 0.035 + pad, b[3] + h * 0.05 + pad];
    }
    const xs = sgg.flatMap((s) => [s.bbox[0], s.bbox[2]]);
    const ys = sgg.flatMap((s) => [s.bbox[1], s.bbox[3]]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }

  function draw() {
    const W = Math.max(280, wrap.clientWidth || 800);
    const [x0, y0, x1, y1] = area();
    const lat0 = ((y0 + y1) / 2) * Math.PI / 180;
    const ratio = (y1 - y0) / ((x1 - x0) * Math.cos(lat0));
    const H = Math.round(Math.min(560, Math.max(250, (W - PAD * 2) * ratio + PAD * 2)));
    const [fx, fy] = projector([x0, y0, x1, y1], W, H);

    const parts = [];
    // 다른 구 — 옅은 바탕
    for (const s of sgg) {
      if (s.legal === regionCode) continue;
      const v = layers.pop && !region ? rate(regionPop[s.legal]?.pop) : null;
      const fill = v === null || v === undefined ? '#F4F4EF' : tint(v, 2.5);
      parts.push(`<path d="${path(s.rings, fx, fy)}" fill="${fill}" stroke="#DEDED7" stroke-width="0.8"/>`);
    }
    // 선택 구 — 동 경계까지
    if (region) {
      const v = layers.pop ? rate(regionPop[region.legal]?.pop) : null;
      parts.push(`<path d="${path(region.rings, fx, fy)}" fill="${layers.pop && v !== null && v !== undefined ? tint(v, 2.5) : '#FFFFFF'}" stroke="#111" stroke-width="1.2"/>`);
      for (const d of dongs) {
        const dp = dongPop[d.name];
        const r = layers.pop ? rate(dp?.pop) : null;
        const on = selected === d.name;
        parts.push(`<path class="dpoly${on ? ' on' : ''}" data-umd="${esc(d.name)}" d="${path(d.rings, fx, fy)}"
          fill="${layers.pop && r !== null && r !== undefined ? tint(r, 3) : 'transparent'}"
          stroke="${on ? '#111' : '#CFCFC7'}" stroke-width="${on ? 1.4 : 0.8}"/>`);
      }
      // 철도 반경
      if (layers.dev) {
        for (const r of railNear) {
          if (r.region !== regionCode && Math.hypot(r.lon - region.center[0], r.lat - region.center[1]) > 0.25) continue;
          const rad = (r.radius_m || 800) / fx.metersPerPx;
          parts.push(`<circle cx="${fx(r.lon).toFixed(1)}" cy="${fy(r.lat).toFixed(1)}" r="${Math.max(10, Math.min(140, rad)).toFixed(1)}"
            fill="none" stroke="#111" stroke-opacity=".32" stroke-dasharray="3 4"/>`);
        }

      }
    }
    canvas.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(regionLabel || '서울')} 지도">${parts.join('')}</svg>`;
    // 축척 — 화면 80px에 해당하는 거리를 100/200/500/1000m로 반올림
    const mpp = fx.metersPerPx;
    const cands = [100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000];
    const nice = [...cands].reverse().find((v) => v / mpp <= 84) || 100;
    const sw = Math.max(22, Math.round(nice / mpp));
    const label = nice >= 1000 ? `${nice / 1000}km` : `${nice}m`;
    canvas.insertAdjacentHTML('beforeend', `<span class="mscale"><i style="width:${sw}px"></i>${label}</span>`);

    // 핀 레이어 — 동 이름·인구, 호재 배지
    const pins = [];
    if (region) {
      dongs.forEach((d, di) => {
        const [px, py] = [fx(d.center[0]), fy(d.center[1])];
        const dp = dongPop[d.name];
        const r = rate(dp?.pop);
        const has = aptsByDong[d.name]?.length;
        pins.push(`<button class="mpin${selected === d.name ? ' on' : ''}${di % 2 ? ' alt' : ''}" type="button" data-umd="${esc(d.name)}"
          style="left:${(px / W * 100).toFixed(2)}%;top:${(py / H * 100).toFixed(2)}%"
          aria-label="${esc(d.name)}${r !== null ? ' 인구 ' + pct(r, 1) : ''}">
          <span class="dot"></span>
          <span class="lb">${esc(d.name.replace('제', '').replace(/동$/, ''))}${layers.pop && r !== null ? `<i class="${r >= 0 ? 'up' : 'down'}">${pct(r, 1)}</i>` : has ? `<i>${has}</i>` : ''}</span>
        </button>`);
      });
      if (layers.dev) {
        const seen = new Map();
        for (const p of popProjects) {
          let [px, py] = [fx(p.lon), fy(p.lat)];
          // 같은 좌표(같은 동 중심)에 겹치는 구역은 조금씩 밀어 보이게 한다
          const key = `${Math.round(px / 4)}:${Math.round(py / 4)}`;
          const k = seen.get(key) || 0;
          seen.set(key, k + 1);
          if (k) {
            const ang = k * 2.4, rad = 7 + Math.floor(k / 3) * 5;
            px += Math.cos(ang) * rad; py += Math.sin(ang) * rad;
          }
          const work = p.stage === '착공';
          pins.push(`<button class="dvin${work ? ' work' : ''}" type="button" data-dev="${esc(p.id)}" style="left:${(px / W * 100).toFixed(2)}%;top:${(py / H * 100).toFixed(2)}%" title="${esc(p.name)} · ${esc(p.stage)}" aria-label="${esc(p.name)} ${esc(p.stage)}"></button>`);
        }
      }
      // 선택한 동의 주요 단지 — 좌표 자료가 없어 동 중심 둘레에 근사 배치(범례에 표기)
      const sel = dongs.find((d) => d.name === selected);
      const apts = (aptsByDong[selected] || []).slice(0, 3);
      if (sel && apts.length) {
        const [cx, cy] = [fx(sel.center[0]), fy(sel.center[1])];
        const offs = sel && apts.length === 1 ? [[0, -20]] : apts.length === 2 ? [[-20, -16], [20, -16]] : [[-26, -14], [0, -30], [26, -14]];
        apts.forEach((a, i) => {
          const [dx, dy] = offs[i];
          pins.push(`<button class="apin" type="button" data-apt="${esc(a.apt)}" style="left:${((cx + dx) / W * 100).toFixed(2)}%;top:${((cy + dy) / H * 100).toFixed(2)}%" title="${esc(a.apt)} — 단지 페이지로">${ic_home}</button>`);
        });
      }
    } else {
      for (const s of sgg) {
        if (!s.legal) continue;
        const [px, py] = [fx(s.center[0]), fy(s.center[1])];
        const cnt = (dev?.stats?.by_gu || {})[s.name] || 0;
        pins.push(`<button class="gpin" type="button" data-code="${s.legal}" style="left:${(px / W * 100).toFixed(2)}%;top:${(py / H * 100).toFixed(2)}%"
          aria-label="${esc(s.name)}"><span>${esc(s.name.replace(/구$/, ''))}</span>${layers.dev && cnt ? `<i>${cnt}</i>` : ''}</button>`);
      }
    }
    layerBox.innerHTML = pins.join('');
    layerBox.style.height = H + 'px';
  }

  draw();
  const ro = new ResizeObserver(() => draw());
  ro.observe(wrap);

  // 상호작용
  function popover(html, x, y) {
    wrap.querySelectorAll('.mpop').forEach((p) => p.remove());
    const el = document.createElement('div');
    el.className = 'mpop';
    el.innerHTML = `<button class="x" type="button" aria-label="닫기">✕</button>${html}`;
    wrap.appendChild(el);
    const w = wrap.clientWidth;
    el.style.left = Math.min(Math.max(8, x - el.offsetWidth / 2), Math.max(8, w - el.offsetWidth - 8)) + 'px';
    el.style.top = Math.max(6, y - el.offsetHeight - 14) + 'px';
    el.querySelector('.x').addEventListener('click', () => el.remove());
    return el;
  }

  layerBox.addEventListener('click', (e) => {
    const g = e.target.closest('.gpin');
    if (g) { onPick?.({ type: 'gu', code: g.dataset.code }); return; }
    const dv = e.target.closest('[data-dev],.dvin');
    if (dv) {
      const p = dev.projects.find((x) => x.id === dv.dataset.dev);
      if (!p) return;
      const r = dv.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      popover(devCard(p), r.left - wr.left + r.width / 2, r.top - wr.top);
      return;
    }
    const ap = e.target.closest('.apin');
    if (ap) {
      onPick?.({ type: 'apt', umd: selected, apt: ap.dataset.apt });
      return;
    }
    const pin = e.target.closest('.mpin');
    if (pin) {
      selected = pin.dataset.umd;
      draw();
      const r = pin.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
      popover(dongCard(selected, { pop: dongPop[selected], apts: aptsByDong[selected] || [], dev: popProjects.filter((p) => p.dong === selected) }),
        r.left - wr.left + r.width / 2, r.top - wr.top);
      onPick?.({ type: 'dong', umd: selected });
    }
  });

  canvas.addEventListener('click', (e) => {
    const p = e.target.closest('.dpoly');
    if (!p) return;
    selected = p.dataset.umd;
    draw();
    onPick?.({ type: 'dong', umd: selected });
  });

  function dongCard(name, { pop, apts, dev: dv }) {
    const m = mom(pop?.pop), r = rate(pop?.pop);
    return `<div class="mpop-h"><b>${esc(name)}</b><span>${population?.months?.slice(-1)[0] || ''} 주민등록</span></div>
      <div class="mpop-g">
        <div><span>인구</span><b>${pop?.pop ? n(pop.pop[pop.pop.length - 1]) : '—'}</b></div>
        <div><span>전월</span><b class="${m && m.delta > 0 ? 'up' : m && m.delta < 0 ? 'down' : ''}">${m ? (m.delta > 0 ? '+' : '') + n(m.delta) + '명' : '—'}</b></div>
        <div><span>12개월</span><b class="${r > 0 ? 'up' : r < 0 ? 'down' : ''}">${r === null ? '—' : pct(r, 1)}</b></div>
        <div><span>세대</span><b>${pop?.hh ? n(pop.hh[pop.hh.length - 1]) : '—'}</b></div>
      </div>
      ${apts.length ? `<div class="mpop-l"><span class="k">단지</span>${apts.slice(0, 3).map((a) => `<a href="#/hood/a/${esc(a.code || '')}/${encodeURIComponent(a.apt)}">${esc(a.apt)}${a.p84 ? `<i>${(a.p84 / 10000).toFixed(1)}억</i>` : ''}</a>`).join('')}</div>` : ''}
      ${dv.length ? `<div class="mpop-l"><span class="k">호재</span>${dv.slice(0, 3).map((p) => `<span class="devpill">${esc(p.name)} · ${esc(p.stage)}</span>`).join('')}</div>` : ''}
      <a class="mpop-go" href="#/hood/r/${esc(regionCode)}/${encodeURIComponent(name)}">동 시세 · 40일선 차트 ${'→'}</a>`;
  }

  function devCard(p) {
    return `<div class="mpop-h"><b>${esc(p.name)}</b><span>${esc(p.gu || '')} ${esc(p.dong || '')}</span></div>
      <div class="mpop-g"><div><span>단계</span><b>${esc(p.stage)}</b></div>
      <div><span>세대</span><b>${p.units ? n(p.units) : '—'}</b></div>
      <div><span>사업</span><b>${esc(p.kind || '정비사업')}</b></div>
      <div><span>구분</span><b>${esc(p.public || '')}</b></div></div>
      <p class="mpop-n">${esc(p.addr || '')}${p.loc_approx ? ` · 위치 ${esc(p.loc_approx)}` : ''}</p>
      <div class="mpop-l"><span class="k">출처</span><a href="${esc(p.source.url)}" target="_blank" rel="noopener">서울시 정비사업 추진현황 ↗</a></div>`;
  }

  return { draw, setUmd(u) { selected = u; draw(); } };
}

// 인구 흐름 인포그래픽 — 12개월 막대(증감은 부호로만 색을 쓴다)
export function flowBars(months, pop, { height = 54, label = true } = {}) {
  if (!pop || pop.length < 2) return '<div class="empty tiny">인구 자료가 없습니다.</div>';
  const vals = pop.map((v) => v || 0);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = Math.max(1, hi - lo);
  const W = 240, H = height, gap = 2;
  const bw = (W - gap * (vals.length - 1)) / vals.length;
  const bars = vals.map((v, i) => {
    const h = 6 + ((v - lo) / span) * (H - 12);
    const up = i > 0 ? v >= vals[i - 1] : true;
    return `<rect x="${(i * (bw + gap)).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}"
      fill="${up ? '#D92D20' : '#1570EF'}" fill-opacity="${i === vals.length - 1 ? 0.9 : 0.28}" class="flowbar" style="--i:${i}"></rect>`;
  }).join('');
  return `<div class="flow"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" width="100%" height="${H}" aria-hidden="true">${bars}</svg>
    ${label ? `<div class="flowx"><span>${esc(months[0])}</span><span>${esc(months[months.length - 1])}</span></div>` : ''}</div>`;
}
