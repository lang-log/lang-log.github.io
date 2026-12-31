// The data table and the facts table of the record pages (dist/components/data-table/).

import { escape } from './html.mjs';

// What a cell shows when the record has no value for it: every row and column stays, with a
// hyphen for the missing value (owner).
export const EMPTY = '-';

// One cell of a data table. The column's label is repeated inside the cell for the phone
// layout (dist/components/record-page/record-page.css shows each row as a block there).
function cell(content, label) {
  if (!content) {
    return `<td class="data-empty"><span class="data-label" aria-hidden="true">${escape(label)}</span>${EMPTY}</td>`;
  }
  return `<td><span class="data-label" aria-hidden="true">${escape(label)}</span>${content}</td>`;
}

// A table with a header row. Each row is [cells, row class]: one HTML string per column, an
// empty string for an empty cell, and "" when the row has no class of its own. With no rows,
// the table keeps its header and one row of empty cells.
export function dataTable(head, rows) {
  const all = rows.length ? rows : [[head.map(() => ''), '']];
  const thead = head.map((h) => `<th scope="col">${escape(h)}</th>`).join('');
  let body = '';
  for (const [cells, cls] of all) {
    const attr = cls ? ` class="${escape(cls)}"` : '';
    body += `<tr${attr}>` + cells.map((x, k) => cell(x, head[k])).join('') + '</tr>';
  }
  return `<table class="data-table"><thead><tr>${thead}</tr></thead><tbody>${body}</tbody></table>`;
}

// A table of one fact per row: the label as a row header, then the value (HTML). With
// headerHtml the labels are HTML too (links), otherwise plain text. An empty value shows EMPTY.
export function factsTable(rows, headerHtml = false) {
  const body = rows
    .map(
      ([k, v]) =>
        `<tr><th scope="row">${headerHtml ? k : escape(k)}</th><td>${v || EMPTY}</td></tr>`,
    )
    .join('');
  return `<table class="data-table facts-table"><tbody>${body}</tbody></table>`;
}
