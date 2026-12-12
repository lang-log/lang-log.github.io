"""The source switch of the record pages (dist/components/source-switch/): where several
sources give the same kind of data (a phoneme inventory, an endangerment status), the page
shows one source's table at a time, the most trusted first, with a button per source to
switch to another (the owner's request). Which source comes first is the owner's choice,
in source-data/lang-log/source-order.json.

Without JavaScript every table is shown, one after another; the script hides all but the
chosen one and shows the buttons, which start `hidden`. The chosen table is kept in the
query string, as `?<name>=<key>` (docs/urls.md).
"""

import json
from html import escape

from locations import SOURCE_DATA

ORDER = json.loads((SOURCE_DATA / "lang-log" / "source-order.json").read_text(encoding="utf-8"))


def first_by_source_order(name, items, source_of):
    """`items` sorted so the source listed first in source-order.json under `name` comes
    first; the order inside one source, and of sources not listed, is kept."""
    order = ORDER[name]
    return sorted(
        items,
        key=lambda x: order.index(source_of(x)) if source_of(x) in order else len(order),
    )


def source_switch(name, label, panels):
    """One table per source, in the order of first_by_source_order(). `panels` are
    (key, button text, HTML): the key names the table in the query string, the button text
    is the source's own name (a citation, so not translated), the HTML is the table. With
    one panel, its HTML alone."""
    if len(panels) == 1:
        return panels[0][2]
    buttons = "".join(
        f'<button type="button" class="notranslate" data-key="{escape(key)}" '
        f'aria-pressed="{"true" if n == 0 else "false"}">{escape(text)}</button>'
        for n, (key, text, _) in enumerate(panels)
    )
    bodies = "".join(
        f'<div class="source-switch-panel" data-key="{escape(key)}">{html}</div>'
        for key, _, html in panels
    )
    return (
        f'<div class="source-switch" data-name="{escape(name)}">'
        f'<div class="source-switch-buttons" role="group" aria-label="{escape(label)}" hidden>'
        f"{buttons}</div>{bodies}</div>"
    )
