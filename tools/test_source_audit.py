"""tools/source_audit.py finds unregistered, missing and unused source files on a
small source-data folder made for the test."""

import json
import tempfile
import unittest
from pathlib import Path

from source_audit import audit


def write(root, path, text=""):
    target = root / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8")


class SourceAuditTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = self.root = Path(self.tmp.name)
        sources = {"sources": [{"id": "a", "files": ["a.csv", "gone.csv"]}]}
        write(root, "sources.json", json.dumps(sources))
        write(root, "signs-and-scripts/input-provenance.json", json.dumps({"urls": {"b.txt": ""}}))
        write(root, "signs-and-scripts/b.txt")
        manifest = [{"repo": "study", "path": "cldf/trees.csv", "sha": ""}]
        write(root, "phlorest/manifest.json", json.dumps(manifest))
        write(root, "phlorest/study/trees.csv")
        write(root, "a.csv")
        write(root, "stray.json")

    def tearDown(self):
        self.tmp.cleanup()

    def test_audit(self):
        data = {
            "sources": {"used": {}, "unused": {}},
            "nodes": {"x": {"aliases": [{"provider": "used"}]}},
            "files": [],
        }
        code = 'open("a.csv"); open("b.txt"); open("manifest.json"); open("trees.csv")'
        result = audit(self.root, data, code)
        self.assertEqual(result["unregistered"], ["stray.json"])
        self.assertEqual(result["missing"], ["gone.csv"])
        self.assertEqual(
            result["not_named_in_code"], ["signs-and-scripts/input-provenance.json", "sources.json"]
        )
        self.assertEqual(result["uncited_sources"], ["unused"])


if __name__ == "__main__":
    unittest.main()
