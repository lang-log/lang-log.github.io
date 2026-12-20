"""Write the coordinates Wikidata gives the places of Lang Log's own locations.

Lang Log's own locations (source-data/lang-log/locations.json, read by
tools/lang_log_locations.py) name the place a publication gives for a languoid and
the Wikidata item of that place. This script rewrites source-data/wikidata/places.tsv
from the Wikidata Query Service: the coordinates (property P625, best rank) of each
of those items. An item with no coordinates, or with more than one, stops the script: choose
an item with one point. Wikidata's data is CC0.

    python3 tools/update_wikidata_places.py

Needs the network; the build never runs it. Run it after adding or changing an item
in locations.json.
"""

import csv
import json
import urllib.parse
import urllib.request

from lang_log_locations import LOCATIONS_FILE, PLACES_FILE, entries
from update_wikidata_names import ENDPOINT, TIMEOUT_S, USER_AGENT

QUERY = """SELECT ?item ?point WHERE {
  VALUES ?item { %s }
  ?item p:P625 ?statement .
  ?statement a wikibase:BestRank ;
    psv:P625 [ wikibase:geoLatitude ?latitude ; wikibase:geoLongitude ?longitude ] .
  BIND(CONCAT(STR(?latitude), " ", STR(?longitude)) AS ?point)
}"""


def points(items):
    """{item id: [(latitude, longitude)]} for the given Wikidata item ids."""
    query = QUERY % " ".join("wd:" + i for i in sorted(items))
    url = ENDPOINT + "?" + urllib.parse.urlencode({"query": query})
    request = urllib.request.Request(
        url, headers={"Accept": "application/sparql-results+json", "User-Agent": USER_AGENT}
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
        rows = json.load(response)["results"]["bindings"]
    found = {}
    for r in rows:
        item = r["item"]["value"].rsplit("/", 1)[1]
        latitude, longitude = (float(x) for x in r["point"]["value"].split())
        found.setdefault(item, set()).add((latitude, longitude))
    return {i: sorted(p) for i, p in found.items()}


def main():
    items = {e["item"] for e in entries().values()}
    found = points(items)
    wrong = [i for i in sorted(items) if len(found.get(i, [])) != 1]
    if wrong:
        raise SystemExit(
            f"{LOCATIONS_FILE.name}: these items have no point or more than one: {wrong}"
        )
    with open(PLACES_FILE, "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter="\t", lineterminator="\n")
        w.writerow(["item", "latitude", "longitude"])
        for i in sorted(items):
            (latitude, longitude) = found[i][0]
            w.writerow([i, latitude, longitude])
    print(f"{PLACES_FILE.name}: {len(items)} places")


if __name__ == "__main__":
    main()
