// Lang Log's MCP server: a Cloudflare Worker that speaks the Model Context Protocol over Streamable
// HTTP, statelessly, one JSON answer per POST (docs/mcp.md). This file is the protocol only: which
// versions it speaks, the checks every request gets, and the dispatch to the tools, resources and
// prompts of mcp/langlog.mjs (Lang Log's own data) and mcp/corpora.mjs (corpus searches). It keeps
// no data of its own and writes nothing.
//
// It serves both eras of the protocol: the current one (2026-07-28), where every request carries
// its version and the client's capabilities in `_meta` and there is no handshake, and the earlier
// versions that start with `initialize`. Clients of either era work without being told.

import { ToolError } from './args.mjs';
import {
  CORPUS_PROMPTS,
  CORPUS_TOOLS,
  CorpusError,
  createGrew,
  languageNames,
} from './corpora.mjs';
import {
  INDEX,
  LANGLOG_TOOLS,
  RESOURCES,
  RESOURCE_TEMPLATES,
  createReader,
  fold,
  readResource,
  resolve,
} from './langlog.mjs';

export const ENDPOINT = '/mcp';
// Versions with per-request metadata, newest first.
export const MODERN_VERSIONS = ['2026-07-28'];
// Versions that start with an `initialize` handshake, newest first.
export const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];
const SUPPORTED_VERSIONS = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];
// A request of 2025-03-26 has no version header; the transport spec allows assuming that version.
const HEADERLESS_VERSION = '2025-03-26';
const META = 'io.modelcontextprotocol/';
const SERVER_INFO = { name: 'lang-log', title: 'Lang Log', version: '2.0.0' };

// Every tool, resource and prompt, in a fixed order (the spec asks for a deterministic list).
const TOOLS = [...LANGLOG_TOOLS, ...CORPUS_TOOLS];
const PROMPTS = CORPUS_PROMPTS;

const INSTRUCTIONS =
  'Lang Log is an atlas of the languages, language families, sign languages and writing systems ' +
  'of the world. Its tools answer four kinds of question, each with a tool that finds and a tool ' +
  'that gives detail or counts: languages and families (search_languoids, get_languoid), sign ' +
  'languages and writing systems (search_signs_and_scripts, get_sign_or_script), typological ' +
  'features (list_features, find_by_feature), and real usage in corpora (find_corpora, ' +
  'query_corpus). Cite the url and the license given with every result.';

// How long a client may keep a list or a read result, in milliseconds. The lists change only
// when this server is deployed again; the data follows the site, which fetchText() caches for
// DATA_TTL_S seconds.
const LIST_TTL_MS = 3600000;
const DATA_TTL_S = 600;
const DATA_TTL_MS = DATA_TTL_S * 1000;
// Largest request body read, in bytes: a tool call is a few hundred bytes.
const MAX_BODY_BYTES = 16384;
// Values per completion answer (the spec's limit).
const MAX_COMPLETIONS = 100;
// Longest wait for Grew-match, in milliseconds; a search of a large treebank takes seconds.
const GREW_TIMEOUT_MS = 30000;

// JSON-RPC and MCP error codes.
const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;
const HEADER_MISMATCH = -32020;
const UNSUPPORTED_VERSION = -32022;
// Resource not found before 2026-07-28; INVALID_PARAMS since.
const LEGACY_RESOURCE_NOT_FOUND = -32002;

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
};

// A protocol error: its JSON-RPC code and the HTTP status it is sent with.
class RpcError extends Error {
  constructor(code, message, { status = 200, data } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.data = data;
  }
}

const cacheable = (result, ttlMs) => ({ ...result, ttlMs, cacheScope: 'public' });

function listTools() {
  return {
    tools: TOOLS.map(({ name, title, description, inputSchema, outputSchema, annotations }) => ({
      name,
      title,
      description,
      inputSchema,
      outputSchema,
      annotations,
    })),
  };
}

function listPrompts() {
  return {
    prompts: PROMPTS.map(({ name, title, description, arguments: args }) => ({
      name,
      title,
      description,
      arguments: args,
    })),
  };
}

async function callTool(params, ctx) {
  const tool = TOOLS.find((t) => t.name === params.name);
  if (!tool) throw new RpcError(INVALID_PARAMS, `Unknown tool: ${params.name}`);
  const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
  try {
    const result = await tool.run(args, ctx);
    return {
      content: [{ type: 'text', text: JSON.stringify(result) }, ...(tool.links?.(result) || [])],
      structuredContent: result,
    };
  } catch (error) {
    // A mistake the caller can fix goes back to the model as a result it can read.
    if (!(error instanceof ToolError)) throw error;
    return { content: [{ type: 'text', text: error.message }], isError: true };
  }
}

async function readOne(params, ctx, era) {
  const uri = typeof params.uri === 'string' ? params.uri : '';
  const notFound = (message) =>
    new RpcError(era === 'modern' ? INVALID_PARAMS : LEGACY_RESOURCE_NOT_FOUND, message, {
      data: { uri },
    });
  let data;
  try {
    data = await readResource(uri, ctx);
  } catch (error) {
    if (error instanceof ToolError) throw notFound(error.message);
    throw error;
  }
  if (data === null || data === undefined) throw notFound(`Resource not found: ${uri}`);
  return { contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(data) }] };
}

function getPrompt(params) {
  const prompt = PROMPTS.find((p) => p.name === params.name);
  if (!prompt) throw new RpcError(INVALID_PARAMS, `Unknown prompt: ${params.name}`);
  const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
  for (const a of prompt.arguments) {
    if (a.required && (typeof args[a.name] !== 'string' || !args[a.name].trim())) {
      throw new RpcError(INVALID_PARAMS, `Missing argument "${a.name}" for ${prompt.name}`);
    }
  }
  return { description: prompt.description, messages: prompt.messages(args) };
}

// Completion of prompt arguments: the UD language names for corpus_evidence's "language".
async function complete(params, ctx) {
  const { ref = {}, argument = {} } = params;
  let names = [];
  if (ref.type === 'ref/prompt' && ref.name === 'corpus_evidence' && argument.name === 'language') {
    const typed = fold(String(argument.value || ''));
    names = (await languageNames(ctx.grew)).filter((n) => fold(n).startsWith(typed));
  }
  return {
    completion: {
      values: names.slice(0, MAX_COMPLETIONS),
      total: names.length,
      hasMore: names.length > MAX_COMPLETIONS,
    },
  };
}

function capabilities(era) {
  const listChanged = era === 'legacy' ? { listChanged: false } : {};
  return {
    tools: { ...listChanged },
    resources: { ...listChanged },
    prompts: { ...listChanged },
    completions: {},
  };
}

// The answer to one request, as a JSON-RPC result. `era` is "modern" or "legacy".
export async function handle(message, ctx, era) {
  const { method, params = {} } = message;
  switch (method) {
    case 'initialize': {
      const asked = params.protocolVersion;
      return {
        protocolVersion: LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_VERSIONS[0],
        capabilities: capabilities('legacy'),
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      };
    }
    case 'server/discover':
      return cacheable(
        {
          supportedVersions: SUPPORTED_VERSIONS,
          capabilities: capabilities('modern'),
          instructions: INSTRUCTIONS,
        },
        LIST_TTL_MS,
      );
    case 'ping':
      return {};
    case 'tools/list':
      return cacheable(listTools(), LIST_TTL_MS);
    case 'tools/call':
      return callTool(params, ctx);
    case 'resources/list':
      return cacheable({ resources: RESOURCES }, LIST_TTL_MS);
    case 'resources/templates/list':
      return cacheable({ resourceTemplates: RESOURCE_TEMPLATES }, LIST_TTL_MS);
    case 'resources/read':
      return cacheable(await readOne(params, ctx, era), DATA_TTL_MS);
    case 'prompts/list':
      return cacheable(listPrompts(), LIST_TTL_MS);
    case 'prompts/get':
      return getPrompt(params);
    case 'completion/complete':
      return complete(params, ctx);
    default:
      // A modern server answers an unknown method with HTTP 404.
      throw new RpcError(METHOD_NOT_FOUND, `Method not found: ${method}`, {
        status: era === 'modern' ? 404 : 200,
      });
  }
}

// Methods whose request names its target, mirrored in the Mcp-Name header.
const NAMED = { 'tools/call': 'name', 'resources/read': 'uri', 'prompts/get': 'name' };
const BASE64_SENTINEL = /^=\?base64\?(.*)\?=$/;

function headerValue(value) {
  const m = value === null ? null : BASE64_SENTINEL.exec(value);
  if (!m) return value;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)),
    );
  } catch {
    return undefined;
  }
}

function mismatch(text) {
  return new RpcError(HEADER_MISMATCH, `Header mismatch: ${text}`, { status: 400 });
}

// Which era a request belongs to, after the checks the current spec asks of a modern request:
// the version and capabilities in `_meta`, and the headers that mirror the body.
function eraOf(message, headers) {
  const meta = (message.params && message.params._meta) || {};
  const version = meta[`${META}protocolVersion`];
  const header = headers.get('MCP-Protocol-Version');
  if (version === undefined) {
    // An earlier client: the handshake and the methods after it.
    if (message.method === 'server/discover') {
      throw new RpcError(INVALID_PARAMS, `server/discover needs _meta "${META}protocolVersion"`, {
        status: 400,
      });
    }
    if (header !== null && MODERN_VERSIONS.includes(header)) {
      throw new RpcError(INVALID_PARAMS, `Missing _meta "${META}protocolVersion"`, {
        status: 400,
      });
    }
    const asked = header === null ? HEADERLESS_VERSION : header;
    if (message.method !== 'initialize' && !LEGACY_VERSIONS.includes(asked)) {
      throw new RpcError(UNSUPPORTED_VERSION, 'Unsupported protocol version', {
        status: 400,
        data: { supported: SUPPORTED_VERSIONS, requested: asked },
      });
    }
    return 'legacy';
  }
  if (header !== version) {
    throw mismatch(`MCP-Protocol-Version header ${JSON.stringify(header)} is not "${version}"`);
  }
  if (!MODERN_VERSIONS.includes(version)) {
    throw new RpcError(UNSUPPORTED_VERSION, 'Unsupported protocol version', {
      status: 400,
      data: { supported: SUPPORTED_VERSIONS, requested: version },
    });
  }
  if (headers.get('Mcp-Method') !== message.method) {
    throw mismatch(`Mcp-Method header is not "${message.method}"`);
  }
  if (Object.hasOwn(NAMED, message.method)) {
    const body = message.params[NAMED[message.method]];
    if (headerValue(headers.get('Mcp-Name')) !== body) {
      throw mismatch(`Mcp-Name header is not ${JSON.stringify(body)}`);
    }
  }
  const caps = meta[`${META}clientCapabilities`];
  if (!caps || typeof caps !== 'object' || Array.isArray(caps)) {
    throw new RpcError(INVALID_PARAMS, `Missing _meta "${META}clientCapabilities"`, {
      status: 400,
    });
  }
  return 'modern';
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...HEADERS, 'Content-Type': 'application/json' },
  });
}

const failure = (id, error) => ({
  jsonrpc: '2.0',
  id,
  error: {
    code: error.code,
    message: error.message,
    ...(error.data === undefined ? {} : { data: error.data }),
  },
});

async function fetchText(url) {
  const response = await fetch(url, { cf: { cacheTtl: DATA_TTL_S, cacheEverything: true } });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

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

const defaultRead = createReader(fetchText);
const defaultGrew = createGrew({ post: postJson, getText: fetchText });

// What the tools, resources and prompts are given to read with.
function contextOf(read, grew) {
  const index = () => read(INDEX);
  return {
    read,
    index,
    grew,
    nameOf: async (id) => (await resolve(read, await index(), id)).name,
  };
}

export async function respond(request, read = defaultRead, grew = defaultGrew) {
  const url = new URL(request.url);
  if (url.pathname !== ENDPOINT) {
    return new Response('Not found', { status: 404, headers: HEADERS });
  }
  // No web page calls this server, so a request from a browser page (with an Origin) is refused:
  // the MCP spec's guard against DNS rebinding.
  if (request.headers.has('Origin')) {
    return json(failure(null, new RpcError(INVALID_REQUEST, 'Origin not allowed')), 403);
  }
  if (request.method !== 'POST') {
    return new Response('Method not allowed', {
      status: 405,
      headers: { ...HEADERS, Allow: 'POST' },
    });
  }
  const body = await request.text();
  if (body.length > MAX_BODY_BYTES) {
    return json(failure(null, new RpcError(INVALID_REQUEST, 'Request too large')), 413);
  }
  let message;
  try {
    message = JSON.parse(body);
  } catch {
    return json(failure(null, new RpcError(PARSE_ERROR, 'Parse error')), 400);
  }
  if (
    !message ||
    typeof message !== 'object' ||
    Array.isArray(message) ||
    message.jsonrpc !== '2.0'
  ) {
    return json(failure(null, new RpcError(INVALID_REQUEST, 'Invalid request')), 400);
  }
  // Notifications and responses need no answer.
  if (!('method' in message) || !('id' in message)) {
    return new Response(null, { status: 202, headers: HEADERS });
  }
  if (message.params !== undefined && (typeof message.params !== 'object' || !message.params)) {
    return json(failure(message.id, new RpcError(INVALID_REQUEST, 'Invalid params')), 400);
  }
  try {
    const era = eraOf(message, request.headers);
    let result = await handle(message, contextOf(read, grew), era);
    if (era === 'modern') {
      result = {
        resultType: 'complete',
        ...result,
        _meta: { [`${META}serverInfo`]: SERVER_INFO },
      };
    }
    return json({ jsonrpc: '2.0', id: message.id, result });
  } catch (error) {
    if (error instanceof RpcError) return json(failure(message.id, error), error.status);
    return json(
      failure(message.id, new RpcError(INTERNAL_ERROR, 'Lang Log data could not be read')),
      500,
    );
  }
}

export default { fetch: (request) => respond(request) };
