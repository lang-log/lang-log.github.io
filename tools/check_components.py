"""Check the UI components in dist/components/ (tools/components/__init__.py).

--check (run by tools/build_site.sh) fails when
- a component directory holds a stylesheet that STYLES leaves out, or STYLES names one
  that is missing;
- a component directory holds a file not named after it (<name>.css, <name>.js);
- a hand-written page in dist/*.html does not load the stylesheets exactly as
  stylesheets() writes them;
- a stylesheet sits outside dist/style.css and dist/components/<name>/, or dist/style.css
  styles a class or an id (it holds only the colour tokens, the fonts and the defaults of
  plain elements; the classes in :not() of the font rule only exclude);
- a script in dist/ outside dist/components/ is not one of SITE_SCRIPTS;
- a page, a generator or a script writes a class that no component stylesheet styles and
  no component script reads (UNSTYLED lists the ones that were there before this check).
So a new piece of interface can only use a component: its look and behaviour have to be
in dist/components/<name>/ before any page can write its class.
--write rewrites the stylesheet tags of the hand-written pages from stylesheets().
"""

import re
import sys

from components import COMPONENTS, STYLES, stylesheets
from locations import DIST, ROOT

# Scripts in dist/ that draw no interface, so they are not components: data, the rules the
# build shares with the browser, and the site's plumbing.
SITE_SCRIPTS = {
    "atlas-data.js",  # loads the atlas data for the components
    "hf-iso-map.js",  # data written by a script
    "i18n.js",  # the interface dictionaries, written by tools/build_i18n.py
    "lineage-paths.js",  # the lineage rules of tools/build_paths.py
    "pwa.js",  # registers the service worker (.claude/rules/pwa.md)
    "search-redirect.js",  # sends old search addresses to the search page
    "sw.js",  # the service worker
}

# Classes written in markup that no stylesheet styles and no script reads. They were there
# before this check; remove one when its markup is next worked on. Never add a class here:
# give it a component instead.
UNSTYLED = {
    "attached",
    "cite",
    "conflicts",
    "contact",
    "data-empty",
    "debate",
    "home-views",
    "info-page",
    "lineage-top",
    "lmap-in",
    "members",
    "number",
    "percent",
    "profile",
    "region",
    "script",
    "sources",
    "tree-collapse",
    "wm-nodata-row",
}

# A class in a selector (attribute selectors, which may hold dots, are left out first).
SELECTOR_CLASS = re.compile(r"\.([A-Za-z][\w-]*)")
# A class a script reads: in a selector string, or classList.contains().
SCRIPT_READ = re.compile(
    r"""(?<=['"`\s>~+(,])\.([A-Za-z][\w-]*)|classList\.contains\(\s*['"]([\w-]+)['"]"""
)
# Classes written in markup: class="...", className = '...', classList.add/remove/toggle/replace.
MARKUP_CLASS = re.compile(r"""class=\\?["']([^"'\\]*)""")
SCRIPT_CLASS = re.compile(r"""className\s*\+?=\s*['"`]([^'"`]*)['"`]""")
SCRIPT_CLASS_LIST = re.compile(r"""classList\.(?:add|remove|toggle|replace)\(([^)]*)\)""")
QUOTED = re.compile(r"""['"]([\w-]+)['"]""")
CLASS_NAME = re.compile(r"[A-Za-z][\w-]*")

# style.css, then the component stylesheets that follow it.
TAGS = re.compile(
    r'<link rel="stylesheet" href="(/?)style\.css">'
    r'(?:<link rel="stylesheet" href="/?components/[a-z-]+/[a-z-]+\.css">)*'
)


def pages():
    return sorted(DIST.glob("*.html"))


def selectors(path):
    css = re.sub(r"/\*.*?\*/", "", path.read_text(encoding="utf-8"), flags=re.S)
    return [re.sub(r"\[[^\]]*\]", "", sel) for sel in re.findall(r"([^{}]+)\{[^{}]*\}", css)]


def markup_sources():
    """Every file that writes markup: the pages in dist/, the generators and the scripts."""
    return (
        pages()
        + sorted((ROOT / "tools").glob("*.py"))
        + sorted((ROOT / "tools" / "components").glob("*.py"))
        + sorted((ROOT / "tools" / "components").glob("*.mjs"))
        + sorted(DIST.glob("*.js"))
        + sorted(COMPONENTS.glob("*/*.js"))
    )


def written_classes(text):
    found = set()
    for group in MARKUP_CLASS.findall(text) + SCRIPT_CLASS.findall(text):
        found.update(group.split())
    for args in SCRIPT_CLASS_LIST.findall(text):
        found.update(QUOTED.findall(args))
    # Parts built from values ({...}, ${...}) cannot be checked here.
    return {c for c in found if CLASS_NAME.fullmatch(c)}


def class_problems():
    found = []
    for css in DIST.rglob("*.css"):
        if css.parent.parent != COMPONENTS and css != DIST / "style.css":
            found.append(
                f"{css.relative_to(ROOT)}: a stylesheet belongs to a component, in dist/components/<name>/"
            )
    for sel in selectors(DIST / "style.css"):
        outside_not = re.sub(r":not\([^()]*\)", "", sel)
        if SELECTOR_CLASS.search(outside_not) or re.search(r"#[A-Za-z]", outside_not):
            found.append(
                f"dist/style.css: {' '.join(sel.split())} styles a class or an id; move it to its component"
            )
    for js in sorted(DIST.glob("*.js")):
        if js.name not in SITE_SCRIPTS:
            found.append(
                f"dist/{js.name}: a script that draws interface belongs to a component, in dist/components/<name>/"
            )
    known = set(UNSTYLED)
    for css in COMPONENTS.glob("*/*.css"):
        for sel in selectors(css):
            known.update(SELECTOR_CLASS.findall(sel))
    for js in list(COMPONENTS.glob("*/*.js")) + list((ROOT / "tools").glob("*.js")):
        for a, b in SCRIPT_READ.findall(js.read_text(encoding="utf-8")):
            known.add(a or b)
    written = {src: written_classes(src.read_text(encoding="utf-8")) for src in markup_sources()}
    for src, names in written.items():
        for name in sorted(names - known):
            found.append(
                f"{src.relative_to(ROOT)}: class {name} belongs to no component; use a component in dist/components/ or add it there"
            )
    for name in sorted(UNSTYLED - set().union(*written.values())):
        found.append(
            f"tools/check_components.py: {name} is no longer written; remove it from UNSTYLED"
        )
    return found


def problems():
    found = class_problems()
    dirs = sorted(p.name for p in COMPONENTS.iterdir() if p.is_dir())
    for name in dirs:
        for f in (COMPONENTS / name).iterdir():
            if f.stem != name or f.suffix not in (".css", ".js"):
                found.append(
                    f"dist/components/{name}/{f.name}: a component holds only {name}.css and {name}.js"
                )
        if (COMPONENTS / name / f"{name}.css").exists() and name not in STYLES:
            found.append(
                f"dist/components/{name}/{name}.css is not in STYLES (tools/components/__init__.py)"
            )
    for name in STYLES:
        if not (COMPONENTS / name / f"{name}.css").exists():
            found.append(f"STYLES names {name}, but dist/components/{name}/{name}.css is missing")
    for page in pages():
        text = page.read_text(encoding="utf-8")
        tags = list(TAGS.finditer(text))
        if len(tags) != 1:
            found.append(
                f"dist/{page.name}: expected one run of stylesheet tags from style.css, found {len(tags)}"
            )
        elif tags[0].group(0) != stylesheets(tags[0].group(1)):
            found.append(
                f"dist/{page.name}: stylesheets differ from stylesheets(); run python3 tools/check_components.py --write"
            )
    return found


def main(argv):
    if argv[1:] == ["--write"]:
        for page in pages():
            text = page.read_text(encoding="utf-8")
            new = TAGS.sub(lambda m: stylesheets(m.group(1)), text)
            if new != text:
                page.write_text(new, encoding="utf-8")
                print(f"rewrote dist/{page.name}")
        return 0
    if argv[1:] != ["--check"]:
        print("usage: python3 tools/check_components.py --check | --write", file=sys.stderr)
        return 2
    found = problems()
    for p in found:
        print(p, file=sys.stderr)
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
