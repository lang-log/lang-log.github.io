// Lang Log's MCP server: a Cloudflare Worker that answers MCP tool calls by reading the
// read-only API, the static JSON files under https://lang-log.com/api/v1/ (docs/api.md,
// written by tools/build_api.py), and corpus searches by asking Grew-match (mcp/corpora.mjs).
// It keeps no data of its own and writes nothing.
// Transport: MCP Streamable HTTP, stateless, one JSON response per POST (docs/mcp.md).

import { CorpusError, GREW_PAGE, corpusUrl, createGrew } from './corpora.mjs';

export const SITE = 'https://lang-log.com/';
const INDEX = 'api/v1/index.json';
export const ENDPOINT = '/mcp';
// Protocol versions this server speaks, newest first; a client asking for another gets the newest.
const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const SERVER_INFO = { name: 'lang-log', title: 'Lang Log', version: '1.0.0' };
// Largest request body read, in bytes: a tool call is a few hundred bytes.
const MAX_BODY_BYTES = 16384;
// Files kept in memory per Worker instance, so repeated calls fetch less.
const CACHE_ENTRIES = 64;
// Results per call: DEFAULT_LIMIT unless the caller asks for fewer or more, never above MAX_LIMIT
// (find_by_feature reads one record file per result, and a Worker may make 50 fetches per call).
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;
const DOMAINS = ['sign', 'scripts'];
// Corpora per search_examples call: each costs up to four fetches (count, search, results,
// license), within the 50 fetches a Worker may make per call.
const MAX_CORPORA = 10;
// Longest wait for Grew-match, in milliseconds; a search of a large treebank takes seconds.
const GREW_TIMEOUT_MS = 30000;

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
};

// Text folding and word keys: the same rules as fold(), words() and key() in tools/build_api.py
// (both are checked against mcp/fold-cases.json).
export function fold(text) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

export function words(text) {
  return fold(text).match(/[\p{L}\p{N}]+/gu) || [];
}

export function key(text, chars) {
  return Array.from(fold(text))
    .slice(0, chars)
    .map((c) => c.codePointAt(0).toString(16))
    .join('-');
}

class ToolError extends Error {}

export function createReader(fetchText) {
  const cache = new Map();
  return async function read(path) {
    if (cache.has(path)) return cache.get(path);
    const text = await fetchText(SITE + path);
    const value = text === null ? null : JSON.parse(text);
    if (cache.size >= CACHE_ENTRIES) cache.delete(cache.keys().next().value);
    cache.set(path, value);
    return value;
  };
}

const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, name) => values[name]);
const pageUrl = (path) => SITE + path + '/';
const limitOf = (value) =>
  Math.min(MAX_LIMIT, Math.max(1, Number.isInteger(value) ? value : DEFAULT_LIMIT));

function need(args, name) {
  const value = args[name];
  if (typeof value !== 'string' || !value.trim()) throw new ToolError(`"${name}" is required`);
  return value.trim();
}

function citeSources(index, ids) {
  return Object.fromEntries(
    ids.filter((id) => index.sources[id]).map((id) => [id, index.sources[id]]),
  );
}

async function recordOf(read, index, id) {
  const group = await read(fill(index.records, { key: key(id, index.key_chars) }));
  return group && Object.hasOwn(group, id) ? { id, ...group[id] } : null;
}

async function searchRows(read, index, query) {
  const terms = words(query).filter((w) => Array.from(w).length >= index.key_chars);
  if (!terms.length) {
    throw new ToolError(`"query" needs a word of at least ${index.key_chars} letters`);
  }
  const rows = (await read(fill(index.search, { key: key(terms[0], index.key_chars) }))) || [];
  const at = Object.fromEntries(index.search_fields.map((f, i) => [f, i]));
  return rows
    .map((row) => Object.fromEntries(index.search_fields.map((f) => [f, row[at[f]]])))
    .filter((row) => {
      const have = row.text.split(' ');
      return terms.every((t) => have.some((w) => w.startsWith(t)));
    });
}

function rank(row, query) {
  const name = fold(row.name);
  const q = fold(query.trim());
  if (name === q || row.id === q || row.iso === q) return 0;
  if (name.startsWith(q)) return 1;
  return 2;
}

async function resolve(read, index, id) {
  const record = await recordOf(read, index, id);
  if (record) return record;
  // An ISO 639-3 code: the records whose code it is (the API has no file keyed by ISO codes).
  if (/^[a-z]{3}$/.test(id)) {
    const rows = (await searchRows(read, index, id)).filter((row) => row.iso === id);
    if (rows.length === 1) return recordOf(read, index, rows[0].id);
    if (rows.length > 1) {
      throw new ToolError(
        `"${id}" is the ISO 639-3 code of several records: ` + rows.map((r) => r.id).join(', '),
      );
    }
  }
  throw new ToolError(`No record with the id "${id}"`);
}

export const TOOLS = [
  {
    name: 'search_languoids',
    title: 'Search languages and families',
    description:
      'Find languages, dialects and families by name, alternative name, Glottocode or ISO 639-3 code. ' +
      'Every word of the query must start a word of a recorded name.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Names or codes, such as "Basque" or "jpn"' },
        limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT },
      },
      required: ['query'],
    },
    async run(read, index, args) {
      const query = need(args, 'query');
      const rows = await searchRows(read, index, query);
      rows.sort((a, b) => rank(a, query) - rank(b, query) || a.name.localeCompare(b.name));
      return {
        total: rows.length,
        results: rows.slice(0, limitOf(args.limit)).map((r) => ({
          id: r.id,
          name: r.name,
          level: r.level,
          family: r.family,
          iso639_3: r.iso,
          url: pageUrl(r.path),
        })),
      };
    },
  },
  {
    name: 'get_languoid',
    title: 'Get one language or family',
    description:
      'Everything Lang Log holds about one record (classification, codes, location, features, ' +
      'speakers, endangerment, phonemes and more), every value with its source, and the licenses of those sources.',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          description: 'A Glottocode ("basq1248"), a source id ("wals:dab") or an ISO 639-3 code',
        },
      },
      required: ['id'],
    },
    async run(read, index, args) {
      const record = await resolve(read, index, need(args, 'id'));
      const languoid = await read(fill(index.languoid, { path: record.path }));
      return {
        url: pageUrl(record.path),
        languoid,
        sources: citeSources(index, Object.keys(languoid.sources || {})),
      };
    },
  },
  {
    name: 'get_lineage',
    title: 'Get the place of a record in the tree',
    description:
      'The ancestors of a record (root first) and its direct children, as its page on Lang Log shows them.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'A Glottocode, a source id or an ISO 639-3 code' },
      },
      required: ['id'],
    },
    async run(read, index, args) {
      const record = await resolve(read, index, need(args, 'id'));
      return {
        id: record.id,
        name: record.name,
        url: pageUrl(record.path),
        ancestors: record.ancestors.map(([id, name]) => ({ id, name })),
        children: record.children.map(([id, name, level]) => ({ id, name, level })),
      };
    },
  },
  {
    name: 'list_features',
    title: 'List the typological features',
    description:
      'Lang Log features (word order, phonology and more) with their values and the number of records per value.',
    inputSchema: {
      type: 'object',
      properties: {
        area: {
          type: 'string',
          description: 'Only the features of this area, such as "Word Order"',
        },
      },
    },
    async run(read, index, args) {
      const catalogue = await read(index.features);
      const area = typeof args.area === 'string' ? fold(args.area.trim()) : '';
      const features = catalogue.features.filter((f) => !area || fold(f.area) === area);
      return {
        features: features.map((f) => ({
          id: f.id,
          name: f.name.en,
          area: f.area,
          values: f.values.map((v) => ({ id: v.id, name: v.name.en, count: f.counts[v.id] || 0 })),
          sources: f.mappings.map((m) => ({ source: m.source, feature: m.feature, url: m.url })),
        })),
        sources: citeSources(index, [
          ...new Set(features.flatMap((f) => f.mappings.map((m) => m.source))),
        ]),
      };
    },
  },
  {
    name: 'find_by_feature',
    title: 'Find records by a feature value',
    description:
      'The records that have a feature, or one of the given values of it (ids from list_features).',
    inputSchema: {
      type: 'object',
      properties: {
        feature: {
          type: 'string',
          description: 'A feature id, such as "order-of-subject-object-and-verb"',
        },
        values: {
          type: 'array',
          items: { type: 'string' },
          description: 'Value ids, such as ["sov"]',
        },
        limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT },
      },
      required: ['feature'],
    },
    async run(read, index, args) {
      const id = need(args, 'feature');
      if (!/^[a-z0-9-]+$/.test(id)) throw new ToolError(`No feature with the id "${id}"`);
      const feature = await read(fill(index.feature, { id }));
      if (!feature) throw new ToolError(`No feature with the id "${id}"`);
      const wanted = Array.isArray(args.values) && args.values.length ? new Set(args.values) : null;
      const rows = feature.languoids.filter(([, value]) => !wanted || wanted.has(value));
      const results = [];
      for (const [rid, value] of rows.slice(0, limitOf(args.limit))) {
        const record = await recordOf(read, index, rid);
        if (record) results.push({ id: rid, name: record.name, value, url: pageUrl(record.path) });
      }
      return {
        feature: id,
        total: rows.length,
        results,
        sources: citeSources(
          index,
          feature.mappings.map((m) => m.source),
        ),
      };
    },
  },
  {
    name: 'search_signs_and_scripts',
    title: 'Search sign languages and writing systems',
    description: 'Find sign languages or writing systems by any of their recorded names.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        domain: {
          type: 'string',
          enum: DOMAINS,
          description: 'Only sign languages or only writing systems',
        },
        limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT },
      },
      required: ['query'],
    },
    async run(read, index, args) {
      const terms = words(need(args, 'query'));
      const data = await read(index.signs_and_scripts);
      const hits = Object.values(data.nodes).filter((n) => {
        if (args.domain && n.domain !== args.domain) return false;
        const text = words([n.name, ...n.aliases.map((a) => a.text), n.iso || ''].join(' '));
        return terms.every((t) => text.some((w) => w.startsWith(t)));
      });
      return {
        total: hits.length,
        results: hits.slice(0, limitOf(args.limit)).map((n) => ({
          id: n.id,
          name: n.name,
          domain: n.domain,
          url: signUrl(n),
        })),
      };
    },
  },
  {
    name: 'get_sign_or_script',
    title: 'Get one sign language or writing system',
    description: 'One sign language or writing system with its names, codes, area and sources.',
    inputSchema: {
      type: 'object',
      properties: { domain: { type: 'string', enum: DOMAINS }, id: { type: 'string' } },
      required: ['domain', 'id'],
    },
    async run(read, index, args) {
      const data = await read(index.signs_and_scripts);
      const id = need(args, 'id');
      const node = Object.hasOwn(data.nodes, id) ? data.nodes[id] : null;
      if (!node || node.domain !== args.domain)
        throw new ToolError(`No ${args.domain} record "${id}"`);
      const ids = [...new Set([...node.sources, ...node.aliases.map((a) => a.provider)])];
      return {
        url: signUrl(node),
        record: node,
        sources: Object.fromEntries(
          ids.filter((s) => data.sources[s]).map((s) => [s, data.sources[s]]),
        ),
      };
    },
  },
  {
    name: 'find_corpora',
    title: 'Find the corpora of a language',
    description:
      'The Universal Dependencies treebanks of a language that search_examples can search, by the ' +
      'language name UD uses (such as "Russian" or "Ancient Greek") or a Lang Log id.',
    corpus: true,
    inputSchema: {
      type: 'object',
      properties: {
        language: {
          type: 'string',
          description: 'A language name, a Glottocode or an ISO 639-3 code',
        },
      },
      required: ['language'],
    },
    async run(read, index, args, grew) {
      const asked = need(args, 'language');
      const all = await grew.corpora();
      const named = (name) => all.filter((c) => fold(c.language) === fold(name));
      let found = named(asked);
      if (!found.length && /^[a-z0-9:]+$/.test(asked)) {
        const record = await resolve(read, index, asked).catch(() => null);
        if (record) found = named(record.name);
      }
      if (!found.length) {
        const languages = [...new Set(all.map((c) => c.language))].join(', ');
        throw new ToolError(`No treebank for "${asked}". Languages with treebanks: ${languages}`);
      }
      return {
        language: found[0].language,
        corpora: found.map((c) => ({
          id: c.id,
          treebank: c.treebank,
          version: c.version,
          url: corpusUrl(c.id),
        })),
      };
    },
  },
  {
    name: 'search_examples',
    title: 'Count and show examples in corpora',
    description:
      'Search Universal Dependencies treebanks (ids from find_corpora) with a Grew request ' +
      '(https://grew.fr/doc/request/), such as ' +
      "'pattern { N [upos=NOUN, Case=Dat|Ins|Loc]; N.form = N.lemma }' for nouns in an oblique " +
      'case whose form is their dictionary form. Gives the number of matches in each treebank and ' +
      "in all, matching sentences, and each treebank's license. Write the request in UD terms " +
      '(upos, features, deprel) for the phenomenon asked about.',
    corpus: true,
    inputSchema: {
      type: 'object',
      properties: {
        corpora: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: MAX_CORPORA,
          description: 'Treebank ids, such as ["UD_Russian-SynTagRus@2.19"]',
        },
        request: { type: 'string', description: 'A Grew request: pattern { ... }' },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: MAX_LIMIT,
          description: 'Most sentences to show, from all treebanks together',
        },
      },
      required: ['corpora', 'request'],
    },
    async run(read, index, args, grew) {
      const request = need(args, 'request');
      const ids = Array.isArray(args.corpora) ? [...new Set(args.corpora)] : [];
      if (!ids.length) throw new ToolError('"corpora" is required');
      if (ids.length > MAX_CORPORA) {
        throw new ToolError(`At most ${MAX_CORPORA} corpora per call`);
      }
      const all = await grew.corpora();
      const chosen = ids.map((id) => {
        const corpus = all.find((c) => c.id === id);
        if (!corpus) throw new ToolError(`No corpus "${id}"; find_corpora lists the ids`);
        return corpus;
      });
      const limit = limitOf(args.limit);
      const corpora = [];
      const examples = [];
      // One treebank after another, not all at once: Grew-match is a shared research service.
      for (const corpus of chosen) {
        const count = await grew.count(corpus, request);
        corpora.push({
          id: corpus.id,
          language: corpus.language,
          treebank: corpus.treebank,
          count,
          license: count ? await grew.license(corpus) : null,
          url: corpusUrl(corpus.id, request),
        });
        if (count && examples.length < limit) {
          const { items } = await grew.sentences(corpus, request, limit - examples.length);
          examples.push(...items.map((item) => ({ corpus: corpus.id, ...item })));
        }
      }
      return {
        request,
        total: corpora.reduce((sum, c) => sum + c.count, 0),
        corpora,
        examples,
        source: { title: 'Universal Dependencies, searched with Grew-match', url: GREW_PAGE },
      };
    },
  },
];

function signUrl(node) {
  return `${SITE}record.html?domain=${node.domain}&id=${encodeURIComponent(node.id)}`;
}

const reply = (id, result) => ({ jsonrpc: '2.0', id, result });
const failure = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

export async function handle(message, read, grew) {
  const { id, method, params = {} } = message;
  if (method === 'initialize') {
    const asked = params.protocolVersion;
    return reply(id, {
      protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
    });
  }
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') {
    return reply(id, {
      tools: TOOLS.map(({ name, title, description, inputSchema, corpus }) => ({
        name,
        title,
        description,
        inputSchema,
        // The corpus tools reach Grew-match, outside Lang Log.
        annotations: { readOnlyHint: true, openWorldHint: Boolean(corpus) },
      })),
    });
  }
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) return failure(id, -32602, `Unknown tool: ${params.name}`);
    try {
      const index = await read(INDEX);
      const result = await tool.run(read, index, params.arguments || {}, grew);
      return reply(id, {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
      });
    } catch (error) {
      if (!(error instanceof ToolError || error instanceof CorpusError)) throw error;
      return reply(id, { content: [{ type: 'text', text: error.message }], isError: true });
    }
  }
  return failure(id, -32601, `Method not found: ${method}`);
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
  });
}

async function fetchText(url) {
  const response = await fetch(url, { cf: { cacheTtl: 600, cacheEverything: true } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

const read = createReader(fetchText);

// Grew-match's answers; a server that does not answer becomes a tool error, not a crash.
async function postJson(url, body) {
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(GREW_TIMEOUT_MS),
    });
  } catch {
    throw new CorpusError('Grew-match did not answer; try again later');
  }
  if (!response.ok) throw new CorpusError(`Grew-match answered HTTP ${response.status}`);
  return response.json();
}

const grew = createGrew({ post: postJson, getText: fetchText });

export async function respond(request, readFile = read, corpusSearch = grew) {
  const url = new URL(request.url);
  if (url.pathname !== ENDPOINT)
    return new Response('Not found', { status: 404, headers: HEADERS });
  // No web page calls this server, so a request from a browser page (with an Origin) is refused:
  // the MCP spec's guard against DNS rebinding.
  if (request.headers.has('Origin')) return json(failure(null, -32600, 'Origin not allowed'), 403);
  if (request.method !== 'POST') {
    return new Response('Method not allowed', {
      status: 405,
      headers: { ...HEADERS, Allow: 'POST' },
    });
  }
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) return json(failure(null, -32600, 'Request too large'), 413);
  let message;
  try {
    message = JSON.parse(body);
  } catch {
    return json(failure(null, -32700, 'Parse error'), 400);
  }
  if (
    !message ||
    typeof message !== 'object' ||
    Array.isArray(message) ||
    message.jsonrpc !== '2.0'
  ) {
    return json(failure(null, -32600, 'Invalid request'), 400);
  }
  // Notifications and responses need no answer.
  if (!('method' in message) || !('id' in message)) {
    return new Response(null, { status: 202, headers: HEADERS });
  }
  try {
    return json(await handle(message, readFile, corpusSearch));
  } catch {
    return json(failure(message.id, -32603, 'Lang Log data could not be read'), 500);
  }
}

export default { fetch: (request) => respond(request) };
