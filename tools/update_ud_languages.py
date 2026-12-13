"""Write the language codes that have a Universal Dependencies page.

The record pages' Languoid materials table links a language to its page on
https://universaldependencies.org/ only when that page exists, so the build reads the
codes from source-data/universal-dependencies.json. This script rewrites that file from
the site's front page, which links every language's page as `<code>/index.html`.

    python3 tools/update_ud_languages.py

Needs the network; the build never runs it.
"""

import datetime
import json
import re
import urllib.request

from locations import SOURCE_DATA

SITE = "https://universaldependencies.org/"
OUT = SOURCE_DATA / "universal-dependencies.json"
# A language's page on the front page: an ISO 639-1 or 639-3 code, then /index.html.
PAGE = re.compile(r'href="([a-z]{2,3})/index\.html"')


def main():
    with urllib.request.urlopen(SITE, timeout=60) as response:
        html = response.read().decode("utf-8")
    codes = sorted(set(PAGE.findall(html)))
    if not codes:
        raise SystemExit(f"{SITE}: no language pages found; the page has changed")
    OUT.write_text(
        json.dumps(
            {"source": SITE, "retrieved": datetime.date.today().isoformat(), "codes": codes},
            indent=1,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"{OUT.relative_to(SOURCE_DATA.parent)}: {len(codes)} languages")


if __name__ == "__main__":
    main()
