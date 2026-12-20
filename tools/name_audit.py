"""Count every English name Lang Log shows, by the categories in tools/name-audit.json.

The same built data always gives the same counts: every name is read from the
files the build writes (dist/data.json, dist/integrated.json and
dist/signs-and-scripts.json) and the groups Lang Log leaves out of the tree
(source-data/lang-log/not-languoids.json), and every category is a pattern or a
computation listed in the data file. Run it after tools/build_visual.py:

    python3 tools/name_audit.py            # writes dist/name-audit.json and name-audit-<n>.csv
    python3 tools/name_audit.py --summary  # also prints the counts

The output holds, for each category and each group of records, the number of
names and every matching name, so any count can be checked by hand; the words
of every name with their counts and categories; and, for Glottolog records, how
the name compares with the English name of Wikidata, WALS and CLDR. The
categories of dialect levels and of how names are formed also read where each
record sits in the tree of dist/data.json (tree()).

dist/name-audit-1.csv, name-audit-2.csv and so on list the same in full, one row
per name and category, so a spreadsheet can count it with its own formulas: the
category, the group, the record id, the name and, for a comparison, the other
source's name (CSV_HEADER, not written in the files). Each file holds at most
PART_ROWS rows, because a spreadsheet's import refuses a larger file. A
comparison's category is X, the source's number in SOURCES and the letter of
its kind in COMPARISONS (X1a: the Wikidata name is the same).
"""

import collections
import csv
import json
import re
import sys
import unicodedata

from locations import DIST, ROOT, SOURCE_DATA
from not_languoids import NOT_LANGUOIDS
from record_facts import cldr_code

RULES = json.loads((ROOT / "tools" / "name-audit.json").read_text(encoding="utf-8"))
LETTERS = RULES["letters"]
GROUPS = RULES["groups"]
CLICK_LETTERS = set("ǀǁǃǂʘ")
PAREN = re.compile(r"\(([^)]*)\)")
# How a name compares with another source's English name, from the closest to
# the farthest; the first that holds is the answer.
COMPARISONS = [
    "same",
    "diacritics only",
    "case only",
    "symbols or spaces only",
    "without the parentheses",
    "with language, dialect or varieties added",
    "different name",
]
# The sources whose English names are compared with Glottolog's, in the order
# of their comparison categories (X1, X2, X3).
SOURCES = ["wikidata", "wals", "cldr"]
CSV_HEADER = ["category", "group", "id", "name", "other name"]
# Rows per CSV file: Google Sheets' IMPORTDATA refused the whole list (about 3 MB)
# as too large; 10,000 rows are well under 1 MB.
PART_ROWS = 10_000


def read_csv(path, **kwargs):
    with open(path, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f, **kwargs))


def load(name):
    return json.loads((DIST / name).read_text(encoding="utf-8"))


def records():
    """Return [(group, record id, English name)] for every record Lang Log names."""
    glottolog = {r["ID"]: r for r in read_csv(SOURCE_DATA / "languages.csv")}
    out = []
    for rid, node in load("data.json")["nodes"].items():
        group = "sign" if node["modality"] == "signed" else node["level"]
        out.append((group, rid, glottolog[rid]["Name"]))
    for ids in NOT_LANGUOIDS.values():
        out += [("left-out group", rid, name) for rid, name in ids.items()]
    for rid, node in load("integrated.json")["extraNodes"].items():
        group = "typological only" if node["source"] == "wals" else "study tree"
        out.append((group, rid, node["name"]))
    for node in load("signs-and-scripts.json")["nodes"].values():
        if node["domain"] == "scripts":
            out.append(("script", node["id"], node["name"]))
        elif node["kind"] in ("manual-alphabet sample", "sample grouping", "study clade"):
            out.append(("manual alphabet", node["id"], node["name"]))
    unknown = {g for g, _, _ in out} - set(GROUPS)
    if unknown:
        sys.exit(f"name_audit: groups missing from name-audit.json: {sorted(unknown)}")
    return out


def tree():
    """{record id: (parent id, level, root id)} for every record in the tree."""
    return {
        rid: (node["parent"], node["level"], node["root"])
        for rid, node in load("data.json")["nodes"].items()
    }


class Context:
    """What the record categories need to know about all records at once."""

    def __init__(self, recs, places):
        self.places = places
        self.names = {rid: name for _, rid, name in recs}
        self.children = collections.defaultdict(list)
        for rid, (parent, _, _) in places.items():
            if parent:
                self.children[parent].append(rid)
        self.exact = collections.Counter(name for _, _, name in recs)
        folded = collections.defaultdict(set)
        for _, _, name in recs:
            folded[loose(name)].add(name)
        self.folded = folded
        self.language = {}
        self.depth = {}
        for rid, (parent, level, _) in places.items():
            if level != "dialect":
                continue
            depth = 1
            while parent and places[parent][1] == "dialect":
                parent = places[parent][0]
                depth += 1
            if parent and places[parent][1] == "language":
                self.language[rid] = parent
                self.depth[rid] = depth
        self.dialects = collections.defaultdict(list)
        for rid, language in self.language.items():
            self.dialects[language].append(rid)

    def level(self, rid):
        return self.places[rid][1] if rid in self.places else None

    def holds_language_word(self, rid):
        """Whether the dialect's name shares a word with its language's name."""
        ignore = set(RULES["language_word_ignore"])
        language = name_words(self.names[self.language[rid]]) - ignore
        return bool(language & name_words(self.names[rid]))


def name_words(name):
    return {w.lower() for w in re.findall(rf"[{LETTERS}]+", without_parentheses(name))}


def loose(name):
    """name without accents, case, symbols or spaces."""
    bare = "".join(c for c in unicodedata.normalize("NFD", name) if not unicodedata.combining(c))
    return re.sub(r"[\W_]+", "", bare.lower())


def pinyin_word():
    rule = RULES["pinyin"]
    syllable = "(?:{})?(?:{})".format(
        "|".join(sorted(rule["initials"], key=len, reverse=True)),
        "|".join(sorted(rule["finals"], key=len, reverse=True)),
    )
    endings = "|".join(rule["endings"])
    return re.compile(rf"^(?:{syllable})*(?:{endings})$")


def record_matcher(category, ctx):
    """Return a function (record id, name) -> bool for a category that needs the tree."""
    kind = category["kind"]
    if kind == "dialect-under-dialect":
        return lambda rid, _: (
            ctx.level(rid) == "dialect" and ctx.level(ctx.places[rid][0]) == "dialect"
        )
    if kind == "dialect-depth":
        return lambda rid, _: ctx.depth.get(rid, 0) >= category["min"]
    if kind == "dialect-with-dialects":
        return lambda rid, _: (
            ctx.level(rid) == "dialect"
            and any(ctx.level(c) == "dialect" for c in ctx.children[rid])
        )
    if kind == "language-mixed-depths":
        return lambda rid, _: len({ctx.depth[d] for d in ctx.dialects.get(rid, [])}) > 1
    if kind == "language-mixed-naming":
        return lambda rid, _: (
            len({ctx.holds_language_word(d) for d in ctx.dialects.get(rid, [])}) > 1
        )
    if kind == "dialect-without-language-word":
        most = category.get("max_words")
        return lambda rid, name: (
            rid in ctx.language
            and not ctx.holds_language_word(rid)
            and (
                most is None or len(re.findall(rf"[{LETTERS}]+", without_parentheses(name))) <= most
            )
        )
    if kind == "pinyin":
        word = pinyin_word()
        root = RULES["pinyin"]["root"]
        return lambda rid, name: (
            rid in ctx.places
            and ctx.places[rid][2] == root
            and any(word.match(w) for w in name_words(name))
        )
    if kind == "same-name":
        return lambda _, name: ctx.exact[name] > 1
    if kind == "near-name":
        return lambda _, name: len(ctx.folded[loose(name)]) > 1
    return None


def without_parentheses(name):
    return re.sub(r"\s*\([^)]*\)", "", name).strip()


def parenthesis_kind(inner):
    if inner == "Retired":
        return "retired"
    if re.search(r"\d", inner):
        if re.search(r"ca\.|century|BCE|B\.C\.|up to|to \d|\d{3,4}", inner):
            return "date"
        return "code"
    return "other"


def matcher(category, listed_symbols, stripped_counts):
    """Return a function name -> bool for one category of the data file."""
    if "pattern" in category:
        pattern = re.compile(category["pattern"])
        return lambda name: pattern.search(name) is not None
    if "words" in category:
        words = "|".join(map(re.escape, category["words"]))
        pattern = re.compile(rf"(?<![{LETTERS}])({words})(?![{LETTERS}])")
        ignore = re.compile(category["ignore"]) if "ignore" in category else None
        return lambda name: pattern.search(ignore.sub(" ", name) if ignore else name) is not None
    kind = category["kind"]
    if kind == "parenthesis":
        return lambda name: any(parenthesis_kind(i) == category["of"] for i in PAREN.findall(name))
    if kind == "parenthesis-collision":
        return lambda name: "(" in name and stripped_counts[without_parentheses(name)] > 1
    if kind == "unlisted-symbols":
        return lambda name: bool(unlisted_symbols(name, listed_symbols))
    if kind == "lower-case-word":
        # A word starts after the start of the name, a space, a hyphen or an en dash.
        return lambda name: any(
            unicodedata.category(w[0]) == "Ll" for w in re.split(r"[\s\-–]+", name) if w
        )
    if kind == "non-ascii-letters":
        return lambda name: any(
            ord(c) > 127 and unicodedata.category(c)[0] in "LM" and c not in CLICK_LETTERS
            for c in name
        )
    raise ValueError(f"unknown kind {kind!r} in {category['id']}")


def unlisted_symbols(name, listed):
    """The characters of name that are not letters, marks, spaces or listed symbols."""
    return {
        c
        for c in name
        if not unicodedata.category(c).startswith(("L", "M")) and c != " " and c not in listed
    }


def compare(name, other):
    def fold(s):
        return "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c))

    norm = loose

    if other == name:
        return "same"
    if fold(other) == fold(name):
        return "diacritics only"
    if other.lower() == name.lower():
        return "case only"
    if norm(other) == norm(name):
        return "symbols or spaces only"
    bare = without_parentheses(name)
    if norm(other) == norm(bare):
        return "without the parentheses"
    trimmed = re.sub(r"\s+(languages?|language family|dialects?|varieties)$", "", other, flags=re.I)
    if norm(trimmed) == norm(bare):
        return "with language, dialect or varieties added"
    return "different name"


def other_names():
    """{source: {Glottocode: English name}} for the sources compared with Glottolog."""
    wikidata = {}
    path = SOURCE_DATA / "wikidata" / "names.tsv"
    for r in read_csv(path, delimiter="\t"):
        item = int(r["item"][1:])
        # The item with the lowest number wins, as in tools/build_name_translations.py.
        if r["lang"] == "en" and (
            r["glottocode"] not in wikidata or item < wikidata[r["glottocode"]][0]
        ):
            wikidata[r["glottocode"]] = (item, r["label"])
    wals = {}
    for r in read_csv(SOURCE_DATA / "wals.csv"):
        if r["Glottocode"]:
            wals.setdefault(r["Glottocode"], r["Name"])
    cldr_path = SOURCE_DATA / "cldr" / "main" / "en" / "languages.json"
    cldr_names = json.loads(cldr_path.read_text(encoding="utf-8"))["main"]["en"][
        "localeDisplayNames"
    ]["languages"]
    cldr = {}
    for r in read_csv(SOURCE_DATA / "languages.csv"):
        code = r["ISO639P3code"]
        if code and cldr_code(code) in cldr_names:
            cldr[r["ID"]] = cldr_names[cldr_code(code)]
    return {
        "wikidata": {k: v for k, (_, v) in wikidata.items()},
        "wals": wals,
        "cldr": cldr,
    }


def comparison_id(source, kind):
    return f"X{SOURCES.index(source) + 1}{'abcdefg'[COMPARISONS.index(kind)]}"


def audit(recs, rows=None, places=None):
    """Count the names of recs. When rows is a list, also add one CSV row (CSV_HEADER)
    for every name in every category and every comparison. places is tree(): without
    it, no record is in the tree."""
    ctx = Context(recs, places or {})
    stripped_counts = collections.Counter(without_parentheses(n) for _, _, n in recs)
    listed = {c for s in RULES["sections"] for cat in s["categories"] for c in cat.get("chars", [])}
    categories = []
    for section in RULES["sections"]:
        tests = []
        for cat in section["categories"]:
            if cat.get("kind") == "none-of-section":
                others = list(tests)
                test = lambda name, others=others: not any(t(name) for t in others if t)  # noqa: E731
            else:
                test = record_matcher(cat, ctx) if "kind" in cat else None
                if test is None:
                    test = matcher(cat, listed, stripped_counts)
                else:
                    tests.append(None)
                    categories.append((section["id"], cat, test, True))
                    continue
            tests.append(test)
            categories.append((section["id"], cat, test, False))
    result = {
        "groups": {g: sum(1 for x, _, _ in recs if x == g) for g in GROUPS},
        "categories": [],
        "unlisted_symbols": {},
        "words": {},
        "comparisons": {},
    }
    for section, cat, test, by_record in categories:
        names = {g: [] for g in GROUPS}
        for group, rid, name in recs:
            if test(rid, name) if by_record else test(name):
                names[group].append(name)
                if rows is not None:
                    rows.append([cat["id"], group, rid, name, ""])
        result["categories"].append(
            {
                "id": cat["id"],
                "section": section,
                "label": cat["label"],
                "counts": {g: len(v) for g, v in names.items()},
                "names": names,
            }
        )
    symbols = collections.Counter()
    for _, _, name in recs:
        symbols.update(unlisted_symbols(name, listed))
    result["unlisted_symbols"] = dict(sorted(symbols.items()))
    wording = [(cat, test) for section, cat, test, _ in categories if section == "wording"]
    words = collections.Counter()
    for _, _, name in recs:
        words.update(set(re.findall(rf"[{LETTERS}]+", name)))
    for word, count in sorted(words.items(), key=lambda x: (-x[1], x[0])):
        result["words"][word] = {
            "names": count,
            "categories": [c["id"] for c, t in wording if c.get("kind") is None and t(word)],
        }
    sources = other_names()
    for source in SOURCES:
        table = sources[source]
        counts = {g: collections.Counter() for g in GROUPS}
        for group, rid, name in recs:
            if rid in table:
                kind = compare(name, table[rid])
                counts[group][kind] += 1
                if rows is not None:
                    rows.append([comparison_id(source, kind), group, rid, name, table[rid]])
        result["comparisons"][source] = {k: {g: counts[g][k] for g in GROUPS} for k in COMPARISONS}
    return result


def main():
    rows = []
    result = audit(records(), rows, tree())
    (DIST / "name-audit.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    for old in DIST.glob("name-audit-*.csv"):
        old.unlink()
    for start in range(0, len(rows), PART_ROWS):
        part = DIST / f"name-audit-{start // PART_ROWS + 1}.csv"
        with part.open("w", encoding="utf-8", newline="") as f:
            csv.writer(f).writerows(rows[start : start + PART_ROWS])
    if "--summary" in sys.argv:
        print("records", sum(result["groups"].values()), result["groups"])
        for c in result["categories"]:
            print(c["id"], sum(c["counts"].values()), c["label"])
        print("unlisted symbols", result["unlisted_symbols"])
        for source, kinds in result["comparisons"].items():
            print(source, {k: sum(v.values()) for k, v in kinds.items()})


if __name__ == "__main__":
    main()
