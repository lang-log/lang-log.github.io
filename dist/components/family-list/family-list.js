'use strict';
// The All languoids page (tools/build_home.py): each top-level record of the list opens into
// its members (issue #93) when it has any to show; a row without them is a plain outline row
// with nothing to open, as in the tree (owner, 2026-12-13). data-opens (family_row() in
// tools/components/family_list.py) says what a row opens into: "members" (its Glottolog
// members) or "trees" (only other sources' trees). The static row (its link, native names and
// notes) becomes the summary of a <details>; the members are drawn by
// dist/components/tree/tree.js (LangLogTree.members) the first time it opens, so the data
// loads only when a row is opened. Without scripts the rows are plain links.
(() => {
  const list = document.querySelector('.family-list');
  if (!list || !window.LangLogTree) return;
  // The tree's Download menu and list view button above the list.
  window.LangLogTree.start();

  function make(tag, cls) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }
  for (const li of list.querySelectorAll('li[data-root]')) {
    li.classList.add('outline-row');
    const opens = li.dataset.opens === 'members' || li.dataset.opens === 'trees';
    const box = make(opens ? 'details' : 'div', opens ? 'tree-node' : 'tree-node tree-leaf'),
      line = make(opens ? 'summary' : 'div', opens ? '' : 'tree-row');
    while (li.firstChild) line.appendChild(li.firstChild);
    box.appendChild(line);
    li.appendChild(box);
    if (!opens) continue;
    let drawn = null;
    box.addEventListener('toggle', () => {
      if (!box.open || drawn) return;
      drawn = window.LangLogTree.members(li.dataset.root).then((kids) => box.appendChild(kids));
      drawn.catch((e) => {
        drawn = null;
        console.error(e);
      });
    });
  }
})();
