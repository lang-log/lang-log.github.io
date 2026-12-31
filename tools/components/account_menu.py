"""The account menu (dist/components/account-menu/): its script tag.

The tag carries the live site's address (SITE_URL), so the script asks the sign-in
backend only on the live site, never on a pull request preview or a local copy, where
there is no backend and the request would fail.
"""

from html import escape

from components import script
from site_brand import SITE_URL


def account_menu_script(up=""):
    """The <script> tag of the account menu, for a page `up` folders below the root."""
    return script("account-menu", up, f' data-site="{escape(SITE_URL)}"')
