"""tools/name_audit.py sorts names into the categories of tools/name-audit.json
the same way every time, and counts every name exactly once per category."""

import unittest

from name_audit import (
    COMPARISONS,
    CSV_HEADER,
    GROUPS,
    RULES,
    SOURCES,
    audit,
    compare,
    comparison_id,
    without_parentheses,
)

ALL_IDS = [c["id"] for s in RULES["sections"] for c in s["categories"]]

# (group, record id, name) -> the categories the name must be in.
CASES = [
    ("language", "a1", "Upper Sorbian", {"W09"}),
    ("dialect", "a2", "North-East Kyungsan", {"S01", "W05"}),
    ("language", "a3", "Kxʼa", {"C01"}),
    ("language", "a4", "!Xun", {"S13"}),
    ("language", "a5", "ǃXun", {"S14"}),
    ("language", "a6", "Mono (USA)", {"S03", "S04", "C04"}),
    ("language", "a7", "Mono (Retired)", {"S03", "S05"}),
    ("family", "a8", "Bantu, Narrow", {"S15"}),
    ("study tree", "a9", "Clade: Kyoto, Ōsaka …", {"S15", "S19", "S20", "C01", "W47"}),
    ("study tree", "a10", "S_Nku", {"S18"}),
    ("dialect", "a11", "ibn Sina", {"C02"}),
    ("family", "a12", "MayaProper", {"C03"}),
    ("sign", "a13", "Japanese Sign Language", {"W35"}),
    ("script", "a14", "Latin", {"W52"}),
]


class NameAuditTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.result = audit([(g, rid, name) for g, rid, name, _ in CASES])
        cls.by_id = {c["id"]: c for c in cls.result["categories"]}

    def test_every_category_once(self):
        self.assertEqual(sorted(ALL_IDS), sorted(self.by_id))
        self.assertEqual(len(ALL_IDS), len(set(ALL_IDS)))

    def test_groups(self):
        self.assertEqual(list(self.result["groups"]), GROUPS)
        self.assertEqual(sum(self.result["groups"].values()), len(CASES))

    def test_cases(self):
        for group, _, name, expected in CASES:
            with self.subTest(name=name):
                found = {i for i, c in self.by_id.items() if name in c["names"][group]}
                self.assertLessEqual(expected, found)

    def test_counts_match_names(self):
        for c in self.result["categories"]:
            for g in GROUPS:
                self.assertEqual(c["counts"][g], len(c["names"][g]))

    def test_no_unlisted_symbols(self):
        self.assertEqual(self.result["unlisted_symbols"], {})
        other = audit([("language", "b1", "A#B")])
        self.assertEqual(other["unlisted_symbols"], {"#": 1})
        self.assertEqual(
            sum({c["id"]: c for c in other["categories"]}["S25"]["counts"].values()), 1
        )

    def test_none_of_wording(self):
        wording = [
            c["id"] for s in RULES["sections"] if s["id"] == "wording" for c in s["categories"]
        ]
        last = wording[-1]
        for group, _, name, _ in CASES:
            hits = [i for i in wording[:-1] if name in self.by_id[i]["names"][group]]
            with self.subTest(name=name):
                self.assertEqual(name in self.by_id[last]["names"][group], not hits)

    def test_rows_match_counts(self):
        rows = []
        result = audit([(g, rid, name) for g, rid, name, _ in CASES], rows)
        self.assertTrue(all(len(r) == len(CSV_HEADER) for r in rows))
        for c in result["categories"]:
            for g in GROUPS:
                listed = [r[3] for r in rows if r[0] == c["id"] and r[1] == g]
                self.assertEqual(listed, c["names"][g])
        ids = {rid: name for _, rid, name, _ in CASES}
        self.assertTrue(all(ids[r[2]] == r[3] for r in rows))

    def test_comparison_ids(self):
        ids = [comparison_id(s, k) for s in SOURCES for k in COMPARISONS]
        self.assertEqual(ids[0], "X1a")
        self.assertEqual(ids[-1], f"X{len(SOURCES)}{'abcdefg'[len(COMPARISONS) - 1]}")
        self.assertEqual(len(ids), len(set(ids)))

    def test_same_result_twice(self):
        again = audit([(g, rid, name) for g, rid, name, _ in CASES])
        self.assertEqual(again, self.result)


# A small tree: family f1 > language l1 > dialects d1, d2 (> d3 > d4), and
# family sino1245 > language l2 (Pinghua) > dialect d5.
TREE_RECORDS = [
    ("family", "f1", "Kyoto-Osaka"),
    ("language", "l1", "Kansai Japanese"),
    ("dialect", "d1", "Kyoto Kansai"),
    ("dialect", "d2", "Banshu"),
    ("dialect", "d3", "Tajima Kansai"),
    ("dialect", "d4", "Mikata"),
    ("family", "sino1245", "Sino-Tibetan"),
    ("language", "l2", "Northern Pinghua"),
    ("dialect", "d5", "Kyoto Kansai"),
    ("dialect", "d6", "Kyóto kansai"),
]
PLACES = {
    "f1": (None, "family", "f1"),
    "l1": ("f1", "language", "f1"),
    "d1": ("l1", "dialect", "f1"),
    "d2": ("l1", "dialect", "f1"),
    "d3": ("d2", "dialect", "f1"),
    "d4": ("d3", "dialect", "f1"),
    "sino1245": (None, "family", "sino1245"),
    "l2": ("sino1245", "language", "sino1245"),
    "d5": ("l2", "dialect", "sino1245"),
    "d6": ("l2", "dialect", "sino1245"),
}
# Category -> the record ids it must hold, exactly.
TREE_CASES = {
    "H01": {"d3", "d4"},
    "H02": {"d4"},
    "H03": {"d2", "d3"},
    "H04": {"l1"},
    "H05": {"l1"},
    "F01": {"d2", "d4", "d5", "d6"},
    "F02": {"d2", "d4"},
    "F03": {"l2"},
    "F05": {"d1", "d5"},
    "F06": {"d1", "d5", "d6"},
}


class TreeTest(unittest.TestCase):
    def test_tree_categories(self):
        rows = []
        audit(TREE_RECORDS, rows, PLACES)
        for cat, expected in TREE_CASES.items():
            with self.subTest(category=cat):
                self.assertEqual({r[2] for r in rows if r[0] == cat}, expected)

    def test_no_tree(self):
        rows = []
        audit(TREE_RECORDS, rows)
        self.assertFalse([r for r in rows if r[0][0] == "H"])


class CompareTest(unittest.TestCase):
    def test_kinds(self):
        cases = [
            ("Ainu", "Ainu", "same"),
            ("Ainu", "Áinu", "diacritics only"),
            ("Ainu", "AINU", "case only"),
            ("Kxa", "Kx'a", "symbols or spaces only"),
            ("Mono (USA)", "Mono", "without the parentheses"),
            ("Ainu", "Ainu language", "with language, dialect or varieties added"),
            ("Ainu", "Aynu itak", "different name"),
        ]
        for name, other, kind in cases:
            with self.subTest(other=other):
                self.assertIn(kind, COMPARISONS)
                self.assertEqual(compare(name, other), kind)

    def test_without_parentheses(self):
        self.assertEqual(without_parentheses("Zura (DRC)"), "Zura")
        self.assertEqual(without_parentheses("Han (Simplified variant)"), "Han")


if __name__ == "__main__":
    unittest.main()
