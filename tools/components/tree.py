"""The atlas host (dist/components/tree/): the outline that dist/components/tree/tree.js
fills, with its toolbar and Download menu. Its parts carry classes, not ids, so a page may
hold more than one. There is no drawn tree view: the list is the only view (owner,
2026-11-28); the tree is drawn only into the SVG download."""

from html import escape

from components.download_menu import download_menu
from components.list_view import list_view_button


def atlas_html(base, root=None, src=None, branches=None, downloads=""):
    """The outline that dist/components/tree/tree.js fills: the branch below a record (record
    pages, with its Collapse all button), or nothing on the top page, whose own list opens
    each row with the tree's members and where only the Download menu shows."""
    whole = root is None
    attrs = f' data-base="{escape(base)}"' + (
        ""
        if whole
        else f' data-root="{escape(root)}" data-src="{escape(src)}"'
        + (f' data-branches="{escape(branches)}"' if branches is not None else "")
    )
    collapse = "" if whole else '<button class="tree-collapse" type="button">Collapse all</button>'
    outline = (
        ""
        if whole
        else '<div class="tree-outline" role="group" aria-label="Expandable classification outline"></div>'
    )
    # The top page shows only the Download menu, with no box.
    return (
        f'<div class="atlas workspace atlas-embed{" atlas-whole" if whole else ""}"{attrs} hidden>'
        f'<div class="toolbar">{collapse}'
        + download_menu(
            f'<button class="tree-export" type="button">SVG (current view)</button>{downloads}'
        )
        + list_view_button()
        + "</div>"
        f"{outline}</div>"
    )
