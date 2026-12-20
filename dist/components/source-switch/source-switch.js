'use strict';
// The source switch (tools/components/source_switch.mjs): shows the table of one source at a
// time, the first by default or the one named in the query string (?<name>=<key>), and
// keeps the choice there so the address can be shared (docs/urls.md).
(() => {
  for (const box of document.querySelectorAll('.source-switch')) {
    const name = box.dataset.name;
    const group = box.querySelector('.source-switch-buttons');
    const buttons = [...group.querySelectorAll('button')];
    const panels = [...box.querySelectorAll('.source-switch-panel')];
    const show = (key) => {
      for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.key === key));
      for (const p of panels) p.hidden = p.dataset.key !== key;
    };
    const asked = new URLSearchParams(location.search).get(name);
    show(buttons.some((b) => b.dataset.key === asked) ? asked : buttons[0].dataset.key);
    group.hidden = false;
    for (const b of buttons) {
      b.addEventListener('click', () => {
        show(b.dataset.key);
        const url = new URL(location.href);
        if (b === buttons[0]) url.searchParams.delete(name);
        else url.searchParams.set(name, b.dataset.key);
        history.replaceState(history.state, '', url);
      });
    }
  }
})();
