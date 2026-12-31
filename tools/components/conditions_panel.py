"""The conditions panel of the explorer (dist/components/conditions-panel/), run by
dist/components/explorer/explorer.js."""

# The two steps of the panel, in order: (id of the tab, the label). Step 1 narrows the
# languages with conditions, step 2 chooses how the map is coloured (the owner's request:
# a step display instead of one long menu). Their numbers are drawn by the stylesheet, so
# each interface language writes them in its own digits.
STEPS = (("step-filter", "Filter"), ("step-colour", "Colour"))


def step_tabs():
    """The step display: one tab per step, joined by a line. Step 1 is open at first;
    dist/components/explorer/explorer.js switches them."""
    tabs = []
    for i, (tab, label) in enumerate(STEPS):
        first = i == 0
        tabs.append(
            f'<button type="button" role="tab" id="{tab}" class="wm-step" '
            f'aria-controls="{tab}-panel" aria-selected="{str(first).lower()}" '
            f'tabindex="{0 if first else -1}">{label}</button>'
        )
    return '<div class="wm-steps" role="tablist">' + "".join(tabs) + "</div>"


def conditions_html(total):
    """The conditions panel. It is in the first paint, so nothing moves when the data
    arrives; dist/components/conditions-panel/conditions-panel.css hides it when scripts are off. The count line starts with
    every language (`total`), the sentence dist/components/explorer/explorer.js apply() writes with no
    conditions."""
    filter_tab, colour_tab = (tab for tab, _ in STEPS)
    return (
        '<div class="explore-filter wm-legend">'
        f'<p id="count" class="wm-count">Showing {total} of {total} languages</p>'
        + step_tabs()
        + f'<div id="{filter_tab}-panel" class="wm-step-panel" role="tabpanel" aria-labelledby="{filter_tab}">'
        '<div id="conditions"></div>'
        # Shown by dist/components/explorer/explorer.js once there are two conditions; empty = AND / OR as set.
        '<label class="wm-min" hidden>Minimum number of conditions to match '
        '<input type="number" id="min-match" min="1" step="1" inputmode="numeric"></label>'
        '<button type="button" id="add-condition" class="wm-add">+ Add condition</button></div>'
        f'<div id="{colour_tab}-panel" class="wm-step-panel" role="tabpanel" aria-labelledby="{colour_tab}" hidden>'
        '<div id="colour-slot"></div></div></div>'
    )
