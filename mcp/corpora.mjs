// The MCP tools for questions about real usage: find_corpora and query_corpus, and the prompt
// corpus_evidence that chains them. They search every Universal Dependencies treebank with
// Grew-match (https://universal.grew.fr/), by word, part of speech, morphological feature,
// dependency, word order and sentence metadata. The caller's Grew request goes to Grew-match's
// server; counts and sentences come back. Lang Log stores none of them.
// Grew-match has no documented API: the calls below are the ones its own page makes
// (grew-nlp/grew_match, js/main.js), so a change there needs a change here.

import { ToolError, need } from './args.mjs';
import { fold } from './langlog.mjs';

// The list of corpora Grew-match offers, kept in the grew-nlp/corpusbank repository.
export const CORPUS_LIST =
  'https://raw.githubusercontent.com/grew-nlp/corpusbank/main/grew_match_instances/universal.json';
export const GREW_SERVER = 'https://gmd-universal.grew.fr/';
// The page a person opens to see a search: corpus and request in the query.
export const GREW_PAGE = 'https://universal.grew.fr/';
// A treebank's README, which states its license on a "License:" line.
export const UD_README =
  'https://raw.githubusercontent.com/UniversalDependencies/{repo}/master/README.md';
// The UD release groups of the corpus list are named "UD <version>"; the newest is used.
const UD_GROUP = /^UD (\d+)\.(\d+)$/;
// A corpus id: UD_<Language>-<Treebank>@<version>, the language with "_" for spaces.
const CORPUS_ID = /^UD_([^-@]+)-([^@]+)@(.+)$/;
const LICENSE_LINE = /^License:\s*(.+?)\s*$/m;
// How Grew-match draws a matching sentence; a search needs it. These are the page's own defaults.
const DISPLAY = {
  lemma: true,
  upos: true,
  xpos: false,
  features: true,
  tf_wf: false,
  order: 'init',
  context: false,
  pid: true,
};
// A request that matches every word: its count is the size of a treebank.
const EVERY_WORD = 'pattern { X [] }';
// The matched words in Grew-match's HTML of a sentence.
const HIGHLIGHT = /<span class="highlight">(.*?)<\/span>/g;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
// Treebanks per query_corpus call. Each costs up to five fetches (count, proportion, license,
// search, results) within the 50 a Worker may make per call.
export const MAX_CORPORA = 8;
// Languages per find_corpora call: the language with the most treebanks has 14.
export const MAX_LANGUAGES = 5;
// Sentences per query_corpus call, from all treebanks together.
const DEFAULT_EXAMPLES = 5;
const MAX_EXAMPLES = 25;
// Values listed in a breakdown, most frequent first; the rest are summed as "other".
const MAX_BREAKDOWN = 50;
// Frequencies are given per this many words.
const PER_WORDS = 10000;
// The longest Grew request, grouping key or condition accepted, in characters.
const MAX_REQUEST_CHARS = 2000;

export class CorpusError extends ToolError {}

// Grew-match sends sentence text HTML-escaped; give it back as plain text.
export function plainText(html) {
  return html.replace(/<[^>]*>/g, '').replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (entity, name) => {
    if (name[0] !== '#') return ENTITIES[name] ?? entity;
    const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return String.fromCodePoint(code);
  });
}

export function corpusUrl(corpus, request) {
  const url = new URL(GREW_PAGE);
  url.searchParams.set('corpus', corpus);
  if (request) url.searchParams.set('request', request);
  return url.href;
}

// The newest UD group's corpora, from the corpus list.
export function udCorpora(groups) {
  const version = (g) => {
    const m = UD_GROUP.exec(g.id);
    return m ? [Number(m[1]), Number(m[2])] : null;
  };
  const releases = groups.filter((g) => version(g) && Array.isArray(g.corpora));
  if (!releases.length) throw new CorpusError('The Grew-match corpus list has no UD release');
  releases.sort((a, b) => {
    const [am, an] = version(a);
    const [bm, bn] = version(b);
    return bm - am || bn - an;
  });
  return releases[0].corpora
    .map((c) => (typeof c === 'string' ? c : c && c.id))
    .map((id) => CORPUS_ID.exec(id || ''))
    .filter(Boolean)
    .map(([id, language, treebank, version]) => ({
      id,
      language: language.replace(/_/g, ' '),
      treebank,
      version,
      repo: id.slice(0, id.indexOf('@')),
    }));
}

// post(url, body) answers the parsed JSON, or throws a CorpusError when the server does not
// answer; getText(url) answers the text, or null when the file is missing.
export function createGrew({ post, getText }) {
  let listed = null;
  const licenses = new Map();
  const sizes = new Map();

  async function corpora() {
    if (!listed) {
      const text = await getText(CORPUS_LIST).catch(() => null);
      if (text === null) throw new CorpusError('The Grew-match corpus list could not be read');
      listed = udCorpora(JSON.parse(text));
    }
    return listed;
  }

  async function call(service, body) {
    const answer = await post(GREW_SERVER + service, body);
    if (!answer || answer.status === 'ERROR') {
      const why = answer && answer.message;
      throw new CorpusError(
        `Grew-match refused the request: ${typeof why === 'string' ? why : JSON.stringify(why)}`,
      );
    }
    return answer.data;
  }

  async function license(corpus) {
    if (!licenses.has(corpus.repo)) {
      // A license that cannot be read is given as null rather than failing the search.
      const text = await getText(UD_README.replace('{repo}', corpus.repo)).catch(() => null);
      const m = text && LICENSE_LINE.exec(text);
      licenses.set(corpus.repo, m ? m[1] : null);
    }
    return licenses.get(corpus.repo);
  }

  // The number of words of each treebank, in one call for all of them.
  async function words(list) {
    const missing = list.filter((c) => !sizes.has(c.id));
    if (missing.length) {
      const data = await call('count_multi', {
        corpus_list: missing.map((c) => c.id),
        request: EVERY_WORD,
        clust: { dim: 0 },
      });
      for (const row of data.cluster_array || []) sizes.set(row.value, row.size);
    }
    return Object.fromEntries(list.map((c) => [c.id, sizes.get(c.id) ?? null]));
  }

  // The matches of a request in one treebank: their number, and when asked, their numbers by the
  // value of a key (`by`) or by whether a condition holds (`whether`).
  async function count(corpus, request, { by, whether } = {}) {
    const clust = { dim: 0 };
    if (by) Object.assign(clust, { dim: 1, clust1_key: by });
    if (whether) Object.assign(clust, { dim: 1, clust1_whether: whether });
    const data = await call('count', { corpus: corpus.id, request, clust });
    const groups = (data.cluster_array || []).map((g) => ({ value: g.value, count: g.size }));
    return { count: data.nb_solutions, groups };
  }

  // Up to `limit` matching sentences of one treebank.
  async function sentences(corpus, request, limit) {
    const found = await call('search', {
      corpus: corpus.id,
      request,
      display: DISPLAY,
      clust: { dim: 0 },
    });
    if (!found.nb_solutions) return [];
    const more = await call('more_results', {
      uuid: found.uuid,
      cluster_path: [],
      named_cluster_path: [],
    });
    return (more.items || []).slice(0, limit).map((item) => {
      const meta = Array.isArray(item.meta) ? item.meta : [];
      const text = meta.find((m) => m.key === 'text');
      const html = typeof item.sentence === 'string' ? item.sentence : '';
      return {
        sent_id: item.sent_id,
        text: text ? plainText(text.value) : plainText(html).trim() || null,
        matched: [...html.matchAll(HIGHLIGHT)].map((m) => plainText(m[1])),
      };
    });
  }

  return { corpora, count, sentences, license, words };
}

// The UD language names a caller may give, for prompt argument completion.
export async function languageNames(grew) {
  return [...new Set((await grew.corpora()).map((c) => c.language))].sort();
}

// An optional Grew text argument: null when absent, refused when too long.
function grewText(args, name) {
  if (args[name] === undefined || args[name] === null || args[name] === '') return null;
  const value = need(args, name);
  if (value.length > MAX_REQUEST_CHARS) {
    throw new ToolError(`"${name}" is longer than ${MAX_REQUEST_CHARS} characters`);
  }
  return value;
}

const per = (count, size) => (size ? Math.round((count / size) * PER_WORDS * 100) / 100 : null);

// The values of a breakdown added up over treebanks, most frequent first, the tail as "other".
function merge(breakdowns) {
  const sums = new Map();
  for (const groups of breakdowns) {
    for (const g of groups) sums.set(g.value, (sums.get(g.value) || 0) + g.count);
  }
  const all = [...sums].map(([value, count]) => ({ value, count }));
  all.sort((a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value)));
  const rest = all.slice(MAX_BREAKDOWN).reduce((sum, g) => sum + g.count, 0);
  return { values: all.slice(0, MAX_BREAKDOWN), other: rest, distinct: all.length };
}

// Grew-match answers a condition with the groups "Yes" and "No".
function split(groups) {
  const yes = groups.find((g) => g.value === 'Yes')?.count || 0;
  const no = groups.find((g) => g.value === 'No')?.count || 0;
  return { matching: yes, not_matching: no };
}

const shareOf = ({ matching, not_matching }) =>
  matching + not_matching ? matching / (matching + not_matching) : null;

const string = { type: 'string' };
const nullableString = { type: ['string', 'null'] };
const nullableNumber = { type: ['number', 'null'] };
const nullableInteger = { type: ['integer', 'null'] };
const integer = { type: 'integer' };
const outside = { readOnlyHint: true, idempotentHint: true, openWorldHint: true };

export const CORPUS_TOOLS = [
  {
    name: 'find_corpora',
    title: 'Find the corpora of languages',
    description:
      'The Universal Dependencies treebanks of one or more languages, with their size in words, ' +
      'for query_corpus. A language is its UD name ("Russian", "Ancient Greek"), a Glottocode or ' +
      'an ISO 639-3 code. A language with no treebank is listed under not_found.',
    inputSchema: {
      type: 'object',
      properties: {
        languages: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: MAX_LANGUAGES,
        },
      },
      required: ['languages'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        languages: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              asked: string,
              language: string,
              corpora: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: string,
                    treebank: string,
                    version: string,
                    words: nullableInteger,
                    url: string,
                  },
                  required: ['id', 'treebank', 'version', 'words', 'url'],
                },
              },
            },
            required: ['asked', 'language', 'corpora'],
          },
        },
        not_found: { type: 'array', items: string },
      },
      required: ['languages', 'not_found'],
    },
    annotations: outside,
    async run(args, { grew, nameOf }) {
      const asked = Array.isArray(args.languages) ? [...new Set(args.languages)] : [];
      if (!asked.length || asked.some((a) => typeof a !== 'string' || !a.trim())) {
        throw new ToolError('"languages" needs one or more language names or codes');
      }
      if (asked.length > MAX_LANGUAGES) {
        throw new ToolError(`At most ${MAX_LANGUAGES} languages per call`);
      }
      const all = await grew.corpora();
      const named = (name) => all.filter((c) => fold(c.language) === fold(name.trim()));
      const languages = [];
      const notFound = [];
      for (const a of asked) {
        let found = named(a);
        if (!found.length && /^[a-z0-9:]+$/.test(a.trim())) {
          const name = await nameOf(a.trim()).catch(() => null);
          if (name) found = named(name);
        }
        if (found.length) languages.push({ asked: a, found });
        else notFound.push(a);
      }
      const sizes = await grew.words(languages.flatMap((l) => l.found));
      return {
        languages: languages.map(({ asked: a, found }) => ({
          asked: a,
          language: found[0].language,
          corpora: found.map((c) => ({
            id: c.id,
            treebank: c.treebank,
            version: c.version,
            words: sizes[c.id],
            url: corpusUrl(c.id),
          })),
        })),
        not_found: notFound,
      };
    },
  },
  {
    name: 'query_corpus',
    title: 'Count, break down and show examples in corpora',
    description:
      'Search Universal Dependencies treebanks (ids from find_corpora) with a Grew request ' +
      '(https://grew.fr/doc/request/) written in UD terms: forms, lemmas, upos, features, ' +
      'dependency relations, word order (<, <<) and sentence metadata (global { ... }). ' +
      'Gives the number of matches per treebank and in all, with the frequency per 10,000 words. ' +
      'Optionally: group_by breaks the matches down by a key such as "N.lemma" or "N.Case"; ' +
      'condition gives the share of matches for which a further condition holds, such as ' +
      '"N.form = N.lemma"; examples sets how many matching sentences to show (0 for none). ' +
      'Each treebank comes with its license and a Grew-match link to the same search.',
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
        request: {
          type: 'string',
          description:
            'A Grew request, such as "pattern { N [upos=NOUN, Case=Dat|Ins|Loc] }" for nouns in ' +
            'an oblique case',
        },
        group_by: {
          type: 'string',
          description: 'A key to break matches down by: "N.lemma", "N.Case", "V.VerbForm"',
        },
        condition: {
          type: 'string',
          description:
            'A further condition on the matched words, such as "N.form = N.lemma" (the noun keeps ' +
            'its dictionary form)',
        },
        examples: { type: 'integer', minimum: 0, maximum: MAX_EXAMPLES },
      },
      required: ['corpora', 'request'],
    },
    outputSchema: {
      type: 'object',
      properties: {
        request: string,
        total: integer,
        per_10000_words: nullableNumber,
        corpora: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: string,
              language: string,
              treebank: string,
              count: integer,
              words: nullableInteger,
              per_10000_words: nullableNumber,
              license: nullableString,
              url: string,
            },
            required: ['id', 'language', 'treebank', 'count', 'words', 'license', 'url'],
          },
        },
        breakdown: {
          type: 'object',
          properties: {
            by: string,
            values: {
              type: 'array',
              items: {
                type: 'object',
                properties: { value: {}, count: integer },
                required: ['value', 'count'],
              },
            },
            other: integer,
            distinct: integer,
          },
          required: ['by', 'values', 'other', 'distinct'],
        },
        proportion: {
          type: 'object',
          properties: {
            condition: string,
            matching: integer,
            not_matching: integer,
            share: nullableNumber,
            by_corpus: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  corpus: string,
                  matching: integer,
                  not_matching: integer,
                  share: nullableNumber,
                },
                required: ['corpus', 'matching', 'not_matching', 'share'],
              },
            },
          },
          required: ['condition', 'matching', 'not_matching', 'share', 'by_corpus'],
        },
        examples: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              corpus: string,
              sent_id: string,
              text: nullableString,
              matched: { type: 'array', items: string },
            },
            required: ['corpus', 'sent_id', 'text', 'matched'],
          },
        },
        source: {
          type: 'object',
          properties: { title: string, url: string },
          required: ['title', 'url'],
        },
      },
      required: ['request', 'total', 'per_10000_words', 'corpora', 'examples', 'source'],
    },
    annotations: outside,
    async run(args, { grew }) {
      const request = grewText(args, 'request');
      if (!request) throw new ToolError('"request" is required');
      const by = grewText(args, 'group_by');
      const whether = grewText(args, 'condition');
      const ids = Array.isArray(args.corpora) ? [...new Set(args.corpora)] : [];
      if (!ids.length) throw new ToolError('"corpora" is required');
      if (ids.length > MAX_CORPORA) throw new ToolError(`At most ${MAX_CORPORA} corpora per call`);
      const wanted = Number.isInteger(args.examples)
        ? Math.min(MAX_EXAMPLES, Math.max(0, args.examples))
        : DEFAULT_EXAMPLES;
      const all = await grew.corpora();
      const chosen = ids.map((id) => {
        const corpus = all.find((c) => c.id === id);
        if (!corpus) throw new ToolError(`No corpus "${id}"; find_corpora lists the ids`);
        return corpus;
      });
      const sizes = await grew.words(chosen);
      const corpora = [];
      const breakdowns = [];
      const shares = [];
      const examples = [];
      // One treebank after another, not all at once: Grew-match is a shared research service.
      for (const corpus of chosen) {
        const counted = await grew.count(corpus, request, { by });
        if (by) breakdowns.push(counted.groups);
        if (whether) {
          const parts = counted.count
            ? split((await grew.count(corpus, request, { whether })).groups)
            : { matching: 0, not_matching: 0 };
          shares.push({ corpus: corpus.id, ...parts, share: shareOf(parts) });
        }
        corpora.push({
          id: corpus.id,
          language: corpus.language,
          treebank: corpus.treebank,
          count: counted.count,
          words: sizes[corpus.id],
          per_10000_words: per(counted.count, sizes[corpus.id]),
          license: counted.count ? await grew.license(corpus) : null,
          url: corpusUrl(corpus.id, request),
        });
        if (counted.count && examples.length < wanted) {
          const items = await grew.sentences(corpus, request, wanted - examples.length);
          examples.push(...items.map((item) => ({ corpus: corpus.id, ...item })));
        }
      }
      const total = corpora.reduce((sum, c) => sum + c.count, 0);
      const words = corpora.every((c) => c.words)
        ? corpora.reduce((sum, c) => sum + c.words, 0)
        : 0;
      const result = { request, total, per_10000_words: per(total, words), corpora };
      if (by) result.breakdown = { by, ...merge(breakdowns) };
      if (whether) {
        const parts = {
          matching: shares.reduce((sum, s) => sum + s.matching, 0),
          not_matching: shares.reduce((sum, s) => sum + s.not_matching, 0),
        };
        result.proportion = {
          condition: whether,
          ...parts,
          share: shareOf(parts),
          by_corpus: shares,
        };
      }
      result.examples = examples;
      result.source = { title: 'Universal Dependencies, searched with Grew-match', url: GREW_PAGE };
      return result;
    },
  },
];

// The prompt that turns a question about usage into the two tools above.
export const CORPUS_PROMPTS = [
  {
    name: 'corpus_evidence',
    title: 'Evidence for a phenomenon in a language',
    description:
      'Examples and counts of a grammatical or lexical phenomenon in the corpora of a language',
    arguments: [
      { name: 'language', description: 'The language, such as "Russian"', required: true },
      {
        name: 'phenomenon',
        description: 'What to look for, such as "nouns that do not inflect for case"',
        required: true,
      },
    ],
    messages: ({ language, phenomenon }) => [
      {
        role: 'user',
        content: {
          type: 'text',
          text:
            `Find corpus evidence for this phenomenon in ${language}: ${phenomenon}\n\n` +
            `1. Call find_corpora with the language.\n` +
            '2. Write a Grew request in Universal Dependencies terms (upos, features, deprel, ' +
            'order) that matches the phenomenon. When the phenomenon is a share of a larger set, ' +
            'write the request for the larger set and the phenomenon as condition.\n' +
            '3. Call query_corpus on the treebanks, with group_by when the question asks which ' +
            'words or forms. When Grew-match refuses the request, fix it and call again.\n' +
            '4. Answer with the counts per treebank and in all, the frequency or share, the ' +
            'examples with their sentence ids, each treebank license and the Grew-match link, ' +
            'and say what the request does not capture.',
        },
      },
    ],
  },
];
