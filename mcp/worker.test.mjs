// Tests of the MCP server (mcp/worker.mjs), run with `node --test mcp/worker.test.mjs` (quality.yml).
// They read a small set of API files written here, never the network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { CORPUS_LIST, GREW_SERVER, createGrew, plainText, udCorpora } from './corpora.mjs';
import { ENDPOINT, SITE, createReader, fold, key, respond, words } from './worker.mjs';

const cases = JSON.parse(fs.readFileSync(new URL('fold-cases.json', import.meta.url), 'utf-8'));

test('folds text as tools/build_api.py does', () => {
  for (const c of cases.cases) {
    assert.equal(fold(c.text), c.fold, c.text);
    assert.deepEqual(words(c.text), c.words, c.text);
    assert.equal(key(c.text, cases.key_chars), c.key, c.text);
  }
});

const index = {
  api_version: 1,
  key_chars: cases.key_chars,
  records: 'api/v1/records/{key}.json',
  search: 'api/v1/search/{key}.json',
  search_fields: ['id', 'name', 'level', 'path', 'iso', 'family', 'text'],
  languoid: '{path}/languoid.json',
  features: 'features/index.json',
  feature: 'features/{id}.json',
  signs_and_scripts: 'signs-and-scripts.json',
  sources: {
    glottolog: { title: 'Glottolog', license: 'CC BY 4.0' },
    wals: { title: 'WALS Online', license: 'CC BY 4.0' },
  },
};
const japanese = {
  name: 'Japanese',
  level: 'language',
  path: 'japonic/japanesic/japanese',
  iso: 'jpn',
  ancestors: [
    ['japo1237', 'Japonic'],
    ['japa1256', 'Japanesic'],
  ],
  children: [['tokyo123', 'Tokyo', 'dialect']],
};
const files = {
  'api/v1/index.json': index,
  [`api/v1/records/${key('ja', 2)}.json`]: { japa1256: { ...japanese, name: 'Japanesic' } },
  [`api/v1/records/${key('ni', 2)}.json`]: { nihn1234: japanese },
  [`api/v1/search/${key('ja', 2)}.json`]: [
    [
      'nihn1234',
      'Japanese',
      'language',
      'japonic/japanesic/japanese',
      'jpn',
      'Japonic',
      'japanese nihongo nihn1234 jpn',
    ],
    ['japa1256', 'Japanesic', 'family', 'japonic/japanesic', null, 'Japonic', 'japanesic japa1256'],
  ],
  [`api/v1/search/${key('jp', 2)}.json`]: [
    [
      'nihn1234',
      'Japanese',
      'language',
      'japonic/japanesic/japanese',
      'jpn',
      'Japonic',
      'japanese nihongo nihn1234 jpn',
    ],
  ],
  'japonic/japanesic/japanese/languoid.json': {
    id: 'nihn1234',
    name: 'Japanese',
    sources: { glottolog: '5.3' },
  },
  'features/index.json': {
    features: [
      {
        id: 'word-order',
        name: { en: 'Word order' },
        area: 'Word Order',
        values: [{ id: 'sov', name: { en: 'SOV' } }],
        mappings: [{ source: 'wals', feature: '81A', url: 'https://wals.info/feature/81A' }],
        counts: { sov: 1 },
      },
    ],
  },
  'features/word-order.json': {
    id: 'word-order',
    mappings: [{ source: 'wals', feature: '81A' }],
    languoids: [['nihn1234', 'sov']],
  },
  'signs-and-scripts.json': {
    nodes: {
      kana1234: {
        id: 'kana1234',
        name: 'Katakana',
        domain: 'scripts',
        aliases: [{ text: 'カタカナ', provider: 'x' }],
        sources: ['x'],
        iso: null,
      },
    },
    sources: { x: { title: 'X', license: 'CC0' } },
  },
};

const read = () =>
  createReader(async (url) => {
    assert.ok(url.startsWith(SITE));
    const value = files[url.slice(SITE.length)];
    return value === undefined ? null : JSON.stringify(value);
  });

let nextId = 1;
function post(body, headers = {}) {
  return new Request('https://mcp.example' + ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
// A corpus search that fails the test if a tool reaches it without being given one.
const noCorpora = {
  corpora: () => assert.fail('no corpus search expected'),
};
async function call(name, args, grew = noCorpora) {
  const response = await respond(
    post({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } }),
    read(),
    grew,
  );
  assert.equal(response.status, 200);
  return (await response.json()).result;
}

test('initializes with a protocol version it speaks', async () => {
  const response = await respond(
    post({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18' },
    }),
    read(),
  );
  const { result } = await response.json();
  assert.equal(result.protocolVersion, '2025-06-18');
  assert.ok(result.capabilities.tools);
});

test('lists read-only tools', async () => {
  const response = await respond(post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }), read());
  const { result } = await response.json();
  assert.ok(result.tools.length > 0);
  assert.ok(result.tools.every((t) => t.annotations.readOnlyHint));
});

test('searches by name and ISO code', async () => {
  const byName = (await call('search_languoids', { query: 'japanese' })).structuredContent;
  assert.equal(byName.results[0].id, 'nihn1234');
  assert.equal(byName.results[0].url, SITE + 'japonic/japanesic/japanese/');
  const byCode = (await call('search_languoids', { query: 'jpn' })).structuredContent;
  assert.deepEqual(
    byCode.results.map((r) => r.id),
    ['nihn1234'],
  );
});

test('gets a record by id and by ISO code, with the licenses of its sources', async () => {
  for (const id of ['nihn1234', 'jpn']) {
    const result = (await call('get_languoid', { id })).structuredContent;
    assert.equal(result.languoid.id, 'nihn1234');
    assert.equal(result.sources.glottolog.license, 'CC BY 4.0');
  }
});

test('reports an unknown id as a tool error', async () => {
  for (const id of ['none0000', '__proto__', 'constructor']) {
    assert.equal((await call('get_languoid', { id })).isError, true, id);
  }
  assert.equal(
    (await call('get_sign_or_script', { domain: 'scripts', id: '__proto__' })).isError,
    true,
  );
});

test('gives the lineage', async () => {
  const result = (await call('get_lineage', { id: 'nihn1234' })).structuredContent;
  assert.deepEqual(
    result.ancestors.map((a) => a.id),
    ['japo1237', 'japa1256'],
  );
  assert.equal(result.children[0].level, 'dialect');
});

test('lists features and finds records by value', async () => {
  const features = (await call('list_features', { area: 'word order' })).structuredContent;
  assert.equal(features.features[0].values[0].count, 1);
  const found = (await call('find_by_feature', { feature: 'word-order', values: ['sov'] }))
    .structuredContent;
  assert.deepEqual(
    found.results.map((r) => r.name),
    ['Japanese'],
  );
  const bad = await call('find_by_feature', { feature: '../secret' });
  assert.equal(bad.isError, true);
});

test('searches and gets signs and scripts', async () => {
  const found = (await call('search_signs_and_scripts', { query: 'カタカナ' })).structuredContent;
  assert.equal(found.results[0].id, 'kana1234');
  const record = (await call('get_sign_or_script', { domain: 'scripts', id: 'kana1234' }))
    .structuredContent;
  assert.equal(record.sources.x.license, 'CC0');
});

test('refuses browser pages, other methods and other paths', async () => {
  const fromPage = await respond(
    post({ jsonrpc: '2.0', id: 3, method: 'ping' }, { Origin: 'https://evil.example' }),
    read(),
  );
  assert.equal(fromPage.status, 403);
  assert.equal((await respond(new Request('https://mcp.example' + ENDPOINT), read())).status, 405);
  assert.equal(
    (await respond(new Request('https://mcp.example/other', { method: 'POST' }), read())).status,
    404,
  );
  assert.equal((await respond(post('{not json'), read())).status, 400);
});

test('accepts notifications without an answer', async () => {
  const response = await respond(
    post({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    read(),
  );
  assert.equal(response.status, 202);
});

// Grew-match's corpus list and server, as answered by its own page's calls (mcp/corpora.mjs).
const corpusList = [
  { id: 'Tutorial', corpora: ['UD_English-ParTUT@2.19'] },
  { id: 'UD 2.18', corpora: ['UD_Russian-GSD@2.18'] },
  {
    id: 'UD 2.19',
    corpora: [
      'UD_Russian-GSD@2.19',
      'UD_Russian-SynTagRus@2.19',
      'UD_Japanese-GSD@2.19',
      'UD_Ancient_Greek-PROIEL@2.19',
      'SUD_Russian-GSD@2.19',
    ],
  },
  { id: 'UD latest', corpora: ['UD_Russian-GSD@dev'] },
];
const matches = { 'UD_Russian-GSD@2.19': 2, 'UD_Russian-SynTagRus@2.19': 3 };

function fakeGrew() {
  const posts = [];
  const grew = createGrew({
    async getText(url) {
      if (url === CORPUS_LIST) return JSON.stringify(corpusList);
      if (url.includes('/UD_Russian-GSD/')) return '# Summary\n\nLicense: CC BY-SA 4.0\n';
      return null;
    },
    async post(url, body) {
      posts.push([url.slice(GREW_SERVER.length), body]);
      if (body.request !== undefined && !body.request.startsWith('pattern')) {
        return { status: 'ERROR', message: 'Syntax error' };
      }
      const n = matches[body.corpus] || 0;
      if (url.endsWith('count')) return { status: 'OK', data: { nb_solutions: n } };
      if (url.endsWith('search')) {
        assert.ok(body.display, 'Grew-match refuses a search without "display"');
        return {
          status: 'OK',
          data: { nb_solutions: n, status: 'complete', uuid: body.corpus, cluster_single: [] },
        };
      }
      const items = Array.from({ length: matches[body.uuid] }, (_, i) => ({
        sent_id: `${body.uuid}-${i}`,
        sentence: `Sentence <span class="highlight">w${i}</span> &#39;x&#39;`,
        meta: [{ key: 'text', value: `Sentence ${i}` }],
      }));
      return { status: 'OK', data: { items } };
    },
  });
  return { grew, posts };
}

test('turns Grew-match HTML into plain text', () => {
  assert.equal(
    plainText('<b>&#39;a&#39; &amp; &#x4E00; &lt;b&gt; &nbsp;</b>'),
    "'a' & 一 <b> &nbsp;",
  );
});

test('reads the newest UD release from the corpus list', () => {
  const corpora = udCorpora(corpusList);
  assert.deepEqual(
    corpora.map((c) => c.id),
    [
      'UD_Russian-GSD@2.19',
      'UD_Russian-SynTagRus@2.19',
      'UD_Japanese-GSD@2.19',
      'UD_Ancient_Greek-PROIEL@2.19',
    ],
  );
  assert.equal(corpora[3].language, 'Ancient Greek');
  assert.equal(corpora[3].repo, 'UD_Ancient_Greek-PROIEL');
});

test('finds the corpora of a language by name or by Lang Log id', async () => {
  const { grew } = fakeGrew();
  const russian = (await call('find_corpora', { language: 'russian' }, grew)).structuredContent;
  assert.deepEqual(
    russian.corpora.map((c) => c.treebank),
    ['GSD', 'SynTagRus'],
  );
  assert.ok(russian.corpora[0].url.startsWith('https://universal.grew.fr/?corpus=UD_Russian-GSD'));
  const greek = (await call('find_corpora', { language: 'Ancient Greek' }, grew)).structuredContent;
  assert.equal(greek.corpora[0].id, 'UD_Ancient_Greek-PROIEL@2.19');
  const japanese = (await call('find_corpora', { language: 'nihn1234' }, grew)).structuredContent;
  assert.equal(japanese.corpora[0].id, 'UD_Japanese-GSD@2.19');
  const none = await call('find_corpora', { language: 'Klingon' }, grew);
  assert.equal(none.isError, true);
  assert.match(none.content[0].text, /Russian/);
});

test('counts matches in each corpus and shows sentences up to the limit', async () => {
  const { grew, posts } = fakeGrew();
  const request = 'pattern { N [upos=NOUN, Case=Dat]; N.form = N.lemma }';
  const result = (
    await call(
      'search_examples',
      { corpora: ['UD_Russian-GSD@2.19', 'UD_Russian-SynTagRus@2.19'], request, limit: 3 },
      grew,
    )
  ).structuredContent;
  assert.equal(result.total, 5);
  assert.deepEqual(
    result.corpora.map((c) => [c.id, c.count, c.license]),
    [
      ['UD_Russian-GSD@2.19', 2, 'CC BY-SA 4.0'],
      ['UD_Russian-SynTagRus@2.19', 3, null],
    ],
  );
  assert.deepEqual(
    result.examples.map((e) => [e.corpus, e.text]),
    [
      ['UD_Russian-GSD@2.19', 'Sentence 0'],
      ['UD_Russian-GSD@2.19', 'Sentence 1'],
      ['UD_Russian-SynTagRus@2.19', 'Sentence 0'],
    ],
  );
  assert.deepEqual(result.examples[1].matched, ['w1']);
  assert.equal(new URL(result.corpora[0].url).searchParams.get('request'), request);
  // The corpora are asked one after another.
  assert.deepEqual(
    posts.map(([service]) => service),
    ['count', 'search', 'more_results', 'count', 'search', 'more_results'],
  );
});

test('gives corpus mistakes and refusals as tool errors', async () => {
  const { grew, posts } = fakeGrew();
  const request = 'pattern { N [upos=NOUN] }';
  const unknown = await call('search_examples', { corpora: ['UD_Klingon-X@2.19'], request }, grew);
  assert.equal(unknown.isError, true);
  const many = Array.from({ length: 11 }, (_, i) => `UD_Russian-GSD@${i}`);
  assert.equal((await call('search_examples', { corpora: many, request }, grew)).isError, true);
  assert.equal(posts.length, 0);
  const refused = await call(
    'search_examples',
    { corpora: ['UD_Russian-GSD@2.19'], request: 'N [upos=NOUN]' },
    grew,
  );
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /Syntax error/);
});

test('marks only the corpus tools as reaching outside Lang Log', async () => {
  const response = await respond(post({ jsonrpc: '2.0', id: 4, method: 'tools/list' }), read());
  const { result } = await response.json();
  const outside = result.tools.filter((t) => t.annotations.openWorldHint).map((t) => t.name);
  assert.deepEqual(outside, ['find_corpora', 'search_examples']);
});
