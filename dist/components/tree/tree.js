'use strict';
// The classification tree of Lang Log, inside every record page (the outline of the branch
// below that record) and on the top page (the members that open under each row of the list,
// and the tree downloads). Every record has its own static page; this script only fills the
// outline, and choosing a record opens its page. The list is the only view (issue #93, and on
// record pages the owner's request of 2026-11-28): the tree is drawn only into the SVG download.
//
// Markup: one or more elements .atlas (atlas_html() in tools/components/tree.py), each with
//   data-base  path from the page to the site root ("" on the top page, "../" ...);
//   data-root  (record pages) the record whose branch is listed;
//   data-src   (record pages) the source of that branch: glottolog, wals or a study id;
//   data-branches  (record pages) "server" when the page server wrote the page, which also
//              answers the branch alone (AtlasData.branch()); otherwise the whole atlas loads.
// Each is mounted on its own, and finds its parts by class inside itself (.tree-outline,
// .tree-export ...), so a page may hold more than one tree.
// The top page's list (dist/components/explorer/explorer.js) opens each row into its members
// with members(), the Download menu exports the whole tree, and
// dist/components/explorer/explorer.js narrows both to the languages that match its conditions
// (window.LangLogTree.setMatch). The data is loaded on the first opened row or download.
// Search has its own page, <site>/q?q=<terms> (dist/q.html,
// dist/components/search-results/search-results.js).
(() => {
  const hosts = [...document.querySelectorAll('.atlas')];
  if (!hosts.length) return;
  // The page's font stack (--font in style.css, which follows the interface language), for the SVG export.
  const siteFont = () => getComputedStyle(document.body).fontFamily;
  const esc = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );

  // One tree: its own state and controls, inside `host`.
  function mount(host) {
    // A part of this tree, by its class (.tree-<part>).
    const $ = (part) => host.querySelector('.tree-' + part);
    const base = host.dataset.base || '',
      rootId = host.dataset.root || null,
      rootSrc = host.dataset.src || 'glottolog',
      branchPage = !!rootId;
    let data,
      unified,
      nodes,
      sourcePaths = {},
      positions = [];
    const bySource = new Map();
    const children = (sid, id) => bySource.get(sid + '|' + id) || [],
      source = (id) => unified.sources[id],
      title = (id) => source(id)?.title || id;
    // Every record is shown: there is no filter by kind (all records are languoids).
    const eligible = (n) => !!n;
    const tc = {},
      tok = (name) =>
        tc[name] ||
        (tc[name] = getComputedStyle(document.documentElement)
          .getPropertyValue('--' + name)
          .trim());
    // One colour for every node: all records are languoids, so the tree does not mark them by kind.
    const col = () => tok('primary');
    // Glottolog records to draw on the top page while conditions are set (the matching
    // languages, their ancestors and their dialects), or null for every record.
    let keep = null,
      matched = null;

    // The page of a record, relative to this page.
    function pageURL(id) {
      if (data.nodes[id]) return base + window.LineagePaths.url(id);
      if (sourcePaths[id]) return base + sourcePaths[id];
      return base + 'record.html?domain=language&id=' + encodeURIComponent(id);
    }
    function ancestors(id) {
      const a = [],
        seen = new Set();
      while (data.nodes[id] && !seen.has(id)) {
        seen.add(id);
        a.unshift(id);
        id = data.nodes[id].parent;
      }
      return a;
    }
    function native(n) {
      return [...new Set((n.nativeNames || []).map((r) => r.text))];
    }
    function rootsFiltered() {
      return data.roots.filter((id) => eligible(nodes[id]) && (!keep || keep.has(id)));
    }
    // Narrow the top-page tree to a set of Glottocodes (null: every record).
    function setMatch(ids) {
      matched = ids;
      if (!data) return;
      if (!ids) keep = null;
      else {
        keep = new Set();
        for (const id of ids) {
          for (const a of ancestors(id)) keep.add(a);
          const todo = [...(data.nodes[id]?.children || [])];
          while (todo.length) {
            const c = todo.pop();
            keep.add(c);
            todo.push(...(data.nodes[c]?.children || []));
          }
        }
      }
      renderOutline();
    }

    // Outline: each row links to the record's page; opening a row shows its members
    // in the same source, and below a Glottolog record the other sources' trees
    // attached there.
    function makeNode(id, sid = 'glottolog', trail = new Set(), sample = '') {
      const n = nodes[id],
        key = sid + '|' + id;
      if (trail.has(key)) {
        const p = document.createElement('p');
        p.textContent = 'Shared reference: ' + n.name;
        return p;
      }
      const path = new Set(trail);
      path.add(key);
      const el = document.createElement('details');
      el.className = 'tree-node' + (id === rootId ? ' selected-node' : '');
      const own = native(n),
        ps = new Set((unified.placements[id] || []).map((x) => x.source));
      const row = `<span class="rowname"><a href="${esc(pageURL(id))}">${esc(n.name)}</a>${sample && sample !== n.name ? `<small class="all-source-label">sample: ${esc(sample)}</small>` : ''}</span>${own.length ? `<span class="native-inline" dir="auto">${own.slice(0, 2).map(esc).join(' / ')}</span>` : ''}${(() => {
        // The flag is the symbol component's drawing (dist/components/symbol/).
        const m =
          (ps.size > 1 ? ps.size + ' sources' : '') +
          (unified.conflictIndex[id]
            ? '<span class="symbol symbol-flag" aria-hidden="true"></span>'
            : '');
        return m ? `<span class="rowmeta">${m}</span>` : '';
      })()}`;
      // A record with no members to show is a plain row: nothing to open (owner, 2026-12-13).
      if (!hasMembers(id, sid)) {
        const leaf = document.createElement('div');
        leaf.className = el.className + ' tree-leaf';
        const line = document.createElement('div');
        line.className = 'tree-row';
        line.innerHTML = row;
        leaf.appendChild(line);
        return leaf;
      }
      const sum = document.createElement('summary');
      sum.innerHTML = row;
      el.appendChild(sum);
      let populated = false;
      function populate() {
        if (populated) return;
        populated = true;
        el.appendChild(membersOf(id, sid, path));
      }
      el.populate = populate;
      el.addEventListener('toggle', (e) => {
        if (e.target === el && el.open) populate();
      });
      return el;
    }
    // The members of a record in one source that the outline shows.
    function shownChildren(id, sid) {
      return children(sid, id).filter(
        (e) => eligible(nodes[e.child]) && (!keep || keep.has(e.child)),
      );
    }
    // Other sources' trees attached to a record. They are left out while conditions are set:
    // the conditions are on Glottolog languages.
    function shownAnchors(id, sid) {
      return sid === 'glottolog' && !keep ? unified.anchors[id] || [] : [];
    }
    function hasMembers(id, sid) {
      return shownChildren(id, sid).length > 0 || shownAnchors(id, sid).length > 0;
    }
    // The members of a record in one source, each an outline row of its own.
    function membersOf(id, sid = 'glottolog', path = new Set(['glottolog|' + id])) {
      const kids = document.createElement('div');
      kids.className = 'node-children';
      for (const e of shownChildren(id, sid))
        kids.appendChild(makeNode(e.child, sid, path, e.sample));
      for (const a of shownAnchors(id, sid)) kids.appendChild(makeSourceBranch(a, path));
      return kids;
    }
    function makeSourceBranch(a, trail = new Set()) {
      const d = document.createElement('details');
      d.className = 'source-branch';
      const sum = document.createElement('summary');
      sum.innerHTML = `If following <strong>${esc(title(a.source))}</strong> <span class="symbol symbol-to" aria-hidden="true"></span>${a.type === 'catalog' ? 'catalog grouping' : 'sampled study tree'}`;
      d.appendChild(sum);
      let loaded = false;
      function load() {
        if (loaded) return;
        loaded = true;
        const wrap = document.createElement('div');
        wrap.appendChild(makeNode(a.root, a.source, trail));
        d.appendChild(wrap);
      }
      d.addEventListener('toggle', (e) => {
        if (e.target === d && d.open) load();
      });
      return d;
    }
    function renderOutline() {
      const out = $('outline');
      if (!data || !out) return;
      out.replaceChildren();
      if (branchPage) {
        const el = makeNode(rootId, rootSrc);
        out.appendChild(el);
        if (el.populate) {
          el.populate();
          el.open = true;
        }
        return;
      }
      for (const id of rootsFiltered()) out.appendChild(makeNode(id));
      if (keep) return;
      const intro = document.createElement('p');
      intro.className = 'root-context';
      intro.textContent = 'Trees across families';
      out.appendChild(intro);
      for (const a of unified.anchors.__unplaced__ || []) out.appendChild(makeSourceBranch(a));
    }
    // The tree for the SVG download: every record's place in a drawing.
    function layout() {
      if (!data) return;
      positions = [];
      let leaf = 0;
      function walk(id, sid, depth, parent, trail, attachment = false) {
        if (!eligible(nodes[id]) || trail.has(sid + '|' + id)) return null;
        if (keep && sid === 'glottolog' && !keep.has(id)) return null;
        const p = { id, sid, depth, parent, attachment, x: depth * 290, y: 0 };
        positions.push(p);
        const path = new Set(trail);
        path.add(sid + '|' + id);
        const kids = [];
        for (const e of children(sid, id)) {
          const c = walk(e.child, sid, depth + 1, p, path);
          if (c) kids.push(c);
        }
        if (sid === 'glottolog' && !keep)
          for (const a of unified.anchors[id] || []) {
            const c = walk(a.root, a.source, depth + 1, p, path, true);
            if (c) kids.push(c);
          }
        p.y = kids.length ? kids.reduce((s, c) => s + c.y, 0) / kids.length : leaf++ * 29;
        return p;
      }
      if (branchPage) walk(rootId, rootSrc, 0, null, new Set());
      else {
        for (const id of rootsFiltered()) {
          walk(id, 'glottolog', 0, null, new Set());
          leaf += 7;
        }
        if (!keep)
          for (const a of unified.anchors.__unplaced__ || []) {
            walk(a.root, a.source, 0, null, new Set());
            leaf += 7;
          }
      }
    }
    function bounds() {
      if (!positions.length) return { x: 0, y: 0, w: 500, h: 500 };
      let minx = Infinity,
        miny = Infinity,
        maxx = -Infinity,
        maxy = -Infinity;
      for (const p of positions) {
        minx = Math.min(minx, p.x);
        miny = Math.min(miny, p.y);
        maxx = Math.max(maxx, p.x);
        maxy = Math.max(maxy, p.y);
      }
      return { x: minx, y: miny, w: maxx - minx + 280, h: maxy - miny + 40 };
    }
    function exportSVG() {
      layout();
      const b = bounds(),
        pad = 300,
        w = b.w + 2 * pad,
        h = b.h + 2 * pad;
      const out = [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x - pad} ${b.y - pad} ${w} ${h}"><title>Lang Log — source-conditioned branches</title><desc>Edges in the accent colour attach alternative trees for navigation only; they do not assert ancestry. The other edges belong to the labeled source. Repeated IDs are references to shared records. Full paper links and assertions are in the XML export.</desc><rect x="${b.x - pad}" y="${b.y - pad}" width="${w}" height="${h}" fill="${tok('bg')}"/>`,
      ];
      for (const p of positions) {
        if (p.parent)
          out.push(
            `<path d="M${p.parent.x},${p.parent.y} L${p.x},${p.y}" fill="none" stroke="${p.attachment ? tok('secondary') : tok('muted')}" stroke-width="0.6"/>`,
          );
        out.push(
          `<g><title>${esc(p.id)} · according to ${esc(title(p.sid))}</title><circle cx="${p.x}" cy="${p.y}" r="2" fill="${col(nodes[p.id])}"/><text x="${p.x + 5}" y="${p.y + 3}" font-family="${esc(siteFont())}" font-size="9" fill="${tok('ink')}">${esc(nodes[p.id].name)}${p.attachment ? ' [' + esc(title(p.sid)) + ']' : ''}</text></g>`,
        );
      }
      out.push('</svg>');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(out, { type: 'image/svg+xml' }));
      a.download =
        (branchPage
          ? nodes[rootId].name
              .normalize('NFKD')
              // eslint-disable-next-line no-control-regex -- [^\x00-\x7f] drops every non-ASCII character
              .replace(/[^\x00-\x7f]/g, '')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '') || 'branch'
          : 'language-families') + '.svg';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }

    if ($('collapse'))
      $('collapse').onclick = () =>
        host.querySelectorAll('.tree-outline details[open]').forEach((e) => (e.open = false));
    $('export').onclick = () => {
      load().then(exportSVG);
    };
    document.addEventListener('themechange', () => {
      for (const k in tc) delete tc[k];
    });
    // Record pages load the data only when the tree is shown (dist/components/record-page/record-page.js);
    // the top page when a row of its list is first opened or the tree is downloaded.
    let loading = null;
    // The first segment of this page's address below the site root ("indo-european"): the
    // top-level record whose branch a Glottolog record page lists.
    function segment() {
      const root = new URL(base || './', location.href).pathname;
      if (!location.pathname.startsWith(root)) return null;
      return location.pathname.slice(root.length).split('/')[0] || null;
    }
    // The whole atlas and every source-only record's page.
    function whole() {
      return Promise.all([
        window.AtlasData.load(),
        fetch(base + 'source-paths.json')
          .then((r) => (r.ok ? r.json() : {}))
          .catch(() => ({})),
      ]);
    }
    function load() {
      if (loading) return loading;
      window.AtlasData.base = base + 'data/';
      // A Glottolog record page needs only its own top-level record's branch.
      // Only the page server has the branches (data-branches="server" in the pages it writes).
      const top =
        branchPage && rootSrc === 'glottolog' && host.dataset.branches === 'server'
          ? segment()
          : null;
      loading = (
        top
          ? window.AtlasData.branch(top).then(
              (b) => [b, b.sourcePaths],
              () => whole(),
            )
          : whole()
      ).then(async ([{ d, u }, sp]) => {
        data = d;
        unified = u;
        sourcePaths = sp;
        await window.LineagePaths.init(d.nodes, d.roots, base);
        nodes = { ...data.nodes, ...unified.extraNodes };
        for (const e of u.assertions) {
          if (!e.parent) continue;
          const k = e.source + '|' + e.parent;
          if (!bySource.has(k)) bySource.set(k, []);
          bySource.get(k).push(e);
        }
        if (matched) setMatch(matched);
      });
      loading.catch(() => {
        loading = null;
      });
      return loading;
    }
    let started = false;
    function start() {
      if (started) return;
      started = true;
      host.hidden = false;
      // The top page shows only the Download menu; its data waits for the first use.
      if (!branchPage) return;
      $('outline').innerHTML = '<p class="outline-empty">Loading records…</p>';
      load()
        .then(() => {
          if (branchPage && !nodes[rootId]) {
            $('outline').innerHTML =
              '<p class="load-error">This record is not in the tree data.</p>';
            return;
          }
          renderOutline();
        })
        .catch((e) => {
          $('outline').innerHTML =
            '<p class="load-error">' + esc(e.message) + '. Reload to retry.</p>';
          console.error(e);
        });
    }
    // The members of a top-level record, for a row of the top page's list: a promise of an
    // element whose rows open in turn.
    function members(id) {
      return load().then(() => membersOf(id));
    }
    // Record pages start it as the page opens when the tree is under the map, or else when the
    // visitor asks for the tree (dist/components/record-page/record-page.js); the top page
    // when the explorer shows its views (dist/components/explorer/explorer.js), with the
    // Download menu and no data.
    return { start, setMatch, members };
  }

  const trees = hosts.map(mount);
  // For the page's other scripts: start and narrow every tree; members() comes from the
  // first, the only one the top page has.
  window.LangLogTree = {
    start: () => trees.forEach((t) => t.start()),
    setMatch: (ids) => trees.forEach((t) => t.setMatch(ids)),
    members: (id) => trees[0].members(id),
  };
})();
