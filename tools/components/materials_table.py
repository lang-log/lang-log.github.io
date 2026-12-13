"""The Languoid materials table of the record pages: one row per kind of material, each
holding the links to the sites that offer it (the owner's request, thread "Lang Log の詳細
ページに資料のリンク表を作る"). The rows are what a material is, so every link sits in one
row only: data (anything that records or collects the language), models (trained models)
and software (code, tools, apps). The models row holds the Hugging Face model list
(tools/components/hf_models.py), which needs JavaScript; dist/components/record-page/record-page.js fills it.

Only links to pages that exist are written: a site keyed by language code is linked only
when the record has an ISO 639-3 code, and Universal Dependencies only for the languages
in source-data/universal-dependencies.json (tools/update_ud_languages.py). Records without
a code get the sites that search by name.
"""

import json
from urllib.parse import quote, urlencode

from components.data_table import facts_table
from components.hf_models import hf_html
from components.site_icon import site_link
from locations import SOURCE_DATA

UD_CODES = set(
    json.loads((SOURCE_DATA / "universal-dependencies.json").read_text(encoding="utf-8"))["codes"]
)


def data_links(name, iso, iso1):
    """Corpora, recordings, dictionaries, treebanks, parallel texts and datasets."""
    links = []
    if iso:
        links.append(
            site_link(f"https://www.language-archives.org/language/{quote(iso)}", "OLAC", "olac")
        )
        links.append(
            site_link(
                "https://vlo.clarin.eu/search?" + urlencode({"fq": f"languageCode:code:{iso}"}),
                "CLARIN",
                "clarin",
            )
        )
        ud = next((c for c in (iso1, iso) if c in UD_CODES), None)
        if ud:
            links.append(
                site_link(
                    f"https://universaldependencies.org/{quote(ud)}/index.html",
                    "Universal Dependencies",
                    "universal-dependencies",
                )
            )
        hf = urlencode({"language": f"language:{iso1 or iso}"})
    else:
        links.append(
            site_link("https://vlo.clarin.eu/search?" + urlencode({"q": name}), "CLARIN", "clarin")
        )
        hf = urlencode({"search": name})
    links.append(site_link(f"https://huggingface.co/datasets?{hf}", "Hugging Face", "huggingface"))
    return links


def software_links(name):
    """Code, tools, apps and demos, found by the record's name."""
    return [
        site_link(
            "https://github.com/search?" + urlencode({"q": f'"{name}"', "type": "repositories"}),
            "GitHub",
            "github",
        ),
        site_link(
            "https://huggingface.co/spaces?" + urlencode({"search": name}),
            "Hugging Face Spaces",
            "huggingface",
        ),
    ]


def materials_table(n, iso1):
    """The table for record `n`; `iso1` is its ISO 639-1 code, or "" when it has none."""
    iso = n.get("iso", "")
    if n.get("level") not in ("language", "dialect"):
        # The same records the model list looks up by code (codesFor() in
        # dist/components/hf-models/hf-models.js); the others are searched by name.
        iso = iso1 = ""
    return facts_table(
        [
            ("Data", " · ".join(data_links(n["name"], iso, iso1))),
            ("Models", hf_html(n)),
            ("Software", " · ".join(software_links(n["name"]))),
        ]
    )
