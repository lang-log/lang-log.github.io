'use strict';
// The Random row on the top page (the only page that has Random). Each
// button opens the page of a record drawn from random.json, which
// tools/build_home.py writes: {language: {Glottocode: page path}, scripts: [ids]}.
// While the top page's conditions are set, a language is drawn only from the languages that
// match them (langlog:match from dist/components/explorer/explorer.js; the owner's request),
// and the button for any kind of record draws a language too, because the conditions are
// about languages. The row stays hidden without JavaScript.
(() => {
  const row = document.querySelector('.home-random');
  if (!row) return;
  let pools = null,
    matched = null; // Glottocodes that match the conditions, or null while none is set
  document.addEventListener('langlog:match', (e) => {
    matched = e.detail.ids;
  });
  const load = () =>
    pools ||
    (pools = fetch('random.json').then((r) => {
      if (!r.ok) throw Error('Could not load random.json');
      return r.json();
    }));
  const size = (pool) => (Array.isArray(pool) ? pool : Object.keys(pool || {})).length;
  row.hidden = false;
  for (const b of row.querySelectorAll('button[data-domain]')) {
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        const all = await load();
        const pick = (a) => a[Math.floor(Math.random() * a.length)];
        let domain = b.dataset.domain;
        if (matched && domain === 'any') domain = 'language';
        if (domain === 'any') domain = pick(Object.keys(all).filter((k) => size(all[k])));
        if (domain === 'language') {
          const paths = all.language || {},
            ids = (matched || Object.keys(paths)).filter((id) => paths[id]);
          if (ids.length) location.href = paths[pick(ids)];
          return;
        }
        const ids = all[domain] || [];
        if (!ids.length) return;
        location.href =
          'record.html?domain=' +
          encodeURIComponent(domain) +
          '&id=' +
          encodeURIComponent(pick(ids));
      } catch {
        pools = null;
      } finally {
        b.disabled = false;
      }
    });
  }
})();
