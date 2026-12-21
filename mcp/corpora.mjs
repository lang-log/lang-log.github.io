// The corpus search behind the MCP tools find_corpora and search_examples: a client of Grew-match
// (https://universal.grew.fr/), which searches every Universal Dependencies treebank by word,
// part of speech, morphological feature and dependency. It sends the caller's Grew request to
// Grew-match's server and hands back counts and sentences; Lang Log stores none of them.
// Grew-match has no documented API: the calls below are the ones its own page makes
// (grew-nlp/grew_match, js/main.js), so a change there needs a change here.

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

// The matched words in Grew-match's HTML of a sentence.
const HIGHLIGHT = /<span class="highlight">(.*?)<\/span>/g;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export class CorpusError extends Error {}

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

  // The number of matches of a request in one corpus.
  async function count(corpus, request) {
    const data = await call('count', { corpus: corpus.id, request, clust: { dim: 0 } });
    return data.nb_solutions;
  }

  // Up to `limit` matching sentences of one corpus, and whether the search saw the whole corpus.
  async function sentences(corpus, request, limit) {
    const found = await call('search', {
      corpus: corpus.id,
      request,
      display: DISPLAY,
      clust: { dim: 0 },
    });
    if (!found.nb_solutions) return { complete: found.status === 'complete', items: [] };
    const more = await call('more_results', {
      uuid: found.uuid,
      cluster_path: [],
      named_cluster_path: [],
    });
    const items = (more.items || []).slice(0, limit).map((item) => {
      const meta = Array.isArray(item.meta) ? item.meta : [];
      const text = meta.find((m) => m.key === 'text');
      const html = typeof item.sentence === 'string' ? item.sentence : '';
      return {
        sent_id: item.sent_id,
        text: text ? plainText(text.value) : plainText(html).trim() || null,
        matched: [...html.matchAll(HIGHLIGHT)].map((m) => plainText(m[1])),
      };
    });
    return { complete: found.status === 'complete', items };
  }

  return { corpora, count, sentences, license };
}
