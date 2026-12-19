// The map (dist/components/map/): the inline SVG every map is drawn in, and the static
// distribution map of a record page.
//
// Each map is a small inline SVG: the shared background dist/map/land.svg (drawn by
// tools/build_land.py) is referenced with <use>, so it is downloaded once and cached, and each
// page adds only its own points. The map works without JavaScript; dist/components/map/map.js
// adds zoom and pan, and draws the 1:10m tiles (dist/map/tiles/) over this background for the
// part in view.
//
// The projection is tools/components/map.py's (Web Mercator, a square world WORLD_W wide; its
// scale is in map.json, which both read): it gives the points in SVG units, and this module
// lays them out. The map repeats to the east and west: the background is drawn once more on
// each side, so a view may cross the 180th meridian. The top page's map frame comes from here
// too (worldMap(), which tools/build_home.py gets through tools/map_world.mjs).
//
// Points are Glottolog's representative coordinates (one per record). They are not the area
// where a language is spoken.

import { escape, fixed1, roundHalfEven } from './html.mjs';
import MAP from './map.json' with { type: 'json' };

const WORLD_W = 2 * Math.PI * MAP.scale;
const WORLD_H = WORLD_W;
// The top of the view that shows the whole world once: the far north and south, where no
// language is, stay out of it.
const INSET_Y = -0.29 * WORLD_W;

const LAYERS = [
  ['sphere', 'lmap-sphere'],
  ['land', 'lmap-land'],
  ['borders', 'lmap-border'],
];

// Width / height of every map.
const ASPECT = 2.0;
// Smallest starting view, in SVG units (about 45 degrees of longitude at the equator).
const MIN_W = 240.0;
// Smallest view after zooming in (about 550 km across); written as data-min for
// dist/components/map/map.js.
const ZOOM_MIN_W = 30.0;
// Margin around the points, as a share of their extent.
const PAD = 0.12;

function view(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let w = Math.max((x1 - x0) * (1 + 2 * PAD), MIN_W);
  let h = Math.max((y1 - y0) * (1 + 2 * PAD), MIN_W / ASPECT);
  if (w / h < ASPECT) w = h * ASPECT;
  else h = w / ASPECT;
  const cx = (x0 + x1) / 2;
  let cy = (y0 + y1) / 2;
  if (w >= WORLD_W) return [cx - WORLD_W / 2, INSET_Y, WORLD_W, WORLD_W / ASPECT];
  cy = Math.min(Math.max(cy, -WORLD_H / 2 + h / 2), WORLD_H / 2 - h / 2);
  return [cx - w / 2, cy - h / 2, w, h];
}

// A coordinate with one decimal, without a trailing ".0".
function num(v) {
  const s = fixed1(v);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
}

// <use> elements for the background layers, once for each copy of the world in view. Copies
// lie WORLD_W apart; every layer of every copy comes before the next layer, so no copy's sea
// covers its neighbour's borders.
function background(href, vx, vw) {
  const copies = [-2, -1, 0, 1, 2].filter(
    (k) => k * WORLD_W - WORLD_W / 2 < vx + vw && k * WORLD_W + WORLD_W / 2 > vx,
  );
  let out = '';
  for (const [layer, cls] of LAYERS) {
    for (const k of copies) {
      const shift = k ? ` x="${num(k * WORLD_W)}"` : '';
      out += `<use class="${cls}" href="${href}#${layer}"${shift}/>`;
    }
  }
  return out;
}

// The two rectangles that mark the view on the locator (the second is used when the view
// crosses its edge).
function insetRects(vx, vy, vw, vh) {
  // The left edge in [-WORLD_W / 2, WORLD_W / 2).
  const nx = vx - WORLD_W * Math.floor((vx + WORLD_W / 2) / WORLD_W);
  const rect = (x) => `<rect x="${num(x)}" y="${num(vy)}" width="${num(vw)}" height="${num(vh)}"/>`;
  return rect(nx) + rect(nx - WORLD_W);
}

// The locator's width as a share of the map's, and its margin from the corner.
const INSET_SHARE = 0.22;
const INSET_MARGIN = 0.015;

// The locator: the whole world in the corner of a map, with the shown area marked. Every map
// gets one (record pages and the top page's map view), so they behave alike. It is hidden
// (lmap-inset-off) while the view is wider than half the world; dist/components/map/map.js
// shows, hides and moves it as the view changes.
function locator(land, vx, vy, vw, vh) {
  const iw = vw * INSET_SHARE;
  const ih = iw / ASPECT;
  const ix = vx + vw - iw - vw * INSET_MARGIN;
  const iy = vy + vh - ih - vw * INSET_MARGIN;
  const cls = vw < WORLD_W * 0.5 ? 'lmap-inset' : 'lmap-inset lmap-inset-off';
  return (
    `<g class="${cls}"><svg x="${num(ix)}" y="${num(iy)}" width="${num(iw)}" height="${num(ih)}" ` +
    `viewBox="${num(-WORLD_W / 2)} ${num(INSET_Y)} ${num(WORLD_W)} ${num(WORLD_W / ASPECT)}">` +
    `<use class="lmap-sphere" href="${land}#sphere"/><use class="lmap-land" href="${land}#land"/>` +
    `${insetRects(vx, vy, vw, vh)}</svg></g>`
  );
}

// The points of one kind, as circles (or squares): points that would overlap after zooming in
// as far as the map allows are drawn as one, with the Glottocodes of all of them in data-g.
function marks(pts, rad, vw, square) {
  const cells = new Map();
  const g = (rad * ZOOM_MIN_W) / vw;
  for (const [x, y, id] of pts) {
    const key = `${roundHalfEven(x / g)} ${roundHalfEven(y / g)}`;
    if (!cells.has(key)) cells.set(key, [x, y, []]);
    if (id) cells.get(key)[2].push(id);
  }
  let out = '';
  for (const [x, y, ids] of cells.values()) {
    const data = ids.length ? ` data-g="${escape(ids.join(' '))}"` : '';
    out += square
      ? `<rect x="${num(x - rad)}" y="${num(y - rad)}" width="${num(2 * rad)}" ` +
        `height="${num(2 * rad)}"${data}/>`
      : `<circle cx="${num(x)}" cy="${num(y)}" r="${num(rad)}"${data}/>`;
  }
  return out;
}

// The radius of the points, as a share of the view's width.
const POINT_SHARE = 1 / 200;

// An inline <svg> map. mapDir: relative URL of the map/ directory from the page, ending in
// "/"; version: the query that versions land.svg there ("?v=<hash>", or ""). main: [x, y, Glottocode] of the record's own members, drawn strong (at least one).
// context: the same for related records (sister languoids), drawn as grey squares.
export function mapSvg(mapDir, version, main, context, label) {
  // It starts on the record's own points; with none, on the sisters; with neither, on the
  // whole world, with no points (owner: every record page has a map).
  const start = main.length ? main : context;
  const [vx, vy, vw, vh] = start.length ? view(start) : WORLD_VIEW;
  const r = vw * POINT_SHARE;
  const parts = [];
  if (context.length) parts.push(`<g class="lmap-ctx">${marks(context, r, vw, true)}</g>`);
  if (main.length) parts.push(`<g class="lmap-main">${marks(main, r, vw, false)}</g>`);
  const head = `<title>${escape(label)}</title>`;
  const attrs = ` data-r="${num(r)}"`;
  return frame(mapDir, version, [vx, vy, vw, vh], label, attrs, head, parts.join(''));
}

// A view that shows the whole world once (the top page's map).
const WORLD_VIEW = [-WORLD_W / 2, INSET_Y, WORLD_W, WORLD_W / ASPECT];

// Every map's data-world (the square Web Mercator world).
const worldBox = () => `${num(-WORLD_W / 2)} ${num(-WORLD_H / 2)} ${num(WORLD_W)} ${num(WORLD_H)}`;

// The <svg> every map is drawn in: its attributes for dist/components/map/map.js (data-min is
// the smallest view width after zooming in), the background and the locator, around the points
// in body. version: the query that versions land.svg; view: [x, y, width, height] of the starting view; attrs: more attributes (each with
// a leading space); head: elements before the background (a <title>).
function frame(mapDir, version, [vx, vy, vw, vh], label, attrs, head, body) {
  const land = escape(mapDir + 'land.svg' + version);
  return (
    `<svg class="lmap" viewBox="${num(vx)} ${num(vy)} ${num(vw)} ${num(vh)}" role="img" aria-label="${escape(label)}" preserveAspectRatio="xMidYMid meet" ` +
    `data-map="land" data-base="${escape(mapDir)}" data-min="${num(ZOOM_MIN_W)}" ` +
    `data-world="${worldBox()}"${attrs}>` +
    `${head}<g class="lmap-bg">${background(land, vx, vw)}</g>${body}` +
    `${locator(land, vx, vy, vw, vh)}</svg>`
  );
}

// The top page's map, which shows the whole world once: its frame around `body`.
export function worldMap(label, attrs, body) {
  return frame('map/', '', WORLD_VIEW, label, attrs, '', body);
}
