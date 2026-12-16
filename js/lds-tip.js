/* ⓘ — 상시 출처·설명·수집일자 문구 대신, 눌렀을 때만 보이는 정보.
   말풍선을 document.body 에 붙는 position:fixed 요소로 그린다. 화면 어디를 눌러도
   상단·하단 고정 메뉴(z-index 100~1000대)보다 위에 뜨고, 아래 공간이 모자라면 위로
   뒤집히며, 좌우 끝에서는 화면 안으로 밀어 넣어 잘리지 않는다.
   데스크톱 롤오버 · 키보드 포커스 · 손가락 탭 모두 동작한다. */
(function () {
  var Z = 2147483000;          // 고정 내비게이션보다 항상 위
  var MARGIN = 10;             // 화면 가장자리 여백
  var GAP = 9;                 // 버튼과 말풍선 사이
  var bubble = null;
  var openFor = null;

  function ensure() {
    if (bubble && document.body.contains(bubble)) return bubble;
    bubble = document.createElement('div');
    bubble.className = 'lds-tip-bubble';
    bubble.setAttribute('role', 'tooltip');
    bubble.style.position = 'fixed';
    bubble.style.zIndex = String(Z);
    bubble.style.maxWidth = 'min(290px, calc(100vw - 20px))';
    document.body.appendChild(bubble);
    return bubble;
  }

  function place(el) {
    var tip = el.getAttribute('data-tip') || '';
    if (!tip) return hide();
    var b = ensure();
    b.textContent = tip;
    b.classList.add('on');
    var r = el.getBoundingClientRect();
    var vw = window.innerWidth, vh = window.innerHeight;
    var bw = b.offsetWidth, bh = b.offsetHeight;
    // 위쪽 공간이 모자라면 아래로 뒤집는다.
    var below = r.top < bh + GAP + MARGIN;
    var top = below ? r.bottom + GAP : r.top - GAP - bh;
    var left = r.left + r.width / 2 - bw / 2;
    left = Math.max(MARGIN, Math.min(left, vw - bw - MARGIN));
    if (top + bh > vh - MARGIN) top = Math.max(MARGIN, vh - MARGIN - bh);
    if (top < MARGIN) top = MARGIN;
    b.style.left = Math.round(left) + 'px';
    b.style.top = Math.round(top) + 'px';
    b.classList.toggle('is-below', below);
    openFor = el;
    el.setAttribute('aria-expanded', 'true');
  }

  function hide() {
    if (bubble) bubble.classList.remove('on');
    if (openFor) { openFor.setAttribute('aria-expanded', 'false'); openFor = null; }
  }

  function target(e) {
    return e.target && e.target.closest ? e.target.closest('.lds-i') : null;
  }

  document.addEventListener('mouseover', function (e) {
    var t = target(e);
    if (t) place(t);
  });
  document.addEventListener('mouseout', function (e) {
    var t = target(e);
    if (t && e.relatedTarget !== t && !t.contains(e.relatedTarget)) {
      if (!t.classList.contains('open')) hide();
    }
  });
  document.addEventListener('focusin', function (e) {
    var t = target(e);
    if (t) place(t);
  });
  document.addEventListener('focusout', function (e) {
    var t = target(e);
    if (t && !t.classList.contains('open')) hide();
  });
  document.addEventListener('click', function (e) {
    var t = target(e);
    if (!t) { if (openFor) { openFor.classList.remove('open'); hide(); } return; }
    e.preventDefault();
    e.stopPropagation();
    var wasOpen = t.classList.contains('open');
    if (openFor) openFor.classList.remove('open');
    if (wasOpen) { hide(); return; }
    t.classList.add('open');
    place(t);
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && openFor) { var t = openFor; t.classList.remove('open'); hide(); t.focus(); }
  });
  window.addEventListener('scroll', function () { if (openFor) place(openFor); }, true);
  window.addEventListener('resize', function () { if (openFor) place(openFor); });
  /* ⓘ 배치 정규화 — 혼자 한 줄을 차지하거나 제목 반대편 끝에 떨어진 ⓘ를
     가장 가까운 제목·라벨 옆 인라인으로 옮긴다. 화면 템플릿마다 복제하지 않고
     여기서 한 번만 처리하므로, 동적으로 그려지는 화면도 같은 규칙을 따른다. */
  function onlyTips(el) {
    if (!el || !el.children.length) return false;
    for (var i = 0; i < el.children.length; i++) {
      if (!el.children[i].classList.contains('lds-i')) return false;
    }
    for (var j = 0; j < el.childNodes.length; j++) {
      var node = el.childNodes[j];
      if (node.nodeType === 3 && /\S/.test(node.nodeValue || '')) return false;
    }
    return true;
  }

  function titleIn(root, wrap) {
    var selectors = ['h1', 'h2', 'h3', 'h4', '.kick > span', '.t', 'legend', 'label', '.ttl', '.title'];
    for (var s = 0; s < selectors.length; s++) {
      var list = root.querySelectorAll(selectors[s]);
      var found = null;
      for (var i = 0; i < list.length; i++) {
        var h = list[i];
        if (h === wrap || h.contains(wrap) || wrap.contains(h)) continue;
        if (!(h.compareDocumentPosition(wrap) & 4)) continue;
        var box = h.closest ? h.closest('section, .sec, .card, article, fieldset, details') : null;
        if (box && box !== root && !box.contains(wrap) && !/^(H1|H2)$/.test(h.tagName)) continue;
        if (h.closest && h.closest('a, button')) continue;
        found = h;
      }
      if (found) return found;
    }
    return null;
  }

  function findTitle(wrap) {
    var root = wrap.parentElement;
    while (root && root !== document.body) {
      var title = titleIn(root, wrap);
      if (title) return title;
      root = root.parentElement;
    }
    return null;
  }

  function trimBefore(tip) {
    var prev = tip.previousSibling;
    if (prev && prev.nodeType === 3) prev.nodeValue = (prev.nodeValue || '').replace(/\s+$/, '');
  }

  function normalizeTip(tip) {
    tip.setAttribute('data-lds-i-inline', '1');
    if (tip.tagName === 'BUTTON' && !tip.getAttribute('type')) tip.setAttribute('type', 'button');
    if (!tip.hasAttribute('aria-expanded')) tip.setAttribute('aria-expanded', 'false');
    var parent = tip.parentElement;
    if (!parent) return;
    if (parent.classList.contains('kick')) {
      var label = parent.firstElementChild;
      if (label && label !== tip && !label.classList.contains('lds-i')) label.appendChild(tip);
    } else if (!parent.id && onlyTips(parent)) {
      var host = parent.closest ? parent.closest('h1, h2, h3, h4, .sh-h') : null;
      if (host && host !== parent && host.classList.contains('sh-h')) {
        var sheetTitle = host.querySelector('.t');
        if (sheetTitle) sheetTitle.appendChild(tip);
      } else if (host && host !== parent) {
        host.insertBefore(tip, parent);
      } else if (!host) {
        var title = findTitle(parent);
        if (title) {
          var meta = title.querySelector('.meta');
          if (meta && meta.parentElement === title) title.insertBefore(tip, meta);
          else title.appendChild(tip);
        }
      }
      if (parent.children.length === 0 && !parent.id && parent.parentElement) parent.remove();
    }
    trimBefore(tip);
    var prev = tip.previousSibling;
    var hasPrev = false;
    while (prev) {
      if (prev.nodeType === 1 || /\S/.test(prev.nodeValue || '')) { hasPrev = true; break; }
      prev = prev.previousSibling;
    }
    tip.classList.toggle('lds-i--lead', !hasPrev && !!tip.nextSibling);
  }

  var normalizeScheduled = false;
  function normalizeTips() {
    normalizeScheduled = false;
    var tips = document.querySelectorAll('.lds-i:not([data-lds-i-inline])');
    for (var i = 0; i < tips.length; i++) normalizeTip(tips[i]);
  }

  function scheduleNormalize() {
    if (normalizeScheduled) return;
    normalizeScheduled = true;
    if (window.requestAnimationFrame) window.requestAnimationFrame(normalizeTips);
    else setTimeout(normalizeTips, 0);
  }

  function hasNewTip(node) {
    if (!node || node.nodeType !== 1) return false;
    if (node.classList && node.classList.contains('lds-i')) return !node.hasAttribute('data-lds-i-inline');
    return !!(node.querySelector && node.querySelector('.lds-i:not([data-lds-i-inline])'));
  }

  function watchTips() {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scheduleNormalize);
    else scheduleNormalize();
    if (window.MutationObserver && document.documentElement) {
      new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var added = mutations[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            if (hasNewTip(added[j])) { scheduleNormalize(); return; }
          }
        }
      }).observe(document.documentElement, { childList: true, subtree: true });
    }
  }
  watchTips();

  document.addEventListener('pointerover', function (e) {
    if (e.pointerType === 'touch') return;
    var t = target(e);
    if (t) place(t);
  });
  document.addEventListener('pointerout', function (e) {
    if (e.pointerType === 'touch') return;
    var t = target(e);
    if (t && e.relatedTarget !== t && !t.contains(e.relatedTarget) && !t.classList.contains('open')) hide();
  });

})();
