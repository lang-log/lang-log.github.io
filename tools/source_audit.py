"""Check that every file in source-data/ is listed in a source register, and that
every source the site lists is used.

The registers are source-data/sources.json (`files` of each source),
source-data/signs-and-scripts/input-provenance.json (`urls`, relative to its
folder), source-data/phlorest/manifest.json (one entry per repository file) and
the `files` list of dist/signs-and-scripts.json. Run it after
tools/build_visual.py:

    python3 tools/source_audit.py            # writes dist/source-audit.json
    python3 tools/source_audit.py --summary  # also prints what it found

The output lists the files no register names, the files a register names that
are missing, the registered files no script in tools/, dist/ or mcp/ names by
path or file name (a script may still read one by a pattern, such as
`run + ".nex"`, so check those by hand), and the
sources of dist/signs-and-scripts.json that no node, assertion, usage row or
study cites. It only reports; nothing fails the build.
"""

import json
import sys

from locations import DIST, ROOT, SOURCE_DATA

# The registers themselves are source data too.
REGISTERS = [
    "sources.json",
    "signs-and-scripts/input-provenance.json",
    "phlorest/manifest.json",
]
# Where the code that reads source data lives.
CODE_GLOBS = [("tools", "**/*.py"), ("tools", "**/*.js"), ("dist", "**/*.js"), ("mcp", "*.mjs")]
# Generated or third-party code that never names a source file.
CODE_SKIP = ("dist/i18n", "dist/data", "node_modules")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def on_disk(root):
    return sorted(
        str(p.relative_to(root)) for p in root.rglob("*") if p.is_file() and p.name != ".DS_Store"
    )


def registered(root, signs_and_scripts):
    """{path relative to source-data: [registers that name it]}"""
    names = {}

    def add(path, register):
        names.setdefault(path, []).append(register)

    for path in REGISTERS:
        add(path, "register")
    for source in read_json(root / "sources.json")["sources"]:
        for path in source.get("files", []):
            add(path, f"sources.json:{source['id']}")
    for path in read_json(root / "signs-and-scripts" / "input-provenance.json")["urls"]:
        add(f"signs-and-scripts/{path}", "input-provenance.json")
    for entry in read_json(root / "phlorest" / "manifest.json"):
        # Each repository's files are kept flat, without the repository's folders.
        name = entry["path"].rsplit("/", 1)[-1]
        add(f"phlorest/{entry['repo']}/{name}", "phlorest/manifest.json")
    for entry in signs_and_scripts.get("files", []):
        add(entry["path"].removeprefix("source-data/"), "signs-and-scripts.json:files")
    return names


def code_text(root):
    texts = []
    for folder, pattern in CODE_GLOBS:
        for path in sorted((root / folder).glob(pattern)):
            rel = str(path.relative_to(root))
            if rel.startswith(CODE_SKIP) or path.name == "source_audit.py":
                continue
            texts.append(path.read_text(encoding="utf-8", errors="replace"))
    return "\n".join(texts)


def named_in_code(path, code):
    """True when the code names the file by its path, its folder and name, or its name."""
    parts = path.split("/")
    candidates = {path, parts[-1]}
    if len(parts) > 1:
        candidates.add("/".join(parts[-2:]))
    return any(c in code for c in candidates)


def cited_sources(data):
    """Every value under a key `source` or `provider`, anywhere but in `sources`."""
    found = set()

    def walk(value):
        if isinstance(value, dict):
            for key, item in value.items():
                if key in ("source", "provider") and isinstance(item, str):
                    found.add(item)
                elif key in ("sources", "providers") and isinstance(item, list):
                    found.update(x for x in item if isinstance(x, str))
                else:
                    walk(item)
        elif isinstance(value, list):
            for item in value:
                walk(item)

    walk({k: v for k, v in data.items() if k != "sources"})
    return found


def audit(root, signs_and_scripts, code):
    files = on_disk(root)
    names = registered(root, signs_and_scripts)
    cited = cited_sources(signs_and_scripts)
    return {
        "files": len(files),
        "unregistered": [p for p in files if p not in names],
        "missing": sorted(p for p in names if not (root / p).is_file()),
        "not_named_in_code": [p for p in files if p in names and not named_in_code(p, code)],
        "uncited_sources": sorted(s for s in signs_and_scripts["sources"] if s not in cited),
    }


def main():
    result = audit(SOURCE_DATA, read_json(DIST / "signs-and-scripts.json"), code_text(ROOT))
    (DIST / "source-audit.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    if "--summary" in sys.argv:
        print("files in source-data", result["files"])
        for key in ("unregistered", "missing", "not_named_in_code", "uncited_sources"):
            print(f"{key} {len(result[key])}")
            for item in result[key]:
                print("  " + item)


if __name__ == "__main__":
    main()
