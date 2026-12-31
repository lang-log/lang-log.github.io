"""The List view of the top page (dist/components/family-list/): the top-level records
under their continents. dist/components/explorer/explorer.js opens a row into its members
(data-opens) and hides the rows no matching language belongs to
(data-root)."""

from html import escape

from components.symbol import symbol


def family_row(root, href, name, native="", meta="", opens="", flagged=False):
    """One top-level record: its name linked to its page, then its native names and its
    notes (`native`, `meta`: plain text, left out when empty). `opens`: what the row opens
    into, "members" (its Glottolog members), "trees" (only other sources' trees) or ""
    (nothing). `flagged`: the record has conflicting placements, shown by the flag symbol."""
    return (
        f'<li data-root="{escape(root)}"'
        + (f' data-opens="{escape(opens)}"' if opens else "")
        + ">"
        + f'<a href="{escape(href)}">{escape(name)}</a>'
        + (f' <span class="native-inline" dir="auto">{escape(native)}</span>' if native else "")
        + (
            f' <span class="rowmeta">{escape(meta)}{symbol("flag") if flagged else ""}</span>'
            if meta or flagged
            else ""
        )
        + "</li>"
    )


def continent_group(continent, rows):
    """A continent's heading and its rows (family_row()). A continent is a heading only."""
    return f'<div class="continent"><h3>{escape(continent)}</h3><ul class="record-links">{rows}</ul></div>'
