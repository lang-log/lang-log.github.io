// The MCP tools and resources that read Lang Log's own data: the read-only API, the static JSON
// files under https://lang-log.com/api/v1/ (docs/api.md, written by tools/build_api.py), and the
// files it points to. Three kinds of question: languages and families, sign languages and writing
// systems, and typological features; for each, a tool that finds and a tool that gives detail.

import { ToolError, cursorSchema, limitSchema, need, page } from './args.mjs';

export const SITE = 'https://lang-log.com/';
export const INDEX = 'api/v1/index.json';
// Files kept in memory per Worker instance, so repeated calls fetch less.
const CACHE_ENTRIES = 64;
const DOMAINS = ['sign', 'scripts'];
// Resource addresses: a record, a sign language or writing system, a feature, the feature list.
export const RESOURCE_SCHEME = 'lang-log://';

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
const signUrl = (node) =>
  `${SITE}record.html?domain=${node.domain}&id=${encodeURIComponent(node.id)}`;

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

// A record by Glottocode, source id or ISO 639-3 code.
export async function resolve(read, index, id) {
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

async function languoid(read, index, id) {
  const record = await resolve(read, index, id);
  const data = await read(fill(index.languoid, { path: record.path }));
  return {
    url: pageUrl(record.path),
    languoid: data,
    ancestors: record.ancestors.map(([aid, name]) => ({ id: aid, name })),
    children: record.children.map(([cid, name, level]) => ({ id: cid, name, level })),
    sources: citeSources(index, Object.keys(data.sources || {})),
  };
}

async function signOrScript(read, index, domain, id) {
  const data = await read(index.signs_and_scripts);
  const node = Object.hasOwn(data.nodes, id) ? data.nodes[id] : null;
  if (!node || node.domain !== domain) throw new ToolError(`No ${domain} record "${id}"`);
  const ids = [...new Set([...node.sources, ...node.aliases.map((a) => a.provider)])];
  return {
    url: signUrl(node),
    record: node,
    sources: Object.fromEntries(
      ids.filter((s) => data.sources[s]).map((s) => [s, data.sources[s]]),
    ),
  };
}

async function feature(read, index, id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new ToolError(`No feature with the id "${id}"`);
  const data = await read(fill(index.feature, { id }));
  if (!data) throw new ToolError(`No feature with the id "${id}"`);
  return data;
}

// JSON Schemas of the results (outputSchema); a record's own fields are described in docs/api.md.
const string = { type: 'string' };
const nullableString = { type: ['string', 'null'] };
const sourcesSchema = {
  type: 'object',
  description: 'Each source used, by id, with its title and license',
  additionalProperties: { type: 'object' },
};
const paged = (item) => ({
  type: 'object',
  properties: {
    total: { type: 'integer' },
    results: { type: 'array', items: item },
    nextCursor: nullableString,
  },
  required: ['total', 'results', 'nextCursor'],
});
const idName = {
  type: 'object',
  properties: { id: string, name: string },
  required: ['id', 'name'],
};

// A pointer from a tool result to the same record as a resource.
const resourceLink = (uri, name) => ({
  type: 'resource_link',
  uri,
  name,
  mimeType: 'application/json',
});

const readOnly = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };

export const LANGLOG_TOOLS = [
  {
    name: 'search_languoids',
    title: 'Find languages and families',
    description:
      'Find languages, dialects and families by name, alternative name, Glottocode or ISO 639-3 code. ' +
      'Every word of the query must start a word of a recorded name. Use get_languoid for the full record.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Names or codes, such as "Basque" or "jpn"' },
        limit: limitSchema,
        cursor: cursorSchema,
      },
      required: ['query'],
    },
    outputSchema: paged({
      type: 'object',
      properties: {
        id: string,
        name: string,
        level: string,
        family: nullableString,
        iso639_3: nullableString,
        url: string,
      },
      required: ['id', 'name', 'level', 'url'],
    }),
    annotations: readOnly,
    async run(args, { read, index }) {
      const query = need(args, 'query');
      const idx = await index();
      const rows = await searchRows(read, idx, query);
      rows.sort((a, b) => rank(a, query) - rank(b, query) || a.name.localeCompare(b.name));
      const { rows: shown, nextCursor } = page(rows, args);
      return {
        total: rows.length,
        results: shown.map((r) => ({
          id: r.id,
          name: r.name,
          level: r.level,
          family: r.family,
          iso639_3: r.iso,
          url: pageUrl(r.path),
        })),
        nextCursor,
      };
    },
  },
  {
    name: 'get_languoid',
    title: 'Get one language or family',
    description:
      'Everything Lang Log holds about one record (classification, codes, location, features, ' +
      'speakers, endangerment, phonemes and more), its ancestors (root first) and direct children, ' +
      'every value with its source, and the licenses of those sources.',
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
    outputSchema: {
      type: 'object',
      properties: {
        url: string,
        languoid: { type: 'object', description: "The record's languoid.json (docs/api.md)" },
        ancestors: { type: 'array', items: idName },
        children: {
          type: 'array',
          items: {
            type: 'object',
            properties: { id: string, name: string, level: string },
            required: ['id', 'name', 'level'],
          },
        },
        sources: sourcesSchema,
      },
      required: ['url', 'languoid', 'ancestors', 'children', 'sources'],
    },
    annotations: readOnly,
    async run(args, { read, index }) {
      return languoid(read, await index(), need(args, 'id'));
    },
    links: (result) => [
      resourceLink(`${RESOURCE_SCHEME}languoid/${result.languoid.id}`, result.languoid.name),
    ],
  },
  {
    name: 'search_signs_and_scripts',
    title: 'Find sign languages and writing systems',
    description:
      'Find sign languages or writing systems by any of their recorded names. ' +
      'Use get_sign_or_script for the full record.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        domain: {
          type: 'string',
          enum: DOMAINS,
          description: 'Only sign languages or only writing systems',
        },
        limit: limitSchema,
        cursor: cursorSchema,
      },
      required: ['query'],
    },
    outputSchema: paged({
      type: 'object',
      properties: { id: string, name: string, domain: { enum: DOMAINS }, url: string },
      required: ['id', 'name', 'domain', 'url'],
    }),
    annotations: readOnly,
    async run(args, { read, index }) {
      const terms = words(need(args, 'query'));
      const data = await read((await index()).signs_and_scripts);
      const hits = Object.values(data.nodes).filter((n) => {
        if (args.domain && n.domain !== args.domain) return false;
        const text = words([n.name, ...n.aliases.map((a) => a.text), n.iso || ''].join(' '));
        return terms.every((t) => text.some((w) => w.startsWith(t)));
      });
      const { rows, nextCursor } = page(hits, args);
      return {
        total: hits.length,
        results: rows.map((n) => ({ id: n.id, name: n.name, domain: n.domain, url: signUrl(n) })),
        nextCursor,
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
    outputSchema: {
      type: 'object',
      properties: { url: string, record: { type: 'object' }, sources: sourcesSchema },
      required: ['url', 'record', 'sources'],
    },
    annotations: readOnly,
    async run(args, { read, index }) {
      return signOrScript(read, await index(), need(args, 'domain'), need(args, 'id'));
    },
    links: (result) => [
      resourceLink(
        `${RESOURCE_SCHEME}signs-and-scripts/${result.record.domain}/${encodeURIComponent(result.record.id)}`,
        result.record.name,
      ),
    ],
  },
  {
    name: 'list_features',
    title: 'List the typological features',
    description:
      'Lang Log features (word order, phonology and more) with their values and the number of ' +
      'records per value. Use find_by_feature for the records with a value.',
    inputSchema: {
      type: 'object',
      properties: {
        area: {
          type: 'string',
          description: 'Only the features of this area, such as "Word Order"',
        },
      },
    },
    outputSchema: {
      type: 'object',
      properties: {
        features: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: string,
              name: string,
              area: string,
              values: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { id: string, name: string, count: { type: 'integer' } },
                  required: ['id', 'name', 'count'],
                },
              },
              sources: { type: 'array', items: { type: 'object' } },
            },
            required: ['id', 'name', 'area', 'values', 'sources'],
          },
        },
        sources: sourcesSchema,
      },
      required: ['features', 'sources'],
    },
    annotations: readOnly,
    async run(args, { read, index }) {
      const idx = await index();
      const catalogue = await read(idx.features);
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
        sources: citeSources(idx, [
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
        limit: limitSchema,
        cursor: cursorSchema,
      },
      required: ['feature'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        feature: string,
        ...paged({
          type: 'object',
          properties: { id: string, name: string, value: string, url: string },
          required: ['id', 'name', 'value', 'url'],
        }).properties,
        sources: sourcesSchema,
      },
      required: ['feature', 'total', 'results', 'nextCursor', 'sources'],
    },
    annotations: readOnly,
    async run(args, { read, index }) {
      const idx = await index();
      const id = need(args, 'feature');
      const data = await feature(read, idx, id);
      const wanted = Array.isArray(args.values) && args.values.length ? new Set(args.values) : null;
      const rows = data.languoids.filter(([, value]) => !wanted || wanted.has(value));
      const { rows: shown, nextCursor } = page(rows, args);
      const results = [];
      for (const [rid, value] of shown) {
        const record = await recordOf(read, idx, rid);
        if (record) results.push({ id: rid, name: record.name, value, url: pageUrl(record.path) });
      }
      return {
        feature: id,
        total: rows.length,
        results,
        nextCursor,
        sources: citeSources(
          idx,
          data.mappings.map((m) => m.source),
        ),
      };
    },
  },
];

// Resources: the same records as the tools, for clients that attach data by address.
export const RESOURCE_TEMPLATES = [
  {
    uriTemplate: `${RESOURCE_SCHEME}languoid/{id}`,
    name: 'languoid',
    title: 'A language or family',
    description: 'What get_languoid gives, by Glottocode, source id or ISO 639-3 code',
    mimeType: 'application/json',
  },
  {
    uriTemplate: `${RESOURCE_SCHEME}signs-and-scripts/{domain}/{id}`,
    name: 'sign-or-script',
    title: 'A sign language or writing system',
    description: 'What get_sign_or_script gives; domain is "sign" or "scripts"',
    mimeType: 'application/json',
  },
  {
    uriTemplate: `${RESOURCE_SCHEME}feature/{id}`,
    name: 'feature',
    title: 'A typological feature',
    description: 'The feature file: its values and every record with a value',
    mimeType: 'application/json',
  },
];

export const RESOURCES = [
  {
    uri: `${RESOURCE_SCHEME}features`,
    name: 'features',
    title: 'Typological features',
    description: 'Every feature, its values and the number of records per value',
    mimeType: 'application/json',
  },
];

// The content of a lang-log:// address, or null when this module has no such address.
export async function readResource(uri, { read, index }) {
  if (!uri.startsWith(RESOURCE_SCHEME)) return null;
  const parts = uri.slice(RESOURCE_SCHEME.length).split('/').map(decodeURIComponent);
  const idx = await index();
  if (parts.length === 1 && parts[0] === 'features') return read(idx.features);
  const [kind, ...rest] = parts;
  if (kind === 'languoid' && rest.length === 1) return languoid(read, idx, rest[0]);
  if (kind === 'feature' && rest.length === 1) return feature(read, idx, rest[0]);
  if (kind === 'signs-and-scripts' && rest.length === 2 && DOMAINS.includes(rest[0])) {
    return signOrScript(read, idx, rest[0], rest[1]);
  }
  return null;
}
