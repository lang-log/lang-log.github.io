// The source switch of the record pages (dist/components/source-switch/): where several sources
// give the same kind of data (a phoneme inventory, an endangerment status), the page shows one
// source's table at a time, the most trusted first, with a button per source to switch to
// another (the owner's request). Which source comes first is the owner's choice, in
// source-data/lang-log/source-order.json; tools/build_paths.py puts the panels in that order.
//
// Without JavaScript every table is shown, one after another; the script hides all but the
// chosen one and shows the buttons, which start `hidden`. The chosen table is kept in the query
// string, as `?<name>=<key>` (docs/urls.md).

import { escape } from './html.mjs';

// One table per source. `panels` are [key, button text, HTML]: the key names the table in the
// query string, the button text is the source's own name (a citation, so not translated), the
// HTML is the table. With one panel, its HTML alone.
export function sourceSwitch(name, label, panels) {
  if (panels.length === 1) return panels[0][2];
  const buttons = panels
    .map(
      ([key, text], n) =>
        `<button type="button" class="notranslate" data-key="${escape(key)}" ` +
        `aria-pressed="${n === 0 ? 'true' : 'false'}">${escape(text)}</button>`,
    )
    .join('');
  const bodies = panels
    .map(
      ([key, , html]) => `<div class="source-switch-panel" data-key="${escape(key)}">${html}</div>`,
    )
    .join('');
  return (
    `<div class="source-switch" data-name="${escape(name)}">` +
    `<div class="source-switch-buttons" role="group" aria-label="${escape(label)}" hidden>` +
    `${buttons}</div>${bodies}</div>`
  );
}
