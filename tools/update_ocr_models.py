"""Write the text recognition models that name the languages they read.

The record pages' Languoid materials table links a language to the OCR and handwriting
recognition models trained for it. The models are kraken's model repository, the Zenodo
community `ocr_models` (the one `kraken list` reads). A model's own metadata file
(`metadata.json`, `metadata.yaml` and the YAML front matter of `README.md`) gives its type,
scripts (ISO 15924) and languages (ISO 639-3). Only recognition models that name their
languages are kept, so a record links only models made for its language. This script rewrites
source-data/ocr-models.json from the community.

    python3 tools/update_ocr_models.py

Needs the network; the build never runs it.
"""

import datetime
import json
import re
import urllib.request

import yaml

from locations import SOURCE_DATA

COMMUNITY = "https://zenodo.org/communities/ocr_models"
RECORDS = "https://zenodo.org/api/records"
OUT = SOURCE_DATA / "ocr-models.json"
# The most records Zenodo returns in one page without signing in.
PAGE_SIZE = 25
TIMEOUT_S = 60
# The files that hold a model's metadata, in the order they are read.
METADATA_FILES = ("metadata.json", "metadata.yaml", "README.md")
# A language code as the metadata writes it: ISO 639-3.
LANGUAGE = re.compile(r"^[a-z]{3}$")
# Codes that name no single language: undetermined, multiple languages.
NOT_A_LANGUAGE = {"und", "mul"}
# A script code as the metadata writes it: ISO 15924.
SCRIPT = re.compile(r"^[A-Z][a-z]{3}$")


def get(url):
    with urllib.request.urlopen(url, timeout=TIMEOUT_S) as response:
        return response.read()


def records():
    page = 1
    while True:
        query = f"communities=ocr_models&size={PAGE_SIZE}&page={page}&sort=newest"
        hits = json.loads(get(f"{RECORDS}?{query}"))["hits"]["hits"]
        if not hits:
            return
        yield from hits
        page += 1


def metadata(record):
    """The record's metadata files merged into one mapping: a key takes its value from the first
    file that has one (files written by older and newer kraken versions hold different keys)."""
    names = {f["key"] for f in record.get("files", [])}
    merged = {}
    for name in METADATA_FILES:
        if name not in names:
            continue
        text = get(f"https://zenodo.org/records/{record['id']}/files/{name}?download=1").decode(
            "utf-8", "replace"
        )
        try:
            if name.endswith(".json"):
                data = json.loads(text)
            elif name.endswith(".yaml"):
                data = yaml.safe_load(text)
            elif text.startswith("---"):
                data = yaml.safe_load(text.split("---", 2)[1])
            else:
                continue
        except (json.JSONDecodeError, yaml.YAMLError):
            continue
        if isinstance(data, dict):
            for key, value in data.items():
                if value and not merged.get(key):
                    merged[key] = value
    return merged


def as_list(value):
    if isinstance(value, str):
        return [value]
    return value if isinstance(value, list) else []


def model(record):
    m = metadata(record)
    if "recognition" not in as_list(m.get("model_type")):
        return None
    languages = sorted(
        {x for x in as_list(m.get("language")) if LANGUAGE.match(str(x))} - NOT_A_LANGUAGE
    )
    if not languages:
        return None
    return {
        "title": record["metadata"]["title"],
        "url": record["links"]["self_html"],
        "languages": languages,
        "scripts": sorted({x for x in as_list(m.get("script")) if SCRIPT.match(str(x))}),
    }


def main():
    models = [m for m in map(model, records()) if m]
    if not models:
        raise SystemExit(f"{COMMUNITY}: no recognition models with languages found")
    models.sort(key=lambda m: m["title"].casefold())
    OUT.write_text(
        json.dumps(
            {
                "source": COMMUNITY,
                "retrieved": datetime.date.today().isoformat(),
                "models": models,
            },
            indent=1,
            ensure_ascii=False,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"{OUT.relative_to(SOURCE_DATA.parent)}: {len(models)} models")


if __name__ == "__main__":
    main()
