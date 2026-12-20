// The Hugging Face models section (dist/components/hf-models/).

import { escape } from './html.mjs';

// Hugging Face models, loaded from the Hub when the section scrolls into view
// (dist/components/record-page/record-page.js).
export function hfHtml(name, level, iso) {
  return (
    `<section class="hf-models" id="hf-models" hidden data-name="${escape(name)}" ` +
    `data-level="${escape(level)}" data-iso="${escape(iso)}" aria-label="Hugging Face models"></section>`
  );
}
