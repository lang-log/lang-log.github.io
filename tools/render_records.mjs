// Writes the record pages into dist/: for every record.json that tools/build_paths.py wrote,
// an index.html beside it, put together by tools/components/record_page.mjs from the record's
// values and the frame (build/record-frame.json), and the catalog pages
// (build/catalog-pages.json). The page server (server/worker.mjs) writes the same pages on
// request; the build writes them for the checks, the previews, the offline ZIPs and the apps.
//
// Usage: node tools/render_records.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { recordPage } from './components/record_page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const BUILD = path.join(ROOT, 'build');

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const frame = readJson(path.join(BUILD, 'record-frame.json'));

let written = 0;
for (const entry of fs.readdirSync(DIST, { recursive: true, withFileTypes: true })) {
  if (entry.name !== 'record.json' || !entry.isFile()) continue;
  const dir = entry.parentPath;
  const rel = path.relative(DIST, dir).split(path.sep).join('/');
  const values = readJson(path.join(dir, 'record.json')).page;
  fs.writeFileSync(path.join(dir, 'index.html'), recordPage(frame, rel, values));
  written += 1;
}
for (const [rel, values] of Object.entries(readJson(path.join(BUILD, 'catalog-pages.json')))) {
  fs.mkdirSync(path.join(DIST, rel), { recursive: true });
  fs.writeFileSync(path.join(DIST, rel, 'index.html'), recordPage(frame, rel, values));
  written += 1;
}
console.log(`Wrote ${written} record pages under dist/`);
