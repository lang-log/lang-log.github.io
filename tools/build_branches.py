"""Split the atlas data into one branch per top-level record, for the page server's database.

A record page lists the branch below its record (dist/components/tree/tree.js). The whole atlas
(dist/data/atlas.json, about 6 MB) is more than a page needs, so this script writes, for every
top-level Glottolog record, the part of the atlas that its pages read:

- the Glottolog records of that branch;
- the other sources' trees attached in the branch (anchors), with their records, assertions and
  pages (source-paths.json), and any Glottolog record they reach, with its ancestors and their
  siblings;
- the assertions of other sources that place a record of the branch (the "N sources" mark), and
  which of its records have conflicts (1 for each, not the list of conflicts).

Each branch has the shape of dist/data/atlas.json, so AtlasData rebuilds it with the same code
(dist/atlas-data.js), plus "sourcePaths". The branch is named by the first segment of its pages'
addresses (dist/<segment>/), which a page reads from its own address.

The branches go into the D1 database of the page server (.claude/rules/server.md) as
build/branches.sql, cut into parts that fit one SQL statement; server/pages.mjs answers
/data/branches/<segment>.json from it. Nothing here is served as a file.

Run after tools/split_data.py and tools/build_paths.py.
"""

import json
from collections import deque

from locations import BUILD, DIST

OUT = BUILD / "branches.sql"
# The table made by server/migrations/0001_branches.sql, which server/pages.mjs reads.
TABLE = "branch_parts"
# D1 refuses an SQL statement over 100,000 bytes; a part leaves room for the rest of the INSERT
# and for quotes doubled in the SQL string.
PART_CHARS = 40_000
# Unified keys that dist/components/tree/tree.js reads (otherAssertions becomes assertions
# and placements in AtlasData).
UNIFIED_KEYS = ("sources", "anchors", "extraNodes", "conflictIndex", "otherAssertions")


def root_segments(roots):
    """{top-level Glottocode: first segment of its pages' address}, from the built record pages."""
    out = {}
    for f in DIST.glob("*/record.json"):
        record_id = json.loads(f.read_text(encoding="utf-8"))["id"]
        if record_id in roots:
            out[record_id] = f.parent.name
    missing = roots - set(out)
    if missing:
        raise ValueError("No record page for top-level records: " + ", ".join(sorted(missing)))
    return out


def branch(atlas, root, source_paths, index, segments):
    ids, cols = atlas["ids"], atlas["columns"]
    u = atlas["unified"]
    parent = index["parent"]
    keep = set(index["members"][root])

    # Other sources' trees attached in the branch, and everything they reach.
    by_source, placing = index["by_source"], index["placing"]
    todo = deque(
        (a["source"], a["root"]) for i in index["members"][root] for a in u["anchors"].get(i, [])
    )
    seen, extra, assertions = set(todo), set(), []
    while todo:
        sid, node = todo.popleft()
        if node in u["extraNodes"]:
            extra.add(node)
        for e in by_source.get((sid, node), []):
            assertions.append(e)
            if (sid, e["child"]) not in seen:
                seen.add((sid, e["child"]))
                todo.append((sid, e["child"]))
    reached = {node for _, node in seen}
    # Glottolog records reached through another source, with their ancestors and the siblings
    # their URLs are worked out among.
    for node in reached:
        while node in parent and node not in keep:
            keep.add(node)
            p = parent[node]
            if p is None:
                break
            keep.update(index["children"].get(p, []))
            node = p
    # dist/lineage-paths.js works out a top-level record's segment among all top-level records,
    # which a branch leaves out; its URL name is that segment instead, which slugs to itself.
    tops = [i for i in atlas["roots"] if i in keep]
    url_names = {i: v for i, v in index["url_names"].items() if i in keep}
    url_names.update({i: segments[i] for i in tops})
    for i in index["members"][root]:
        assertions.extend(placing.get(i, []))
    assertions = list({id(e): e for e in assertions}.values())
    order = sorted(assertions, key=lambda e: index["position"][id(e)])

    rows = [k for k, i in enumerate(ids) if i in keep]
    new = {k: n for n, k in enumerate(rows)}
    columns = {}
    for field, values in cols.items():
        picked = [values[k] for k in rows]
        if field == "parent":
            picked = [new.get(v, -1) if v >= 0 else -1 for v in picked]
        columns[field] = picked
    shown = keep | extra
    return {
        **{
            k: v
            for k, v in atlas.items()
            if k not in ("ids", "columns", "nativeNames", "urlNames", "unified", "roots")
        },
        "roots": tops,
        "ids": [ids[k] for k in rows],
        "columns": columns,
        "nativeNames": {
            str(new[int(k)]): v for k, v in atlas["nativeNames"].items() if int(k) in new
        },
        "urlNames": {str(new[index["row"][i]]): v for i, v in url_names.items()},
        "unified": {
            "sources": u["sources"],
            "anchors": {i: a for i, a in u["anchors"].items() if i in keep},
            "extraNodes": {i: u["extraNodes"][i] for i in sorted(extra)},
            # The tree only marks a record that has conflicts; it does not list them.
            "conflictIndex": {i: 1 for i in u["conflictIndex"] if i in shown},
            "otherAssertions": order,
        },
        "sourcePaths": {i: source_paths[i] for i in sorted(extra) if i in source_paths},
    }


def indexes(atlas):
    ids, cols = atlas["ids"], atlas["columns"]
    parent = {i: (ids[p] if p >= 0 else None) for i, p in zip(ids, cols["parent"], strict=True)}
    children = {}
    for i, p in parent.items():
        if p is not None:
            children.setdefault(p, []).append(i)
    top = {}
    for i in ids:
        r = i
        while parent[r] is not None:
            r = parent[r]
        top[i] = r
    members = {}
    for i, r in top.items():
        members.setdefault(r, set()).add(i)
    by_source, placing = {}, {}
    other = atlas["unified"]["otherAssertions"]
    for e in other:
        if e.get("parent"):
            by_source.setdefault((e["source"], e["parent"]), []).append(e)
        placing.setdefault(e["child"], []).append(e)
    return {
        "row": {i: k for k, i in enumerate(ids)},
        "url_names": {ids[int(k)]: v for k, v in atlas["urlNames"].items()},
        "parent": parent,
        "children": children,
        "members": members,
        "by_source": by_source,
        "placing": placing,
        # Each assertion's place in the atlas, so a branch keeps the atlas order.
        "position": {id(e): n for n, e in enumerate(other)},
    }


def sql_text(s):
    return "'" + s.replace("'", "''") + "'"


def main():
    atlas = json.loads((DIST / "data" / "atlas.json").read_text(encoding="utf-8"))
    source_paths = json.loads((DIST / "source-paths.json").read_text(encoding="utf-8"))
    atlas["unified"] = {k: atlas["unified"][k] for k in UNIFIED_KEYS}
    index = indexes(atlas)
    segments = root_segments(set(atlas["roots"]))
    lines = [f"DELETE FROM {TABLE};"]
    largest = (0, "")
    for root in atlas["roots"]:
        text = json.dumps(
            branch(atlas, root, source_paths, index, segments),
            ensure_ascii=False,
            separators=(",", ":"),
        )
        largest = max(largest, (len(text.encode()), segments[root]))
        for part, start in enumerate(range(0, len(text), PART_CHARS)):
            lines.append(
                f"INSERT INTO {TABLE} (segment, part, data) VALUES "
                f"({sql_text(segments[root])}, {part}, {sql_text(text[start : start + PART_CHARS])});"
            )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(
        f"Wrote {OUT.relative_to(BUILD.parent)}: {len(atlas['roots'])} branches in {len(lines) - 1} parts,"
        f" largest {largest[1]} ({largest[0]:,} bytes)"
    )


if __name__ == "__main__":
    main()
