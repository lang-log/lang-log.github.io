# Read-only API

Lang Log's data can be read by programs as static JSON files under `https://lang-log.com/api/v1/`. There is no server: the files are built with the site by `tools/build_api.py` and published on GitHub Pages with it. The MCP server (`mcp.md`) and any later library read the same files.

## Files

| Path                         | Contents                                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/index.json`         | The API version, the number of records, the address of every part below (as templates with `{key}`, `{path}`, `{id}`), and the title, version, license and address of every source    |
| `/api/v1/records/<key>.json` | Every record whose id starts with `<key>`: its name, level, path, ISO 639-3 code, ancestors (root first, `[id, name]`) and children (`[id, name, level]`), in the tree its page shows |
| `/api/v1/search/<key>.json`  | Every record with a word that starts with `<key>`, as rows of `search_fields` in the index; `text` holds every recorded name, the id and the ISO code, folded                         |
| `/<path>/languoid.json`      | One record, with every value and its source (`schema/languoid.schema.json`, served at `/schema/languoid.schema.json`)                                                                 |
| `/features/index.json`       | The feature catalogue, with the number of records per value                                                                                                                           |
| `/features/<id>.json`        | One feature and the value of every record that has it, as rows `[id, value]`                                                                                                          |
| `/signs-and-scripts.json`    | The sign languages and writing systems, with their sources                                                                                                                            |

## Keys and folding

- Text is folded before it is compared: Unicode NFKD, combining marks removed, lower case. A word is a run of letters and digits.
- `<key>` is the first two characters (`key_chars` in the index) of a folded id or word, each written as its hexadecimal code point, joined by `-`: `ja` is `6a-61`, `日本` is `65e5-672c`.
- To find a record by id, read `records/<key of the id>.json`. To search, read `search/<key of the first word>.json` and keep the rows where every word of the query starts a word of `text`. An ISO 639-3 code is found the same way, by search (there is no file keyed by ISO codes: their terms do not allow a product to redistribute the code set, `.claude/rules/license.md`).
- `tools/build_api.py` and `mcp/langlog.mjs` follow the same rules; `mcp/fold-cases.json` holds the cases both are tested against.

## Versions

`/api/v1/` changes only by adding fields or files. Removing or renaming one starts `/api/v2/`, and `/api/v1/` stays published beside it for a while.

## Licenses

Lang Log's own data is "All rights reserved" (`LICENSE`); every value from a source keeps that source's license, given in the index's `sources`. D-PLACE values are CC BY-NC 4.0 and LinguaMeta values CC BY-SA 4.0.
