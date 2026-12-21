# MCP server

Lang Log's MCP server lets AI assistants read Lang Log's data. It is `mcp/worker.mjs`, a Cloudflare Worker that answers every call by reading the read-only API (`api.md`), and corpus searches by asking Grew-match (`mcp/corpora.mjs`); it keeps no data of its own, writes nothing and needs no sign-in.

- Address: `https://mcp.lang-log.com/mcp` (MCP Streamable HTTP, stateless, one JSON answer per POST; protocol versions `2025-11-25`, `2025-06-18` and `2025-03-26`).
- Every tool is read-only. Every result carries the record's page address (`url`) and the license of each source it uses.

## Tools

| Tool                       | Arguments                                | Result                                                                  |
| -------------------------- | ---------------------------------------- | ----------------------------------------------------------------------- |
| `search_languoids`         | `query`, `limit?`                        | Records whose names, id or ISO code match: id, name, level, family, url |
| `get_languoid`             | `id` (Glottocode, `source:id`, ISO code) | The record's `languoid.json`, its url and its sources' licenses         |
| `get_lineage`              | `id`                                     | Ancestors (root first) and direct children                              |
| `list_features`            | `area?`                                  | Features, their values and the number of records per value              |
| `find_by_feature`          | `feature`, `values?`, `limit?`           | Records with the feature, or with one of the values                     |
| `search_signs_and_scripts` | `query`, `domain?` (`sign`, `scripts`)   | Sign languages or writing systems whose names match                     |
| `get_sign_or_script`       | `domain`, `id`                           | The record and its sources' licenses                                    |
| `find_corpora`             | `language` (UD name, Glottocode, ISO)    | The language's Universal Dependencies treebanks that can be searched    |
| `search_examples`          | `corpora`, `request`, `limit?`           | Matches per treebank and in all, matching sentences, treebank licenses  |

## Corpus examples

`find_corpora` and `search_examples` answer requests such as "examples of Russian nouns that lose their case ending, and how many there are" from the Universal Dependencies treebanks of every language, searched with [Grew-match](https://universal.grew.fr/).

- The assistant turns the question into a [Grew request](https://grew.fr/doc/request/) in UD terms, for example `pattern { N [upos=NOUN, Case=Dat|Ins|Loc]; N.form = N.lemma }` (a noun in an oblique case whose form is its dictionary form), and picks treebanks from `find_corpora`.
- `search_examples` asks Grew-match for the number of matches in each treebank (`count`, and `total` for all of them), then for sentences (with the matched words) until `limit` (`DEFAULT_LIMIT` and `MAX_LIMIT` in `mcp/worker.mjs`). Each treebank comes with its license, read from the `License:` line of its README in the UniversalDependencies GitHub organisation, and a Grew-match address (`url`) that opens the same search in a browser.
- The treebanks are those of the newest UD release in Grew-match's corpus list (`grew_match_instances/universal.json` in grew-nlp/corpusbank). At most `MAX_CORPORA` treebanks per call, asked one after another.
- Grew-match has no documented API: `mcp/corpora.mjs` makes the same calls as Grew-match's own page (`count`, `search`, `more_results`). When Grew-match is down or refuses a request (such as a request with a syntax error), the tool answers with an error that says so.

## Security

- Requests with an `Origin` header (from a web page) get 403, GET gets 405, bodies over 16 KB get 413. The Worker fetches only `https://lang-log.com/`, Grew-match's server (`https://gmd-universal.grew.fr/`) and the corpus list and treebank READMEs on `raw.githubusercontent.com`, never an address from a request; a request names treebanks only by ids from the corpus list.
- The Worker runs on Cloudflare's free plan; past its daily request limit it answers with errors until the next day, with no charge.

## Deployment

`.github/workflows/mcp.yml` runs the tests and uploads `mcp/worker.mjs` as the Worker `lang-log-mcp` whenever `mcp/` changes on `main`, with the Cloudflare API (no npm package). Its token and account id live in the `mcp` environment, which only `main` may use:

- `CLOUDFLARE_WORKERS_TOKEN`: a token with only "Account / Workers Scripts / Edit".
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account id.

The custom domain `mcp.lang-log.com` is attached to the Worker once, by hand, in the Cloudflare dashboard, so the token needs no zone permission.
