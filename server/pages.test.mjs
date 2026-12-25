// Tests of the page server's answers (server/pages.mjs), with a small frame and one record
// instead of the built site. Run: node --test server/
import assert from 'node:assert/strict';
import test from 'node:test';

import { pages } from './pages.mjs';

const FRAME = {
  page: '<!doctype html><title>{{title}}</title><a href="{{up}}">Top</a><main>{{main}}</main>',
  atlas:
    '<div data-base="{{up}}" data-root="{{root}}" data-src="{{src}}" data-branches="{{branches}}"></div>',
  branches: 'server',
  symbolOut: '<span class="symbol symbol-out"></span>',
  siteIcons: ['github'],
  landVersion: '?v=1',
  newTab: 'target="_blank" rel="noopener noreferrer"',
  headers: { 'X-Frame-Options': 'DENY' },
};

const RECORD = {
  kind: 'record',
  id: 'abcd1234',
  sid: 'glottolog',
  title: 'Abc & Def',
  name: 'Abc & Def',
  aliases: [],
  breadcrumb: { label: 'Glottolog', items: [['family', 'Family']] },
  langLogLineage: [],
  map: { name: 'Testish', own: true, main: [[1, 2, 'abcd1234']], context: [] },
  treeInViews: false,
  codes: {
    id: 'abcd1234',
    glottolog: true,
    glottologNames: ['Testish'],
    walsNames: [],
    source: '',
    iso: '',
    iso1: '',
    iso2b: '',
    registry: null,
    wals: [],
  },
  medium: { words: ['Spoken'], main: [], other: [] },
  classification: { rows: [], attached: [] },
  conflicts: [],
  debates: [],
  members: [],
  langLogMembers: [],
  place: { area: '', countries: [], point: '' },
  speakers: { speakers: '', societies: [], countries: [] },
  vitality: [],
  features: { plural: [], phonemes: [], wals: [] },
  records: { years: '', description: null },
  materials: {
    name: 'Abc & Def',
    level: 'language',
    iso: '',
    iso1: '',
    ud: '',
    ocr: { models: [], software: [] },
  },
  links: { id: 'abcd1234', glottolog: true, ext: null, wikidata: '' },
};

// The site's assets: one record and the 404 page.
const ENV = {
  ASSETS: {
    async fetch(url) {
      const files = {
        '/family/abc/record.json': JSON.stringify({ id: 'abcd1234', page: RECORD }),
        '/404.html': '<!doctype html><title>Not found</title>',
      };
      const body = files[new URL(url).pathname];
      return body ? new Response(body) : new Response('', { status: 404 });
    },
  },
};

// The database: the branch "family" in two parts, as tools/build_branches.py writes it.
const PARTS = { family: ['{"ids":["abcd', '1234"]}'] };
ENV.DB = {
  prepare(sql) {
    assert.match(sql, /FROM branch_parts WHERE segment = \? ORDER BY part/);
    return {
      bind: (segment) => ({
        all: async () => ({ results: (PARTS[segment] || []).map((data) => ({ data })) }),
      }),
    };
  },
};

const handle = pages(FRAME);
const get = (path, method = 'GET') =>
  handle(new Request('https://lang-log.com' + path, { method }), ENV);

test('a record page is written from its values and the frame', async () => {
  const res = await get('/family/abc/');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
  const html = await res.text();
  assert.match(html, /<title>Abc &amp; Def<\/title>/);
  assert.match(html, /<a href="\.\.\/\.\.\/">Top<\/a>/);
  assert.match(html, /<h1>Abc &amp; Def<\/h1>/);
  assert.match(html, /<a href="\.\.\/\.\.\/family\/">Family<\/a>/);
  assert.match(html, /data-root="abcd1234"/);
  assert.match(html, /data-branches="server"/);
});

test('an address without the closing slash is sent to the one with it', async () => {
  const res = await get('/family/abc?q=1');
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('Location'), 'https://lang-log.com/family/abc/?q=1');
});

test('an address with no record gets the 404 page', async () => {
  for (const path of [
    '/family/none/',
    '/family/none',
    '/Family/abc/',
    '/family/../abc/x',
    '/x.html',
  ]) {
    const res = await get(path);
    assert.equal(res.status, 404, path);
    assert.match(await res.text(), /Not found/);
  }
});

test('HEAD gets the headers only, and other methods are refused', async () => {
  const head = await get('/family/abc/', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const post = await get('/family/abc/', 'POST');
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('Allow'), 'GET, HEAD');
});

test('a branch is answered from its parts in the database', async () => {
  const res = await get('/data/branches/family.json');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'application/json; charset=utf-8');
  assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
  assert.deepEqual(await res.json(), { ids: ['abcd1234'] });
});

test('a branch that is not in the database, or a bad name, is not found', async () => {
  for (const path of ['/data/branches/none.json', '/data/branches/Family.json']) {
    const res = await get(path);
    assert.equal(res.status, 404, path);
  }
  const { DB, ...withoutDB } = ENV;
  assert.ok(DB);
  const res = await handle(
    new Request('https://lang-log.com/data/branches/family.json'),
    withoutDB,
  );
  assert.equal(res.status, 404);
});
