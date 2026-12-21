# Read-only API and MCP server

How Lang Log's data is offered to programs: `docs/api.md` (the API) and `docs/mcp.md` (the MCP server). Here, the rules:

- Both are read-only and cost nothing to run (the owner's choice): the API is static JSON on GitHub Pages under `/api/v1/`, built by `tools/build_api.py` (run by `tools/build_site.sh`, not committed); the MCP server is one Cloudflare Worker on the free plan, `mcp/worker.mjs`, that only reads the API. Sign-in, writing and the learning features belong to the separate backend, never to these.
- The API adds only what the published files lack (finding a record by id or name); a record is its `languoid.json` and a feature its `features/<id>.json`. Never copy them into `/api/v1/`.
- `/api/v1/` changes only by adding fields or files; a removal or rename starts `/api/v2/` beside it. The API, the MCP tools and any later npm or Python library use the same names.
- No file keyed by ISO 639-3 codes (`license.md`): clients find a code by search.
- Folding and keys are written twice, in `tools/build_api.py` and `mcp/worker.mjs` (two languages); both are tested against `mcp/fold-cases.json` (`tools/test_build_api.py`, `mcp/worker.test.mjs`). Change all three together.
- The MCP server has no dependencies and fetches only `https://lang-log.com/` (`SITE`) and the fixed Grew-match and GitHub addresses in `mcp/corpora.mjs`, never an address from a request. Every result carries the page `url` and the license of every source it uses. It refuses requests from web pages (`Origin`), and gives a missing record or a refused corpus search as a tool error, never a crash.
- Corpus examples (the owner's choice: every Universal Dependencies treebank, through Grew-match): `find_corpora` and `search_examples` pass the caller's Grew request to Grew-match and return the match counts, a few sentences and each treebank's license. Lang Log stores no corpus text. Only treebank ids from Grew-match's own corpus list are sent; treebanks are asked one after another, at most `MAX_CORPORA` per call, because Grew-match is a shared research service with no documented API (`mcp/corpora.mjs` follows its own page's calls).
- `.github/workflows/mcp.yml` deploys it with the token in the `mcp` environment (only "Workers Scripts / Edit"); never give that token to another workflow, and never reuse the Pages or DNS token for it.
- A new tool, argument or API file updates `docs/mcp.md` or `docs/api.md` and the tests in the same pull request.
