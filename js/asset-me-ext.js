/* 렛츠에셋 마이페이지 전용 블록 ([data-ext]) — §24-1-4
   공통 SDK의 '내 자산 기록'(수동 입력 자산)과 별도로, 렛츠에셋다운 기록을 서비스 저장소 안에서 채운다.
   ① 관심 종목 · 관심 단지 · 관심 동네(이 기기 + 계정 좋아요) ② 오늘 시장 요약(스냅샷 실측값) */
(function () {
  'use strict';
  var W_KEY = 'letsasset.watch.v1';

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function readWatch() {
    try {
      var v = JSON.parse(localStorage.getItem(W_KEY) || 'null');
      v = v && typeof v === 'object' ? v : {};
      return {
        symbols: Array.isArray(v.symbols) ? v.symbols.slice() : [],
        hoods: Array.isArray(v.hoods) ? v.hoods.slice() : [],
        apts: Array.isArray(v.apts) ? v.apts.slice() : [],
      };
    } catch (e) { return { symbols: [], hoods: [], apts: [] }; }
  }
  /* 다른 기기·계정에서 누른 좋아요(asset:s:<키> · asset:h:<코드>:<동> · asset:a:<코드>:<단지>)를 합친다 */
  function mergedWatch() {
    var w = readWatch();
    var A = window.LetsAuth;
    if (A && A.likes) {
      Object.keys(A.likes).forEach(function (k) {
        if (k.indexOf('asset:') !== 0) return;
        var id = k.slice(6), meta = A.likes[k] || {};
        if (id.indexOf('s:') === 0) {
          var key = id.slice(2);
          if (!w.symbols.some(function (x) { return x.k === key; }))
            w.symbols.push({ k: key, n: meta.title || key, m: String(meta.subtitle || '').replace(/^종목 · /, '') });
        } else if (id.indexOf('h:') === 0) {
          var hp = id.slice(2).split(':'); var hcode = hp[0], humd = hp[1] || '';
          if (hcode && !w.hoods.some(function (x) { return x.code === hcode && (x.umd || '') === humd; }))
            w.hoods.push({ code: hcode, name: meta.title || humd || hcode, group: String(meta.subtitle || '').replace(/^동네 · /, ''), umd: humd || null });
        } else if (id.indexOf('a:') === 0) {
          var ap = id.slice(2).split(':'); var acode = ap[0], aapt = ap[1] || '';
          if (acode && aapt && !w.apts.some(function (x) { return x.code === acode && x.apt === aapt; }))
            w.apts.push({ code: acode, region: String(meta.subtitle || '').replace(/^단지 · /, ''), apt: aapt, umd: '' });
        }
      });
    }
    return w;
  }
  function dateOnly(v) {
    if (!v) return '';
    if (window.LdsDate) return window.LdsDate.dateOnly(v);
    var m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(v);
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return m[1] + '.' + m[2] + '.' + m[3] + ' (' + '일월화수목금토'[d.getUTCDay()] + ')';
  }
  function dateTime(v) {
    if (!v) return '';
    if (window.LdsDate) return window.LdsDate.format(v);
    return String(v).replace('T', ' ').slice(0, 16);
  }
  function num(v, dec) {
    if (v == null || !isFinite(v)) return '—';
    return Number(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  function pctMark(v) {
    if (v == null || !isFinite(v)) return '';
    var sign = v > 0 ? '+' : (v < 0 ? '\u2212' : '');
    return sign + Math.abs(v).toFixed(2) + '%';
  }
  function chgCls(v) { return v > 0 ? 'up' : (v < 0 ? 'down' : 'flat'); }

  function ensureBlock() {
    var host = document.getElementById('lets-mypage');
    if (!host) return null;
    var wrap = host.querySelector('.mp-wrap');
    if (!wrap) return null;
    var box = wrap.querySelector('.lp-asset-ext');
    if (!box) {
      box = document.createElement('section');
      box.className = 'mp-ext lp-asset-ext';
      box.setAttribute('data-ext', '');
      box.setAttribute('aria-live', 'polite');
      var after = wrap.querySelector('.mp-stats') || wrap.querySelector('.mp-quick')
        || wrap.querySelector('.mp-guest') || wrap.querySelector('.mp-head');
      if (after && after.parentNode) after.parentNode.insertBefore(box, after.nextSibling);
      else wrap.appendChild(box);
    }
    return box;
  }

  function rowsHtml(rows) {
    if (!rows.length) return '';
    return '<ul class="mp-extlist">' + rows.map(function (r) {
      return '<li><a href="' + esc(r.href) + '"><span class="n">' + esc(r.name) + '</span>'
        + (r.note ? '<span class="c">' + esc(r.note) + '</span>' : '') + '</a></li>';
    }).join('') + '</ul>';
  }

  function render() {
    var box = ensureBlock();
    if (!box) return;
    var w = mergedWatch();
    var A = window.LetsAuth;
    var logged = !!(A && A.user);
    var snapP = fetch('data/market/snapshot.json', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });

    snapP.then(function (snap) {
      var idx = {};
      ((snap && snap.items) || []).forEach(function (it) { idx[it.y] = it; });
      var picks = [['^KS11', '코스피', 2], ['^KQ11', '코스닥', 2], ['^GSPC', 'S&P 500', 2], ['KRW=X', '원/달러', 2]];
      var marketRows = picks.map(function (p) {
        var it = idx[p[0]]; if (!it) return '';
        return '<li><a href="./#/s/' + encodeURIComponent(p[0]) + '"><span class="n">' + esc(p[1]) + ' <b class="num">' + num(it.last, p[2]) + '</b></span>'
          + '<span class="c ' + chgCls(it.chg1d) + '">' + pctMark(it.chg1d) + '</span></a></li>';
      }).filter(Boolean);

      var symRows = w.symbols.slice(0, 5).map(function (x) {
        return { href: './#/s/' + encodeURIComponent(x.k || ''), name: x.n || x.k || '종목', note: x.m || '' };
      });
      var aptRows = w.apts.slice(0, 3).map(function (x) {
        return { href: './#/hood/a/' + encodeURIComponent(x.code || '') + '/' + encodeURIComponent(x.apt || ''), name: x.apt || '단지', note: x.region || '' };
      });
      var hoodRows = w.hoods.slice(0, 3).map(function (x) {
        return { href: './#/hood/r/' + encodeURIComponent(x.code || '') + (x.umd ? '/' + encodeURIComponent(x.umd) : ''), name: x.name || x.code || '동네', note: x.group || '' };
      });

      box.innerHTML = '<h2>렛츠에셋 관심 기록</h2>'
        + '<div class="mp-extline"><b>' + w.symbols.length + '종목</b><span>관심 단지 ' + w.apts.length + '곳 · 관심 동네 ' + w.hoods.length + '곳'
        + (logged ? ' · 계정에 저장됨' : ' · 이 기기에 저장됨') + '</span></div>'
        + (symRows.length || aptRows.length || hoodRows.length
          ? (symRows.length ? '<p class="mp-extlabel">관심 종목</p>' + rowsHtml(symRows) : '')
            + (aptRows.length ? '<p class="mp-extlabel">관심 단지</p>' + rowsHtml(aptRows) : '')
            + (hoodRows.length ? '<p class="mp-extlabel">관심 동네</p>' + rowsHtml(hoodRows) : '')
          : '<div class="mp-extline" style="margin-top:10px"><span>아직 하트한 종목·단지가 없습니다 — 시세 표에서 ♥를 누르면 여기에 모입니다.</span></div>')
        + '<p class="mp-extlabel">오늘 시장 요약</p>'
        + (marketRows.length
          ? '<ul class="mp-extlist">' + marketRows.join('') + '</ul>'
            + '<p class="mp-extnote">시세 기준 ' + esc(dateTime(snap.updated_at)) + ' · Yahoo Finance 일봉·네이버 증권</p>'
          : '<div class="mp-extline"><span>시장 요약을 불러오지 못했습니다.</span></div>')
        + '<div class="mp-quick" style="border:0;padding:12px 0 0">'
        + '<a href="./#/me">내 자산관리</a><a href="./#/home">오늘 종합 보기</a><a href="./#/today">금융·투자 보기</a></div>';
    });
  }

  var last = 0;
  function schedule() {
    var now = Date.now();
    if (now - last < 80) return;
    last = now;
    render();
  }

  window.addEventListener('watch-change', schedule);
  window.addEventListener('storage', schedule);
  if (window.LetsAuth && window.LetsAuth.on) {
    ['ready', 'auth', 'likes'].forEach(function (k) { window.LetsAuth.on(k, schedule); });
  }
  var host = document.getElementById('lets-mypage');
  if (host && 'MutationObserver' in window) {
    new MutationObserver(function () {
      if (!host.querySelector('.lp-asset-ext')) schedule();
    }).observe(host, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
  else schedule();
  setTimeout(schedule, 1200);
})();
