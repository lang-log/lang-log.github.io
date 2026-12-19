"""Write Lang Log's read-only API: static JSON files under dist/api/v1/ (docs/api.md).

The API adds only what a client cannot get from the files the site already
publishes: a way to find a record by its id or by a name. The record itself is
its languoid.json (schema/languoid.schema.json), and the features are the files
of dist/features/; the index says where they are.

- api/v1/index.json: the version, the number of records, where every part is,
  and the title, version, license and address of every source
  (source-data/sources.json), so a client can cite each value.
- api/v1/records/<key>.json: every record whose id starts with the two characters
  of <key> (see key()): its name, level, path, ISO 639-3 code, ancestors (root
  first, as [id, name]) and children (as [id, name, level]), in the tree its
  page shows.
- api/v1/search/<key>.json: every record with a word starting with the two
  characters of <key>, as rows of SEARCH_FIELDS. "text" is every recorded name,
  the id and the ISO code, folded by fold().

Version rule: v1 changes only by adding fields or files. Removing or renaming
one starts api/v2/, and v1 stays published beside it for a while.

Run after tools/build_languoids.py (the languoid.json files) and
tools/split_data.py (dist/data/search.json, the recorded names).
"""

import json
import shutil
import unicodedata

from locations import DIST, SOURCE_DATA
from site_brand import SITE_URL

API_VERSION = 1
OUT = DIST / "api" / f"v{API_VERSION}"
# Characters of a word or an id that choose its file (see key()).
KEY_CHARS = 2
SEARCH_FIELDS = ["id", "name", "level", "path", "iso", "family", "text"]
# Which classification gives a record's place in the tree, as on its page:
# Glottolog's where the record has one, else Lang Log's, else WALS's.
TREE_SOURCES = ["glottolog", "lang-log", "wals"]


def fold(text):
    """Lower case, without accents or other combining marks (the MCP server folds a query the same way)."""
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(c for c in decomposed if not unicodedata.category(c).startswith("M")).lower()


def words(text):
    """The runs of letters and digits in folded text."""
    out, word = [], []
    for c in fold(text):
        if unicodedata.category(c)[0] in "LN":
            word.append(c)
        elif word:
            out.append("".join(word))
            word = []
    if word:
        out.append("".join(word))
    return out


def key(text):
    """File name for a word or an id: its first KEY_CHARS characters as hex code points joined by "-"."""
    return "-".join(format(ord(c), "x") for c in fold(text)[:KEY_CHARS])


def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def load_records():
    records = {}
    for path in DIST.rglob("languoid.json"):
        record = json.loads(path.read_text(encoding="utf-8"))
        records[record["id"]] = record
    return records


def tree_parent(record, records):
    for source in TREE_SOURCES:
        parent = record["classification"].get(source, {}).get("parent")
        if parent in records:
            return parent
    return None


def level(record):
    for source in TREE_SOURCES:
        if source in record["classification"]:
            return record["classification"][source]["level"]
    return None


def sources():
    listed = json.loads((SOURCE_DATA / "sources.json").read_text(encoding="utf-8"))["sources"]
    return {
        s["id"]: {f: s[f] for f in ("title", "version", "license", "url") if f in s} for s in listed
    }


def build():
    records = load_records()
    names = json.loads((DIST / "data" / "search.json").read_text(encoding="utf-8"))
    parent = {rid: tree_parent(r, records) for rid, r in records.items()}
    children = {rid: [] for rid in records}
    for rid, p in parent.items():
        if p:
            children[p].append(rid)

    def ancestors(rid):
        chain = []
        p = parent[rid]
        while p:
            chain.append(p)
            p = parent[p]
        return chain[::-1]

    def brief(rid):
        return [rid, records[rid]["name"]]

    by_id, by_word = {}, {}
    for rid in sorted(records):
        r = records[rid]
        line = ancestors(rid)
        iso = r["codes"]["iso639_3"]
        by_id.setdefault(key(rid), {})[rid] = {
            "name": r["name"],
            "level": level(r),
            "path": r["path"],
            "iso": iso,
            "ancestors": [brief(a) for a in line],
            "children": [
                brief(c) + [level(records[c])]
                for c in sorted(children[rid], key=lambda c: records[c]["name"])
            ],
        }
        text = " ".join(fold(t) for t in [r["name"], names.get(rid, ""), rid, iso or ""] if t)
        family = records[line[0]]["name"] if line else r["name"]
        row = [rid, r["name"], level(r), r["path"], iso, family, text]
        for k in {key(w) for w in words(text) if len(w) >= KEY_CHARS}:
            by_word.setdefault(k, []).append(row)

    shutil.rmtree(OUT, ignore_errors=True)
    for k, group in by_id.items():
        dump(OUT / "records" / f"{k}.json", group)
    for k, rows in by_word.items():
        dump(OUT / "search" / f"{k}.json", rows)
    dump(
        OUT / "index.json",
        {
            "api_version": API_VERSION,
            "site": SITE_URL,
            "records_count": len(records),
            "key_chars": KEY_CHARS,
            "records": "api/v1/records/{key}.json",
            "search": "api/v1/search/{key}.json",
            "search_fields": SEARCH_FIELDS,
            "languoid": "{path}/languoid.json",
            "languoid_schema": "schema/languoid.schema.json",
            "features": "features/index.json",
            "feature": "features/{id}.json",
            "signs_and_scripts": "signs-and-scripts.json",
            "sources": sources(),
        },
    )
    print(
        f"API v{API_VERSION}: {len(records)} records, {len(by_id)} id files, {len(by_word)} search files"
    )


if __name__ == "__main__":
    build()
