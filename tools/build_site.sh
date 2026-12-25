#!/usr/bin/env bash
# Build dist/ as it is published, and check it. Run from the repository root.
# Used by .github/workflows/site.yml (pull requests) and pages.yml (the live site).
set -euo pipefail

# Checks the interface text in i18n/*.yaml (every language has every text) and
# writes the dictionaries the pages load: dist/i18n.js and dist/i18n/<code>.js
# (not committed; .claude/rules/interface-text.md). Needs PyYAML
# (requirements.txt).
python3 tools/build_i18n.py
# Writes the languoid names in each interface language, dist/i18n/names-<code>.js (not
# committed): CLDR's names (source-data/cldr/main/), then Wikidata's
# (source-data/wikidata/names.tsv); dist/components/language-menu/language-menu.js loads them.
python3 tools/build_name_translations.py

# Converts the source data in source-data/ into the atlas data and its
# downloads (not committed; built here): dist/data.json (Glottolog records
# with WALS and names), dist/integrated.json (the study trees, conflicts and
# debates), dist/provenance.json, and the exports
# dist/language-families.xml and .opml.
python3 tools/build_data.py
python3 tools/enrich.py
python3 tools/unify.py
python3 tools/finish_unified.py
# Writes the sign language and writing system data and its exports
# (dist/signs-and-scripts.json, .xml and .opml; not committed) and checks it.
# Script sample pictures for scripts no font can draw: each file as its register says.
python3 tools/glyph_pictures.py --check
python3 tools/build_visual.py
python3 tools/validate_visual.py
# Counts every English name the site shows (every record of dist/data.json,
# dist/integrated.json and dist/signs-and-scripts.json, and the groups left out
# of the tree) by the categories of tools/name-audit.json, and writes
# dist/name-audit.json (not committed). Its tests run with the others below.
python3 tools/name_audit.py
# Lists the files in source-data/ that no source register names, registered
# files that are missing, and listed sources no record cites; writes
# dist/source-audit.json (not committed). It only reports.
python3 tools/source_audit.py
# Writes the top page dist/index.html (the top-level families in a list,
# a map and a tree), dist/random.json (the records its Random buttons draw
# from) and the pages linked under the Random row: dist/stats/ and
# dist/sources/ (not committed; built here).
python3 tools/build_home.py
# Writes one page and one record.json per Glottolog record under
# dist/<family>/.../<language>/, and per source-only record under
# dist/<source>/.../ with dist/source-paths.json (not committed; built
# here).
python3 tools/build_paths.py
# Writes every record page (dist/<path>/index.html) and the WALS catalog page from those
# values and the frame build/record-frame.json (tools/components/record_page.mjs, the same
# code the page server runs).
node tools/render_records.mjs
# Converts the sources into Lang Log's own data shape (schema/): one
# languoid.json next to every record page, dist/features/ (the feature
# catalogue and one file per feature) and dist/schema/ (not committed;
# built here). Checks every file against its schema.
python3 tools/build_languoids.py
# Groups a source lists that are not languoids (Glottolog's "Sign Language",
# "L1 Sign Language" ...; source-data/lang-log/not-languoids.json) are left
# out of the tree; fails if one is back in the data, the pages or languoid.json.
python3 tools/check_not_languoids.py
# Writes the small files the pages load (dist/data/, not committed):
# the atlas tree, the search text and the names split into SHARDS files
# (the number is set in dist/atlas-data.js).
python3 tools/split_data.py
# Writes build/branches.sql (not committed): each top-level record's branch of the atlas,
# which pages.yml loads into the page server's database for record pages' trees
# (.claude/rules/server.md).
python3 tools/build_branches.py
# Writes the data of the top page's map view and its conditions
# (dist/data/features/, not committed) from source-data/wals/,
# source-data/wals.csv, source-data/languages.csv, dist/data.json and
# dist/integrated.json.
python3 tools/build_wals_map.py
# Writes the read-only API (dist/api/v1/, not committed; docs/api.md): the index, a file per
# id prefix and a file per word prefix for search, read by the MCP server (mcp/worker.mjs).
python3 tools/build_api.py
# Writes the Releases page dist/releases.html and dist/releases.json (not
# committed) from the GitHub Releases: from build/github-releases.json, which
# pages.yml and site.yml fetch first with a read-only token, or from the API
# when that file is not there. Its tests run first.
python3 -m unittest discover -s tools -p 'test_*.py'
python3 tools/build_releases.py
# Lang Log is a progressive web app (.claude/rules/pwa.md): writes
# dist/manifest.webmanifest (not committed) from tools/site_brand.py.
python3 tools/pwa.py

# Writes dist/sitemap.xml and dist/robots.txt (not committed) from the pages
# written above: every page without "noindex", for search engines.
python3 tools/build_sitemap.py
# The browser rebuilds the same objects as data.json and integrated.json.
node tools/check_atlas_data.js

echo "Check that every page and data file is present"
for f in index.html signs-and-scripts.html record.html 404.html \
         favicon.svg favicon-192.png apple-touch-icon.png logo.svg i18n.js i18n/es.js i18n/ar.js i18n/fa.js i18n/names-ja.js \
         data.json integrated.json language-families.xml language-families.opml \
         provenance.json signs-and-scripts.json signs-and-scripts.xml signs-and-scripts.opml \
         lineage-paths.js components/record-page/record-page.js source-paths.json \
         afroasiatic/berber/index.html wals/index.html gray-et-al-2009/index.html \
         map/land.svg map/tiles.json data/atlas.json \
         data/search.json data/names/0.json atlas-data.js \
         search-redirect.js random.json q.html manifest.webmanifest pwa.js sw.js \
         data/features/languages.json \
         data/features/features.json data/features/f/81A.json data/features/f/conflicts.json \
         stats/index.html sources/index.html \
         releases.html releases.json sitemap.xml robots.txt \
         afroasiatic/berber/languoid.json features/index.json \
         features/order-of-subject-object-and-verb.json schema/languoid.schema.json \
         api/v1/index.json api/v1/records/62-61.json api/v1/search/62-61.json; do
  test -s "dist/$f" || { echo "missing dist/$f"; exit 1; }
done

# The asterisk and "LANG LOG" are always the one SVG, dist/logo.svg
# (.claude/rules/logo.md): every page draws it, and no page writes the
# word mark as text. (The one font stack, shadows, colours and the other design
# rules are checked by .github/workflows/design.yml, with design-check.json.)

echo "Check that every page draws the SVG logo"
missing=$(find dist -name '*.html' -print0 | xargs -0 grep -L 'logo.svg#logo' || true)
[ -z "$missing" ] || { echo "pages without the SVG logo:"; echo "$missing" | head; exit 1; }
text=$(find dist -name '*.html' -print0 | xargs -0 grep -il '>[[:space:]]*\(✱\|\*\|★\)\?[[:space:]]*lang log[[:space:]]*<' || true)
[ -z "$text" ] || { echo "pages with a text logo:"; echo "$text" | head; exit 1; }

# No dashed lines anywhere: borders, outlines, underlines, SVG strokes or
# canvas drawings (.claude/rules/ui-design.md).
echo "Check that no page, style, script or drawing has a dashed line"
dash='(border|outline|text-decoration|column-rule)[-a-z]*:[^;{}]*\bdashed\b|dasharray|Dasharray|setLineDash'
if find dist \( -name '*.html' -o -name '*.css' -o -name '*.js' -o -name '*.svg' \) -print0 | xargs -0 grep -nE "$dash" | head; then
  echo "dashed lines (above)"; exit 1
fi

# Every record is a languoid (one tree, no split by kind), so no page shows a
# kind label or a kind legend ("family", "Family / subgroup · Language ·
# Dialect") or a toggle by kind ("Dialects"); see .claude/rules/interface-text.md.
echo "Check that no page labels records by kind"
kinds=$( { find dist -name '*.html' -print0 | xargs -0 grep -lE 'class="legend"|id="dialects"|Family / subgroup|class="muted">(family|isolate|language|dialect|clade|sample)<' || true; } | head)
[ -z "$kinds" ] || { echo "pages with kind labels:"; echo "$kinds"; exit 1; }
if grep -nE 'lv-(hit-)?(family|language|dialect)|hit-kind|v-kind|n\.isolate\?.isolate.:n\.level' dist/*.js dist/*.css dist/components/*/*; then
  echo "scripts or styles that label records by kind (above)"; exit 1
fi
# A family has no point of its own in Glottolog, so its map shows only member
# points and a language's map shows its own point: one colour for both, or the
# colours would tell family pages from language pages.
echo "Check that a record's own point and its members' points share one colour"
python3 - <<'PY'
import re, sys
css = re.sub(r"/\*.*?\*/", "", open("dist/components/map/map.css", encoding="utf-8").read(), flags=re.S)
fills = [(sel.strip(), fill) for sel, body in re.findall(r"([^{}]*)\{([^{}]*)\}", css)
         for fill in re.findall(r"(?:^|;)\s*fill\s*:\s*([^;]+)", body)
         if re.search(r"\.lmap-(main|self)\b", sel)]
shared = [f for sel, f in fills if ".lmap-main" in sel and ".lmap-self" in sel]
if len(fills) != 1 or len(shared) != 1:
    sys.exit("dist/components/map/map.css: .lmap-main and .lmap-self must take their fill from one shared rule: %r" % fills)
PY
# The points of a map are chosen the same way for every record: the code that
# chooses them must not read a record's level or kind.
echo "Check that the map points are chosen without the record's kind"
python3 - <<'PY'
import ast, sys
tree = ast.parse(open("tools/build_paths.py", encoding="utf-8").read())
for f in tree.body:
    if isinstance(f, ast.FunctionDef) and f.name in ("_points_under", "map_values"):
        for node in ast.walk(f):
            if isinstance(node, ast.Constant) and node.value in ("level", "kind", "isolate", "family", "language", "dialect"):
                sys.exit(f"tools/build_paths.py:{node.lineno}: {f.name} reads the record's kind ({node.value!r})")
# mapSvg() in tools/components/map.mjs draws the points it is given and never asks for a kind.
import re
for n, line in enumerate(open("tools/components/map.mjs", encoding="utf-8"), 1):
    if re.search(r"""\.(level|kind)\b|['"](level|kind|isolate|family|language|dialect)['"]""", line):
        sys.exit(f"tools/components/map.mjs:{n} reads the record's kind")
PY

# Every component lives in dist/components/<name>/ and every page loads the
# component stylesheets in one order (tools/components/__init__.py); the
# hand-written pages must match it. Runs before the links get their versions.
python3 tools/check_components.py --check

# Adds ?v=<content hash> to every local CSS, JS and SVG link in the
# pages, so a browser never pairs new HTML with an old cached file
# (Pages caches files for ten minutes). Runs after every page is written.
python3 tools/version_assets.py
echo "Check that the asset links are versioned"
grep -q 'href="style.css?v=' dist/index.html

# Every page starts with the one security policy of tools/security_policy.py
# (Content-Security-Policy and referrer), and none has an inline script, an
# inline style attribute or event handler that the policy would block
# (.claude/rules/security.md).
python3 tools/security_policy.py --check
# Every page links the manifest and loads dist/pwa.js, which registers dist/sw.js.
python3 tools/pwa.py --check

# The site name, the title suffix and the profile link come from
# tools/site_brand.py; the hand-written pages must match it.
python3 tools/site_brand.py --check
# Each shared value is written in one place (.claude/rules/readable-code.md):
# no copies of the values in tools/single-source.json, no colours outside the
# tokens in dist/style.css, no constant defined twice with the same value.
python3 tools/check_single_source.py
