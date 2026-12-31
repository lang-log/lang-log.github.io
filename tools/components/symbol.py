"""A symbol next to text (dist/components/symbol/): an SVG drawing from dist/symbols/, never a
character (research-aide design rules, look-symbols-svg). Scripts that build markup write the
same <span>."""

from html import escape


def symbol(name):
    """The symbol <name> (a file dist/symbols/<name>.svg), hidden from screen readers: the text
    next to it says what it means."""
    return f'<span class="symbol symbol-{escape(name)}" aria-hidden="true"></span>'
