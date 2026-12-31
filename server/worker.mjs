// The page server of lang-log.com: a Cloudflare Worker with the built site as its static
// assets (wrangler.jsonc, .claude/rules/server.md). Cloudflare serves every file of the site
// straight from the assets, without this script. Only an address with no file runs it: a record
// page, which it writes on request from the record's values (its record.json) and the one frame
// (build/record-frame.json), with tools/components/record_page.mjs, the same code the build
// runs (server/pages.mjs). Anything else gets the site's 404 page.

import FRAME from '../build/record-frame.json' with { type: 'json' };
import { pages } from './pages.mjs';

// Its pages' trees read their branch from its database (server/pages.mjs).
export default { fetch: pages({ ...FRAME, branches: 'server' }) };
