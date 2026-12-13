"""The icon of another site after a link's text (dist/components/site-icon/): the site's own
favicon, kept in dist/site-icons/ so the page loads nothing from other sites (the owner's
choice). The stylesheet draws it, so the same markup works at any depth of the site."""

from html import escape

from locations import DIST

ICONS = DIST / "site-icons"
# The sites that have an icon: the file names in dist/site-icons/ without the extension.
SITES = {p.stem for p in ICONS.iterdir()}


def site_link(url, text, site):
    """A link to another site, opening in a new tab: its text underlined, then the site's
    icon when dist/site-icons/ has one."""
    icon = (
        f'<span class="site-icon site-icon-{escape(site)}" aria-hidden="true"></span>'
        if site in SITES
        else ""
    )
    return (
        f'<a class="site-link" href="{escape(url)}" target="_blank" rel="noopener noreferrer">'
        f"{escape(text)}{icon}</a>"
    )
