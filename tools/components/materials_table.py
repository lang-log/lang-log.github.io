"""The Languoid materials table of the record pages (the owner's request, thread "Lang Log
の詳細ページに資料のリンク表を作る"). Its groups are what a material is, so every link sits in
one group only: data (anything that records or collects the language), models (trained
models) and software (code, tools, apps). Each group has two rows (the owner's choice):

- Materials: links only to sites that hold something for the language. The codes each site
  has materials for are in source-data/material-sites.json (tools/update_material_sites.py)
  and source-data/universal-dependencies.json (tools/update_ud_languages.py); a site is
  linked when the record's ISO 639-3 or ISO 639-1 code is in its list. The models row holds
  the Hugging Face model list (tools/components/hf_models.py), which needs JavaScript;
  dist/record-page.js fills it.
- Search in: searches of other sites by the record's name, and sites whose holdings cannot
  be checked (OLAC's page for a code), which may find nothing.
"""

import json
from urllib.parse import quote, urlencode

from components.data_table import grouped_facts_table
from components.hf_models import hf_html
from components.site_icon import site_link
from locations import SOURCE_DATA


def codes(file, key="codes"):
    return set(json.loads((SOURCE_DATA / file).read_text(encoding="utf-8"))[key])


UD_CODES = codes("universal-dependencies.json")
HF_DATASETS = codes("material-sites.json", "huggingface-datasets")
HF_MODELS = codes("material-sites.json", "huggingface-models")
CLARIN = codes("material-sites.json", "clarin")


def first_in(site_codes, iso, iso1):
    """The record's code the site uses, ISO 639-1 first, or None when the site has neither."""
    return next((c for c in (iso1, iso) if c and c in site_codes), None)


def data_materials(iso, iso1):
    """Corpora, recordings, dictionaries, treebanks, parallel texts and datasets that exist."""
    links = []
    if iso in CLARIN:
        links.append(
            site_link(
                "https://vlo.clarin.eu/search?" + urlencode({"fq": f"languageCode:code:{iso}"}),
                "CLARIN",
                "clarin",
            )
        )
    ud = first_in(UD_CODES, iso, iso1)
    if ud:
        links.append(
            site_link(
                f"https://universaldependencies.org/{quote(ud)}/index.html",
                "Universal Dependencies",
                "universal-dependencies",
            )
        )
    hf = first_in(HF_DATASETS, iso, iso1)
    if hf:
        links.append(
            site_link(
                "https://huggingface.co/datasets?" + urlencode({"language": f"language:{hf}"}),
                "Hugging Face",
                "huggingface",
            )
        )
    return links


def data_searches(name, iso):
    """Searches for data by the record's name, and OLAC's page for its code."""
    links = []
    if iso:
        links.append(
            site_link(f"https://www.language-archives.org/language/{quote(iso)}", "OLAC", "olac")
        )
    links.append(
        site_link("https://vlo.clarin.eu/search?" + urlencode({"q": name}), "CLARIN", "clarin")
    )
    links.append(
        site_link(
            "https://huggingface.co/datasets?" + urlencode({"search": name}),
            "Hugging Face",
            "huggingface",
        )
    )
    return links


def model_searches(name):
    return [
        site_link(
            "https://huggingface.co/models?" + urlencode({"search": name}),
            "Hugging Face",
            "huggingface",
        )
    ]


def software_searches(name):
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
        # dist/components/hf-models/hf-models.js).
        iso = iso1 = ""
    name = n["name"]
    found, search = "Materials", "Search in"
    return grouped_facts_table(
        [
            (
                "Data",
                [
                    (found, " · ".join(data_materials(iso, iso1))),
                    (search, " · ".join(data_searches(name, iso))),
                ],
            ),
            (
                "Models",
                [
                    (found, hf_html(n) if first_in(HF_MODELS, iso, iso1) else ""),
                    (search, " · ".join(model_searches(name))),
                ],
            ),
            (
                "Software",
                [
                    # No site lists software by language, so nothing can be checked.
                    (found, ""),
                    (search, " · ".join(software_searches(name))),
                ],
            ),
        ]
    )
