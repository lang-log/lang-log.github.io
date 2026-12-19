"""The list / map explorer of the top page (tools/build_home.py): the conditions the two
views share. Both views are shown together, the map first (owner, 2026-11-28). Only the top
page has it; record pages show their map and tree without conditions (owner).
dist/components/explorer/explorer.js runs it on the element marked `explorer`, which says
where the site root is (data-base)."""

from html import escape

from components.conditions_panel import conditions_html


def explore_open(classes, base, total, section_id=""):
    """The start of the explorer: its element and the conditions. The views follow, each a
    `.explore-view` with its data-view, the map first."""
    attrs = f' id="{escape(section_id)}"' if section_id else ""
    attrs += f' data-base="{escape(base)}"'
    return f'<section class="{escape(classes)} explorer"{attrs}>{conditions_html(total)}'
