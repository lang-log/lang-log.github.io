"""Write the languoid names the pages show in each interface language.

The pages are written with each languoid's English name (Glottolog's). In another
interface language, dist/components/language-menu/language-menu.js shows the name a
source gives in that language: CLDR's first, then Wikidata's; a languoid neither names
keeps its English name (the owner's decision). Each source is read by its own function:

- Unicode CLDR (source-data/cldr/main/<locale>/languages.json): names by language code,
  for a languoid with an ISO 639-3 code (CLDR's code for it: cldr_code()).
- Wikidata (source-data/wikidata/names.tsv, CC0; tools/update_wikidata_names.py): the
  label of the item with the languoid's Glottocode.

The pages know a name only by its text, so the table maps an English name to its name in
the language. An English name that several languoids share is left out unless all of
them have the same name in that language.

Writes dist/i18n/names-<code>.js for every interface language but English (not
committed; run by tools/build_site.sh). language-menu.js loads it with the dictionary.
"""

import csv
import functools
import json
from collections import defaultdict

from build_i18n import languages
from locations import DIST, SOURCE_DATA
from record_facts import cldr_code

# Interface language -> CLDR locale, where they differ (CLDR's zh is Simplified Chinese).
CLDR_LOCALE = {"zh-Hans": "zh"}


@functools.cache
def cldr_names(lang):
    """CLDR language code -> name in one interface language. Variant names (keys such as
    "en-GB" or "ja-alt-short") are left out: a languoid has one ISO 639-3 code."""
    locale = CLDR_LOCALE.get(lang, lang)
    path = SOURCE_DATA / "cldr" / "main" / locale / "languages.json"
    names = json.loads(path.read_text(encoding="utf-8"))["main"][locale]["localeDisplayNames"]
    return {code: name for code, name in names["languages"].items() if "-" not in code}


@functools.cache
def wikidata_names():
    """(Glottocode, interface language) -> the label of the item with that Glottocode. When
    several items carry one Glottocode, the oldest item (lowest Q number) is used."""
    best = {}
    with open(SOURCE_DATA / "wikidata" / "names.tsv", encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f, delimiter="\t"):
            key = (row["glottocode"], row["lang"])
            q = int(row["item"][1:])
            if key not in best or q < best[key][0]:
                best[key] = (q, row["label"])
    return {key: label for key, (_, label) in best.items()}


def records():
    """(Glottocode, English name, ISO 639-3 code) of every Glottolog record."""
    with open(SOURCE_DATA / "languages.csv", encoding="utf-8", newline="") as f:
        return [(r["ID"], r["Name"], r["ISO639P3code"]) for r in csv.DictReader(f)]


def name_in(lang, glottocode, iso):
    """A languoid's name in an interface language, or None: CLDR's, then Wikidata's."""
    if iso:
        name = cldr_names(lang).get(cldr_code(iso))
        if name:
            return name
    return wikidata_names().get((glottocode, lang))


def table(lang, rows):
    """{English name: name in lang} for the names every languoid of that name agrees on."""
    found = defaultdict(set)
    for glottocode, english, iso in rows:
        found[english].add(name_in(lang, glottocode, iso))
    return {
        english: name
        for english, names in sorted(found.items())
        if len(names) == 1 and (name := next(iter(names))) and name != english
    }


def main():
    rows = records()
    (DIST / "i18n").mkdir(exist_ok=True)
    counts = []
    for lang in languages():
        if lang == "en":
            continue
        names = table(lang, rows)
        body = json.dumps(names, ensure_ascii=False, separators=(",", ":"))
        (DIST / "i18n" / f"names-{lang}.js").write_text(
            "// Written by tools/build_name_translations.py; do not edit.\n"
            "(window.LANGLOG_NAMES = window.LANGLOG_NAMES || {})["
            + json.dumps(lang)
            + "] = "
            + body
            + ";\n",
            encoding="utf-8",
        )
        counts.append(f"{lang} {len(names)}")
    print(f"names: {len(rows)} records; names in each language: " + ", ".join(counts))


if __name__ == "__main__":
    main()
