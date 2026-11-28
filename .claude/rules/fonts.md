# Fonts

The owner's rule (2026-11-07): every page, modal, popup, menu, tooltip and drawing uses the one font stack, in every interface language.

- The stack is `--font` on `:root` in `dist/style.css`: Arial for Latin text, then the fonts of the interface language for Japanese, Simplified and Traditional Chinese and Korean (`:lang(...)` rules next to it). `dist/components/language-menu/language-menu.js` sets `<html lang>`, so the stack follows the language menu. Keep this per-language part when changing fonts.
- Never name a font anywhere else. CSS uses `var(--font)` or `inherit`; scripts that draw text (canvas, SVG export) read the page's font, as `siteFont()` in `dist/components/tree/tree.js` does.
- Letter-spacing is for Latin text only; Japanese, Chinese and Korean text is set without it (the rule after `--font`). The header brand keeps its spacing in every language.
- Script samples (`.v-glyphs`) are not text but pictures, so they need no font (the owner's choice, 2026-11-27, after a Duployan sample showed as empty boxes on Android): `tools/build_visual.py` draws each one with `tools/glyph_images.py` from the Noto fonts listed in `tools/glyph-fonts.json` (one fixed release of notofonts.github.io, each file checked by its SHA-256) into `dist/glyphs/<id>.svg`, a symbol filled with `currentColor`, and the pages show it with `<use href>` like the logo, its text as `aria-label`. A sample with a letter no listed font has gets no drawing; it shows a free-licensed picture instead when `source-data/signs-and-scripts/pictures/pictures.json` has one (`tools/glyph_pictures.py`, the owner's choice, 2026-11-27: only for the samples the fonts cannot draw), and otherwise no sample. A drawing always wins, so newer fonts replace pictures without other changes. To take newer Noto fonts, run `python3 tools/glyph_images.py --update <commit of notofonts/notofonts.github.io>`; never edit the list by hand.
- `tools/build_site.sh` fails when a style or script names a font outside `--font`.

## When adding a page, modal, popup or other new piece of interface

- Do not set `font`, `font-family` or `letter-spacing` on it unless the rules above allow it; a `<dialog>`, a popup built by a script and a new page all inherit `--font` from `body`.
- Before opening the pull request, look at it in Japanese and in English (and in one right-to-left language) at phone width, and check that the Japanese text uses Japanese glyphs, has no letter-spacing and matches the rest of the page. Say in the pull request that you checked.
- A new language with its own script (for example Thai or Hindi) that needs a font of its own gets a `:lang(...)` rule next to the others, not a font set on one element.
