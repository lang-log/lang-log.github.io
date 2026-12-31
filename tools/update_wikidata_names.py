"""Write the names Wikidata gives each Glottolog languoid in the interface languages.

The pages show a languoid's name in the chosen interface language when a source has
one (tools/build_name_translations.py): CLDR first, then Wikidata. This script
rewrites source-data/wikidata/names.tsv from the Wikidata Query Service: for every
item with a Glottocode (property P1394), its label in each interface language
(LANGS in dist/components/language-menu/language-menu.js). Wikidata's data is CC0.

    python3 tools/update_wikidata_names.py

Needs the network; the build never runs it. After running it, set `retrieved` and
`version` of the wikidata entry in source-data/sources.json to today.
"""

import csv
import json
import time
import urllib.parse
import urllib.request

from build_i18n import languages
from locations import SOURCE_DATA

ENDPOINT = "https://query.wikidata.org/sparql"
# Wikimedia asks automated clients to name themselves.
USER_AGENT = "lang-log-names/1.0 (https://lang-log.com/)"
OUT = SOURCE_DATA / "wikidata" / "names.tsv"
# Interface language -> Wikidata's language code, where they differ.
WIKIDATA_CODE = {"zh-Hans": "zh-hans", "zh-Hant": "zh-hant"}
# Seconds between queries, to stay well inside the service's limits.
PAUSE_S = 2
TIMEOUT_S = 120
QUERY = """SELECT ?item ?glottocode ?label WHERE {
  ?item wdt:P1394 ?glottocode ; rdfs:label ?label .
  FILTER(LANG(?label) = "%s")
}"""


def labels(code):
    """[(glottocode, item id, label)] for one Wikidata language code."""
    url = ENDPOINT + "?" + urllib.parse.urlencode({"query": QUERY % code})
    request = urllib.request.Request(
        url, headers={"Accept": "application/sparql-results+json", "User-Agent": USER_AGENT}
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
        rows = json.load(response)["results"]["bindings"]
    return [
        (
            r["glottocode"]["value"],
            r["item"]["value"].rsplit("/", 1)[1],
            r["label"]["value"],
        )
        for r in rows
    ]


def main():
    out = []
    for lang in languages():
        rows = labels(WIKIDATA_CODE.get(lang, lang))
        if not rows:
            raise SystemExit(f"{lang}: no labels; the query or the service has changed")
        out += [(g, lang, item, label) for g, item, label in rows]
        print(f"{lang}: {len(rows)} labels")
        time.sleep(PAUSE_S)
    out.sort()
    OUT.parent.mkdir(exist_ok=True)
    with open(OUT, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter="\t", lineterminator="\n")
        w.writerow(["glottocode", "lang", "item", "label"])
        w.writerows(out)
    print(f"{OUT.relative_to(SOURCE_DATA.parent)}: {len(out)} names")


if __name__ == "__main__":
    main()
