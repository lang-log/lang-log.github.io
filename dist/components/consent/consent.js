// Cookie consent for Google Tag Manager ("Measurement" in .claude/rules/security.md).
// - Nothing happens until GTM_ID is set: no bar, no button, nothing loaded.
// - Without a saved choice, a bar at the bottom of the page asks the visitor. GTM is loaded
//   only after "Allow"; with "Decline" nothing is sent anywhere and the site works the same.
// - The choice is saved in localStorage (`cookies`: allow | decline), like the theme and the
//   language. "Cookie settings" in every footer shows the bar again.
// - Declining after allowing deletes Google Analytics' cookies (_ga, _ga_*) and reloads the
//   page, so the loaded GTM stops.
// - The text is written in English; dist/components/language-menu/language-menu.js
//   translates it (i18n/<code>.yaml, section `consent`).
(function () {
  // The container ID of Lang Log's GTM container (GTM-...). Empty until the owner gives it.
  var GTM_ID = '';
  var GTM_SRC = 'https://www.googletagmanager.com/gtm.js?id=';
  var KEY = 'cookies';
  var TEXT = 'Please allow cookies to help make Lang Log even more valuable.';
  // The privacy policy, at the site's root: this script is at components/consent/consent.js.
  var POLICY = new URL('../../privacy.html', document.currentScript.src).href;

  if (!GTM_ID) return;

  function saved() {
    try {
      var v = localStorage.getItem(KEY);
      return v === 'allow' || v === 'decline' ? v : null;
    } catch {
      return null;
    }
  }
  function save(v) {
    try {
      localStorage.setItem(KEY, v);
    } catch {
      // Private mode without storage: the choice holds for this page only.
    }
  }

  var loaded = false;
  function loadGtm() {
    if (loaded) return;
    loaded = true;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    var s = document.createElement('script');
    s.async = true;
    s.src = GTM_SRC + encodeURIComponent(GTM_ID);
    document.head.appendChild(s);
  }

  // Google Analytics sets its cookies on the site's host or a parent domain.
  function deleteAnalyticsCookies() {
    var parts = location.hostname.split('.');
    var domains = [''];
    for (var i = 0; i < parts.length - 1; i++)
      domains.push('; domain=.' + parts.slice(i).join('.'));
    document.cookie.split(';').forEach(function (c) {
      var name = c.split('=')[0].trim();
      if (!/^_ga(_|$)/.test(name)) return;
      domains.forEach(function (d) {
        document.cookie = name + '=; max-age=0; path=/' + d;
      });
    });
  }

  function button(label, value) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('data-consent', value);
    return b;
  }

  function showBar() {
    if (document.querySelector('.consent')) return;
    var bar = document.createElement('div');
    bar.className = 'consent';
    var p = document.createElement('p');
    p.textContent = TEXT;
    var actions = document.createElement('div');
    actions.className = 'consent-actions';
    var link = document.createElement('a');
    link.href = POLICY;
    link.textContent = 'Privacy policy';
    actions.appendChild(button('Allow', 'allow'));
    actions.appendChild(button('Decline', 'decline'));
    actions.appendChild(link);
    bar.appendChild(p);
    bar.appendChild(actions);
    document.body.appendChild(bar);
  }

  function choose(value) {
    var before = saved();
    save(value);
    var bar = document.querySelector('.consent');
    if (bar) bar.remove();
    if (value === 'allow') {
      loadGtm();
    } else if (before === 'allow' || loaded) {
      deleteAnalyticsCookies();
      location.reload();
    }
  }

  if (saved() === 'allow') loadGtm();

  document.addEventListener('DOMContentLoaded', function () {
    var footer = document.querySelector('body > footer');
    if (footer && !footer.querySelector('.consent-reopen')) {
      var line = document.createElement('span');
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'consent-reopen';
      b.textContent = 'Cookie settings';
      line.appendChild(b);
      footer.appendChild(line);
    }
    if (!saved()) showBar();
  });

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-consent], .consent-reopen') : null;
    if (!t) return;
    if (t.classList.contains('consent-reopen')) showBar();
    else choose(t.getAttribute('data-consent'));
  });
})();
