"""Prepare the built site (dist/) as the page server's static assets (wrangler.jsonc).

pages.yml runs it after tools/build_site.sh, right before `wrangler deploy`:

- Removes every record page (the index.html beside a record.json): the page server
  (server/worker.mjs) writes it on request from that record.json and the frame, with the
  same code that wrote it here (tools/components/record_page.mjs). Pages without a
  record.json (the top page, the WALS catalog ...) stay files.
- Writes dist/_headers, so Cloudflare sends LIVE_HEADERS (tools/security_policy.py) with
  every file, as the page server does with every page it writes.

It changes dist/ for the upload only; run tools/build_site.sh again before anything else.
"""

from locations import DIST
from security_policy import LIVE_HEADERS


def main():
    removed = 0
    for record in DIST.rglob("record.json"):
        page = record.parent / "index.html"
        if page.is_file():
            page.unlink()
            removed += 1
    rules = "".join(f"  {name}: {value}\n" for name, value in LIVE_HEADERS.items())
    (DIST / "_headers").write_text("/*\n" + rules, encoding="utf-8")
    files = sum(1 for p in DIST.rglob("*") if p.is_file())
    print(f"Removed {removed} record pages; {files} files to upload, with dist/_headers")


if __name__ == "__main__":
    main()
