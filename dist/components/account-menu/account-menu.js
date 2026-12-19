// Sign-in and the visitor's account, at the end of the header's .tools group. It talks to
// the sign-in backend (lang-log/lang-log-backend), which answers on this host under /auth/.
// - Asks the backend only on the live site (data-site on this script's tag, written from
//   SITE_URL by tools/components/account_menu.py), and draws only when it answers: on a
//   pull request preview, in the apps (no header) or before the backend is set up, nothing
//   is drawn, so there is never a dead button.
// - Signed out: "Sign in" opens the providers the backend has set up (GET /auth/providers);
//   each is a plain link that starts single sign-on and returns to this page.
// - Signed in: "Account" opens "Sign out" and "Delete account"; deleting asks first in a dialog.
// - The words are English here; language-menu.js translates them like the rest of the page.
(function () {
  var SITE = document.currentScript && document.currentScript.getAttribute('data-site');
  var AUTH = '/auth/';
  var PERSON =
    '<svg class="person" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';
  var LABELS = {
    google: 'Sign in with Google',
    github: 'Sign in with GitHub',
    facebook: 'Continue with Facebook',
  };

  function getJson(path) {
    return fetch(AUTH + path, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    }).then(function (r) {
      if (!r.ok || (r.headers.get('Content-Type') || '').indexOf('application/json') !== 0)
        throw new Error('no backend');
      return r.json();
    });
  }

  function post(path) {
    return fetch(AUTH + path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }).then(function () {
      location.reload();
    });
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  function item(child) {
    var li = el('li');
    li.appendChild(child);
    return li;
  }

  function confirmDelete() {
    var d = el('dialog', 'account-delete');
    d.appendChild(el('p', '', 'Delete your Lang Log account? This cannot be undone.'));
    var row = el('div', 'account-delete-actions');
    var yes = el('button', '', 'Delete');
    var no = el('button', '', 'Cancel');
    yes.type = no.type = 'button';
    yes.addEventListener('click', function () {
      post('account/delete');
    });
    no.addEventListener('click', function () {
      d.close();
    });
    d.addEventListener('close', function () {
      d.remove();
    });
    row.appendChild(no);
    row.appendChild(yes);
    d.appendChild(row);
    document.body.appendChild(d);
    d.showModal();
    no.focus();
  }

  function draw(box, me, providers) {
    if (!me.signedIn && providers.length === 0) return;
    var d = el('details', 'account-menu');
    var label = me.signedIn ? 'Account' : 'Sign in';
    var summary = el('summary');
    // On phones the pill shows only the person symbol, so the header stays on one line.
    summary.innerHTML = PERSON;
    summary.appendChild(el('span', 'full', label));
    summary.setAttribute('aria-label', label);
    summary.title = label;
    d.appendChild(summary);
    var list = el('ul', 'panel');
    if (me.signedIn) {
      var out = el('button', '', 'Sign out');
      out.type = 'button';
      out.addEventListener('click', function () {
        post('sign-out');
      });
      var del = el('button', '', 'Delete account');
      del.type = 'button';
      del.addEventListener('click', function () {
        d.open = false;
        confirmDelete();
      });
      list.appendChild(item(out));
      list.appendChild(item(del));
    } else {
      var back = encodeURIComponent(location.pathname + location.search + location.hash);
      providers.forEach(function (p) {
        if (!LABELS[p]) return;
        var a = el('a', '', LABELS[p]);
        a.href = AUTH + 'sign-in/' + p + '?return=' + back;
        list.appendChild(item(a));
      });
    }
    d.appendChild(list);
    box.appendChild(d);
    document.addEventListener('click', function (e) {
      if (d.open && !d.contains(e.target)) d.open = false;
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && d.open) {
        d.open = false;
        d.querySelector('summary').focus();
      }
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    var box = document.querySelector('body > header .tools');
    if (!box || !window.fetch || !SITE || location.origin + '/' !== SITE) return;
    Promise.all([getJson('me'), getJson('providers')])
      .then(function (r) {
        draw(box, r[0], r[1].providers || []);
      })
      .catch(function () {
        /* no backend here: draw nothing */
      });
  });
})();
