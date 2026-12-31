"""fold(), words() and key() in tools/build_api.py give the cases of mcp/fold-cases.json,
which the MCP server's own test (mcp/worker.test.mjs) checks against its copy of the rules (mcp/langlog.mjs)."""

import json
import unittest

from build_api import KEY_CHARS, fold, key, words
from locations import ROOT

CASES = json.loads((ROOT / "mcp" / "fold-cases.json").read_text(encoding="utf-8"))


class FoldTest(unittest.TestCase):
    def test_key_chars(self):
        self.assertEqual(CASES["key_chars"], KEY_CHARS)

    def test_cases(self):
        for case in CASES["cases"]:
            with self.subTest(text=case["text"]):
                self.assertEqual(fold(case["text"]), case["fold"])
                self.assertEqual(words(case["text"]), case["words"])
                self.assertEqual(key(case["text"]), case["key"])


if __name__ == "__main__":
    unittest.main()
