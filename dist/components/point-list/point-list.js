'use strict';
// The list under a map (the owner's choice: the map and the list are one view, in place of a
// box or a drawer over the map). It lives inside the map's box (.lmap-host), so the map view
// (#map-view, #globe-view; dist/components/map/map.js) shows it under the map too.
//   - A tapped point (lmap:pick from the map's svg, detail.ids) puts its records at the top
//     of the list, framed.
//   - On the top page, the languages that match the conditions (langlog:match from
//     dist/components/explorer/explorer.js, detail.ids; null while no condition is set)
//     follow, by name, drawn a part at a time as the list scrolls.
//   - With neither, the list is hidden.
// Each record: its name linked to its page, its own name for itself, the top-level family it
// belongs to and its ISO 639-3 code, each only where the data has it; its place is left out,
// because the map shows it (the owner's choice). Names and addresses come from
// dist/atlas-data.js and dist/lineage-paths.js, loaded the first time the list has records.
(() => {
  // Rows drawn at a time below the tapped point's records.
  const PART = 100;
  const lists = new Map(); // .lmap-host -> its list
  let atlas = null;

  // {id: {id, name, url, native, family: {name, url} | null, iso}} for the given Glottocodes;
  // root is the site root relative to the page ("../../").
  function records(ids, root) {
    const A = window.AtlasData,
      P = window.LineagePaths;
    if (!atlas) {
      A.base = root + 'data/';
      atlas = A.load().then((r) => P.init(r.d.nodes, r.d.roots, root).then(() => r.d.nodes));
      atlas.catch(() => {
        atlas = null;
      });
    }
    return atlas.then((nodes) =>
      ids
        .filter((id) => nodes[id])
        .map((id) => {
          const n = nodes[id],
            top = n.root !== id ? nodes[n.root] : null;
          return {
            id,
            name: n.name,
            url: root + P.url(id),
            native: n.nativeNames.length ? n.nativeNames[0].text : '',
            family: top ? { name: top.name, url: root + P.url(top.id) } : null,
            iso: n.iso || '',
          };
        }),
    );
  }

  function make(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function nameLink(text, url) {
    const a = make('a', 'lname', text);
    a.href = url;
    return a;
  }
  function row(r) {
    const li = make('li', 'point-list-row');
    li.appendChild(nameLink(r.name, r.url));
    if (r.native) {
      const own = make('span', 'point-list-own notranslate', r.native);
      own.dir = 'auto';
      li.appendChild(own);
    }
    if (r.family) {
      const fam = make('span', 'point-list-family');
      fam.appendChild(nameLink(r.family.name, r.family.url));
      li.appendChild(fam);
    }
    if (r.iso) {
      const code = make('span', 'point-list-code');
      code.appendChild(make('span', '', 'ISO 639-3'));
      code.appendChild(make('span', 'notranslate', r.iso));
      li.appendChild(code);
    }
    return li;
  }

  // The list of one map: picked (the tapped point's Glottocodes) and matched (the languages
  // that match the conditions, or null).
  function listOf(host) {
    if (lists.has(host)) return lists.get(host);
    const svg = host.querySelector('svg.lmap[data-base]');
    const box = make('section', 'point-list');
    box.hidden = true;
    box.setAttribute('aria-live', 'polite');
    const top = make('ul', 'point-list-picked'),
      rest = make('ul', 'point-list-rest');
    top.setAttribute('aria-label', 'Records at this point');
    box.append(top, rest);
    host.appendChild(box);
    const list = {
      box,
      top,
      rest,
      root: svg.getAttribute('data-base').replace(/map\/$/, ''),
      picked: [],
      matched: null,
      turn: 0,
      watch: null,
    };
    lists.set(host, list);
    return list;
  }

  // Draw the list again: the picked records, then the matching ones a part at a time.
  function draw(list, scroll) {
    const turn = ++list.turn;
    if (list.watch) list.watch.disconnect();
    const picked = new Set(list.picked),
      others = (list.matched || []).filter((id) => !picked.has(id));
    if (!list.picked.length && !others.length) {
      list.top.textContent = '';
      list.rest.textContent = '';
      list.box.hidden = true;
      refit(list);
      return;
    }
    Promise.all([records(list.picked, list.root), records(others, list.root)]).then(
      ([mine, theirs]) => {
        if (turn !== list.turn) return;
        theirs.sort((a, b) => a.name.localeCompare(b.name));
        list.top.replaceChildren(...mine.map(row));
        list.top.hidden = !mine.length;
        list.rest.textContent = '';
        list.box.hidden = false;
        refit(list);
        let shown = 0;
        const more = () => {
          list.rest.append(...theirs.slice(shown, shown + PART).map(row));
          shown += PART;
          if (shown >= theirs.length) list.watch.disconnect();
          else list.watch.observe(list.rest.lastElementChild);
        };
        list.watch = new IntersectionObserver((seen) => {
          if (!seen.some((e) => e.isIntersecting)) return;
          list.watch.disconnect();
          more();
        });
        more();
        if (scroll && mine.length) show(list);
      },
      (e) => console.error(e),
    );
  }

  // In the map view the list takes part of the window, so the map is told to take the shape
  // of what is left, as when the window itself is resized (dist/components/map/map.js).
  function refit(list) {
    if (list.box.closest('.lmap-full')) window.dispatchEvent(new Event('resize'));
  }

  // Bring the tapped point's records into sight: the list's own top in the map view, or the
  // page scrolled just enough elsewhere.
  function show(list) {
    if (list.box.closest('.lmap-full')) {
      list.box.scrollTop = 0;
      return;
    }
    list.box.scrollTop = 0;
    const r = list.top.getBoundingClientRect();
    if (r.top >= 0 && r.bottom <= window.innerHeight) return;
    const smooth = window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
    list.top.scrollIntoView({ block: 'nearest', behavior: smooth ? 'smooth' : 'auto' });
  }

  document.addEventListener('lmap:pick', (e) => {
    const host = e.target.closest('.lmap-host');
    if (!host) return;
    const list = listOf(host);
    list.picked = e.detail.ids;
    draw(list, true);
  });
  document.addEventListener('langlog:match', (e) => {
    const host = e.target.querySelector('.lmap-host');
    if (!host) return;
    const list = listOf(host);
    list.matched = e.detail.ids;
    draw(list, false);
  });
})();
