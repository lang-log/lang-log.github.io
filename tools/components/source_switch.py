"""The order of the source switch of the record pages (dist/components/source-switch/,
markup in source_switch.mjs): where several sources give the same kind of data, the most
trusted source's table comes first. Which source comes first is the owner's choice, in
source-data/lang-log/source-order.json.
"""

import json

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
