// The Languoid materials table of the record pages: one row per kind of material, each holding
// the links to the sites that offer it (the owner's request). The rows are what a material is,
// so every link sits in one row only: data (anything that records or collects the language),
// models (trained models) and software (code, tools, apps). The models row holds the OCR
// models for the record's scripts and language, then the Hugging Face model list
// (hf_models.mjs), which needs JavaScript; dist/components/record-page/record-page.js fills it.
// The software row starts with the OCR programs made for the record's scripts.
//
// Only links to pages that exist are written: a site keyed by language code is linked only when
// the record has an ISO 639-3 code, and Universal Dependencies only for the languages in
// source-data/universal-dependencies.json (tools/build_paths.py gives the code, `ud`). Records
// without a code get the sites that search by name.

import { factsTable } from './data_table.mjs';
import { escape } from './html.mjs';
import { hfHtml } from './hf_models.mjs';

// A query string as Python's urllib.parse.urlencode() writes it (spaces as "+").
function query(params) {
  const plus = (s) =>
    encodeURIComponent(s)
      .replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
      .replace(/%20/g, '+');
  return Object.entries(params)
    .map(([k, v]) => `${plus(k)}=${plus(v)}`)
    .join('&');
}

// A link to another site, opening in a new tab: its text underlined, then the site's icon
// (dist/components/site-icon/) when dist/site-icons/ has one (`icons`, the names there).
function siteLink(url, text, site, icons) {
  const icon = icons.includes(site)
    ? `<span class="site-icon site-icon-${escape(site)}" aria-hidden="true"></span>`
    : '';
  return (
    `<a class="site-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer">` +
    `${escape(text)}${icon}</a>`
  );
}

// Corpora, recordings, dictionaries, treebanks, parallel texts and datasets.
function dataLinks({ name, iso, iso1, ud }, icons) {
  const links = [];
  let hf;
  if (iso) {
    links.push(
      siteLink(
        `https://www.language-archives.org/language/${encodeURIComponent(iso)}`,
        'OLAC',
        'olac',
        icons,
      ),
    );
    links.push(
      siteLink(
        'https://vlo.clarin.eu/search?' + query({ fq: `languageCode:code:${iso}` }),
        'CLARIN',
        'clarin',
        icons,
      ),
    );
    if (ud) {
      links.push(
        siteLink(
          `https://universaldependencies.org/${encodeURIComponent(ud)}/index.html`,
          'Universal Dependencies',
          'universal-dependencies',
          icons,
        ),
      );
    }
    hf = query({ language: `language:${iso1 || iso}` });
  } else {
    links.push(
      siteLink('https://vlo.clarin.eu/search?' + query({ q: name }), 'CLARIN', 'clarin', icons),
    );
    hf = query({ search: name });
  }
  links.push(
    siteLink(`https://huggingface.co/datasets?${hf}`, 'Hugging Face', 'huggingface', icons),
  );
  return links;
}

// OCR links, each [address, text, site] (ocr() in tools/build_paths.py).
function ocrLinks(links, icons) {
  return links.map(([url, text, site]) => siteLink(url, text, site, icons));
}

// Code, tools, apps and demos, found by the record's name, after the OCR programs made for the
// record's scripts.
function softwareLinks(name, ocr, icons) {
  return [
    ...ocrLinks(ocr, icons),
    siteLink(
      'https://github.com/search?' + query({ q: `"${name}"`, type: 'repositories' }),
      'GitHub',
      'github',
      icons,
    ),
    siteLink(
      'https://huggingface.co/spaces?' + query({ search: name }),
      'Hugging Face Spaces',
      'huggingface',
      icons,
    ),
  ];
}

// The table for a record: `m` holds its name, level, ISO 639-3 code (iso), ISO 639-1 code
// (iso1) and Universal Dependencies code (ud), each "" when it has none, and its OCR links
// (ocr: models and software); `icons` are the sites with an icon.
export function materialsTable(m, icons) {
  // The same records the model list looks up by code (codesFor() in
  // dist/components/hf-models/hf-models.js); the others are searched by name.
  const coded = m.level === 'language' || m.level === 'dialect';
  const codes = coded ? m : { name: m.name, iso: '', iso1: '', ud: '' };
  const ocr = coded ? m.ocr : { models: [], software: [] };
  return factsTable([
    ['Data', dataLinks(codes, icons).join(' · ')],
    ['Models', ocrLinks(ocr.models, icons).join(' · ') + hfHtml(m.name, m.level, m.iso)],
    ['Software', softwareLinks(m.name, ocr.software, icons).join(' · ')],
  ]);
}
