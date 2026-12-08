"""The page footer (dist/components/footer/): the link to the Sources page, the copyright
line and the contact line, each on its own line. The footer names no source: the Sources
page credits them all (owner)."""

from site_brand import COPYRIGHT, contact_line, sources_line


def footer(up, copyright=True):
    """`up` is the way from the page's folder back to dist/ ("../" per level). The record
    pages leave out the copyright line (`copyright=False`), as the hand-written pages do."""
    line = f"<span>{COPYRIGHT}</span>" if copyright else ""
    return f"<footer>{sources_line(up)}{line}{contact_line()}</footer>"
