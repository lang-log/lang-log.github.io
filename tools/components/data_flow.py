"""The data flow on the Sources page (dist/components/data-flow/): a drawing of the sources,
the build steps in order and the site, as boxes joined by arrows, then the same steps as a
list. The step names and texts are interface text in English (section data_flow of
i18n/<code>.yaml); the source names and "Python" are names, kept as they are."""

from components.symbol import symbol

HEADING = "How the data flows"
# (name, text) of each step, in the order the build runs them (tools/build_site.sh).
STEPS = [
    (
        "Keep",
        "The published data of Glottolog and WALS is kept exactly as published, with its"
        " version, address and license.",
    ),
    (
        "Bring into one table",
        "Python scripts convert the records of both into Lang Log's one shape. Records with"
        " the same Glottocode become one record, and WALS languages Glottolog lacks stay as"
        " records of their own. Every value keeps its source.",
    ),
    (
        "Leave out groups",
        "Catalogue groups such as sign languages, pidgins and unclassifiable languages are"
        " taken out of the tree, and their members move under their nearest real ancestor.",
    ),
    (
        "Check",
        "On every build, every record is checked against the data shape, and the left-out"
        " groups are checked to stay out.",
    ),
    (
        "Make the pages",
        "For every checked record, one frame is filled with its values to write its page,"
        " and the pages are published with the downloadable data.",
    ),
]
NAMES = (
    "Names",
    "The English names used in page addresses come from Wikidata. Names in each interface"
    " language come from Unicode CLDR, and from Wikidata where CLDR has none.",
)
# The sources the steps read, and the ones the names come from (names, not translated).
SOURCES = ["Glottolog", "WALS"]
NAME_SOURCES = ["Wikidata", "CLDR"]


def box(content, extra=""):
    return f'<div class="data-flow-box{extra}">{content}</div>'


def data_flow(up):
    """The heading, the drawing and the list. `up` is the path from the page to the root.
    The drawing repeats the list, so screen readers skip it."""
    arrow = f'<span class="data-flow-arrow">{symbol("to")}</span>'
    parts = [
        '<div class="data-flow-python notranslate"><span>Python</span></div>',
        '<div class="data-flow-sources notranslate">' + "".join(box(s) for s in SOURCES) + "</div>",
    ]
    for i, (name, _) in enumerate(STEPS, 1):
        parts.append(arrow)
        parts.append(box(f'<span class="data-flow-number">{i}</span><span>{name}</span>'))
    parts.append(arrow)
    parts.append(
        box(
            '<svg class="logo" role="img" aria-label="LANG LOG">'
            f'<use href="{up}logo.svg#logo"/></svg>',
            " data-flow-site",
        )
    )
    parts.append(
        '<div class="data-flow-names">'
        + box("<br>".join(NAME_SOURCES), " notranslate")
        + f'<div class="data-flow-line"><span>{NAMES[0]}</span>{symbol("to")}</div></div>'
    )
    drawing = f'<div class="data-flow" aria-hidden="true">{"".join(parts)}</div>'
    steps = "".join(f"<li><strong>{name}</strong> {text}</li>" for name, text in STEPS)
    return (
        f"<h3>{HEADING}</h3>{drawing}"
        f'<ol class="data-flow-steps">{steps}</ol>'
        f"<p><strong>{NAMES[0]}</strong> {NAMES[1]}</p>"
    )
