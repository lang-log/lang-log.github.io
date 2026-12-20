// The classification path above a record's name (.lineage, dist/components/breadcrumb/).

import { escape } from './html.mjs';

// The path: `items` are [address, name] pairs from the top down; `label` names whose
// classification it follows (only in the aria-label, never shown). Nothing when empty.
export function breadcrumb(items, label) {
  const links = items
    .map(([h, name]) => `<li><a href="${escape(h)}">${escape(name)}</a></li>`)
    .join('');
  if (!links) return '';
  return `<nav class="lineage" aria-label="Classification according to ${escape(label)}"><ol class="lineage-path">${links}</ol></nav>`;
}
