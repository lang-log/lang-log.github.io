// The phoneme charts of a record page (dist/components/ipa-chart/): a consonant table laid out
// like the IPA chart (places across, manners down, voiceless before voiced in a cell) and the IPA
// vowel trapezoid, drawn from an inventory's phonemes (tools/record_facts.py).
//
// Each phoneme is placed by its base letter, the IPA letter left when diacritics and modifier
// letters are taken off (pʰ, b̤, ᵐb and t̪ are placed as p, b, b and t). A dental diacritic
// moves an alveolar letter to Dental. A nasal letter before another consonant (mb, ndz) marks a
// prenasalized consonant, placed by that consonant. A plosive followed by a fricative (ts, t͡ʃ,
// pf) is an affricate, placed by its fricative. Phonemes with no place on the charts
// (diphthongs, double articulations, syllabic consonants) are listed after the chart, as they
// are written.

import { escape, general } from './html.mjs';

// Columns of the consonant table, in the IPA chart's order.
const PLACES = [
  'Bilabial',
  'Labiodental',
  'Dental',
  'Alveolar',
  'Postalveolar',
  'Retroflex',
  'Palatal',
  'Velar',
  'Uvular',
  'Pharyngeal',
  'Glottal',
];
// Rows: the IPA chart's pulmonic rows, with affricates after fricatives, then the chart's
// non-pulmonic consonants: implosives, clicks and ejectives (any consonant with ʼ).
const MANNERS = [
  'Plosive',
  'Nasal',
  'Trill',
  'Tap or Flap',
  'Fricative',
  'Affricate',
  'Lateral fricative',
  'Approximant',
  'Lateral approximant',
  'Implosive',
  'Click',
  'Ejective',
];

// {manner: "place: voiceless voiced, ..."} -> Map letter -> [manner, place, voiced]. A "_"
// stands for an empty slot of the pair.
function letters(table) {
  const out = new Map();
  for (const [manner, cells] of Object.entries(table)) {
    for (const cell of cells.split(',')) {
      const [place, pair] = cell.split(':');
      pair
        .trim()
        .split(/\s+/)
        .forEach((letter, voiced) => {
          if (letter !== '_') out.set(letter, [manner, place.trim(), Boolean(voiced)]);
        });
    }
  }
  return out;
}

// The consonant letters of the IPA chart, by row. w, ʍ and ɥ (labial-velar and labial-palatal)
// go with their tongue position, as most phonology tables place them; the alveolo-palatal
// letters (ɕ, ȶ, ȵ, ȴ) go with Postalveolar, and ɫ and ɺ with Alveolar.
const CONSONANTS = letters({
  'Plosive':
    'Bilabial: p b, Alveolar: t d, Postalveolar: ȶ ȡ, Retroflex: ʈ ɖ, Palatal: c ɟ, Velar: k g,' +
    ' Velar: _ ɡ, Uvular: q ɢ, Pharyngeal: ʡ _, Glottal: ʔ _',
  'Nasal':
    'Bilabial: _ m, Labiodental: _ ɱ, Alveolar: _ n, Retroflex: _ ɳ,' +
    ' Postalveolar: _ ȵ, Palatal: _ ɲ, Velar: _ ŋ, Uvular: _ ɴ',
  'Trill': 'Bilabial: _ ʙ, Alveolar: _ r, Uvular: _ ʀ',
  'Tap or Flap': 'Labiodental: _ ⱱ, Alveolar: _ ɾ, Alveolar: _ ɺ, Retroflex: _ ɽ',
  'Fricative':
    'Bilabial: ɸ β, Labiodental: f v, Dental: θ ð, Alveolar: s z,' +
    ' Postalveolar: ʃ ʒ, Postalveolar: ɕ ʑ, Retroflex: ʂ ʐ, Palatal: ç ʝ, Velar: x ɣ,' +
    ' Velar: ʍ _, Uvular: χ ʁ, Pharyngeal: ħ ʕ, Pharyngeal: ʜ ʢ, Glottal: h ɦ',
  'Lateral fricative': 'Alveolar: ɬ ɮ',
  'Approximant':
    'Labiodental: _ ʋ, Alveolar: _ ɹ, Retroflex: _ ɻ, Palatal: _ j,' +
    ' Palatal: _ ɥ, Velar: _ ɰ, Velar: _ w',
  'Lateral approximant':
    'Alveolar: _ l, Alveolar: _ ɫ, Postalveolar: _ ȴ, Retroflex: _ ɭ, Palatal: _ ʎ, Velar: _ ʟ',
  'Implosive': 'Bilabial: _ ɓ, Alveolar: _ ɗ, Palatal: _ ʄ, Velar: _ ɠ, Uvular: _ ʛ',
  'Click': 'Bilabial: ʘ _, Dental: ǀ _, Alveolar: ǃ _, Palatal: ǂ _, Alveolar: ǁ _',
});
const CLICKS = new Set([...CONSONANTS].filter(([, [m]]) => m === 'Click').map(([c]) => c));
// Combining bridge below.
const DENTAL = '\u032a';
// Modifier letter apostrophe.
const EJECTIVE = '\u02bc';

// The vowel letters of the IPA chart: [height, backness, rounded]. Height runs from 0 (close)
// to 6 (open) in the chart's seven steps; backness from 0 (front) to 2 (back), with the
// near-front and near-back letters between.
const VOWELS = new Map(
  Object.entries({
    'i': [0, 0, false],
    'y': [0, 0, true],
    'ɨ': [0, 1, false],
    'ʉ': [0, 1, true],
    'ɯ': [0, 2, false],
    'u': [0, 2, true],
    'ɪ': [1, 0.4, false],
    'ʏ': [1, 0.4, true],
    'ʊ': [1, 1.6, true],
    'e': [2, 0, false],
    'ø': [2, 0, true],
    'ɘ': [2, 1, false],
    'ɵ': [2, 1, true],
    'ɤ': [2, 2, false],
    'o': [2, 2, true],
    'ə': [3, 1, null],
    'ɛ': [4, 0, false],
    'œ': [4, 0, true],
    'ɜ': [4, 1, false],
    'ɞ': [4, 1, true],
    'ʌ': [4, 2, false],
    'ɔ': [4, 2, true],
    'æ': [5, 0, null],
    'ɐ': [5, 1, null],
    'a': [6, 0, false],
    'ɶ': [6, 0, true],
    'ɑ': [6, 2, false],
    'ɒ': [6, 2, true],
  }),
);
const LETTERS = new Set([...CONSONANTS.keys(), ...VOWELS.keys()]);

// The IPA letters of a phoneme without diacritics or modifier letters. Of two alternatives the
// source gives (n̪|n), the first.
function base(phoneme) {
  let out = '';
  for (let ch of phoneme.split('|')[0].normalize('NFC')) {
    // A letter with a diacritic built in, such as ẽ or ɔ̃.
    if (!LETTERS.has(ch)) ch = [...ch.normalize('NFD')][0];
    if (LETTERS.has(ch)) out += ch;
  }
  return out;
}

const mannerOf = (letter) => (CONSONANTS.get(letter) || [''])[0];

// [manner, place, voiced] of a consonant, or null when the chart has no place for it.
function consonantPlace(phoneme) {
  let ls = [...base(phoneme)];
  const clicks = ls.filter((c) => CLICKS.has(c));
  if (clicks.length) return CONSONANTS.get(clicks[0]);
  // A prenasalized consonant written with a full nasal letter (mb, ndz, nz) goes with the
  // consonant after the nasal.
  if (ls.length > 1 && mannerOf(ls[0]) === 'Nasal' && mannerOf(ls[1]) !== 'Nasal') ls = ls.slice(1);
  let manner, place, voiced;
  if (ls.length === 1 && CONSONANTS.has(ls[0])) {
    [manner, place, voiced] = CONSONANTS.get(ls[0]);
  } else if (
    ls.length === 2 &&
    mannerOf(ls[0]) === 'Plosive' &&
    ['Fricative', 'Lateral fricative'].includes(mannerOf(ls[1]))
  ) {
    [, place, voiced] = CONSONANTS.get(ls[1]);
    manner = 'Affricate';
  } else {
    return null;
  }
  if (phoneme.includes(EJECTIVE)) manner = 'Ejective';
  if (place === 'Alveolar' && phoneme.split('|')[0].normalize('NFD').includes(DENTAL))
    place = 'Dental';
  return [manner, place, voiced];
}

// [height, backness, rounded] of a vowel, or null for diphthongs and the like.
function vowelPlace(phoneme) {
  const ls = [...base(phoneme)];
  return ls.length === 1 && VOWELS.has(ls[0]) ? VOWELS.get(ls[0]) : null;
}

// The phonemes the chart has no place for, as written.
function othersHtml(phonemes) {
  if (!phonemes.length) return '';
  return `<p class="ipa-other notranslate" dir="ltr">${escape(phonemes.join(' '))}</p>`;
}

// The consonant table, with only the rows and columns the inventory uses.
export function consonantTable(phonemes) {
  const cells = new Map();
  const others = [];
  for (const p of phonemes) {
    const at = consonantPlace(p);
    if (!at) {
      others.push(p);
      continue;
    }
    const [manner, place, voiced] = at;
    const key = `${manner}|${place}`;
    if (!cells.has(key)) cells.set(key, [[], []]);
    cells.get(key)[voiced ? 1 : 0].push(p);
  }
  const keys = [...cells.keys()].map((k) => k.split('|'));
  const manners = MANNERS.filter((m) => keys.some((k) => k[0] === m));
  const places = PLACES.filter((p) => keys.some((k) => k[1] === p));
  if (!manners.length) return othersHtml(others);
  const head = places.map((p) => `<th scope="col">${escape(p)}</th>`).join('');
  let body = '';
  for (const m of manners) {
    body += `<tr><th scope="row">${escape(m)}</th>`;
    for (const p of places) {
      const pair = cells.get(`${m}|${p}`) || [[], []];
      body +=
        '<td class="notranslate">' +
        ['voiceless', 'voiced']
          .map((side, k) => `<span class="ipa-${side}">${escape(pair[k].join(' '))}</span>`)
          .join('');
      body += '</td>';
    }
    body += '</tr>';
  }
  return (
    '<div class="ipa-scroll" dir="ltr"><table class="ipa-consonants">' +
    `<thead><tr><td></td>${head}</tr></thead><tbody>${body}</tbody>` +
    '</table></div>' +
    othersHtml(others)
  );
}

// The trapezoid in SVG units: the top edge is WIDTH long, the front edge slants in by SLANT
// over the HEIGHT, and the labels take MARGIN_TOP above and MARGIN_START before it, ending
// LABEL_GAP before the trapezoid's top corner.
const WIDTH = 300;
const HEIGHT = 210;
const SLANT = 100;
const MARGIN_TOP = 30;
const MARGIN_START = 190;
const MARGIN_END = 90;
const LABEL_GAP = 60;
// The gap between a vowel's dot and its letters, and the dot's radius.
const GAP = 7;
const DOT_R = 3;
const HEIGHT_STEPS = 6;
// The heights that get a label and a line across, as in the IPA chart. "Close" and "Open" alone
// are already button texts with another meaning in the dictionaries, which match the English
// text exactly.
const HEIGHT_LABELS = [
  [0, 'Close vowel'],
  [2, 'Close-mid vowel'],
  [4, 'Open-mid vowel'],
  [6, 'Open vowel'],
];
const BACKNESS_LABELS = [
  [0, 'Front'],
  [1, 'Central'],
  [2, 'Back'],
];

// The SVG point of a height (0-6) and a backness (0-2) on the trapezoid.
function point(height, backness) {
  const y = MARGIN_TOP + (HEIGHT * height) / HEIGHT_STEPS;
  const front = MARGIN_START + (SLANT * height) / HEIGHT_STEPS;
  const back = MARGIN_START + WIDTH;
  return [front + ((back - front) * backness) / 2, y];
}

const g = general;

// The IPA vowel trapezoid with the inventory's vowels on it.
export function vowelChart(phonemes) {
  const points = new Map();
  const others = [];
  for (const p of phonemes) {
    const at = vowelPlace(p);
    if (!at) {
      others.push(p);
      continue;
    }
    const key = at.join('|');
    if (!points.has(key)) points.set(key, [at, []]);
    points.get(key)[1].push(p);
  }
  if (!points.size) return othersHtml(others);
  const lines = [];
  for (const [h] of HEIGHT_LABELS) {
    const [[x1, y], [x2]] = [point(h, 0), point(h, 2)];
    lines.push([x1, y, x2, y]);
  }
  for (const b of [1, 2, 0]) {
    const [[x1, y1], [x2, y2]] = [point(0, b), point(HEIGHT_STEPS, b)];
    lines.push([x1, y1, x2, y2]);
  }
  let svg = lines
    .map(
      ([a, b, c, d]) =>
        `<line class="ipa-line" x1="${g(a)}" y1="${g(b)}" x2="${g(c)}" y2="${g(d)}"/>`,
    )
    .join('');
  for (const [h, label] of HEIGHT_LABELS) {
    const [, y] = point(h, 0);
    svg += `<text class="ipa-axis" x="${g(MARGIN_START - LABEL_GAP)}" y="${g(y)}" text-anchor="end" dominant-baseline="middle">${escape(label)}</text>`;
  }
  for (const [b, label] of BACKNESS_LABELS) {
    const [x, y] = point(0, b);
    svg += `<text class="ipa-axis" x="${g(x)}" y="${g(y - GAP * 2)}" text-anchor="middle">${escape(label)}</text>`;
  }
  const sorted = [...points.values()].sort(([a], [b]) => a[0] - b[0] || a[1] - b[1]);
  for (const [[h, b, rounded], group] of sorted) {
    const [x, y] = point(h, b);
    const text = escape(group.join(' '));
    svg += `<circle class="ipa-dot" cx="${g(x)}" cy="${g(y)}" r="${DOT_R}"/>`;
    // Unrounded before the dot, rounded after it, as in the IPA chart; a vowel the chart gives
    // no rounding sits on its dot.
    if (rounded === null) {
      svg += `<text class="ipa-vowel notranslate" x="${g(x)}" y="${g(y - GAP)}" text-anchor="middle">${text}</text>`;
    } else {
      const [anchor, dx] = rounded ? ['start', GAP] : ['end', -GAP];
      svg += `<text class="ipa-vowel notranslate" x="${g(x + dx)}" y="${g(y)}" text-anchor="${anchor}" dominant-baseline="middle">${text}</text>`;
    }
  }
  const box = `0 0 ${MARGIN_START + WIDTH + MARGIN_END} ${MARGIN_TOP + HEIGHT + MARGIN_TOP}`;
  return (
    `<svg class="ipa-vowels" viewBox="${box}" dir="ltr" role="img" aria-label="Vowels">${svg}</svg>` +
    othersHtml(others)
  );
}
