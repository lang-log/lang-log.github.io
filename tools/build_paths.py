"""Write one JSON file per Glottolog record, at a URL that follows the
classification: dist/<family>/<subgroup>/.../<language>/record.json (its page is
served as https://lang-log.com/<family>/.../<language>/), and the frame every
record page shares (build/record-frame.json). Its "page" key holds the values the
page is filled with; tools/components/record_page.mjs fills the frame, at build time
(tools/render_records.mjs) and on the page server (.claude/rules/server.md).

Run after tools/finish_unified.py (it reads dist/data.json and dist/integrated.json);
tools/build_site.sh runs them in order.

- Each path segment is an ASCII slug of the record's English name: Wikidata's
  label where it has one ("urlName", tools/build_data.py), otherwise Glottolog's
  name (the owner's decision). When two siblings
  share a slug, both get "-<glottocode>" appended, so a URL never depends on
  the order of the data.
- Every record has its own page at its place in Glottolog, historical
  stages (for example Old English) too. Lang Log's own classification
  (source-data/lang-log/classification.json, such as Old English as the
  parent of Middle English) is shown on the page next to Glottolog's and
  does not change the URL.
- Records that exist only in another source's tree (WALS genera and
  families, clades and unmatched samples of the study trees) get the same kind
  of page under that source: dist/<source>/<path in that tree>/, for example
  dist/wals/turkic/azerbaijani/. A study tree's root is the source's own page
  (dist/gray-et-al-2009/); dist/wals/ lists the WALS families. Glottolog
  records inside a source tree link to their Glottolog page.
  dist/source-paths.json maps each of these records to its path for the
  scripts.
- The top page (dist/index.html, tools/build_home.py) lists the top-level
  families and isolates; the header logo links there, so breadcrumbs start
  at the top-level family (the owner's request, 2026-11-27: no "Top").
- A top-level slug (family or source) must not equal another top-level slug
  or a name already used at the top of dist/ (RESERVED); the build stops if
  one does.
- The pages need no JavaScript (dist/components/map/map.js only adds zoom and pan to
  the map). dist/lineage-paths.js uses the same rules to
  link to Glottolog records. Each page also has two parts that need it: the
  tree of its branch (dist/components/tree/tree.js, drawn when the visitor asks for it) and
  the Hugging Face models (dist/components/hf-models/hf-models.js).
"""

from components.account_menu import account_menu_script
from components import asset, script, stylesheets
from components.footer import footer
from components.header import header
from components.source_credit import credit_line, source_credit
from components.source_switch import first_by_source_order
from components.symbol import symbol
from components.tree import atlas_html
from lang_log_locations import lang_log_locations
from locations import BUILD, DIST, ROOT, SOURCE_DATA
from pwa import head_tags as pwa_head
from security_policy import HEAD as SECURITY_HEAD, LIVE_HEADERS
from site_brand import NEW_TAB, SITE_NAME_META, TITLE_SUFFIX, icon_links
import csv
import json
import re
import shutil
import sys
import unicodedata

from components.map import project_points
from modality import labels, medium_words
from record_facts import facts
from source_versions import CLDR, GLOTTOLOG, SOURCE_TITLES

# The sites with an icon in dist/site-icons/ (dist/components/site-icon/), by file name.
SITES = {p.stem for p in (DIST / "site-icons").iterdir()}
# The languages Universal Dependencies has a treebank for (tools/update_ud_languages.py).
UD_CODES = set(
    json.loads((SOURCE_DATA / "universal-dependencies.json").read_text(encoding="utf-8"))["codes"]
)
# Text recognition for each script (source-data/lang-log/ocr.json), and the recognition
# models made for each language (tools/update_ocr_models.py).
OCR = json.loads((SOURCE_DATA / "lang-log" / "ocr.json").read_text(encoding="utf-8"))
OCR_MODELS = json.loads((SOURCE_DATA / "ocr-models.json").read_text(encoding="utf-8"))["models"]

OUT = DIST
# Top-level names in dist/ that a family or source slug must not take.
RESERVED = {
    "map",
    "data",
    "i18n",
    "stats",
    "sources",
    "languoids",
    "features",
    "schema",
    "components",
    "site-icons",
    "symbols",
}
# Directories of earlier builds that no longer exist; removed on each run.
OLD_DIRS = {
    "families",
    "sign-language",
    "bookkeeping",
    "pidgin",
    "unclassifiable",
    "unattested",
    "artificial-language",
    "speech-register",
    "mixed-language",
}

data = json.loads((DIST / "data.json").read_text(encoding="utf-8"))
unified = json.loads((DIST / "integrated.json").read_text(encoding="utf-8"))
# Lang Log's own classification: child -> parent, and parent -> children.
lang_log_parent = {
    c: v["parent"]
    for c, v in json.loads(
        (ROOT / "source-data" / "lang-log" / "classification.json").read_text(encoding="utf-8")
    )["parents"].items()
}
lang_log_children = {}
for _c, _p in lang_log_parent.items():
    lang_log_children.setdefault(_p, []).append(_c)
nodes = data["nodes"]
extra = unified["extraNodes"]
sources = unified["sources"]


def slug(text):
    # Punctuation, spaces and symbols (such as the en dash in "Atlantic–Congo") separate
    # words; other non-ASCII characters (accents) are dropped.
    text = "".join(
        " " if unicodedata.category(c)[0] in "PZS" else c
        for c in unicodedata.normalize("NFKD", text)
    )
    text = text.encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def segments_for(ids):
    """Slug for each id among its siblings, with collisions disambiguated."""
    base = {i: slug(nodes[i]["urlName"] or nodes[i]["name"]) or i for i in ids}
    count = {}
    for s in base.values():
        count[s] = count.get(s, 0) + 1
    return {i: (s if count[s] == 1 else s + "-" + i) for i, s in base.items()}


segment = {}
segment.update(segments_for(data["roots"]))
for n in nodes.values():
    segment.update(segments_for(n["children"]))

path_cache = {}


def source_slug(sid):
    """URL name of a source: gray_et_al2009 -> gray-et-al-2009, wals -> wals."""
    return re.sub(r"([a-z])(\d{4})$", r"\1-\2", slug(sid.replace("_", " ")))


SOURCE_SLUG = {sid: source_slug(sid) for sid in sources if sid != "glottolog"}

# Members of each record in each source tree: (source, parent) -> assertions.
by_source = {}
for e in unified["assertions"]:
    if e.get("parent"):
        by_source.setdefault((e["source"], e["parent"]), []).append(e)

# A study tree's root record is the source page itself.
study_root = {i for i, n in extra.items() if not n.get("parent") and n["source"] != "wals"}


def extra_segments(ids):
    base = {i: slug(extra[i]["name"]) or slug(i.split(":")[-1]) for i in ids}
    count = {}
    for s in base.values():
        count[s] = count.get(s, 0) + 1
    return {i: (s if count[s] == 1 else s + "-" + slug(i.split(":")[-1])) for i, s in base.items()}


extra_segment = {}
extra_segment.update(
    extra_segments([i for i, n in extra.items() if n["source"] == "wals" and not n.get("parent")])
)
_extra_kids = {}
for i, n in extra.items():
    if n.get("parent"):
        _extra_kids.setdefault(n["parent"], []).append(i)
for kids in _extra_kids.values():
    extra_segment.update(extra_segments(kids))


def rec(i):
    """A record of any source: a Glottolog record or a source-only record."""
    return nodes.get(i) or extra.get(i) or {"id": i, "name": i, "level": "", "children": []}


# Glottolog's representative point of each record, as (longitude, latitude), and the first
# and last years in which it was documented, as Glottolog gives them (either may be empty).
coords = {}
documented = {}
with open(ROOT / "source-data" / "languages.csv", encoding="utf-8", newline="") as f:
    for row in csv.DictReader(f):
        if row["ID"] not in nodes:
            continue
        if row["Latitude"] and row["Longitude"]:
            coords[row["ID"]] = (float(row["Longitude"]), float(row["Latitude"]))
        years = (row["First_Year_Of_Documentation"], row["Last_Year_Of_Documentation"])
        if any(years):
            documented[row["ID"]] = years
# Lang Log's own points (tools/lang_log_locations.py), for records Glottolog gives none:
# the place one publication names, kept with its reference for the Place table.
own_locations = lang_log_locations()
for _i, _loc in own_locations.items():
    if _i not in nodes:
        raise SystemExit(f"source-data/lang-log/locations.json: unknown record {_i}")
    if _i in coords:
        raise SystemExit(
            f"source-data/lang-log/locations.json: Glottolog now gives {_i} a point; remove it"
        )
    coords[_i] = (_loc["longitude"], _loc["latitude"])
# ISO 639-3 -> ISO 639-1, from the exact equivalences Lang Log keeps (also used by dist/hf-iso-map.js).
iso_639_1 = {
    three: two
    for two, three in json.loads(
        (ROOT / "source-data" / "iso-map.json").read_text(encoding="utf-8")
    ).items()
}
# Feature values of each WALS language, as ((order, feature name), value name), read from
# the WALS files (the same values tools/build_languoids.py converts).
wals_values = {}
with open(ROOT / "source-data" / "wals" / "parameters.csv", encoding="utf-8", newline="") as f:
    _features = {r["ID"]: (k, r["Name"]) for k, r in enumerate(csv.DictReader(f))}
with open(ROOT / "source-data" / "wals" / "codes.csv", encoding="utf-8", newline="") as f:
    _values = {r["ID"]: r["Name"] for r in csv.DictReader(f)}
with open(ROOT / "source-data" / "wals" / "values.csv", encoding="utf-8", newline="") as f:
    for r in csv.DictReader(f):
        wals_values.setdefault(r["Language_ID"], []).append(
            (_features[r["Parameter_ID"]], _values[r["Code_ID"]])
        )


def _points_under():
    """For every record: the deepest records on each of its branches that Glottolog gives a
    point, and how many records at the ends of its branches have no point on their way up.
    A record with no point below it stands for itself. The same rule for every record,
    whatever its level: every record is a languoid (.claude/rules/interface-text.md)."""
    found, unplaced = {}, {}

    def walk(i):
        if i in found:
            return
        pts, none = [], 0
        kids = [c for c in nodes[i]["children"] if c in nodes]
        for c in kids:
            walk(c)
            pts += found[c]
            none += unplaced[c]
        if not pts and i in coords:
            pts, none = [i], 0
        elif not kids:
            none = 1
        found[i], unplaced[i] = pts, none

    for i in nodes:
        walk(i)
    return found, unplaced


points_under, unplaced_under = _points_under()


_record_points = {}


def record_points(i):
    """points_under for a record of any source: a Glottolog record's own, and for a
    source-only record (a study tree's clade, a WALS genus) the points under each of its
    members, in order, each once. Empty when no member has a point."""
    if i in nodes:
        return points_under[i]
    if i not in _record_points:
        found = []
        for c in rec(i)["children"]:
            found += record_points(c)
        _record_points[i] = list(dict.fromkeys(found))
    return _record_points[i]


def path_of(i):
    """URL path below the atlas root, without leading or trailing slash."""
    if i in path_cache:
        return path_cache[i]
    if i in extra:
        n = extra[i]
        if i in study_root:
            p = SOURCE_SLUG[n["source"]]
        elif n.get("parent"):
            p = path_of(n["parent"]) + "/" + extra_segment[i]
        else:  # a WALS family
            p = SOURCE_SLUG[n["source"]] + "/" + extra_segment[i]
    else:
        parent = nodes[i].get("parent")
        p = (path_of(parent) + "/" if parent else "") + segment[i]
    path_cache[i] = p
    return p


def lineage(i):
    out = []
    seen = set()
    while i and i in nodes and i not in seen:
        seen.add(i)
        out.insert(0, i)
        i = nodes[i].get("parent")
    return out


def href(from_dir_depth, target_id):
    """Relative link from a page at depth from_dir_depth below the atlas root to a record."""
    return "../" * from_dir_depth + path_of(target_id) + "/"


def href_source(depth, sid):
    """Relative link to a source's own page (Glottolog's page is the top page)."""
    return "../" * depth + (SOURCE_SLUG[sid] + "/" if sid in SOURCE_SLUG else "")


def link(i):
    """[path, name] of a record, for a link to its page. A study tree's root is shown as the
    study itself (its page is the source's page)."""
    name = sources[extra[i]["source"]]["title"] if i in study_root else rec(i)["name"]
    return [path_of(i), name]


def source_link(sid):
    """[path, title] of a source, for a link to its tree in Lang Log (Glottolog's tree is the
    top page, path "")."""
    return [SOURCE_SLUG.get(sid, ""), sources.get(sid, {}).get("title", sid)]


def ext(sid):
    """The link to a source's paper or catalog, as on the old atlas cards, or None."""
    src = sources.get(sid)
    if not src:
        return None
    return {"url": src["url"], "label": "Catalog" if src.get("kind") == "catalog" else "Paper"}


def aliases(n):
    """The other names the sources record, shown small and faint under the record's name."""
    return sorted(
        {r["text"] for r in n.get("names", []) if not r.get("placeholder")} - {n["name"]},
        key=str.lower,
    )


def classification(i):
    """Every source's placement of a record, with its other direct members, and the other
    sources' trees attached below it."""
    n = rec(i)
    rows = []
    if i in nodes and not nodes[i].get("parent"):
        rows.append(
            {
                "source": source_link("glottolog"),
                "parent": None,
                "sample": "",
                "peers": [],
                "more": 0,
                "ext": ext("glottolog"),
            }
        )
    seen = set()
    unique = []
    for e in unified["placements"].get(i, []):
        key = (e["source"], e["parent"], e.get("sample", ""))
        if key not in seen:
            seen.add(key)
            unique.append(e)
    if i in extra and not unique and n.get("parent"):
        unique.append({"source": n["source"], "parent": n["parent"]})
    for e in unique:
        peers = []
        for x in by_source.get((e["source"], e["parent"]), []):
            if x["child"] != i and x["child"] not in peers:
                peers.append(x["child"])
        rows.append(
            {
                "source": source_link(e["source"]),
                "parent": link(e["parent"]),
                "sample": e.get("sample", ""),
                # The first five, and how many more.
                "peers": [link(x) for x in peers[:5]],
                "more": max(len(peers) - 5, 0),
                "ext": ext(e["source"]),
            }
        )
    attached = unified["anchors"].get(i, []) if i in nodes else []
    return {
        "rows": rows,
        "attached": [
            {
                "path": path_of(a["root"]),
                "title": sources[a["source"]]["title"],
                "catalog": a["type"] == "catalog",
            }
            for a in attached
        ],
    }


def debates(i):
    ids = set(lineage(i)) if i in nodes else {i}
    return [
        {
            "title": d["title"],
            "positions": [
                {
                    "author": p["author"],
                    "publication": p["publication"],
                    "url": p["url"],
                    "critique": p.get("stance") == "critique",
                }
                for p in d["positions"]
            ],
        }
        for d in unified.get("debates", [])
        if ids & set(d["appliesTo"])
    ]


def conflicts(i):
    pairs = {}
    for k in unified["conflictIndex"].get(i, []):
        c = unified["conflicts"][k]
        pairs.setdefault((c["a"], c["b"]), [c, 0])[1] += 1
    return [
        {
            "a": sources[c["a"]]["title"],
            "b": sources[c["b"]]["title"],
            "witness": [rec(x)["name"] for x in c["witness"]],
            "shared": c["sharedTips"],
            "count": count,
            "extA": ext(c["a"]),
            "extB": ext(c["b"]),
            "cladeA": path_of(c["cladeA"]),
            "cladeB": path_of(c["cladeB"]),
        }
        for c, count in pairs.values()
    ]


def breadcrumb_items(ids, sid="glottolog"):
    """Classification path from the top-level record down to (not including) this record;
    nothing for a top-level record. The header logo leads to the top page. `label` names
    whose classification it follows."""
    label = (
        sources.get(sid, {}).get("title", sid).split(" ")[0]
        if sid == "glottolog"
        else sources.get(sid, {}).get("title", sid)
    )
    items = [source_link(sid)] if sid != "glottolog" else []
    items += [[path_of(a), rec(a)["name"]] for a in ids if a not in study_root]
    return {"label": label, "items": items}


def lang_log_lineage(i):
    """The record's ancestors in Lang Log's own classification (oldest first)."""
    up, p = [], lang_log_parent.get(i)
    while p:
        up.insert(0, p)
        p = lang_log_parent.get(p)
    return [[path_of(a), nodes[a]["name"]] for a in up]


def lang_log_members(i):
    """The record's children in Lang Log's own classification."""
    kids = sorted(lang_log_children.get(i, []), key=lambda c: nodes[c]["name"].lower())
    return [[path_of(c), nodes[c]["name"]] for c in kids]


def members(i):
    """The record's members, by name: [path, name, the source's sample label when it differs
    from the name]."""
    if i in nodes:
        kids = [(c, "") for c in nodes[i]["children"]]
    else:  # members in the record's own source tree, with the source's sample label
        kids, seen = [], set()
        for e in by_source.get((extra[i]["source"], i), []):
            if e["child"] not in seen:
                seen.add(e["child"])
                kids.append((e["child"], e.get("sample", "")))
    kids.sort(key=lambda c: rec(c[0])["name"].lower())
    return [link(c) + [sm if sm and sm != rec(c)["name"] else ""] for c, sm in kids]


def wals_names(n):
    """The names WALS gives the record: those of the WALS lects matched to it, or its own
    for a WALS family or genus, sorted."""
    if n["id"] in extra:
        names = [n["name"]] if n["source"] == "wals" else []
    else:
        names = [data["wals"][c]["name"] for c in n.get("wals") or [] if c in data["wals"]]
    return sorted(set(names), key=str.lower)


def sentence_case(value):
    """A source's value name ("nearly extinct") as a label ("Nearly extinct")."""
    return value[:1].upper() + value[1:]


def codes(n, f):
    """The record's identifiers: its Lang Log id (a Glottocode for Glottolog records) and codes."""
    iso = n.get("iso") or ""
    return {
        "id": n["id"],
        "glottolog": n["id"] in nodes,
        # The name each source uses for the record (the owner's request).
        "glottologNames": [n["name"]] if n["id"] in nodes else [],
        "walsNames": wals_names(n),
        "source": sources[n["source"]]["title"] if n["id"] in extra else "",
        "iso": iso,
        "iso1": iso_639_1.get(iso, ""),
        "iso2b": (f["linguameta"] or {}).get("iso639_2b") or "",
        "registry": f["registry"] or None,
        "wals": n.get("wals") or [],
    }


def speakers(f):
    meta = f["linguameta"]
    return {
        "speakers": str(meta["speakers"]) if meta and meta["speakers"] else "",
        "societies": [
            {
                "society": x["society"],
                "name": x["name"],
                "region": x["region"] or "",
                "year": str(x["focal_year"]) if x["focal_year"] is not None else "",
            }
            for x in f["societies"]
        ],
        "countries": [
            {
                "country": c["country"],
                "percent": f"{c['population_percent']:g}",
                "official": c["official_status"] or "",
            }
            for c in f["speakers_by_country"]
        ],
    }


def vitality(f):
    """Each source's endangerment status, the most trusted source first (its own scale, never
    merged: .claude/rules/data.md)."""
    rows = []
    if f["endangerment"]:
        rows.append((sentence_case(f["endangerment"]["value"]), "glottolog"))
    if f["linguameta"] and f["linguameta"]["endangerment"]:
        rows.append((f["linguameta"]["endangerment"], "linguameta"))
    return [
        {"value": v, "sid": sid, "title": SOURCE_TITLES[sid]}
        for v, sid in first_by_source_order("endangerment", rows, lambda r: r[1])
    ]


def features(n, f):
    plural = f["plural_categories"]
    seen = {}
    for w in n.get("wals") or []:
        for feature, value in wals_values.get(w, []):
            seen.setdefault(feature, value)
    return {
        "plural": plural["values"] if plural else [],
        "phonemes": [
            {k: x[k] for k in ("inventory", "contributor", "tones", "consonants", "vowels")}
            for x in first_by_source_order("phonemes", f["phonemes"], lambda x: x["contributor"])
        ],
        "wals": [[name, v] for (_, name), v in sorted(seen.items())],
    }


def medium(n, f):
    # Every languoid is labelled with its medium (tools/modality.py); records that exist only
    # in a study tree or WALS are spoken languages.
    return {
        "words": medium_words(n if "modality" in n else labels(None)),
        "main": [s["script"] for s in f["scripts"] if s["use"] == "main"],
        "other": [s["script"] for s in f["scripts"] if s["use"] == "other"],
    }


def place(n):
    """Area, countries and the point: Glottolog's, or Lang Log's own with the place and the
    publication that names it (data, not translated)."""
    point = ""
    if n["id"] in coords:
        lon, lat = coords[n["id"]]
        point = f"{lat}, {lon}"
    own = own_locations.get(n["id"])
    return {
        "area": n.get("area") or "",
        "countries": n["countries"].split(";") if n.get("countries") else [],
        "point": point,
        "own": ({k: own[k] for k in ("place", "reference", "pages")} if own else None),
    }


def records(i, f):
    years = documented.get(i)
    d = f["description"]
    return {
        "years": "–".join(years) if years else "",
        "description": (
            {"value": sentence_case(d["value"]), "reference": d.get("reference") or ""}
            if d
            else None
        ),
    }


def ocr(iso, scripts):
    """The OCR links of the materials table, each [address, text, site]: Tesseract's model and
    the programs made for each of the record's scripts, and the models made for its language."""
    tesseract = OCR["tesseract"]
    models = [
        [
            f"{tesseract['repository']}/blob/{tesseract['commit']}/script/{name}.traineddata",
            f"Tesseract {name}",
            "github",
        ]
        for name in dict.fromkeys(name for s in scripts for name in tesseract["scripts"].get(s, []))
    ]
    models += [
        [m["url"], m["title"], "zenodo"] for m in OCR_MODELS if iso and iso in m["languages"]
    ]
    software = [
        [f"https://github.com/{repo}", repo, "github"]
        for repo in dict.fromkeys(r for s in scripts for r in OCR["software"].get(s, []))
    ]
    return {"models": models, "software": software}


def materials(n, f):
    """What the materials table links by (tools/components/materials_table.mjs): the
    record's codes, its Universal Dependencies code when it has a treebank, and its OCR."""
    iso = n.get("iso", "")
    iso1 = iso_639_1.get(iso, "")
    return {
        "name": n["name"],
        "level": n.get("level", ""),
        "iso": iso,
        "iso1": iso1,
        "ud": next((c for c in (iso1, iso) if c and c in UD_CODES), ""),
        "ocr": ocr(iso, list(dict.fromkeys(s["script"] for s in f["scripts"]))),
    }


def links(i, f):
    meta = f["linguameta"]
    return {
        "id": i,
        "glottolog": i not in extra,
        "ext": ext(rec(i).get("source")) if i in extra else None,
        "wikidata": (meta["wikidata"] or "") if meta else "",
    }


def record_values(i, sid):
    """Every value a record page shows (tools/components/record_page.mjs writes the page)."""
    n = rec(i)
    f = facts(i if i in nodes else None, n.get("iso") or None)
    return {
        "kind": "record",
        "id": i,
        "sid": sid,
        "title": n["name"],
        "name": n["name"],
        "aliases": aliases(n),
        "breadcrumb": (
            breadcrumb_items(lineage(i)[:-1])
            if i in nodes
            else breadcrumb_items(extra_lineage(i)[:-1], sid)
        ),
        "langLogLineage": lang_log_lineage(i) if i in nodes else [],
        "map": map_values(i),
        # Every record page has a map (owner); a record with descendants shows their tree
        # under it, and a source-only record keeps its tree under Classification.
        "treeInViews": bool(i in nodes and n["children"]),
        "codes": codes(n, f),
        "medium": medium(n, f),
        "classification": classification(i),
        "conflicts": conflicts(i),
        "debates": debates(i),
        "members": members(i),
        "langLogMembers": lang_log_members(i) if i in nodes else [],
        "place": place(n),
        "speakers": speakers(f),
        "vitality": vitality(f),
        "features": features(n, f),
        "records": records(i, f),
        "materials": materials(n, f),
        "links": links(i, f),
    }


def source_values(sid):
    """Top of a source's tree: what the source is, and the Glottolog records it is attached to."""
    src = sources[sid]
    attached = sorted(
        {
            g
            for g, lst in unified["anchors"].items()
            if g in nodes
            for a in lst
            if a["source"] == sid
        },
        key=lambda g: nodes[g]["name"].lower(),
    )
    return {
        "title": src["title"],
        "catalog": src.get("kind") == "catalog",
        "family": src.get("family") or "",
        "license": src.get("license", ""),
        "citation": src.get("citation") or "",
        "ext": ext(sid),
        "dataset": src.get("dataset") or "",
        "attached": [link(g) for g in attached],
    }


def map_values(i):
    """The points of a record's map. The same steps for every record, whatever its level
    (family, language, dialect): the deepest points on its branches (its own point when it
    has none below), all drawn alike, and the rest of its parent's points as sisters. A
    source-only record has the points of its members (record_points()). Each point is
    [x, y, Glottocode], projected (tools/components/map.py)."""
    n = rec(i)
    main_ids = record_points(i)
    parent = n.get("parent")
    context_ids = []
    if parent in nodes or parent in extra:
        mine = set(main_ids) | {i}
        context_ids = [c for c in record_points(parent) if c not in mine]
    main, context = project_points(
        [(*coords[c], c) for c in main_ids], [(*coords[c], c) for c in context_ids]
    )
    return {"name": n["name"], "own": main_ids == [i], "main": main, "context": context}


# Credit for the data of the record pages: Glottolog and WALS (CC BY 4.0 requires it), the
# IANA registry and Unicode CLDR (tools/record_facts.py; sources in source-data/sources.json).
# One source per line (owner, 2026-11-24). It is shown on the Sources page
# (tools/build_home.py), which the footer of every page links to (owner).
CC_BY = "https://creativecommons.org/licenses/by/4.0/"

SOURCE_CREDIT = source_credit(
    credit_line(
        "Classification, names, endangerment and descriptions from",
        GLOTTOLOG,
        "https://glottolog.org/",
        "CC BY 4.0",
        CC_BY,
        "Hammarström, Forkel, Haspelmath &amp; Bank 2026, "
        f'<a href="https://doi.org/10.5281/zenodo.18840935" {NEW_TAB}>doi:10.5281/zenodo.18840935</a>',
    )
    + credit_line(
        "Language tags from",
        "IANA Language Subtag Registry",
        "https://www.iana.org/assignments/language-subtag-registry/language-subtag-registry",
    )
    + credit_line(
        "Scripts, speakers and official status from",
        CLDR,
        "https://cldr.unicode.org/",
        "Unicode License v3",
        "https://www.unicode.org/license.txt",
    )
    + credit_line("Feature values from", "WALS Online", "https://wals.info/", "CC BY 4.0", CC_BY)
    + credit_line("Phoneme inventories from", "PHOIBLE", "https://phoible.org/", "CC BY 4.0", CC_BY)
    # Share-alike and non-commercial data, named with their licenses (.claude/rules/license.md).
    + credit_line(
        "Estimated speakers, scripts, endangerment and Wikidata items from",
        "LinguaMeta",
        "https://github.com/google-research/url-nlp/tree/main/linguameta",
        "CC BY-SA 4.0",
        "https://creativecommons.org/licenses/by-sa/4.0/",
    )
    + credit_line(
        "Societies from",
        "D-PLACE",
        "https://d-place.org/",
        "CC BY-NC 4.0",
        "https://creativecommons.org/licenses/by-nc/4.0/",
    )
)


# Scripts at the end of every record page: the branch tree, its list view and the Hugging
# Face models.
def page_scripts(up):
    return "".join(
        f'<script src="{up}{f}" defer></script>'
        for f in [
            "atlas-data.js",
            "lineage-paths.js",
            "hf-iso-map.js",
            asset("hf-models", "js"),
            asset("point-list", "js"),
            asset("tree", "js"),
            asset("list-view", "js"),
            asset("source-switch", "js"),
            asset("record-page", "js"),
        ]
    )


def page(up, title, body):
    """A record page around `body`, `up` folders below the root ("../../"); `title` is HTML."""
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        f"{SECURITY_HEAD}"
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f"<title>{title}{TITLE_SUFFIX}</title>"
        + icon_links(up)
        + SITE_NAME_META
        + pwa_head(up)
        + stylesheets(up)
        + script("theme-toggle", up, defer=False)
        + f'<script src="{up}i18n.js" defer></script>'
        + script("language-menu", up)
        + script("shortcuts", up)
        + account_menu_script(up)
        + script("globe", up)
        + script("map", up)
        + "</head>"
        '<body class="variant-page">'
        + header(up, up)
        + f"<main>{body}</main>{footer(up, copyright=False)}{page_scripts(up)}</body></html>"
    )


def record_json(i, values):
    """The record as its page shows it: its data, and under "page" every value the page shows
    (record_values()), from which tools/components/record_page.mjs writes the page."""
    return record_data(i) | {"page": values}


def record_data(i):
    if i in extra:
        n = extra[i]
        return {
            "id": i,
            "name": n["name"],
            "level": n["level"],
            "iso": n.get("iso", ""),
            "category": n.get("category", ""),
            "path": path_of(i),
            "source": sources[n["source"]]["title"],
            "lineage": [
                {"id": a, "name": extra[a]["name"], "path": path_of(a)}
                for a in extra_lineage(i)[:-1]
            ],
            "children": [
                {
                    "id": e["child"],
                    "name": rec(e["child"])["name"],
                    "level": rec(e["child"])["level"],
                    "path": path_of(e["child"]),
                    "sample": e.get("sample", ""),
                }
                for e in by_source.get((n["source"], i), [])
            ],
            "placements": [e for e in unified["placements"].get(i, [])],
        }
    n = nodes[i]
    return {
        "id": i,
        "name": n["name"],
        "level": n["level"],
        "iso": n.get("iso", ""),
        "coordinates": (
            {"latitude": coords[i][1], "longitude": coords[i][0]} if i in coords else None
        ),
        "area": n.get("area", ""),
        "countries": n.get("countries", ""),
        "isolate": n.get("isolate", False),
        "path": path_of(i),
        "lineage": [
            {"id": a, "name": nodes[a]["name"], "path": path_of(a)} for a in lineage(i)[:-1]
        ],
        "children": [
            {"id": c, "name": nodes[c]["name"], "level": nodes[c]["level"], "path": path_of(c)}
            for c in n["children"]
        ],
        "langLog": {
            "parent": (
                {
                    "id": lang_log_parent[i],
                    "name": nodes[lang_log_parent[i]]["name"],
                    "path": path_of(lang_log_parent[i]),
                }
                if i in lang_log_parent
                else None
            ),
            "children": [
                {"id": c, "name": nodes[c]["name"], "path": path_of(c)}
                for c in lang_log_children.get(i, [])
            ],
        },
        "names": n.get("names", []),
        "nativeNames": n.get("nativeNames", []),
        "placements": [e for e in unified["placements"].get(i, [])],
        "source": f"{GLOTTOLOG} (CC BY 4.0)",
    }


def extra_lineage(i):
    out = []
    while i in extra:
        out.insert(0, i)
        i = extra[i].get("parent")
    return out


def write_record(i, values):
    target = OUT / path_of(i)
    target.mkdir(parents=True, exist_ok=True)
    (target / "record.json").write_text(
        json.dumps(record_json(i, values), ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )


def study_values(i):
    """A study tree's root: the source's own page, with the tree's top-level members."""
    n = extra[i]
    sid = n["source"]
    return {
        "kind": "study",
        "id": i,
        "sid": sid,
        "title": sources[sid]["title"],
        "name": n["name"],
        "level": n.get("level", ""),
        "iso": n.get("iso", ""),
        "source": source_values(sid),
        "members": members(i),
    }


def catalog_values():
    """dist/wals/: the WALS catalog and its families."""
    fams = sorted(
        (i for i, n in extra.items() if n["source"] == "wals" and not n.get("parent")),
        key=lambda i: extra[i]["name"].lower(),
    )
    return {
        "kind": "catalog",
        "title": sources["wals"]["title"],
        "source": source_values("wals"),
        "families": [link(f) for f in fams],
    }


def frame():
    """The parts of a record page that are the same on every page, with {{...}} slots that
    tools/components/record_page.mjs fills: the page around the content, and the markup of the
    components the Python generators share."""
    return {
        "page": page("{{up}}", "{{title}}", "{{main}}"),
        "atlas": atlas_html("{{up}}", root="{{root}}", src="{{src}}", branches="{{branches}}"),
        # Where the tree's branch comes from: "" in the built pages (the whole atlas), "server"
        # in the pages the page server writes (its database; server/worker.mjs).
        "branches": "",
        "symbolOut": symbol("out"),
        # The attributes of every link to another site (.claude/rules/security.md).
        "newTab": NEW_TAB,
        "siteIcons": sorted(SITES),
        # The query that versions map/land.svg; tools/version_assets.py fills it in CI.
        "landVersion": "",
        # The response headers of every page the page server writes (server/worker.mjs).
        "headers": LIVE_HEADERS,
    }


def main():
    top = {segment[r] for r in data["roots"]}
    src_top = set(SOURCE_SLUG.values())
    clash = sorted((top | src_top) & RESERVED) + sorted(top & src_top)
    if clash or len(src_top) != len(SOURCE_SLUG):
        sys.exit(
            f"Top-level slug(s) {clash} clash with each other or with names reserved in dist/; add a rule for them."
        )
    # Remove pages from an earlier run: each family and source directory, and directories no longer built.
    for name in top | src_top | OLD_DIRS:
        if (OUT / name).is_dir():
            shutil.rmtree(OUT / name)
    for i in nodes:
        write_record(i, record_values(i, "glottolog"))
    for i, n in extra.items():
        write_record(i, study_values(i) if i in study_root else record_values(i, n["source"]))
    BUILD.mkdir(exist_ok=True)
    (BUILD / "record-frame.json").write_text(
        json.dumps(frame(), ensure_ascii=False), encoding="utf-8"
    )
    # The pages that are not a record's: the WALS catalog.
    (BUILD / "catalog-pages.json").write_text(
        json.dumps({SOURCE_SLUG["wals"]: catalog_values()}, ensure_ascii=False), encoding="utf-8"
    )
    (OUT / "source-paths.json").write_text(
        json.dumps({i: path_of(i) + "/" for i in extra}, separators=(",", ":")), encoding="utf-8"
    )
    if "--paths" in sys.argv:  # for checking dist/lineage-paths.js against these rules
        (OUT / "paths.json").write_text(
            json.dumps({i: path_of(i) + "/" for i in nodes}), encoding="utf-8"
        )
    print(
        f"Wrote the values of {len(nodes)} Glottolog records and {len(extra)} source-only records under dist/"
    )


if __name__ == "__main__":
    main()
