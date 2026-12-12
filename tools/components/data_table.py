"""The data table and the facts table of the record pages (dist/components/data-table/)."""

from html import escape

# What a cell shows when the record has no value for it: every row and column stays, with a
# hyphen for the missing value (owner).
EMPTY = "-"


def cell(content, label):
    """One cell of a data table. The column's label is repeated inside the cell for
    the phone layout (dist/record.css shows each row as a block there)."""
    if not content:
        return f'<td class="data-empty"><span class="data-label" aria-hidden="true">{escape(label)}</span>{EMPTY}</td>'
    return f'<td><span class="data-label" aria-hidden="true">{escape(label)}</span>{content}</td>'


def data_table(head, rows):
    """A table with a header row (the data table of record pages, dist/record.css).
    Each row is (cells, row class): one HTML string per column, an empty string for an
    empty cell, and "" when the row has no class of its own. With no rows, the table keeps
    its header and one row of empty cells."""
    rows = rows or [([""] * len(head), "")]
    thead = "".join(f'<th scope="col">{escape(h)}</th>' for h in head)
    body = ""
    for cells, cls in rows:
        attr = f' class="{escape(cls)}"' if cls else ""
        body += (
            f"<tr{attr}>" + "".join(cell(x, h) for x, h in zip(cells, head, strict=True)) + "</tr>"
        )
    return f'<table class="data-table"><thead><tr>{thead}</tr></thead><tbody>{body}</tbody></table>'


def facts_table(rows, header_html=False):
    """A table of one fact per row: the label as a row header, then the value (HTML).
    With header_html the labels are HTML too (links), otherwise plain text. An empty value
    shows EMPTY."""
    body = "".join(
        f'<tr><th scope="row">{k if header_html else escape(k)}</th><td>{v or EMPTY}</td></tr>'
        for k, v in rows
    )
    return f'<table class="data-table facts-table"><tbody>{body}</tbody></table>'


def grouped_facts_table(groups):
    """A facts table whose rows sit in groups: the group's label as a header spanning its
    rows, then each row's label and value (HTML). An empty value shows EMPTY."""
    body = ""
    for group, rows in groups:
        for i, (k, v) in enumerate(rows):
            head = (
                f'<th scope="rowgroup" rowspan="{len(rows)}">{escape(group)}</th>' if i == 0 else ""
            )
            body += f'<tr>{head}<th scope="row">{escape(k)}</th><td>{v or EMPTY}</td></tr>'
    return f'<table class="data-table facts-table grouped-facts"><tbody>{body}</tbody></table>'
