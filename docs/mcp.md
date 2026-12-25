# MCP server

Lang Log's MCP server lets AI assistants read Lang Log's data and search corpora for real usage. It is a Cloudflare Worker that answers every call by reading the read-only API (`api.md`), and corpus searches by asking Grew-match; it keeps no data of its own, writes nothing and needs no sign-in.

- Address: `https://mcp.lang-log.com/mcp` (MCP Streamable HTTP, stateless, one JSON answer per POST).
- Every tool is read-only. Every result carries the page address (`url`) of what it shows and the license of each source it uses.

## Files

- `mcp/worker.mjs`: the protocol only: versions, the checks every request gets, and the dispatch to the parts below.
- `mcp/langlog.mjs`: the tools and resources that read Lang Log's own data.
- `mcp/corpora.mjs`: the corpus tools and the `corpus_evidence` prompt.
- `mcp/args.mjs`: what every tool shares: the error a caller can fix, required arguments, result limits and pages.

## The questions it answers

Every question is about one of four things, and for each there is a tool that finds and a tool that gives detail or counts. The same granularity on every branch: a finding tool takes words or names and gives a list; a detail tool takes ids from that list.

| About                              | Find                       | Detail or count      |
| ---------------------------------- | -------------------------- | -------------------- |
| Languages, dialects and families   | `search_languoids`         | `get_languoid`       |
| Sign languages and writing systems | `search_signs_and_scripts` | `get_sign_or_script` |
| Typological features               | `list_features`            | `find_by_feature`    |
| Real usage in corpora              | `find_corpora`             | `query_corpus`       |

## Tools

| Tool                       | Arguments                                                    | Result                                                                                            |
| -------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `search_languoids`         | `query`, `limit?`, `cursor?`                                 | Records whose names, id or ISO code match: id, name, level, family, url                           |
| `get_languoid`             | `id` (Glottocode, `source:id`, ISO code)                     | The record's `languoid.json`, its ancestors (root first) and children, url, sources' licenses     |
| `search_signs_and_scripts` | `query`, `domain?` (`sign`, `scripts`), `limit?`, `cursor?`  | Sign languages or writing systems whose names match                                               |
| `get_sign_or_script`       | `domain`, `id`                                               | The record and its sources' licenses                                                              |
| `list_features`            | `area?`                                                      | Features, their values and the number of records per value                                        |
| `find_by_feature`          | `feature`, `values?`, `limit?`, `cursor?`                    | Records with the feature, or with one of the values                                               |
| `find_corpora`             | `languages` (1 to `MAX_LANGUAGES` names or codes)            | Each language's Universal Dependencies treebanks with their size in words; `not_found`            |
| `query_corpus`             | `corpora`, `request`, `group_by?`, `condition?`, `examples?` | Matches per treebank and in all, per 10,000 words, breakdown, share, sentences, treebank licenses |

- Every tool has an `outputSchema`, and every result comes as `structuredContent` and as the same JSON in a text block. `get_languoid` and `get_sign_or_script` also give a `resource_link` to the same record as a resource.
- Lists give `total` and at most `limit` results (`DEFAULT_LIMIT`, `MAX_LIMIT` in `mcp/args.mjs`); `nextCursor`, when not null, gives the next page.
- A mistake the caller can fix (a missing argument, an unknown id, a request Grew-match refuses) is a result with `isError`, so the assistant can read it and try again. Hints: `readOnlyHint` and `idempotentHint` on every tool; `openWorldHint` only on the corpus tools, which reach Grew-match.

## Corpus searches

`find_corpora` and `query_corpus` answer questions about real usage in any language that has a Universal Dependencies treebank, searched with [Grew-match](https://universal.grew.fr/). The assistant writes a [Grew request](https://grew.fr/doc/request/) in UD terms; the server never interprets the question itself.

- What to look for: anything a Grew request can say: a word or lemma, a part of speech, a morphological feature (`Case=Dat`), a dependency (`V -[nsubj]-> N`), word order (`N << V`), sentence metadata (`global { ... }`), or a mix.
- What comes back: examples (`examples`, 0 to `MAX_EXAMPLES`, from all treebanks together, with the matched words), counts per treebank and in all, the frequency per 10,000 words (from each treebank's size), a breakdown by any key (`group_by`, such as `N.lemma` or `N.Case`; the `MAX_BREAKDOWN` most frequent values, the rest summed as `other`), and the share of matches that meet a further condition (`condition`, such as `N.form = N.lemma`, overall and per treebank).
- Where: the treebanks of the newest UD release in Grew-match's corpus list (`grew_match_instances/universal.json` in grew-nlp/corpusbank), one or several languages at once. At most `MAX_CORPORA` treebanks per call, asked one after another.
- Each treebank comes with its license, read from the `License:` line of its README in the UniversalDependencies GitHub organisation, and a Grew-match address (`url`) that opens the same search in a browser.
- Grew-match has no documented API: `mcp/corpora.mjs` makes the same calls as Grew-match's own page (`count`, `count_multi`, `search`, `more_results`). When Grew-match is down or refuses a request, the tool answers with an error that says so.

## Resources, prompt and completion

- Resources: `lang-log://features` (every feature), and the templates `lang-log://languoid/{id}`, `lang-log://signs-and-scripts/{domain}/{id}` and `lang-log://feature/{id}`, which give the same data as the tools.
- Prompt `corpus_evidence` (`language`, `phenomenon`): the steps from a question to `find_corpora` and `query_corpus`, and what the answer should cite. Its `language` argument is completed from the UD language names.

## Protocol

- Current clients (protocol `2026-07-28`): no handshake; every request carries `io.modelcontextprotocol/protocolVersion` and `io.modelcontextprotocol/clientCapabilities` in `_meta`, and the headers `MCP-Protocol-Version`, `Mcp-Method` and, for `tools/call`, `resources/read` and `prompts/get`, `Mcp-Name` (plain, or `=?base64?...?=`). A header that does not match the body gets HTTP 400 and error `-32020`; an unknown version gets 400 and `-32022` with the supported versions; missing `_meta` fields get 400 and `-32602`; an unknown method gets 404 and `-32601`. `server/discover` gives the versions, capabilities and instructions. Every result has `resultType: "complete"` and the server's name in `_meta`; lists and resource reads carry `ttlMs` and `cacheScope`.
- Earlier clients (`2025-11-25`, `2025-06-18`, `2025-03-26`): `initialize` first, then the same methods; a request without `MCP-Protocol-Version` is taken as `2025-03-26`. A missing resource is error `-32002` for them, `-32602` for current clients.
- Methods: `server/discover`, `initialize`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/templates/list`, `resources/read`, `prompts/list`, `prompts/get`, `completion/complete`. Nothing is pushed to the client: no subscriptions, sampling, elicitation or logging.

## Security

- Requests with an `Origin` header (from a web page) get 403, GET gets 405, bodies over 16 KB get 413. The Worker fetches only `https://lang-log.com/`, Grew-match's server (`https://gmd-universal.grew.fr/`) and the corpus list and treebank READMEs on `raw.githubusercontent.com`, never an address from a request; a request names treebanks only by ids from the corpus list.
- The Worker runs on Cloudflare's free plan; past its daily request limit it answers with errors until the next day, with no charge.

## Deployment

`.github/workflows/mcp.yml` runs the tests and uploads the modules in `mcp/` as the Worker `lang-log-mcp` whenever `mcp/` changes on `main`, with the Cloudflare API (no npm package). Its token and account id live in the `mcp` environment, which only `main` may use:

- `CLOUDFLARE_WORKERS_TOKEN`: a token with only "Account / Workers Scripts / Edit".
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account id.

The custom domain `mcp.lang-log.com` is attached to the Worker once, by hand, in the Cloudflare dashboard, so the token needs no zone permission.
