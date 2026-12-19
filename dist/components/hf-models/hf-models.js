'use strict';
// Public metadata only: no tokens, inference, or model downloads.
window.LanguageModels = (() => {
  const cache = new Map(),
    pending = new Map(),
    ttl = 30 * 60 * 1000;
  const escape = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const reverse = Object.fromEntries(Object.entries(window.HF_ISO_MAP).map(([a, b]) => [b, a]));
  // The task shown to the right of each model's name, by the Hub's pipeline_tag. Models with
  // any other task, or none, are listed with nothing there (the owner's choice).
  const tasks = {
    'text-generation': 'Text generation / LLM',
    translation: 'Translation',
    'automatic-speech-recognition': 'Speech recognition',
    'text-to-speech': 'Text to speech',
    'sentence-similarity': 'Sentence similarity',
    'feature-extraction': 'Feature extraction',
    'fill-mask': 'Masked language modeling',
  };
  function codesFor(node) {
    if (!['language', 'dialect'].includes(node.level) || !/^[a-z]{3}$/.test(node.iso || ''))
      return [];
    return [...new Set([reverse[node.iso], node.iso].filter(Boolean))];
  }
  function modelLink(id) {
    if (typeof id !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(id)) return null;
    return 'https://huggingface.co/' + id.split('/').map(encodeURIComponent).join('/');
  }
  function selectModels(rows, codes) {
    const found = new Map();
    for (const m of rows) {
      const raw = m.cardData?.language,
        languages = (Array.isArray(raw) ? raw : [raw]).filter((x) => typeof x === 'string');
      const matched = languages.filter((x) => codes.includes(x));
      if (!modelLink(m.id) || !matched.length) continue;
      const old = found.get(m.id);
      found.set(m.id, {
        ...m,
        languages,
        matched: [...new Set([...(old?.matched || []), ...matched])],
      });
    }
    return [...found.values()].sort((a, b) => (b.downloads || 0) - (a.downloads || 0)).slice(0, 8);
  }
  function hubURL(code) {
    const q = new URLSearchParams({ language: code, sort: 'downloads' });
    return 'https://huggingface.co/models?' + q;
  }
  async function query(code) {
    const hit = cache.get(code);
    if (hit && Date.now() - hit.time < ttl) return hit.rows;
    if (pending.has(code)) return pending.get(code);
    const work = (async () => {
      const ctrl = new AbortController(),
        timer = setTimeout(() => ctrl.abort(), 15000);
      try {
        const q = new URLSearchParams({
          filter: code,
          sort: 'downloads',
          direction: '-1',
          limit: '20',
          full: 'true',
          cardData: 'true',
        });
        const res = await fetch('https://huggingface.co/api/models?' + q, {
          signal: ctrl.signal,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        });
        if (!res.ok) throw new Error('Hugging Face HTTP ' + res.status);
        const rows = await res.json();
        if (!Array.isArray(rows)) throw new Error('Unexpected model response');
        cache.set(code, { time: Date.now(), rows });
        return rows;
      } finally {
        clearTimeout(timer);
      }
    })();
    pending.set(code, work);
    try {
      return await work;
    } finally {
      pending.delete(code);
    }
  }
  // Links to the Hub end with its icon, as siteLink() in tools/components/materials_table.mjs writes.
  function modelHTML(m) {
    const scope =
      m.languages.includes('multilingual') ||
      m.languages.some((x) => /^[a-z]{2,3}$/.test(x) && !m.matched.includes(x))
        ? 'Multiple language tags'
        : 'Matching language tag';
    const license = m.cardData?.license;
    return `<article class="hf-model"><div class="hf-model-name"><a class="site-link" href="${escape(modelLink(m.id))}" target="_blank" rel="noopener noreferrer">${escape(m.id)}<span class="site-icon site-icon-huggingface" aria-hidden="true"></span></a>${Object.hasOwn(tasks, m.pipeline_tag) ? `<span class="hf-model-task">${escape(tasks[m.pipeline_tag])}</span>` : ''}</div><div class="hf-tags"><span>${escape(scope)}</span></div><small>Matched: ${m.matched.map(escape).join(', ')} · ${Number(m.downloads || 0).toLocaleString()} downloads${typeof license === 'string' ? ' · ' + escape(license) : ''}</small></article>`;
  }
  function mount(host, node, options = {}) {
    const codes = codesFor(node);
    // In the Languoid materials table the row's label is the heading (dist/components/record-page/record-page.js).
    host.innerHTML = options.heading === false ? '' : `<h3>Hugging Face models</h3>`;
    if (!codes.length) {
      host.insertAdjacentHTML(
        'beforeend',
        `<a class="hf-browse site-link" href="https://huggingface.co/models?search=${encodeURIComponent(node.name)}" target="_blank" rel="noopener noreferrer">Search the name on Hugging Face<span class="site-icon site-icon-huggingface" aria-hidden="true"></span></a>`,
      );
      return;
    }
    host.insertAdjacentHTML(
      'beforeend',
      `<div class="hf-links"></div><div class="hf-status" role="status" aria-live="polite"></div><div class="hf-list"></div><button type="button" class="hf-retry" hidden>Retry loading models</button>`,
    );
    const status = host.querySelector('.hf-status'),
      list = host.querySelector('.hf-list'),
      links = host.querySelector('.hf-links'),
      retry = host.querySelector('.hf-retry');
    let revision = 0;
    async function load() {
      const version = ++revision;
      links.innerHTML = codes
        .map(
          (c) =>
            `<a class="hf-browse site-link" href="${escape(hubURL(c))}" target="_blank" rel="noopener noreferrer">All ${escape(c)} models<span class="site-icon site-icon-huggingface" aria-hidden="true"></span></a>`,
        )
        .join('');
      status.textContent = 'Loading public model metadata from Hugging Face…';
      list.innerHTML = '';
      retry.hidden = true;
      const responses = await Promise.allSettled(codes.map(query));
      if (version !== revision || !host.isConnected) return;
      const good = responses.filter((r) => r.status === 'fulfilled'),
        failed = responses.length - good.length;
      const models = selectModels(
        good.flatMap((r) => r.value),
        codes,
      );
      list.innerHTML = models.map(modelHTML).join('');
      if (!good.length)
        status.textContent =
          'Could not reach Hugging Face. Use the links above or retry; this does not mean no models exist.';
      else if (!models.length)
        status.textContent =
          'No exact language-card matches in the returned sample. Other models or missing language metadata may exist; browse the Hub above.';
      else
        status.textContent = `${models.length} matching models · download-sorted sample, not an exhaustive list or quality ranking.`;
      if (failed && good.length)
        status.textContent += ' Some language-tag requests failed; results may be incomplete.';
      if (good.length) status.textContent += ' Loaded ' + new Date().toLocaleString() + '.';
      retry.hidden = !failed;
    }
    retry.addEventListener('click', load);
    load();
  }
  return { mount, codesFor, selectModels, modelLink };
})();
