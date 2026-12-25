// Tests of the MCP server (mcp/worker.mjs and the modules it imports), run with
// `node --test mcp/worker.test.mjs` (quality.yml). They read a small set of API files written
// here and a fake Grew-match, never the network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { CORPUS_LIST, GREW_SERVER, createGrew, plainText, udCorpora } from './corpora.mjs';
import { SITE, createReader, fold, key, words } from './langlog.mjs';
import { ENDPOINT, MODERN_VERSIONS, respond } from './worker.mjs';

const cases = JSON.parse(fs.readFileSync(new URL('fold-cases.json', import.meta.url), 'utf-8'));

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

test('folds text as tools/build_api.py does', () => {
  for (const c of cases.cases) {
    assert.equal(fold(c.text), c.fold, c.text);
    assert.deepEqual(words(c.text), c.words, c.text);
    assert.equal(key(c.text, cases.key_chars), c.key, c.text);
  }
});

const read = () =>
  createReader(async (url) => {
    assert.ok(url.startsWith(SITE));
    const value = files[url.slice(SITE.length)];
    return value === undefined ? null : JSON.stringify(value);
  });

const VERSION = MODERN_VERSIONS[0];
const META = 'io.modelcontextprotocol/';
const NAMED = { 'tools/call': 'name', 'resources/read': 'uri', 'prompts/get': 'name' };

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

// A request of the current protocol: version and capabilities in _meta, mirrored in headers.
function modernRequest(method, params = {}, headers = {}) {
  const named = NAMED[method] ? { 'Mcp-Name': params[NAMED[method]] } : {};
  return post(
    {
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        ...params,
        _meta: { [`${META}protocolVersion`]: VERSION, [`${META}clientCapabilities`]: {} },
      },
    },
    { 'MCP-Protocol-Version': VERSION, 'Mcp-Method': method, ...named, ...headers },
  );
}

// A corpus search that fails the test if a tool reaches it without being given one.
const noCorpora = {
  corpora: () => assert.fail('no corpus search expected'),
};

async function rpc(request, grew = noCorpora) {
  const response = await respond(request, read(), grew);
  return { status: response.status, ...(await response.json()) };
}

async function call(name, args, grew = noCorpora) {
  const answer = await rpc(modernRequest('tools/call', { name, arguments: args }), grew);
  assert.equal(answer.status, 200);
  return answer.result;
}

test('answers the handshake of earlier clients', async () => {
  const init = await rpc(
    post({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18' },
    }),
  );
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.ok(init.result.capabilities.tools);
  assert.match(init.result.instructions, /query_corpus/);
  const list = await rpc(
    post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { 'MCP-Protocol-Version': '2025-06-18' }),
  );
  assert.ok(list.result.tools.length > 0);
  assert.equal(list.result.resultType, undefined);
  // A 2025-03-26 client sends no version header.
  const old = await rpc(post({ jsonrpc: '2.0', id: 3, method: 'ping' }));
  assert.deepEqual(old.result, {});
});

test('describes itself to current clients', async () => {
  const { status, result } = await rpc(modernRequest('server/discover'));
  assert.equal(status, 200);
  assert.equal(result.resultType, 'complete');
  assert.ok(result.supportedVersions.includes(VERSION));
  assert.ok(result.supportedVersions.includes('2025-11-25'));
  assert.ok(result.capabilities.tools && result.capabilities.prompts);
  assert.equal(result._meta[`${META}serverInfo`].name, 'lang-log');
  assert.ok(result.ttlMs > 0);
  assert.equal(result.cacheScope, 'public');
});

test('checks the version, the capabilities and the mirrored headers', async () => {
  const mismatch = await rpc(modernRequest('tools/list', {}, { 'Mcp-Method': 'prompts/list' }));
  assert.equal(mismatch.status, 400);
  assert.equal(mismatch.error.code, -32020);
  const noHeader = await rpc(modernRequest('tools/list', {}, { 'MCP-Protocol-Version': '' }));
  assert.equal(noHeader.error.code, -32020);
  const wrongName = await rpc(
    modernRequest('tools/call', { name: 'get_languoid', arguments: {} }, { 'Mcp-Name': 'x' }),
  );
  assert.equal(wrongName.error.code, -32020);
  const encoded = await rpc(
    modernRequest(
      'tools/call',
      { name: 'get_languoid', arguments: { id: 'nihn1234' } },
      { 'Mcp-Name': `=?base64?${btoa('get_languoid')}?=` },
    ),
  );
  assert.equal(encoded.status, 200);

  const future = post(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {
        _meta: { [`${META}protocolVersion`]: '2099-01-01', [`${META}clientCapabilities`]: {} },
      },
    },
    { 'MCP-Protocol-Version': '2099-01-01', 'Mcp-Method': 'tools/list' },
  );
  const unsupported = await rpc(future);
  assert.equal(unsupported.status, 400);
  assert.equal(unsupported.error.code, -32022);
  assert.equal(unsupported.error.data.requested, '2099-01-01');
  assert.ok(unsupported.error.data.supported.includes(VERSION));

  const noCaps = post(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: { _meta: { [`${META}protocolVersion`]: VERSION } },
    },
    { 'MCP-Protocol-Version': VERSION, 'Mcp-Method': 'tools/list' },
  );
  const missing = await rpc(noCaps);
  assert.equal(missing.status, 400);
  assert.equal(missing.error.code, -32602);

  // A current client that left _meta out.
  const bare = await rpc(
    post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'MCP-Protocol-Version': VERSION }),
  );
  assert.equal(bare.status, 400);
  assert.equal(bare.error.code, -32602);

  const unknown = await rpc(modernRequest('sampling/createMessage'));
  assert.equal(unknown.status, 404);
  assert.equal(unknown.error.code, -32601);
});

test('lists every tool in a fixed order, with schemas and hints', async () => {
  const { result } = await rpc(modernRequest('tools/list'));
  assert.deepEqual(
    result.tools.map((t) => t.name),
    [
      'search_languoids',
      'get_languoid',
      'search_signs_and_scripts',
      'get_sign_or_script',
      'list_features',
      'find_by_feature',
      'find_corpora',
      'query_corpus',
    ],
  );
  for (const tool of result.tools) {
    assert.equal(tool.inputSchema.type, 'object', tool.name);
    assert.equal(tool.outputSchema.type, 'object', tool.name);
    assert.equal(tool.annotations.readOnlyHint, true, tool.name);
  }
  const outside = result.tools.filter((t) => t.annotations.openWorldHint).map((t) => t.name);
  assert.deepEqual(outside, ['find_corpora', 'query_corpus']);
  assert.ok(result.ttlMs > 0);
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

test('pages long results with a cursor', async () => {
  const first = (await call('search_languoids', { query: 'ja', limit: 1 })).structuredContent;
  assert.equal(first.total, 2);
  assert.equal(first.results.length, 1);
  assert.ok(first.nextCursor);
  const second = (
    await call('search_languoids', { query: 'ja', limit: 1, cursor: first.nextCursor })
  ).structuredContent;
  assert.equal(second.results.length, 1);
  assert.notEqual(second.results[0].id, first.results[0].id);
  assert.equal(second.nextCursor, null);
  const bad = await call('search_languoids', { query: 'ja', cursor: 'not a cursor' });
  assert.equal(bad.isError, true);
});

test('gets a record by id and by ISO code, with its place in the tree and its sources', async () => {
  for (const id of ['nihn1234', 'jpn']) {
    const result = await call('get_languoid', { id });
    const data = result.structuredContent;
    assert.equal(data.languoid.id, 'nihn1234');
    assert.equal(data.sources.glottolog.license, 'CC BY 4.0');
    assert.deepEqual(
      data.ancestors.map((a) => a.id),
      ['japo1237', 'japa1256'],
    );
    assert.equal(data.children[0].level, 'dialect');
    const link = result.content.find((c) => c.type === 'resource_link');
    assert.equal(link.uri, 'lang-log://languoid/nihn1234');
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
  assert.equal((await call('get_languoid', {})).isError, true);
  const unknown = await rpc(modernRequest('tools/call', { name: 'get_lineage', arguments: {} }));
  assert.equal(unknown.error.code, -32602);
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

test('offers the records as resources', async () => {
  const listed = (await rpc(modernRequest('resources/list'))).result;
  assert.deepEqual(
    listed.resources.map((r) => r.uri),
    ['lang-log://features'],
  );
  const templates = (await rpc(modernRequest('resources/templates/list'))).result;
  assert.ok(templates.resourceTemplates.some((t) => t.uriTemplate.includes('languoid/{id}')));
  const record = (await rpc(modernRequest('resources/read', { uri: 'lang-log://languoid/jpn' })))
    .result;
  assert.equal(JSON.parse(record.contents[0].text).languoid.id, 'nihn1234');
  assert.ok(record.ttlMs > 0);
  const script = (
    await rpc(
      modernRequest('resources/read', { uri: 'lang-log://signs-and-scripts/scripts/kana1234' }),
    )
  ).result;
  assert.equal(JSON.parse(script.contents[0].text).record.name, 'Katakana');
  const missing = await rpc(modernRequest('resources/read', { uri: 'lang-log://languoid/x0' }));
  assert.equal(missing.error.code, -32602);
  const legacy = await rpc(
    post(
      { jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'lang-log://nothing' } },
      { 'MCP-Protocol-Version': '2025-11-25' },
    ),
  );
  assert.equal(legacy.error.code, -32002);
});

test('gives the corpus prompt and completes its language', async () => {
  const listed = (await rpc(modernRequest('prompts/list'))).result;
  assert.equal(listed.prompts[0].name, 'corpus_evidence');
  const prompt = (
    await rpc(
      modernRequest('prompts/get', {
        name: 'corpus_evidence',
        arguments: { language: 'Russian', phenomenon: 'nouns without case endings' },
      }),
    )
  ).result;
  assert.match(prompt.messages[0].content.text, /Russian: nouns without case endings/);
  assert.match(prompt.messages[0].content.text, /query_corpus/);
  const missing = await rpc(
    modernRequest('prompts/get', { name: 'corpus_evidence', arguments: { language: 'Russian' } }),
  );
  assert.equal(missing.error.code, -32602);
  const { grew } = fakeGrew();
  const done = (
    await rpc(
      modernRequest('completion/complete', {
        ref: { type: 'ref/prompt', name: 'corpus_evidence' },
        argument: { name: 'language', value: 'an' },
      }),
      grew,
    )
  ).result;
  assert.deepEqual(done.completion.values, ['Ancient Greek']);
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
  assert.equal((await respond(post('[]'), read())).status, 400);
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
const GSD = 'UD_Russian-GSD@2.19';
const SYNTAGRUS = 'UD_Russian-SynTagRus@2.19';
const matches = { [GSD]: 2, [SYNTAGRUS]: 3 };
const sizes = {
  [GSD]: 1000,
  [SYNTAGRUS]: 3000,
  'UD_Japanese-GSD@2.19': 500,
  'UD_Ancient_Greek-PROIEL@2.19': 200,
};
const lemmas = {
  [GSD]: [{ value: 'км', size: 2 }],
  [SYNTAGRUS]: [
    { value: 'г', size: 2 },
    { value: 'км', size: 1 },
  ],
};
const kept = { [GSD]: [1, 1], [SYNTAGRUS]: [0, 3] };

function fakeGrew() {
  const posts = [];
  const grew = createGrew({
    async getText(url) {
      if (url === CORPUS_LIST) return JSON.stringify(corpusList);
      if (url.includes('/UD_Russian-GSD/')) return '# Summary\n\nLicense: CC BY-SA 4.0\n';
      return null;
    },
    async post(url, body) {
      const service = url.slice(GREW_SERVER.length);
      posts.push([service, body]);
      if (body.request !== undefined && !body.request.startsWith('pattern')) {
        return { status: 'ERROR', message: 'Syntax error' };
      }
      if (service === 'count_multi') {
        assert.equal(body.request, 'pattern { X [] }');
        return {
          status: 'OK',
          data: { cluster_array: body.corpus_list.map((c) => ({ value: c, size: sizes[c] })) },
        };
      }
      const n = matches[body.corpus] || 0;
      if (service === 'count') {
        const data = { nb_solutions: n };
        if (body.clust.clust1_key) data.cluster_array = lemmas[body.corpus] || [];
        if (body.clust.clust1_whether) {
          const [yes, no] = kept[body.corpus] || [0, 0];
          data.cluster_array = [
            { value: 'Yes', size: yes },
            { value: 'No', size: no },
          ];
        }
        return { status: 'OK', data };
      }
      if (service === 'search') {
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
    [GSD, SYNTAGRUS, 'UD_Japanese-GSD@2.19', 'UD_Ancient_Greek-PROIEL@2.19'],
  );
  assert.equal(corpora[3].language, 'Ancient Greek');
  assert.equal(corpora[3].repo, 'UD_Ancient_Greek-PROIEL');
});

test('finds the corpora of several languages, by name or by Lang Log id', async () => {
  const { grew, posts } = fakeGrew();
  const result = (
    await call(
      'find_corpora',
      { languages: ['russian', 'Ancient Greek', 'nihn1234', 'Klingon'] },
      grew,
    )
  ).structuredContent;
  assert.deepEqual(
    result.languages.map((l) => [l.asked, l.language, l.corpora.map((c) => c.treebank)]),
    [
      ['russian', 'Russian', ['GSD', 'SynTagRus']],
      ['Ancient Greek', 'Ancient Greek', ['PROIEL']],
      ['nihn1234', 'Japanese', ['GSD']],
    ],
  );
  assert.deepEqual(result.not_found, ['Klingon']);
  assert.equal(result.languages[0].corpora[0].words, 1000);
  assert.ok(result.languages[0].corpora[0].url.startsWith('https://universal.grew.fr/?corpus='));
  // The sizes of all treebanks come in one call.
  assert.deepEqual(
    posts.map(([service]) => service),
    ['count_multi'],
  );
  assert.equal((await call('find_corpora', { languages: [] }, grew)).isError, true);
  const many = { languages: ['a', 'b', 'c', 'd', 'e', 'f'] };
  assert.equal((await call('find_corpora', many, grew)).isError, true);
});

test('counts matches per treebank and per 10,000 words, with sentences up to the limit', async () => {
  const { grew, posts } = fakeGrew();
  const request = 'pattern { N [upos=NOUN, Case=Dat]; N.form = N.lemma }';
  const result = (
    await call('query_corpus', { corpora: [GSD, SYNTAGRUS], request, examples: 3 }, grew)
  ).structuredContent;
  assert.equal(result.total, 5);
  assert.equal(result.per_10000_words, 12.5);
  assert.deepEqual(
    result.corpora.map((c) => [c.id, c.count, c.words, c.per_10000_words, c.license]),
    [
      [GSD, 2, 1000, 20, 'CC BY-SA 4.0'],
      [SYNTAGRUS, 3, 3000, 10, null],
    ],
  );
  assert.deepEqual(
    result.examples.map((e) => [e.corpus, e.text]),
    [
      [GSD, 'Sentence 0'],
      [GSD, 'Sentence 1'],
      [SYNTAGRUS, 'Sentence 0'],
    ],
  );
  assert.deepEqual(result.examples[1].matched, ['w1']);
  assert.equal(new URL(result.corpora[0].url).searchParams.get('request'), request);
  assert.equal(result.breakdown, undefined);
  assert.equal(result.proportion, undefined);
  // The treebanks are asked one after another.
  assert.deepEqual(
    posts.map(([service]) => service),
    ['count_multi', 'count', 'search', 'more_results', 'count', 'search', 'more_results'],
  );
});

test('breaks matches down by a key and gives the share that meets a condition', async () => {
  const { grew } = fakeGrew();
  const result = (
    await call(
      'query_corpus',
      {
        corpora: [GSD, SYNTAGRUS],
        request: 'pattern { N [upos=NOUN, Case=Dat] }',
        group_by: 'N.lemma',
        condition: 'N.form = N.lemma',
        examples: 0,
      },
      grew,
    )
  ).structuredContent;
  assert.deepEqual(result.breakdown, {
    by: 'N.lemma',
    values: [
      { value: 'км', count: 3 },
      { value: 'г', count: 2 },
    ],
    other: 0,
    distinct: 2,
  });
  assert.equal(result.proportion.matching, 1);
  assert.equal(result.proportion.not_matching, 4);
  assert.equal(result.proportion.share, 0.2);
  assert.deepEqual(
    result.proportion.by_corpus.map((c) => [c.corpus, c.share]),
    [
      [GSD, 0.5],
      [SYNTAGRUS, 0],
    ],
  );
  assert.deepEqual(result.examples, []);
});

test('gives corpus mistakes and refusals as tool errors', async () => {
  const { grew, posts } = fakeGrew();
  const request = 'pattern { N [upos=NOUN] }';
  const unknown = await call('query_corpus', { corpora: ['UD_Klingon-X@2.19'], request }, grew);
  assert.equal(unknown.isError, true);
  const many = Array.from({ length: 9 }, (_, i) => `UD_Russian-GSD@${i}`);
  assert.equal((await call('query_corpus', { corpora: many, request }, grew)).isError, true);
  const long = { corpora: [GSD], request: 'pattern { ' + 'x'.repeat(3000) + ' }' };
  assert.equal((await call('query_corpus', long, grew)).isError, true);
  assert.equal(posts.length, 0);
  const refused = await call('query_corpus', { corpora: [GSD], request: 'N [upos=NOUN]' }, grew);
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /Syntax error/);
});
