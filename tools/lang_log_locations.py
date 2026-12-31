"""Lang Log's own locations: where a languoid was spoken, from one publication each.

For languoids Glottolog gives no coordinates, source-data/lang-log/locations.json
names the place a publication gives (its reference, pages and words) and the
Wikidata item of that place. The point is that item's coordinates, kept in
source-data/wikidata/places.tsv (rewritten by tools/update_wikidata_places.py).
Read by tools/build_paths.py (the record pages and their maps) and
tools/build_languoids.py (languoid.json), as source "lang-log".
"""

import csv
import json

from locations import SOURCE_DATA

LOCATIONS_FILE = SOURCE_DATA / "lang-log" / "locations.json"
PLACES_FILE = SOURCE_DATA / "wikidata" / "places.tsv"
FIELDS = ("place", "item", "reference", "pages", "quote", "url")


def entries():
    """{Glottocode: entry} as written in locations.json; stops on a missing field."""
    data = json.loads(LOCATIONS_FILE.read_text(encoding="utf-8"))["locations"]
    for i, e in data.items():
        missing = [k for k in FIELDS if not e.get(k)]
        if missing:
            raise SystemExit(f"{LOCATIONS_FILE.name}: {i} lacks {', '.join(missing)}")
    return data


def lang_log_locations():
    """{Glottocode: {latitude, longitude, place, reference, pages, url}}; stops when a
    place has no point in places.tsv (run tools/update_wikidata_places.py)."""
    with open(PLACES_FILE, encoding="utf-8", newline="") as f:
        points = {
            r["item"]: (float(r["latitude"]), float(r["longitude"]))
            for r in csv.DictReader(f, delimiter="\t")
        }
    out = {}
    for i, e in entries().items():
        if e["item"] not in points:
            raise SystemExit(
                f"{PLACES_FILE.name}: no point for {e['item']} ({i}); "
                "run python3 tools/update_wikidata_places.py"
            )
        latitude, longitude = points[e["item"]]
        out[i] = {
            "latitude": latitude,
            "longitude": longitude,
            "place": e["place"],
            "reference": e["reference"],
            "pages": e["pages"],
            "url": e["url"],
        }
    return out
