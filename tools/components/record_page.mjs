// The record page (dist/components/record-page/): one frame, filled with one record's values.
//
// tools/build_paths.py works out every value a record page shows and writes it into the
// record's record.json, under "page"; it also writes the frame (build/record-frame.json): the
// page around the record's content and the markup of the components the Python generators
// share (the tree, the symbols), with {{...}} slots. recordPage() puts the two
// together. The build (tools/render_records.mjs) and the page server (server/worker.mjs) both
// call it, so a page is the same wherever it is written.

import { breadcrumb } from './breadcrumb.mjs';
import { dataTable, EMPTY, factsTable } from './data_table.mjs';
import { escape } from './html.mjs';
import { hfHtml } from './hf_models.mjs';
import { consonantTable, vowelChart } from './ipa_chart.mjs';
import { mapSvg } from './map.mjs';
import { materialsTable } from './materials_table.mjs';
import { sourceSwitch } from './source_switch.mjs';

const SLOT = /\{\{(\w+)\}\}/g;

// A frame template with its {{name}} slots filled, all in one pass, so a value that holds
// braces is never read as a slot. Values are HTML.
function fill(template, values) {
  return template.replace(SLOT, (all, name) => (name in values ? values[name] : all));
}

// The address of a page of the site from a page `up` folders below the root: a record's path,
// or "" for the top page.
const at = (up, path) => up + (path ? path + '/' : '');

// One group of a record page (codes, classification ...): a heading and its tables. The groups
// and their order are the owner's. Every group and row is shown, with a hyphen for a missing
// value (owner).
const group = (title, inner) =>
  `<section class="record-group"><h2>${escape(title)}</h2>${inner}</section>`;

// A link to another record's page: [path, name].
const recordLink = (up, [path, name]) => `<a href="${escape(at(up, path))}">${escape(name)}</a>`;

// A link to a source's paper or catalog: {url, label}, or nothing.
const extLink = (f, ext) =>
  ext ? `<a href="${escape(ext.url)}" ${f.newTab}>${ext.label}${f.symbolOut}</a>` : '';

function aliasesHtml(names) {
  if (!names.length) return '';
  return `<p class="aliases notranslate" dir="auto">${escape(names.join(', '))}</p>`;
}

function mapHtml(f, up, m) {
  const label = `Map: location of ${m.name}`;
  // tools/version_assets.py gives land.svg's version in the frame, as it versions the pages.
  const svg = mapSvg(up + 'map/', f.landVersion, m.main, m.context, label);
  // The key: what each kind of point stands for, named by record (no kind labels).
  // dist/components/map/map.js moves it into the map box, so the map view shows it too.
  // data-points names the points of each entry; dist/components/map/map.js makes the entry a
  // button that steps through them.
  const mainPoints = escape('.lmap-main circle, .lmap-self circle');
  const ctxPoints = escape('.lmap-ctx rect');
  const key = [];
  if (m.own) {
    key.push(`<li class="lmap-key-main lname" data-points="${mainPoints}">${escape(m.name)}</li>`);
  } else if (m.main.length) {
    key.push(
      `<li class="lmap-key-main" data-points="${mainPoints}">Members of ${escape(m.name)}</li>`,
    );
  }
  if (m.context.length) {
    key.push(`<li class="lmap-key-ctx" data-points="${ctxPoints}">Sister languoids</li>`);
  }
  const keyHtml = key.length ? `<ul class="lmap-key">${key.join('')}</ul>` : '';
  // No caption under the map (owner): the sources are credited on the Sources page.
  // lmap-host: the map view takes the whole figure, so the list under the map
  // (dist/components/point-list/) comes with it.
  return `<figure class="lmap-figure lmap-host">${svg}${keyHtml}</figure>`;
}

// The top of a record page: its map and, when it has descendants (`withTree`), under it the
// tree of its descendants (the list view), shown together (owner). Only the top page has the
// conditions and the colouring (owner). Without scripts only the map is shown: the tree is
// drawn by dist/components/tree/tree.js, so it starts hidden, and
// dist/components/record-page/record-page.js starts it.
function recordViews(f, up, id, sid, theMap, withTree) {
  const tree = withTree ? atlas(f, up, id, sid) : '';
  return `<section class="record-views">${theMap}${tree}</section>`;
}

const atlas = (f, up, id, sid) =>
  fill(f.atlas, {
    up: escape(up),
    root: escape(id),
    src: escape(sid),
    branches: escape(f.branches),
  });

// The branch below a record, drawn by dist/components/tree/tree.js when the visitor asks for
// it. Hidden without JavaScript; the Members list gives the same records.
function treeHtml(f, up, id, sid) {
  return (
    '<section id="tree-section" hidden><h3>Tree</h3>' +
    '<p><button type="button" id="show-tree" class="show-tree">Show the tree of this branch</button></p>' +
    atlas(f, up, id, sid) +
    '</section>'
  );
}

// Every source's placement of a record, with its other direct members, and the other sources'
// trees attached below it, as tables.
function classificationHtml(f, up, c) {
  const rows = c.rows.map((r) => {
    const more = r.more > 0 ? ` <span class="muted">and ${r.more} more</span>` : '';
    const peers = r.peers.length ? r.peers.map((p) => recordLink(up, p)).join(', ') + more : '';
    return [
      [
        recordLink(up, r.source),
        r.parent ? recordLink(up, r.parent) : '',
        escape(r.sample),
        peers,
        extLink(f, r.ext),
      ],
      '',
    ];
  });
  let out =
    '<section class="classification"><h3>Classification by source</h3>' +
    dataTable(
      ['Source', 'Placement', 'Source sample / record', 'Other direct members', 'Link'],
      rows,
    );
  if (c.attached.length) {
    out +=
      "<h4>Other sources' trees below this record</h4>" +
      factsTable(
        c.attached.map((a) => [
          `<a href="${escape(at(up, a.path))}">If following ${escape(a.title)}</a>`,
          a.catalog ? 'catalog grouping' : 'sampled study tree',
        ]),
        true,
      );
  }
  return out + '</section>';
}

function debatesHtml(f, debates) {
  return debates
    .map((d) => {
      const rows = d.positions.map((p) => [
        [
          escape(p.author),
          escape(p.publication),
          `<a href="${escape(p.url)}" ${f.newTab}>Paper${f.symbolOut}</a>`,
        ],
        p.critique ? 'conflict-row' : '',
      ]);
      return (
        `<section class="debate"><h3>${escape(d.title)}</h3>` +
        dataTable(['Source', 'Publication', 'Link'], rows) +
        '</section>'
      );
    })
    .join('');
}

function conflictsHtml(f, up, conflicts) {
  if (!conflicts.length) return '';
  const rows = conflicts.map((c) => {
    const [a, b] = [escape(c.a), escape(c.b)];
    const [wa, wb, wd] = c.witness.map(escape);
    return [
      [
        `${a} vs ${b}`,
        `<span class="conflict-witness">${a}: [${wa} + ${wb}] before ${wd}.<br>${b}: [${wb} + ${wd}] before ${wa}.</span>` +
          `<span class="small-disclaimer">Same ${c.shared} sampled IDs compared · ${c.count} incompatible clade pair(s) involving this record.</span>`,
        `${extLink(f, c.extA)} ${extLink(f, c.extB)}<br>` +
          `<a href="${escape(at(up, c.cladeA))}">Clade in ${a}</a> · ` +
          `<a href="${escape(at(up, c.cladeB))}">Clade in ${b}</a>`,
      ],
      'conflict-row',
    ];
  });
  return (
    `<section class="conflicts"><h3>Incompatible study branches · ${conflicts.length} source pairs</h3>` +
    dataTable(['Source', 'Difference', 'Link'], rows) +
    '</section>'
  );
}

// The record's ancestors in Lang Log's own classification (oldest first), shown under the
// classification path.
function langLogLineage(up, items) {
  if (!items.length) return '';
  const links = items
    .map(([path, name]) => `<li><a href="${escape(at(up, path))}">${escape(name)}</a></li>`)
    .join('');
  return (
    '<nav class="lineage" aria-label="Classification according to Lang Log">' +
    `<ol class="lineage-path">${links}</ol></nav>`
  );
}

// The record's children in Lang Log's own classification.
function langLogMembers(up, kids) {
  if (!kids.length) return '';
  const rows = kids.map((k) => [[recordLink(up, k)], '']);
  return (
    `<section class="members"><h3>Members according to Lang Log · ${kids.length}</h3>` +
    dataTable(['Name'], rows) +
    '</section>'
  );
}

// The record's members: [path, name, sample], where sample is the source's own label when it
// differs from the name.
function childrenHtml(up, kids) {
  if (!kids.length) return '';
  const samples = kids.some((k) => k[2]);
  const head = samples ? ['Name', 'Source sample / record'] : ['Name'];
  const rows = kids.map((k) => [[recordLink(up, k), ...(samples ? [escape(k[2])] : [])], '']);
  return `<section class="members"><h3>Members · ${kids.length}</h3>${dataTable(head, rows)}</section>`;
}

// Display names of the values the sources give (tools/record_facts.py), as interface text.
const SCOPES = {
  'individual': 'Individual language',
  'macrolanguage': 'Macrolanguage',
  'collection': 'Collection',
  'special': 'Special',
  'private-use': 'Special',
};
const OFFICIAL = {
  'official': 'Official',
  'de_facto_official': 'Official in practice',
  'official_regional': 'Official in a region',
};

// Names as a source writes them (data, not translated), joined by commas.
const namesHtml = (names) =>
  names.length ? `<span class="notranslate" dir="auto">${escape(names.join(', '))}</span>` : '';

// The record's identifiers: its Lang Log id (a Glottocode for Glottolog records) and codes.
function codesRows(c) {
  const rows = [[c.glottolog ? 'Glottocode' : 'ID', escape(c.id)]];
  // The name each source uses for the record, next to its code (the owner's request).
  rows.push(['Name in Glottolog', namesHtml(c.glottologNames)]);
  if (!c.glottolog) rows.push(['Source', escape(c.source)]);
  const r = c.registry;
  rows.push(
    ['ISO 639-3', escape(c.iso)],
    ['ISO 639-1', escape(c.iso1)],
    ['ISO 639-2/B', escape(c.iso2b)],
    ['Language tag', r ? `<span dir="ltr">${escape(r.tag)}</span>` : ''],
    ['Code scope', r ? `<span>${escape(SCOPES[r.scope])}</span>` : ''],
    ['Macrolanguage', escape(r ? r.macrolanguage || '' : '')],
    ['Replaced by', escape(r ? r.replaced_by || '' : '')],
    ['Retired tags', escape((r ? r.retired || [] : []).join(', '))],
    ['WALS code', escape(c.wals.join(', '))],
    ['Name in WALS', namesHtml(c.walsNames)],
  );
  return rows;
}

// Script codes, named by dist/components/record-page/record-page.js in the page's language
// (Intl.DisplayNames).
const scriptsHtml = (codes) =>
  codes
    .map((s) => `<span class="script" data-script="${escape(s)}">${escape(s)}</span>`)
    .join(', ');

// A country code, named by dist/components/record-page/record-page.js in the page's language
// (Intl.DisplayNames).
const regionHtml = (code) =>
  `<span class="region" data-region="${escape(code)}">${escape(code)}</span>`;

function mediumRows(m) {
  // Each word is its own element, so dist/components/language-menu/language-menu.js translates
  // them one by one.
  return [
    ['Medium', m.words.map((w) => `<span>${escape(w)}</span>`).join(' · ')],
    ['Scripts', scriptsHtml(m.main)],
    ['Other scripts', scriptsHtml(m.other)],
  ];
}

// 'p. 12' for one page, 'pp. 5–6' for a range or a list.
const pageLabel = (pages) => `${/[–\-,]/.test(pages) ? 'pp.' : 'p.'} ${escape(pages)}`;

// Area, countries (named by dist/components/record-page/record-page.js in the page's language)
// and the point. Lang Log's own point also names the place and the publication that gives it
// (data, not translated).
function placeRows(p) {
  let point = p.point ? `<span dir="ltr">${p.point}</span>` : '';
  if (p.own) {
    point +=
      `<br><span class="notranslate">${escape(p.own.place)} · ` +
      `${escape(p.own.reference)} · ${pageLabel(p.own.pages)}</span>`;
  }
  return [
    ['Area', p.area ? `<span>${escape(p.area)}</span>` : ''],
    ['Countries', p.countries.map(regionHtml).join(', ')],
    ['Coordinates', point],
  ];
}

// Numbers are plain here; dist/components/record-page/record-page.js writes them in the page's
// language.
const numberHtml = (v) => `<span class="number" data-number="${v}" dir="ltr">${v}</span>`;
const percentHtml = (v) => `<span class="percent" data-percent="${v}" dir="ltr">${v}%</span>`;

function speakersHtml(f, s) {
  let out = factsTable([['Estimated speakers', s.speakers ? numberHtml(s.speakers) : '']]);
  const societies = s.societies.map((x) => [
    [
      `<a class="notranslate" href="https://d-place.org/society/${escape(x.society)}" ` +
        `${f.newTab}>${escape(x.name)}${f.symbolOut}</a>`,
      x.region ? `<span class="notranslate">${escape(x.region)}</span>` : '',
      x.year ? `<span dir="ltr">${x.year}</span>` : '',
    ],
    '',
  ]);
  out += dataTable(['Society', 'Region', 'Focal year'], societies);
  const rows = s.countries.map((c) => [[regionHtml(c.country), percentHtml(c.percent)], '']);
  return out + dataTable(['Country', 'Share of the population'], rows);
}

function societyHtml(countries) {
  const rows = countries
    .filter((c) => c.official)
    .map((c) => [[regionHtml(c.country), `<span>${escape(OFFICIAL[c.official])}</span>`], '']);
  return dataTable(['Country', 'Status'], rows);
}

// Each source's own scale, never merged (.claude/rules/data.md): one source at a time, the
// most trusted first, with the source switch.
function vitalityHtml(rows) {
  const head = ['Endangerment', 'Source'];
  if (!rows.length) return dataTable(head, []);
  return sourceSwitch(
    'endangerment',
    'Source',
    rows.map((r) => [
      r.sid,
      r.title,
      dataTable(head, [[[`<span>${escape(r.value)}</span>`, escape(r.title)], '']]),
    ]),
  );
}

// One phoneme inventory: its link, the consonant table, the vowel trapezoid, the tones.
function inventoryHtml(f, x) {
  const tones = escape(x.tones.join(' ')) || EMPTY;
  return (
    '<section class="ipa-inventory"><h3>' +
    `<a class="notranslate" href="https://phoible.org/inventories/view/${escape(x.inventory)}" ` +
    `${f.newTab}>${escape(x.contributor)} ${escape(x.inventory)}${f.symbolOut}</a></h3>` +
    `<h4>Consonants</h4>${consonantTable(x.consonants) || `<p>${EMPTY}</p>`}` +
    `<h4>Vowels</h4>${vowelChart(x.vowels) || `<p>${EMPTY}</p>`}` +
    `<h4>Tones</h4><p class="notranslate" dir="ltr">${tones}</p>` +
    '</section>'
  );
}

function featuresHtml(f, v) {
  const words = escape(v.plural.join(', '));
  let out = factsTable([
    ['Plural categories', words ? `<span class="notranslate" dir="ltr">${words}</span>` : ''],
  ]);
  // The charts are too wide for a cell of the facts table, so each gets its own heading. One
  // inventory at a time, the most trusted source first, with the source switch.
  if (v.phonemes.length) {
    out += sourceSwitch(
      'phonemes',
      'Source',
      v.phonemes.map((x) => [x.inventory, `${x.contributor} ${x.inventory}`, inventoryHtml(f, x)]),
    );
  } else {
    out += factsTable([
      ['Consonants', ''],
      ['Vowels', ''],
      ['Tones', ''],
    ]);
  }
  const rows = v.wals.map(([name, value]) => [
    [`<span>${escape(name)}</span>`, `<span>${escape(value)}</span>`],
    '',
  ]);
  // As long as a hundred rows, so folded.
  const folded = rows.length
    ? `<details><summary>${rows.length}</summary>${dataTable(['Feature', 'Value'], rows)}</details>`
    : '';
  return out + factsTable([['Feature values', folded]]);
}

function recordsRows(r) {
  const d = r.description;
  let value = '';
  if (d) {
    value = `<span>${escape(d.value)}</span>`;
    if (d.reference) value += `<br><span class="notranslate">${escape(d.reference)}</span>`;
  }
  return [
    ['Years of documentation', escape(r.years)],
    ['Most extensive description', value],
  ];
}

function linksHtml(f, up, l) {
  const links = [
    l.glottolog
      ? `<a href="https://glottolog.org/resource/languoid/id/${escape(l.id)}" ${f.newTab}>Glottolog record${f.symbolOut}</a>`
      : extLink(f, l.ext),
  ];
  links.push(
    `<a href="${up}record.html?domain=language&amp;id=${escape(l.id)}">Full source detail</a>`,
  );
  if (l.wikidata) {
    links.push(
      `<a href="https://www.wikidata.org/wiki/${escape(l.wikidata)}" ${f.newTab}>Wikidata item${f.symbolOut}</a>`,
    );
  }
  links.push('<a href="record.json">This record as JSON</a>');
  return factsTable([['Links', links.join(' · ')]]);
}

// Everything on a record page after the classification path, in the owner's groups: codes,
// medium and writing, classification, place, speakers, vitality, status in society, features,
// records and resources, links.
function recordBody(f, up, v) {
  let body = `<h1>${escape(v.name)}</h1>` + aliasesHtml(v.aliases);
  // The map comes first, right under the name, with the tree of the record's descendants as the
  // list view (owner). Every record page has a map (owner). A record with no descendants shows
  // only the map; a source-only record keeps its tree under Classification.
  body += recordViews(f, up, v.id, v.sid, mapHtml(f, up, v.map), v.treeInViews);
  const members = childrenHtml(up, v.members) + langLogMembers(up, v.langLogMembers);
  body += group('Codes', factsTable(codesRows(v.codes)));
  body += group('Medium and writing', factsTable(mediumRows(v.medium)));
  body += group(
    'Classification',
    classificationHtml(f, up, v.classification) +
      conflictsHtml(f, up, v.conflicts) +
      debatesHtml(f, v.debates) +
      members +
      (v.treeInViews ? '' : treeHtml(f, up, v.id, v.sid)),
  );
  body += group('Place', factsTable(placeRows(v.place)));
  body += group('Speakers', speakersHtml(f, v.speakers));
  body += group('Vitality', vitalityHtml(v.vitality));
  body += group('Status in society', societyHtml(v.speakers.countries));
  body += group('Features', featuresHtml(f, v.features));
  body += group('Records and resources', factsTable(recordsRows(v.records)));
  body += group('Languoid materials', materialsTable(v.materials, f.siteIcons));
  body += group('Links', linksHtml(f, up, v.links));
  return body;
}

// Top of a source's tree: what the source is, and its top-level records.
function sourceBody(f, up, s) {
  let body =
    `<h1>${escape(s.title)}</h1><div class="meta"><span>${s.catalog ? 'catalog' : 'study tree'}</span>` +
    (s.family ? `<span>${escape(s.family)}</span>` : '') +
    `<span>${escape(s.license)}</span></div>`;
  if (s.citation) body += `<p>${escape(s.citation)}</p>`;
  const links = [extLink(f, s.ext)];
  if (s.dataset) {
    links.push(
      `<a href="${escape(s.dataset)}" ${f.newTab}>Source tree &amp; data${f.symbolOut}</a>`,
    );
  }
  body += '<p>' + links.join(' · ') + '</p>';
  if (s.attached.length) {
    body +=
      '<section class="attached"><h2>Where Lang Log attaches this tree</h2><ul class="record-links">' +
      s.attached
        .map((a) => `<li>${recordLink(up, a)} <span class="muted">Glottolog</span></li>`)
        .join('') +
      '</ul></section>';
  }
  return body;
}

// The page of one record, from its values (`v`, the "page" of its record.json) and the frame
// (`f`). Its address is `path` below the root, so its links climb that many folders.
export function recordPage(f, path, v) {
  const up = '../'.repeat(path.split('/').length);
  let main;
  if (v.kind === 'catalog') {
    // dist/wals/: the WALS catalog and its families.
    const rows = v.families.map((x) => `<li>${recordLink(up, x)}</li>`).join('');
    main =
      sourceBody(f, up, v.source) +
      `<section class="members"><h2>Families · ${v.families.length}</h2><ul class="record-links">${rows}</ul></section>`;
  } else if (v.kind === 'study') {
    // A study tree's root: the source's own page.
    main =
      sourceBody(f, up, v.source) +
      group('Classification', childrenHtml(up, v.members)) +
      treeHtml(f, up, v.id, v.sid) +
      hfHtml(v.name, v.level, v.iso) +
      '<p class="muted"><a href="record.json">This record as JSON</a></p>';
  } else {
    main =
      breadcrumb(
        v.breadcrumb.items.map(([p, name]) => [at(up, p), name]),
        v.breadcrumb.label,
      ) +
      langLogLineage(up, v.langLogLineage) +
      recordBody(f, up, v);
  }
  return fill(f.page, { up: escape(up), title: escape(v.title), main });
}
