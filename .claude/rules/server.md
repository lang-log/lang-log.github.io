# Page server

The owner's decision: record pages are one frame filled with each record's values, with no framework, and the filling happens on the server, so search engines and AI assistants still get the whole page without running JavaScript.

## How a record page is made

- `tools/build_paths.py` writes each record's values under `page` in its `record.json`, and the frame (header, footer, the parts every record page shares, the security headers) to `build/record-frame.json`. It writes no record markup.
- `recordPage()` in `tools/components/record_page.mjs` fills the frame with the values. It is the only code that writes a record page: the build runs it for every record (`tools/render_records.mjs`), and the page server runs it for each request. Never write record markup anywhere else.
- `record_page.mjs` and the components it calls are plain modules with no Node.js or Worker imports, so the same file runs in both.

## The page server

- `server/worker.mjs` is a Cloudflare Worker (`wrangler.jsonc`, route `lang-log.com/*`). The site's files are its static assets, served without running the Worker; the Worker runs only when no file matches (`not_found_handling: none`).
- `server/pages.mjs` answers: a record path (`/<slug>/.../`) gets the page filled from that folder's `record.json`; the same path without the closing slash is redirected (301) to it; anything else gets `404.html` with status 404. Only `GET` and `HEAD` (405 otherwise). Every answer carries `LIVE_HEADERS` (`tools/security_policy.py`) through the frame; files get the same headers from `dist/_headers`.
- `tools/server_assets.py` turns the built `dist/` into the upload: it removes each record's `index.html` (the server writes it) and writes `dist/_headers`. Run it only right before `wrangler deploy`.
- `/data/branches/<segment>.json` is the branch of one top-level record (`<segment>` is the first part of its pages' addresses), for a record page's tree: `server/pages.mjs` joins its parts from the D1 database `lang-log-atlas` (binding `DB`, table in `server/migrations/`). `tools/build_branches.py` (run by `tools/build_site.sh`) cuts each branch out of `dist/data/atlas.json` into `build/branches.sql`. A branch that is not there is a 404.
- The database is the owner's decision, so a record page reads only its own branch instead of the whole atlas. It holds only what the build already wrote; the build stays the source, and the database is rewritten on every deployment. Only the pages the Worker writes ask for a branch (`data-branches="server"`, set in `server/worker.mjs`); the built pages, on GitHub Pages and in previews, load the whole atlas, and so does `tree.js` when the branch does not come, so the tree never depends on the database.
- `lang-log.com/auth/*` (`lang-log/lang-log-backend`) is a more specific route and keeps going to its own Worker.

## Plan

- The Cloudflare account is on the free Workers plan (the owner's decision). The free plan allows 20,000 static asset files per Worker version, and the upload (`tools/server_assets.py` prints its count) holds far more, so the page server is not deployed: the owner leaves the environment `server` unset, and GitHub Pages serves the full pages. Deploying it needs Workers Paid (100,000 files) or fewer files, both the owner's decision.

## Deploying

- `pages.yml` job `server` deploys `main` after `quality`, with `npx wrangler deploy`, then applies `server/migrations/` and rewrites the branches with `build/branches.sql` (one row per part, which `tools/build_branches.py` prints; it must stay well inside D1's free daily writes). It reads `CLOUDFLARE_SERVER_TOKEN` (only "Account / Workers Scripts / Edit", "Account / D1 / Edit" and "Zone / Workers Routes / Edit" for `lang-log.com`) and `CLOUDFLARE_ACCOUNT_ID` from the environment `server`, which only the default branch may use. Without them it leaves a notice and deploys nothing. Never reuse the Pages, DNS or backend tokens.
- The GitHub Pages deployment stays as it is and publishes the full pages that `tools/render_records.mjs` writes; it is what answers when the Worker is not in front.

## Checks

- `npm run test:server` (`server/pages.test.mjs`, in `npm run check` and the `server` job of `quality.yml`) covers the answers above.
- When a record page changes, the build and the server change together, because both call `recordPage()`; compare a few pages from `wrangler dev` with the built files when the server code changes.
