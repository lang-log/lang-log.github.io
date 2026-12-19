"""Add a content version to every local CSS, JS and SVG link in dist/*.html and in the
record page frame (build/record-frame.json, which the page server fills).

GitHub Pages serves every file with a ten-minute browser cache
(max-age=600). After a deploy, a browser could pair the new HTML with the
style.css or script it cached from the previous deploy, and the page looked
broken until the cache ran out. This script rewrites, for example,
href="style.css" to href="style.css?v=<hash>", where the hash comes from the
file's content, so a changed file always has a new address and an unchanged
one keeps its cache.

Run it last in the build, after every page has been written. It runs only in
CI; the HTML files committed in dist/ keep plain links.
"""

import hashlib
import json
import re

from locations import BUILD, DIST, LANG_JS


# href="..." or src="..." pointing at a relative .css, .js or .svg file,
# with an optional #fragment (logo.svg#logo). Absolute URLs, data: URIs and
# links that already carry a query are left alone. In the frame, a link starts with the
# slot {{up}}, the way back to the root.
LINK = re.compile(
    r'\b(href|src)="((?:\.\./)*|\{\{up\}\})([A-Za-z0-9_./-]+\.(?:css|js|svg))(#[^"?]*)?"'
)
FRAME = BUILD / "record-frame.json"

_versions = {}


def version(path):
    if path not in _versions:
        _versions[path] = (
            hashlib.sha256(path.read_bytes()).hexdigest()[:10] if path.is_file() else None
        )
    return _versions[path]


def versioned(text, folder):
    """`text` with a version on every link, for a page in `folder`."""

    def sub(m):
        attr, up, url, frag = m.group(1), m.group(2), m.group(3), m.group(4) or ""
        if up == "{{up}}":  # the frame: the link is relative to the root
            path = DIST / url
        elif url.startswith("/"):  # "/style.css" (dist/404.html, served at any depth)
            path = DIST / url[1:]
        else:
            path = folder / (up + url)
        v = version(path.resolve())
        if v is None:
            return m.group(0)
        return f'{attr}="{up}{url}?v={v}{frag}"'

    return LINK.sub(sub, text)


def rewrite(page):
    text = page.read_text(encoding="utf-8")
    new = versioned(text, page.parent)
    if new != text:
        page.write_text(new, encoding="utf-8")
        return True
    return False


# The language menu's script (LANG_JS) loads the dictionary of the chosen language, i18n/<code>.js, itself. Its
# placeholder `var VERSIONS = {};` gets the content hash of every dictionary, so a changed
# dictionary also gets a new address. This runs before the pages are versioned, because
# it changes that script and so its hash.
VERSIONS = "var VERSIONS = {};"


def version_dictionaries():
    files = sorted((DIST / "i18n").glob("*.js"))
    table = ", ".join(f"'{f.stem}': '{version(f.resolve())}'" for f in files)
    text = LANG_JS.read_text(encoding="utf-8")
    if VERSIONS not in text:
        raise SystemExit(
            "tools/version_assets.py: placeholder 'var VERSIONS = {};' not found in dist/components/language-menu/language-menu.js"
        )
    LANG_JS.write_text(text.replace(VERSIONS, "var VERSIONS = {" + table + "};"), encoding="utf-8")
    print(f"versioned {len(files)} dictionaries in {LANG_JS.name}")


def main():
    version_dictionaries()
    changed = sum(rewrite(p) for p in DIST.rglob("*.html"))
    if FRAME.is_file():
        frame = json.loads(FRAME.read_text(encoding="utf-8"))
        frame["page"] = versioned(frame["page"], DIST)
        # The record maps' background, which tools/components/record_page.mjs links.
        frame["landVersion"] = f"?v={version((DIST / 'map' / 'land.svg').resolve())}"
        FRAME.write_text(json.dumps(frame, ensure_ascii=False), encoding="utf-8")
    print(f"versioned asset links in {changed} pages")


if __name__ == "__main__":
    main()
