"""Write the top page of Lang Log, dist/index.html.

The top page shows the logo, a search box and a short introduction. The
language families, sign languages and writing systems are reached from the
search and from Random; the top page has no card for
each of them (owner, 2026-11-06).

The top page is also the top of the language-families tree (owner,
2026-11-06): every Glottolog record and every source-only record has its own
page below it (tools/build_paths.py). This page shows a map of every language,
with conditions on WALS and Lang Log features (dist/components/explorer/explorer.js),
and under the map the records of a tapped point and the languages that match the
conditions (dist/components/point-list/). The list of every top-level family and
isolate is a page of its own, All languoids (dist/languoids/; works without
JavaScript), whose rows open to show their members (dist/components/tree/tree.js;
the list and the former Tree view were merged, owner 2026-11-20, issue #93).

Stats and sources are pages of their own, not sections of the top
page (owner, 2026-11-07): dist/stats/ and dist/sources/ (the "Sources & scope"
text, source-data/sources-and-scope.html). The Updates page was removed
(owner, 2026-11-23). The top page links to them in a row of
links next to the Random button. Every count on the Stats page is counted from the
data here, at build time; no number is typed by hand.

The texts work without JavaScript. The search box is a GET form to
the search results page, dist/q.html at <site>/q?q=<terms> (dist/components/search-results/search-results.js,
owner 2026-11-08). Top-page addresses with ?q=<terms> (old links, search shortcuts
set up by hand) are sent there by dist/search-redirect.js, loaded in <head> so the top
page is never drawn first.

Random lives on this page only (owner, 2026-11-06): a row of buttons under
the search box. "Random" itself is a button that picks any record (one of
the pools at random, then a record in it), so tapping the word does
something instead of selecting it as text. The buttons per domain and the
row of links to the three atlases are gone (owner, 2026-11-07: Lang Log is
one tree, not three domains). dist/components/random-row/random-row.js shows the row and, on a click, opens the page of a record
drawn from dist/random.json, which this script writes (not committed):

- language: page paths of Glottolog languages and dialects of every
  modality (sign languages included), without bookkeeping records, by
  Glottocode (Random draws from the languages that match the conditions);
- scripts: writing systems, without special and collection codes (not yet
  in the one tree, so they open record.html).
"""

from html import escape
import re
import json

from components.account_menu import account_menu_script
from components import asset, script, stylesheets
from components.big_logo import big_logo
from components.family_list import continent_group, family_row
from components.footer import footer
from components.guide_row import guide_row
from components.header import header
from components.random_row import random_row
from components.search_box import search_box
from components.symbol import symbol
from components.data_flow import data_flow
from components.tree import atlas_html
from locations import DIST
import build_paths as bp
from components.explorer import explore_open
from build_wals_map import condition_languages, glottolog
from components.map import world_map
import info_page
from pwa import head_tags as pwa_head
from security_policy import HEAD as SECURITY_HEAD
from site_brand import (
    GOOGLE_SITE_VERIFICATION,
    HOME_TITLE,
    SITE_NAME_META,
    SOURCES_PAGE,
    WEBSITE_JSONLD,
    icon_links,
)

# TODO: sections planned for the top page, not built yet (owner, 2026-11-06):
# - Data sources band: names (and logos only where each source's brand terms
#   allow) of Glottolog, Hugging Face and the other inputs, headed "Data
#   sources" so it does not read as a list of partners.
# - Sponsors: a section for sponsors of Lang Log.


def random_pools():
    nodes = json.loads((DIST / "data.json").read_text(encoding="utf-8"))["nodes"]
    visual = json.loads((DIST / "signs-and-scripts.json").read_text(encoding="utf-8"))["nodes"]
    # Languages by Glottocode, so the Random row can draw from the languages that match the
    # top page's conditions (dist/components/random-row/random-row.js).
    return {
        "language": {
            n["id"]: bp.path_of(n["id"]) + ("" if "/#" in bp.path_of(n["id"]) else "/")
            for n in sorted(nodes.values(), key=lambda n: n["id"])
            if n.get("level") in ("language", "dialect") and n.get("category") != "Bookkeeping"
        },
        "scripts": sorted(
            n["id"]
            for n in visual.values()
            if n.get("domain") == "scripts" and n.get("kind") != "special / collection code"
        ),
    }


# The page with every top-level record (the owner's request: the top page shows the map and the
# languages that match its conditions; the whole list is a page of its own).
LANGUOIDS_PAGE = "languoids"
LANGUOIDS_TITLE = "All languoids"

# Links next to the Random button on the top page: (page, label).
GUIDE_LINKS = [
    (f"{LANGUOIDS_PAGE}/", "All languoids"),
    ("stats/", "Stats"),
    ("releases.html", "Releases"),
]


# The continents of the top-page list, in the owner's order (2026-11-08), and
# the Glottolog macroareas each one takes. The grouping is for display only:
# a continent is a heading on the top page, never a node of the tree.
CONTINENTS = {
    "Africa": ("Africa",),
    "Eurasia": ("Eurasia",),
    "Oceania": ("Papunesia", "Australia"),
    "North America": ("North America",),
    "South America": ("South America",),
}
CONTINENT_OF_MACROAREA = {a: c for c, areas in CONTINENTS.items() for a in areas}


def first_macroarea(node):
    """A record's first Glottolog macroarea ("" if it has none); records in
    several macroareas list them separated by ";"."""
    return (node.get("area") or "").split(";")[0]


# The heading for top-level records with no macroarea, neither their own nor
# any of their languages' (for example a root whose records have no location).
NO_CONTINENT = "No location in the data"


def continent_of_roots():
    """Each top-level record's continent: the one where most of its languages
    (level "language", by their first macroarea) are; a tie goes to the
    continent that comes first in CONTINENTS. A root with no such language
    takes the continent of its own first macroarea, and one without that
    either goes under NO_CONTINENT."""
    tally = {r: dict.fromkeys(CONTINENTS, 0) for r in bp.data["roots"]}
    for n in bp.nodes.values():
        continent = CONTINENT_OF_MACROAREA.get(first_macroarea(n))
        if n.get("level") == "language" and continent and n.get("root") in tally:
            tally[n["root"]][continent] += 1
    return {
        r: max(t, key=t.get)
        if any(t.values())
        else CONTINENT_OF_MACROAREA.get(first_macroarea(bp.nodes[r]), NO_CONTINENT)
        for r, t in tally.items()
    }


def families_html():
    """The top page's explorer: the conditions shared with the list under the map
    (tools/components/explorer.py), then the map. dist/components/explorer/explorer.js runs
    it; the map's points are drawn by the script, so its view starts hidden. A tapped point's
    records and the languages that match the conditions are listed under the map, inside its
    box, so the map view shows them too (dist/components/point-list/)."""
    total = len(condition_languages(glottolog()))
    return (
        explore_open("home-section home-views", "", total, section_id="families")
        + '<div class="explore-view" data-view="map" hidden><div class="wm-map lmap-host">'
        + world_map(
            "World map of the languages that match the conditions",
            ' id="map"',
            '<g id="points"></g>',
        )
        # The key of the colours, filled by dist/components/explorer/explorer.js: the same key as under a record's
        # map (tools/build_paths.py), which dist/components/map/map.js moves into the map box.
        + '<ul id="colour-legend" class="lmap-key" hidden></ul>'
        "</div></div>"
        "</section>"
    )


def languoids_body():
    """The All languoids page: the top-level records of Glottolog, each linked to its page,
    under the continent where most of their languages are (continent_of_roots()), then the
    trees across families. Each row opens into its members with scripts
    (dist/components/family-list/family-list.js); the tree's Download menu gives the whole
    tree (issue #93). The page is one level below the root."""
    up = "../"
    roots = sorted(bp.data["roots"], key=lambda r: bp.nodes[r]["name"].lower())
    continent_of = continent_of_roots()
    # No kind label (family, isolate) after the name: every record is a languoid.
    groups = "".join(
        continent_group(
            continent, "".join(root_row(r, up) for r in roots if continent_of[r] == continent)
        )
        for continent in (*CONTINENTS, NO_CONTINENT)
        if continent in continent_of.values()
    )
    unplaced = bp.unified["anchors"].get("__unplaced__", [])
    rows_unplaced = "".join(
        f'<li><a href="{escape(up + bp.path_of(a["root"]))}/">{escape(bp.sources[a["source"]]["title"])}</a> '
        f'<span class="muted">{"catalog grouping" if a["type"] == "catalog" else "sampled study tree"}</span></li>'
        for a in unplaced
    )
    downloads = (
        f'<a class="exportlink" href="{up}language-families.xml" download title="Complete Glottolog and WALS trees, all imported names and source tags">XML</a>'
        f'<a class="exportlink" href="{up}language-families.opml" download title="Complete outline for compatible outliner tools">OPML</a>'
    )
    return (
        f'<div class="family-list">{atlas_html(up, downloads=downloads)}{groups}'
        '<div class="outgroups"><h3>Trees across families</h3>'
        f'<ul class="record-links">{rows_unplaced}</ul></div></div>'
    )


# The search results page (dist/q.html, served at <site>/q), relative to the top page: the
# search form's action and dist/search-redirect.js's target.
SEARCH_PAGE = "q"


def root_row(r, up):
    """A top-level record in the List view: its name linked to its page, then (as in
    the tree of the former whole-tree section) up to two native names, the number of
    sources that place it when more than one, and a flag when study trees conflict
    over it. data-root and data-opens let dist/components/family-list/family-list.js open it
    into its members. `up` is the path from the page to the site root."""
    n = bp.nodes[r]
    native = list(dict.fromkeys(x["text"] for x in n.get("nativeNames", [])))[:2]
    sources = {p["source"] for p in bp.unified["placements"].get(r, [])}
    meta = f"{len(sources)} sources" if len(sources) > 1 else ""
    # What dist/components/tree/tree.js opens it into (membersOf()): its Glottolog members,
    # else the other sources' trees attached to it.
    opens = "members" if n.get("children") else "trees" if bp.unified["anchors"].get(r) else ""
    return family_row(
        r,
        f"{up}{bp.path_of(r)}/",
        n["name"],
        " / ".join(native),
        meta,
        opens,
        flagged=r in bp.unified["conflictIndex"],
    )


def sources_section():
    """The "Sources & scope" text with the study trees, each linked to its tree."""
    u = bp.unified
    text = (bp.ROOT / "source-data" / "sources-and-scope.html").read_text(encoding="utf-8")
    text = text.split("-->", 1)[1].strip()
    # The page is one level below the root.
    text = re.sub(r'href="(?!https?:|#|\.\./)', 'href="../', text)
    register = "".join(
        f'<div class="registry-source"><strong><a href="../{escape(bp.SOURCE_SLUG[s["id"]])}/">{escape(s["title"])}</a></strong><br>{escape(s["citation"])}<br>'
        f'<a href="{escape(s["url"])}" target="_blank" rel="noopener noreferrer">Paper{symbol("out")}</a> · '
        f'<a href="{escape(s["dataset"])}" target="_blank" rel="noopener noreferrer">Source tree &amp; data{symbol("out")}</a>'
        f"<small>{escape(s['family'])} · {escape(s['license'])} · summary tree imported</small>"
        + "</div>"
        for s in u["sources"].values()
        if s.get("kind") == "study"
    )
    register = (
        f'<p><a href="../{bp.SOURCE_SLUG["wals"]}/">WALS families in Lang Log</a></p>' + register
    )
    text = text.replace("<!-- source-register -->", register)
    text = text.replace("<!-- source-credit -->", bp.SOURCE_CREDIT)
    text = text.replace("<!-- data-flow -->", data_flow("../"))
    if "<!-- " in text:
        raise SystemExit(
            "sources-and-scope.html: unknown placeholder " + text[text.index("<!-- ") :][:40]
        )
    return f'<section class="home-section sources-scope" id="sources">{text}</section>'


def counts():
    """Every figure of the Stats page, counted from the data: [(heading, [(label, number)])].

    Everything is a languoid: the figures split one set of records by
    modality (spoken, signed, written) instead of by kind. Until the Lang Log
    data (schema/languoid.schema.json) carries a modality field, sign
    languages are the Glottolog records in the Sign Language category and
    writing systems are the ISO 15924 codes of the signs-and-scripts data.
    """
    st = bp.unified["stats"]
    nodes = bp.nodes.values()
    visual = json.loads((DIST / "signs-and-scripts.json").read_text(encoding="utf-8"))[
        "nodes"
    ].values()
    roots = [bp.nodes[r] for r in bp.data["roots"]]
    isolates = sum(1 for n in roots if n.get("isolate"))
    categories = sum(
        1
        for n in roots
        if n.get("category") not in ("Spoken genealogy", None) and not n.get("isolate")
    )
    not_spoken = ("Sign Language", "Bookkeeping", "Artificial Language")

    def count(category, level, spoken=False):
        return sum(
            1
            for n in nodes
            if n.get("level") == level
            and ((n.get("category") not in not_spoken) if spoken else n.get("category") == category)
        )

    return [
        (
            "All records",
            [
                ("Languoids", st["canonicalRecords"]),
                ("Glottolog records", st["glottologRecords"]),
                ("Records from study trees only", st["additionalRecords"]),
            ],
        ),
        (
            "By modality",
            [
                ("Spoken languages", count(None, "language", spoken=True)),
                ("Spoken dialects", count(None, "dialect", spoken=True)),
                ("Sign languages", count("Sign Language", "language")),
                ("Sign-language dialects", count("Sign Language", "dialect")),
                (
                    "Writing systems",
                    sum(
                        1
                        for n in visual
                        if n.get("domain") == "scripts" and n.get("kind") == "script code"
                    ),
                ),
                (
                    "Manual alphabets",
                    sum(
                        1
                        for n in visual
                        if n.get("domain") == "sign" and n.get("kind") == "manual-alphabet sample"
                    ),
                ),
            ],
        ),
        (
            "Other kinds of languages",
            [
                ("Constructed languages", count("Artificial Language", "language")),
                ("Pidgins", count("Pidgin", "language")),
                ("Mixed languages", count("Mixed Language", "language")),
            ],
        ),
        (
            "Families",
            [
                ("Top-level families", len(roots) - isolates - categories),
                ("Isolates", isolates),
                ("Families and subgroups", count(None, "family", spoken=True)),
            ],
        ),
        (
            "Sources",
            [
                ("Study trees", st["summaryTrees"]),
                ("Source-tagged placements", st["assertions"]),
                ("Conflicting clade pairs between studies", st["topologicalConflicts"]),
            ],
        ),
    ]


# Glottolog macroareas in the order the Stats page draws them.
MACROAREAS = ["Africa", "Papunesia", "Eurasia", "North America", "South America", "Australia"]


def by_macroarea():
    """Spoken languages (as counted on the Stats page) per Glottolog macroarea; a
    language in several macroareas counts for the first one."""
    not_spoken = ("Sign Language", "Bookkeeping", "Artificial Language")
    tally = {a: 0 for a in MACROAREAS}
    for n in bp.nodes.values():
        area = first_macroarea(n)
        if n.get("level") == "language" and n.get("category") not in not_spoken and area in tally:
            tally[area] += 1
    return list(tally.items())


def bars(rows):
    """A bar chart as a list: label, bar, value. The bars are SVG so their
    lengths need no inline style; every value is written next to its bar."""
    top = max(n for _, n in rows) or 1
    return (
        '<ul class="bars">'
        + "".join(
            f'<li><span class="bar-label">{escape(label)}</span>'
            f'<svg class="bar" viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">'
            f'<rect width="{max(100 * n / top, 0.6):.2f}" height="1"/></svg>'
            f'<span class="bar-value count" data-value="{n}">{n:,}</span></li>'
            for label, n in rows
        )
        + "</ul>"
    )


def stats_body():
    figures = {label: n for _, rows in counts() for label, n in rows}
    hero = "".join(
        f'<div><dd class="count" data-value="{figures[k]}">{figures[k]:,}</dd><dt>{escape(k)}</dt></div>'
        for k in ("Languoids", "Sign languages", "Writing systems", "Study trees")
    )
    modality = [
        (k, figures[k])
        for k in ("Spoken languages", "Sign languages", "Writing systems", "Constructed languages")
    ]
    groups = "".join(
        f'<h3>{escape(h)}</h3><dl class="stat-list">'
        + "".join(f"<div><dt>{escape(label)}</dt><dd>{n:,}</dd></div>" for label, n in rows)
        + "</dl>"
        for h, rows in counts()
    )
    return (
        f'<dl class="stat-hero">{hero}</dl>'
        f'<section class="stats-group"><h2>By modality</h2>{bars(modality)}</section>'
        f'<section class="stats-group"><h2>Spoken languages by macroarea</h2>{bars(by_macroarea())}</section>'
        f'<details class="stats-group all-figures"><summary>All figures</summary>{groups}</details>'
    )


def sub_page(slug, title, body, scripts=()):
    """A page one level below the root, such as dist/stats/index.html. `scripts` are
    extra files from dist/ loaded in <head> after the language menu's script."""
    (DIST / slug).mkdir(exist_ok=True)
    (DIST / slug / "index.html").write_text(
        info_page.page(title, body, "../", scripts), encoding="utf-8"
    )


def main():
    description = (
        "Lang Log: an atlas of language families, sign languages and writing systems, "
        "with source-linked classifications, alternative hypotheses and exportable data."
    )
    html = (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        + SECURITY_HEAD
        + f'<script src="search-redirect.js" data-results="{SEARCH_PAGE}"></script>'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<meta name="description" content="{escape(description)}">'
        f'<meta name="google-site-verification" content="{escape(GOOGLE_SITE_VERIFICATION)}">'
        f"<title>{HOME_TITLE}</title>"
        + icon_links()
        + SITE_NAME_META
        + pwa_head("")
        + WEBSITE_JSONLD
        + stylesheets()
        + script("theme-toggle", defer=False)
        + '<script src="i18n.js" defer></script>'
        + script("language-menu")
        + script("shortcuts")
        + account_menu_script()
        + '<link rel="search" type="application/opensearchdescription+xml" title="Lang Log" href="opensearch.xml">'
        '</head><body class="home-page">\n' + header("./", current=True) + "\n"
        '<main class="home-main">'
        '<section class="home-intro">'
        + big_logo()
        + search_box(SEARCH_PAGE)
        + f'<div class="home-actions">{random_row()}{guide_row(GUIDE_LINKS)}</div>'
        "</section>\n"
        f"{families_html()}"
        "</main>\n"
        + footer("")
        + "\n"
        + script("random-row")
        + script("search-box")
        + '<script src="atlas-data.js" defer></script><script src="lineage-paths.js" defer></script>'
        + script("globe")
        + script("map")
        + script("point-list")
        + script("explorer")
        + "\n"
        "</body></html>\n"
    )
    (DIST / "index.html").write_text(html, encoding="utf-8")
    sub_page("stats", "Stats", stats_body(), scripts=(asset("figures", "js"),))
    sub_page(
        LANGUOIDS_PAGE,
        LANGUOIDS_TITLE,
        languoids_body(),
        scripts=(
            "atlas-data.js",
            "lineage-paths.js",
            asset("tree", "js"),
            asset("list-view", "js"),
            asset("family-list", "js"),
        ),
    )
    sub_page(SOURCES_PAGE.rstrip("/"), "Sources & scope", sources_section())
    (DIST / "random.json").write_text(
        json.dumps(random_pools(), separators=(",", ":")), encoding="utf-8"
    )


if __name__ == "__main__":
    main()
