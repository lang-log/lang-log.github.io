"""The phoneme charts of a record page (dist/components/ipa-chart/): a consonant table laid
out like the IPA chart (places across, manners down, voiceless before voiced in a cell) and
the IPA vowel trapezoid, drawn from an inventory's phonemes (tools/record_facts.py).

Each phoneme is placed by its base letter, the IPA letter left when diacritics and modifier
letters are taken off (pʰ, b̤, ᵐb and t̪ are placed as p, b, b and t). A dental diacritic
moves an alveolar letter to Dental. A nasal letter before another consonant (mb, ndz)
marks a prenasalized consonant, placed by that consonant. A plosive followed by a
fricative (ts, t͡ʃ, pf) is an affricate, placed by its fricative. Phonemes with no place on the charts (diphthongs,
double articulations, syllabic consonants) are listed after the chart, as they are written.
"""

import unicodedata
from html import escape

# Columns of the consonant table, in the IPA chart's order.
PLACES = [
    "Bilabial",
    "Labiodental",
    "Dental",
    "Alveolar",
    "Postalveolar",
    "Retroflex",
    "Palatal",
    "Velar",
    "Uvular",
    "Pharyngeal",
    "Glottal",
]
# Rows: the IPA chart's pulmonic rows, with affricates after fricatives, then the chart's
# non-pulmonic consonants: implosives, clicks and ejectives (any consonant with ʼ).
MANNERS = [
    "Plosive",
    "Nasal",
    "Trill",
    "Tap or Flap",
    "Fricative",
    "Affricate",
    "Lateral fricative",
    "Approximant",
    "Lateral approximant",
    "Implosive",
    "Click",
    "Ejective",
]


def _letters(table):
    """{manner: "place: voiceless voiced, ..."} -> {letter: (manner, place, voiced)}.
    A "_" stands for an empty slot of the pair."""
    out = {}
    for manner, cells in table.items():
        for cell in cells.split(","):
            place, pair = cell.split(":")
            for voiced, letter in enumerate(pair.split()):
                if letter != "_":
                    out[letter] = (manner, place.strip(), bool(voiced))
    return out


# The consonant letters of the IPA chart, by row. w, ʍ and ɥ (labial-velar and
# labial-palatal) go with their tongue position, as most phonology tables place them; the
# alveolo-palatal letters (ɕ, ȶ, ȵ, ȴ) go with Postalveolar, and ɫ and ɺ with Alveolar.
CONSONANTS = _letters(
    {
        "Plosive": "Bilabial: p b, Alveolar: t d, Postalveolar: ȶ ȡ, Retroflex: ʈ ɖ, Palatal: c ɟ, Velar: k g,"
        " Velar: _ ɡ, Uvular: q ɢ, Pharyngeal: ʡ _, Glottal: ʔ _",
        "Nasal": "Bilabial: _ m, Labiodental: _ ɱ, Alveolar: _ n, Retroflex: _ ɳ,"
        " Postalveolar: _ ȵ, Palatal: _ ɲ, Velar: _ ŋ, Uvular: _ ɴ",
        "Trill": "Bilabial: _ ʙ, Alveolar: _ r, Uvular: _ ʀ",
        "Tap or Flap": "Labiodental: _ ⱱ, Alveolar: _ ɾ, Alveolar: _ ɺ, Retroflex: _ ɽ",
        "Fricative": "Bilabial: ɸ β, Labiodental: f v, Dental: θ ð, Alveolar: s z,"
        " Postalveolar: ʃ ʒ, Postalveolar: ɕ ʑ, Retroflex: ʂ ʐ, Palatal: ç ʝ, Velar: x ɣ,"
        " Velar: ʍ _, Uvular: χ ʁ, Pharyngeal: ħ ʕ, Pharyngeal: ʜ ʢ, Glottal: h ɦ",
        "Lateral fricative": "Alveolar: ɬ ɮ",
        "Approximant": "Labiodental: _ ʋ, Alveolar: _ ɹ, Retroflex: _ ɻ, Palatal: _ j,"
        " Palatal: _ ɥ, Velar: _ ɰ, Velar: _ w",
        "Lateral approximant": "Alveolar: _ l, Alveolar: _ ɫ, Postalveolar: _ ȴ, Retroflex: _ ɭ, Palatal: _ ʎ, Velar: _ ʟ",
        "Implosive": "Bilabial: _ ɓ, Alveolar: _ ɗ, Palatal: _ ʄ, Velar: _ ɠ, Uvular: _ ʛ",
        "Click": "Bilabial: ʘ _, Dental: ǀ _, Alveolar: ǃ _, Palatal: ǂ _, Alveolar: ǁ _",
    }
)
CLICKS = {c for c, (manner, _, _) in CONSONANTS.items() if manner == "Click"}
DENTAL = "̪"  # combining bridge below
EJECTIVE = "\u02bc"  # modifier letter apostrophe

# The vowel letters of the IPA chart: (height, backness, rounded). Height runs from 0
# (close) to 6 (open) in the chart's seven steps; backness from 0 (front) to 2 (back),
# with the near-front and near-back letters between.
VOWELS = {
    "i": (0, 0, False),
    "y": (0, 0, True),
    "ɨ": (0, 1, False),
    "ʉ": (0, 1, True),
    "ɯ": (0, 2, False),
    "u": (0, 2, True),
    "ɪ": (1, 0.4, False),
    "ʏ": (1, 0.4, True),
    "ʊ": (1, 1.6, True),
    "e": (2, 0, False),
    "ø": (2, 0, True),
    "ɘ": (2, 1, False),
    "ɵ": (2, 1, True),
    "ɤ": (2, 2, False),
    "o": (2, 2, True),
    "ə": (3, 1, None),
    "ɛ": (4, 0, False),
    "œ": (4, 0, True),
    "ɜ": (4, 1, False),
    "ɞ": (4, 1, True),
    "ʌ": (4, 2, False),
    "ɔ": (4, 2, True),
    "æ": (5, 0, None),
    "ɐ": (5, 1, None),
    "a": (6, 0, False),
    "ɶ": (6, 0, True),
    "ɑ": (6, 2, False),
    "ɒ": (6, 2, True),
}
LETTERS = set(CONSONANTS) | set(VOWELS)


def base(phoneme):
    """The IPA letters of a phoneme without diacritics or modifier letters. Of two
    alternatives the source gives (n̪|n), the first."""
    out = ""
    for ch in unicodedata.normalize("NFC", phoneme.split("|")[0]):
        if ch not in LETTERS:  # a letter with a diacritic built in, such as ẽ or ɔ̃
            ch = unicodedata.normalize("NFD", ch)[0]
        if ch in LETTERS:
            out += ch
    return out


def consonant_place(phoneme):
    """(manner, place, voiced) of a consonant, or None when the chart has no place for it."""
    letters = base(phoneme)
    clicks = [c for c in letters if c in CLICKS]
    if clicks:
        return CONSONANTS[clicks[0]]
    # A prenasalized consonant written with a full nasal letter (mb, ndz, nz) goes with the
    # consonant after the nasal.
    if len(letters) > 1 and CONSONANTS.get(letters[0], ("",))[0] == "Nasal":
        if CONSONANTS.get(letters[1], ("",))[0] != "Nasal":
            letters = letters[1:]
    if len(letters) == 1 and letters in CONSONANTS:
        manner, place, voiced = CONSONANTS[letters]
    elif (
        len(letters) == 2
        and CONSONANTS.get(letters[0], ("",))[0] == "Plosive"
        and CONSONANTS.get(letters[1], ("",))[0] in ("Fricative", "Lateral fricative")
    ):
        _, place, voiced = CONSONANTS[letters[1]]
        manner = "Affricate"
    else:
        return None
    if EJECTIVE in phoneme:
        manner = "Ejective"
    if place == "Alveolar" and DENTAL in unicodedata.normalize("NFD", phoneme.split("|")[0]):
        place = "Dental"
    return manner, place, voiced


def vowel_place(phoneme):
    """(height, backness, rounded) of a vowel, or None for diphthongs and the like."""
    letters = base(phoneme)
    return VOWELS[letters] if len(letters) == 1 and letters in VOWELS else None


def others_html(phonemes):
    """The phonemes the chart has no place for, as written."""
    if not phonemes:
        return ""
    return f'<p class="ipa-other notranslate" dir="ltr">{escape(" ".join(phonemes))}</p>'


def consonant_table(phonemes):
    """The consonant table, with only the rows and columns the inventory uses."""
    cells, others = {}, []
    for p in phonemes:
        at = consonant_place(p)
        if at:
            manner, place, voiced = at
            cells.setdefault((manner, place), ([], []))[voiced].append(p)
        else:
            others.append(p)
    manners = [m for m in MANNERS if any(m == k[0] for k in cells)]
    places = [p for p in PLACES if any(p == k[1] for k in cells)]
    if not manners:
        return others_html(others)
    head = "".join(f'<th scope="col">{escape(p)}</th>' for p in places)
    body = ""
    for m in manners:
        body += f'<tr><th scope="row">{escape(m)}</th>'
        for p in places:
            pair = cells.get((m, p), ([], []))
            body += '<td class="notranslate">' + "".join(
                f'<span class="ipa-{side}">{escape(" ".join(group))}</span>'
                for side, group in zip(("voiceless", "voiced"), pair, strict=True)
            )
            body += "</td>"
        body += "</tr>"
    return (
        '<div class="ipa-scroll" dir="ltr"><table class="ipa-consonants">'
        f"<thead><tr><td></td>{head}</tr></thead><tbody>{body}</tbody>"
        "</table></div>" + others_html(others)
    )


# The trapezoid in SVG units: the top edge is WIDTH long, the front edge slants in by
# SLANT over the HEIGHT, and the labels take MARGIN_TOP above and MARGIN_START before it,
# ending LABEL_GAP before the trapezoid's top corner.
WIDTH = 300
HEIGHT = 210
SLANT = 100
MARGIN_TOP = 30
MARGIN_START = 190
MARGIN_END = 90
LABEL_GAP = 60
# The gap between a vowel's dot and its letters, and the dot's radius.
GAP = 7
DOT_R = 3
HEIGHT_STEPS = 6
# The heights that get a label and a line across, as in the IPA chart.
# "Close" and "Open" alone are already button texts with another meaning in the
# dictionaries, which match the English text exactly.
HEIGHT_LABELS = [
    (0, "Close vowel"),
    (2, "Close-mid vowel"),
    (4, "Open-mid vowel"),
    (6, "Open vowel"),
]
BACKNESS_LABELS = [(0, "Front"), (1, "Central"), (2, "Back")]


def _point(height, backness):
    """The SVG point of a height (0-6) and a backness (0-2) on the trapezoid."""
    y = MARGIN_TOP + HEIGHT * height / HEIGHT_STEPS
    front = MARGIN_START + SLANT * height / HEIGHT_STEPS
    back = MARGIN_START + WIDTH
    return front + (back - front) * backness / 2, y


def vowel_chart(phonemes):
    """The IPA vowel trapezoid with the inventory's vowels on it."""
    points, others = {}, []
    for p in phonemes:
        at = vowel_place(p)
        if at:
            points.setdefault(at, []).append(p)
        else:
            others.append(p)
    if not points:
        return others_html(others)
    lines = []
    for h, _ in HEIGHT_LABELS:
        (x1, y), (x2, _) = _point(h, 0), _point(h, 2)
        lines.append((x1, y, x2, y))
    for b in (1, 2):
        (x1, y1), (x2, y2) = _point(0, b), _point(HEIGHT_STEPS, b)
        lines.append((x1, y1, x2, y2))
    (x1, y1), (x2, y2) = _point(0, 0), _point(HEIGHT_STEPS, 0)
    lines.append((x1, y1, x2, y2))
    svg = "".join(
        f'<line class="ipa-line" x1="{a:g}" y1="{b:g}" x2="{c:g}" y2="{d:g}"/>'
        for a, b, c, d in lines
    )
    for h, label in HEIGHT_LABELS:
        _, y = _point(h, 0)
        svg += f'<text class="ipa-axis" x="{MARGIN_START - LABEL_GAP:g}" y="{y:g}" text-anchor="end" dominant-baseline="middle">{escape(label)}</text>'
    for b, label in BACKNESS_LABELS:
        x, y = _point(0, b)
        svg += f'<text class="ipa-axis" x="{x:g}" y="{y - GAP * 2:g}" text-anchor="middle">{escape(label)}</text>'
    for (h, b, rounded), group in sorted(points.items(), key=lambda kv: kv[0][:2]):
        x, y = _point(h, b)
        text = escape(" ".join(group))
        svg += f'<circle class="ipa-dot" cx="{x:g}" cy="{y:g}" r="{DOT_R}"/>'
        # Unrounded before the dot, rounded after it, as in the IPA chart; a vowel the
        # chart gives no rounding sits on its dot.
        if rounded is None:
            svg += f'<text class="ipa-vowel notranslate" x="{x:g}" y="{y - GAP:g}" text-anchor="middle">{text}</text>'
        else:
            anchor, dx = ("start", GAP) if rounded else ("end", -GAP)
            svg += f'<text class="ipa-vowel notranslate" x="{x + dx:g}" y="{y:g}" text-anchor="{anchor}" dominant-baseline="middle">{text}</text>'
    box = f"0 0 {MARGIN_START + WIDTH + MARGIN_END} {MARGIN_TOP + HEIGHT + MARGIN_TOP}"
    return (
        f'<svg class="ipa-vowels" viewBox="{box}" dir="ltr" role="img" aria-label="Vowels">{svg}</svg>'
        + others_html(others)
    )
