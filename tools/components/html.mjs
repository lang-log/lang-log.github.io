// Small helpers every markup module in tools/components/ uses, so the pages they write are the
// same whether the build (tools/render_records.mjs) or the page server (server/worker.mjs)
// writes them.

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#x27;' };

// Text and attribute values escaped for HTML: the same five characters, written the same way,
// as Python's html.escape(), which the Python generators use.
export function escape(text) {
  return String(text).replace(/[&<>"']/g, (c) => ENTITIES[c]);
}

// Python's round(): halves go to the even neighbour.
export function roundHalfEven(x) {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : r;
}

// A number with one decimal, as Python's f"{v:.1f}" writes it: an exact half of the last digit
// (only quarters, such as 0.25, can be one) goes to the even digit.
export function fixed1(v) {
  const negative = v < 0 || Object.is(v, -0);
  const s = Math.abs(v);
  let text = s.toFixed(1);
  if (Number.isInteger(s * 4) && (s * 4) % 2 === 1) {
    const tenths = Math.floor(s * 10);
    text = ((tenths % 2 === 0 ? tenths : tenths + 1) / 10).toFixed(1);
  }
  return (negative ? '-' : '') + text;
}

// Significant digits of Python's "g" format.
const G_DIGITS = 6;

// A number as Python's f"{v:g}" writes it, for the small numbers the charts use: six
// significant digits, no trailing zeros.
export function general(v) {
  const text = v.toPrecision(G_DIGITS);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}
