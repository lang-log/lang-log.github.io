// Keyboard shortcuts and their list (the owner's request): single keys that press a control
// already on the page, and a dialog that lists them, opened with "?".
// - Only on devices with a mouse or trackpad (FINE_POINTER); phones and tablets get neither
//   the keys nor the list (the owner's rule).
// - A key does nothing while the visitor types in a field, holds Ctrl, Alt or Cmd, or while
//   another script has already used it (the map's own keys when it has focus).
// - Components mark the control a key presses with data-shortcut="<name>" and know nothing
//   else about this script; KEYS below is the one place that gives each name its key.
//   This script adds aria-keyshortcuts, and adds the key to the control's tooltip (title)
//   as "<title> (<key>)", which the language menu translates as a pattern.
// - The list shows only the keys this page has a control for. Its switch turns the single
//   keys off (WCAG 2.1.4); the choice is the visitor's own setting, kept in localStorage.
//   "?" still opens the list when they are off, so they can be turned on again.
// - Escape in the search field ("/") leaves it, keeping what was typed, so the single keys
//   work again without the mouse (the owner's request).
// - The list is written in English; dist/components/language-menu/language-menu.js translates it.
(function () {
  'use strict';
  var FINE_POINTER = '(hover: hover) and (pointer: fine)';
  var STORE = 'shortcuts'; // localStorage key; "off" turns the single keys off
  var LIST_KEY = '?';
  var SCROLL_SHARE = 0.4; // j and k scroll by this share of the window's height

  // [key, label, data-shortcut name of the control it presses]
  var KEYS = [
    ['/', 'Search', 'search'],
    [LIST_KEY, 'Keyboard shortcuts', null],
    ['h', 'Top page', 'home'],
    ['r', 'Random', 'random'],
    ['t', 'Dark theme', 'theme'],
    ['l', 'Language', 'language'],
    ['m', 'Map', 'map'],
    ['f', 'Map view', 'map-view'],
    ['j', 'Scroll down', null],
    ['k', 'Scroll up', null],
    ['>', 'Next point', 'next-point'],
    ['<', 'Previous point', 'previous-point'],
  ];
  // The map's own keys, which work while the map has focus (dist/components/map/map.js).
  var MAP_KEYS = [
    ['+ -', 'Zoom in  Zoom out'],
    ['0', 'Reset'],
    ['Arrows', 'Move'],
    ['Esc', 'Close'],
  ];
  var SCROLLS = { j: 1, k: -1 };

  var media = window.matchMedia ? window.matchMedia(FINE_POINTER) : null;
  function usable() {
    return !!(media && media.matches);
  }
  function on() {
    try {
      return localStorage.getItem(STORE) !== 'off';
    } catch {
      return true;
    }
  }
  function setOn(value) {
    try {
      if (value) localStorage.removeItem(STORE);
      else localStorage.setItem(STORE, 'off');
    } catch {
      /* private mode: keep for this page only */
    }
  }

  function visible(el) {
    return el.getClientRects().length > 0 && !el.closest('[hidden]');
  }
  // The control a name marks; with several (one map per section), the one nearest the focus.
  function target(name) {
    var all = Array.prototype.filter.call(
      document.querySelectorAll('[data-shortcut="' + name + '"]'),
      visible,
    );
    if (!all.length) return null;
    for (var a = document.activeElement; a && a !== document.body; a = a.parentElement)
      for (var i = 0; i < all.length; i++) if (a.contains(all[i])) return all[i];
    return all[0];
  }
  function press(el) {
    if (el.matches('input, textarea')) {
      el.focus();
      el.select();
    } else if (el.matches('svg')) el.focus();
    else {
      el.click();
      if (el.matches('summary')) el.focus();
    }
  }

  function typing(el) {
    return !!(el && el.closest && el.closest('input, textarea, select, [contenteditable]'));
  }

  // Adds the key to a control's tooltip, once; scripts that reset a title get it again.
  var suffixed = {};
  function suffix(el) {
    var name = el.getAttribute('data-shortcut');
    var key = suffixed[name];
    var title = el.getAttribute('title');
    if (!key || !title) return;
    if (!el.hasAttribute('aria-keyshortcuts')) el.setAttribute('aria-keyshortcuts', key);
    var mark = new RegExp('[(（]' + key.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&') + '[)）]$');
    if (!mark.test(title)) el.setAttribute('title', title + ' (' + key + ')');
  }
  function suffixAll() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-shortcut]'), suffix);
  }

  var dialog = null;
  function row(table, key, label) {
    var tr = document.createElement('tr');
    var th = document.createElement('th');
    th.scope = 'row';
    key.split(' ').forEach(function (k, i) {
      if (i) th.appendChild(document.createTextNode(' '));
      var kbd = document.createElement('kbd');
      kbd.textContent = k;
      if (k.length === 1) kbd.className = 'notranslate';
      th.appendChild(kbd);
    });
    var td = document.createElement('td');
    label.split('  ').forEach(function (l, i) {
      if (i) td.appendChild(document.createTextNode(' '));
      var span = document.createElement('span');
      span.textContent = l;
      td.appendChild(span);
    });
    tr.appendChild(th);
    tr.appendChild(td);
    table.appendChild(tr);
  }
  function section(title, rows) {
    var box = document.createDocumentFragment();
    if (title) {
      var h = document.createElement('h3');
      h.textContent = title;
      box.appendChild(h);
    }
    var table = document.createElement('table');
    rows.forEach(function (r) {
      row(table, r[0], r[1]);
    });
    box.appendChild(table);
    return box;
  }
  function switchRow() {
    var p = document.createElement('div');
    p.className = 'shortcuts-switch';
    var label = document.createElement('span');
    label.id = 'shortcuts-switch-label';
    label.textContent = 'Single-key shortcuts';
    var seg = document.createElement('span');
    seg.className = 'seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-labelledby', label.id);
    [
      ['On', true],
      ['Off', false],
    ].forEach(function (b) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = b[0];
      btn.setAttribute('aria-pressed', on() === b[1] ? 'true' : 'false');
      btn.addEventListener('click', function () {
        setOn(b[1]);
        Array.prototype.forEach.call(seg.children, function (c) {
          c.setAttribute('aria-pressed', c === btn ? 'true' : 'false');
        });
      });
      seg.appendChild(btn);
    });
    p.appendChild(label);
    p.appendChild(seg);
    return p;
  }
  function build() {
    var d = document.createElement('dialog');
    d.className = 'shortcuts';
    d.tabIndex = -1;
    d.setAttribute('aria-labelledby', 'shortcuts-title');
    var h = document.createElement('h2');
    h.id = 'shortcuts-title';
    h.textContent = 'Keyboard shortcuts';
    d.appendChild(h);
    var hasMap = !!target('map');
    var rows = KEYS.filter(function (k) {
      return !k[2] || target(k[2]);
    });
    d.appendChild(section(null, rows));
    if (hasMap) d.appendChild(section('Map', MAP_KEYS));
    d.appendChild(switchRow());
    // Escape (the browser's own) or a click on the backdrop, outside the box, closes the list.
    d.addEventListener('click', function (e) {
      if (e.target === d) d.close();
    });
    document.body.appendChild(d);
    return d;
  }
  function openList() {
    if (dialog) dialog.remove();
    dialog = build();
    dialog.showModal();
    dialog.focus();
  }

  // Leaves the search field: prevented, so the browser does not also clear it and no other
  // script (a view that Escape closes) acts on the same key.
  function leaveSearch(e) {
    if (e.key !== 'Escape' || !e.target.matches('[data-shortcut="search"]')) return false;
    e.preventDefault();
    e.target.blur();
    return true;
  }

  document.addEventListener('keydown', function (e) {
    if (!usable() || e.defaultPrevented || e.isComposing) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (leaveSearch(e)) return;
    if (typing(e.target)) return;
    if (dialog && dialog.open) return;
    var key = e.key;
    if (key === LIST_KEY) {
      e.preventDefault();
      openList();
      return;
    }
    if (!on()) return;
    if (SCROLLS[key]) {
      e.preventDefault();
      var smooth =
        window.matchMedia && window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
      window.scrollBy({
        top: SCROLLS[key] * window.innerHeight * SCROLL_SHARE,
        behavior: smooth ? 'smooth' : 'auto',
      });
      return;
    }
    for (var i = 0; i < KEYS.length; i++) {
      if (KEYS[i][0] !== key || !KEYS[i][2]) continue;
      var el = target(KEYS[i][2]);
      if (!el) return;
      e.preventDefault();
      press(el);
      return;
    }
  });

  KEYS.forEach(function (k) {
    if (k[2]) suffixed[k[2]] = k[0];
  });
  function start() {
    if (!usable()) return;
    suffixAll();
    if (!window.MutationObserver) return;
    new MutationObserver(function (records) {
      records.forEach(function (r) {
        if (r.type === 'attributes') {
          if (r.target.hasAttribute('data-shortcut')) suffix(r.target);
          return;
        }
        r.addedNodes.forEach(function (n) {
          if (n.nodeType !== 1) return;
          if (n.hasAttribute('data-shortcut')) suffix(n);
          Array.prototype.forEach.call(n.querySelectorAll('[data-shortcut]'), suffix);
        });
      });
    }).observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['title', 'data-shortcut'],
    });
  }
  // Scripts are deferred (tools/components/__init__.py), so they run before DOMContentLoaded,
  // after the whole page is parsed; start together with the other scripts' DOMContentLoaded work.
  if (document.readyState === 'complete') start();
  else document.addEventListener('DOMContentLoaded', start);
})();
