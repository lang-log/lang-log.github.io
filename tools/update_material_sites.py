"""Write the language codes for which other sites hold materials.

The record pages' Languoid materials table links a language to another site only when
that site has something for it, so the build reads the codes from
source-data/material-sites.json. This script rewrites that file with one request per
site, each of which lists every language code in use there:

- huggingface-datasets, huggingface-models: the language tags of datasets and of models
  on the Hugging Face Hub (codes as the Hub writes them, ISO 639-1 or 639-3).
- clarin: the ISO 639-3 codes of the records in the CLARIN Virtual Language Observatory.

    python3 tools/update_material_sites.py

Needs the network; the build never runs it.
"""

import datetime
import json
import re
import urllib.request

from locations import SOURCE_DATA

OUT = SOURCE_DATA / "material-sites.json"
# A language code as the sites write it: ISO 639-1 (two letters) or 639-3 (three).
CODE = re.compile(r"[a-z]{2,3}")
# Each list's address, and how to read its codes from the answer.
SITES = {
    "huggingface-datasets": (
        "https://huggingface.co/api/datasets-tags-by-type?type=language",
        lambda data: (t["id"].removeprefix("language:") for t in data["language"]),
    ),
    "huggingface-models": (
        "https://huggingface.co/api/models-tags-by-type?type=language",
        lambda data: (t["id"] for t in data["language"]),
    ),
    "clarin": (
        "https://vlo.clarin.eu/api/facets/languageCode",
        lambda data: (
            v["value"].removeprefix("code:")
            for v in data["values"]
            if v["value"].startswith("code:")
        ),
    ),
}


def fetch(url):
    request = urllib.request.Request(url, headers={"Accept": "application/json"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)


def main():
    out = {"retrieved": datetime.date.today().isoformat(), "sources": {}}
    for site, (url, codes_in) in SITES.items():
        codes = sorted({c for c in codes_in(fetch(url)) if CODE.fullmatch(c)})
        if not codes:
            raise SystemExit(f"{url}: no language codes found; the answer has changed")
        out["sources"][site] = url
        out[site] = codes
        print(f"{site}: {len(codes)} codes")
    OUT.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
