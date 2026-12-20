// Zoom and pan for the maps drawn by tools/components/map.mjs (svg.lmap on the record pages)
// and for the map view of the top page (dist/components/explorer/explorer.js). Without JavaScript the map is a still picture; this
// script only adds movement.
//
// - The map goes round the world: dragging east or west never reaches an edge. The
//   background is drawn three times side by side (the world and one copy on each side),
//   the view's centre is kept on the middle copy, and every point is moved to the copy
//   nearest the centre of the view. North and south the map ends, as on other web maps.
// - Drag (mouse or one finger), pinch, Ctrl/Cmd + wheel or trackpad pinch, double click,
//   the + / - buttons (only with a mouse or trackpad), Reset, and the keyboard
//   (+ - arrows 0) move the view. Reset and the buttons glide to the new view instead of
//   jumping, unless the visitor asked for reduced motion.
// - Points keep one size on screen at every zoom and in the map view, by one rule on every
//   map (pointPx()): a member point has radius POINT_PX in CSS pixels, smaller on a narrow
//   map and when many points are shown. The other points keep their size relative to it
//   (data-r on the svg is the member radius tools/components/map.mjs wrote; without it, as on the top
//   page, every point is a member point). Border lines keep their width (vector-effect in
//   the map files), so nothing grows blurry or blobby.
// - The locator (tools/components/map.mjs) shows the whole world in the corner while the view is
//   narrower than half the world, on every map.
// - Once the view is narrower than TILE_BELOW, the 1:10m tiles in map/tiles/<name>/ for the
//   part in view are drawn over the 1:50m world map (see tools/build_land.py).
// - The three copies of the world and the 1:10m tiles overlap their neighbours with the
//   same land and sea (tools/build_land.py makes them so), so no seam shows between them
//   and nothing is outlined to hide one. The copies draw the sea that reaches into the
//   neighbours (#sea) instead of the square world (#sphere).
//
// - Map view: the button in the corner opens the map over the whole window, with nothing
//   else on screen; the close button, Esc or the browser's Back button closes it. The page
//   cannot scroll meanwhile, so a plain wheel zooms too. The view keeps its scale on screen
//   when it opens and closes, and takes the shape of the window. The address gets
//   #map-view (one history entry), so a shared link opens the map view at once.
// - Points: a tap (or click) near a point (circle or square) with data-g (Glottocodes, written by
//   tools/components/map.mjs, and by dist/components/explorer/explorer.js on the top page's map view), within TAP_PX on
//   screen, opens a drawer at the bottom of the window with its records: each record's name
//   linked to its page, its own name, its top-level family and its ISO 639-3 code. Names and
//   addresses come from dist/atlas-data.js and dist/lineage-paths.js, loaded on the first
//   tap. The drawer has three heights (DRAWER_STOPS), set by tapping or dragging its grip;
//   when it covers the point, the page scrolls or the map view glides to show the point.
//   Every map that mounts this script opens the same drawer. While it is open, its point is
//   drawn larger, over the others and with a ring (.lmap-picked), so it stands out among
//   crowded points; the PNG leaves the mark out. Hover outlines a point but opens nothing.
// - Stepping through points (issue #94): the < and > buttons glide to the previous or next
//   point, west to east, and open its drawer. A key entry under the map (data-points, a
//   selector written by build_paths.py) or a legend entry of the top page's map
//   (showGroup(), called by dist/components/explorer/explorer.js) makes its points the ones stepped through, and
//   goes to the first of them.
// - Download: the Download menu (the same <details class="menu downloads"> as download_menu() in
//   tools/components/download_menu.py) saves the map as it is on screen (land, borders, points),
//   from the same map files and the colours the page's CSS gives them: as a PNG PNG_WIDTH_PX
//   wide whatever the size of the screen, or as an SVG.
//
// - Globe: where the page loads dist/components/globe/globe.js, the Globe button shows the same
//   map on a globe in the same box, and again the flat map. Taps, stepping, Reset, + and
//   -, Download and the map view work on the globe too (they ask the globe where a point is);
//   the map view of the globe is at #globe-view.
//
// Other pages can reuse it: window.LangLogMap.mount(svg) on an <svg> with the attributes
// tools/components/map.mjs writes (viewBox, data-map, data-base, data-min, data-world, data-r). The
// svg receives an "lmap:view" event, detail {k, x, y, w, h}, after every change; k is the
// view width divided by the starting width. A page that adds or replaces points, or the
// entries of its key, after mounting calls refresh() on the object mount returns; this
// script sizes the new points and makes the new key entries buttons.
(function () {
  'use strict';
  var TILE_BELOW = 700; // view width (SVG units) below which tiles are drawn
  var STEP = 1.6; // zoom factor of one button press or key press
  var GLIDE_MS = 550; // length of the Reset animation
  var STEP_MS = 220; // length of the + / - animation
  var HASH = '#map-view'; // address of the map view
  var GLOBE_HASH = '#globe-view'; // address of the map view showing the globe
  var TAP_PX = 14; // how far from a point (screen pixels) a tap still hits it
  var DRAG_PX = 4; // how far (screen pixels) a press may move and still be a tap
  // Radius on screen (CSS pixels) of a member point, at every zoom, on every map.
  var POINT_PX = 4;
  // On a map narrower than NARROW_MAP_PX (CSS pixels), points are NARROW_SHARE of that size,
  // and with more than MANY_POINTS points shown, MANY_SHARE of it again, so dense maps and
  // phone screens do not turn into one blot.
  var NARROW_MAP_PX = 600;
  var NARROW_SHARE = 0.65;
  var MANY_POINTS = 3000;
  var MANY_SHARE = 0.7;
  function pointPx(mapPx, count) {
    return (
      POINT_PX * (mapPx < NARROW_MAP_PX ? NARROW_SHARE : 1) * (count > MANY_POINTS ? MANY_SHARE : 1)
    );
  }
  // A point stepped to is shown in a view at most 1/FOCUS_SHARE of the world wide, so the
  // glide to it is visible even from the whole world.
  var FOCUS_SHARE = 4;
  // The point whose drawer is open is drawn PICK_SHARE times its size, on top of the others, with
  // the ring of .lmap-picked (dist/components/record-page/record-page.css), so it can be told apart among crowded points.
  var PICK_SHARE = 1.8;
  var PICKED = 'lmap-picked';
  // Heights of the drawer of a point's records, as shares of the window's height: low, half
  // (where it opens) and high. A tap on its grip goes to the next one.
  var DRAWER_STOPS = [0.3, 0.5, 0.88];
  // Width of the PNG in pixels, on every screen (the owner's request, 2026-11-28: a phone gave
  // 759 x 379); the height follows the map's shape on screen.
  var PNG_WIDTH_PX = 3000;
  var FILE_NAME = 'lang-log-map';
  // Points are circles, or squares (<rect>) for the other members of a record's parent
  // (tools/components/map.mjs). These read and change a point's centre and its radius (half the
  // side of a square), whichever shape it has.
  function isSquare(p) {
    return p.tagName.toLowerCase() === 'rect';
  }
  function pointR(p) {
    return isSquare(p) ? parseFloat(p.getAttribute('width')) / 2 : parseFloat(p.getAttribute('r'));
  }
  function pointXY(p) {
    if (!isSquare(p)) return [parseFloat(p.getAttribute('cx')), parseFloat(p.getAttribute('cy'))];
    var r = pointR(p);
    return [parseFloat(p.getAttribute('x')) + r, parseFloat(p.getAttribute('y')) + r];
  }
  function setPointR(p, r) {
    if (!isSquare(p)) {
      p.setAttribute('r', r);
      return;
    }
    var c = pointXY(p);
    p.setAttribute('x', +(c[0] - r).toFixed(3));
    p.setAttribute('y', +(c[1] - r).toFixed(3));
    p.setAttribute('width', 2 * r);
    p.setAttribute('height', 2 * r);
  }
  function setPointX(p, x) {
    if (isSquare(p)) p.setAttribute('x', +(x - pointR(p)).toFixed(2));
    else p.setAttribute('cx', x);
  }
  // Every point a page draws: the circles, and the squares of tools/components/map.mjs.
  var POINTS = 'circle, .lmap-ctx rect';

  var manifest = null,
    manifestWait = [],
    atlas = null,
    opened = null;

  // [{id, name, url}] of Glottocodes; url is '' for a record without its own page. root is
  // the site root relative to the page ("../../").
  function records(ids, root) {
    var A = window.AtlasData,
      P = window.LineagePaths;
    if (!A || !P)
      return Promise.resolve(
        ids.map(function (id) {
          return { id: id, name: id, url: '' };
        }),
      );
    if (!atlas) {
      A.base = root + 'data/';
      atlas = A.load().then(function (r) {
        return P.init(r.d.nodes, r.d.roots, root).then(function () {
          return r.d.nodes;
        });
      });
      atlas.catch(function () {
        atlas = null;
      });
    }
    return atlas.then(function (nodes) {
      return ids.map(function (id) {
        var n = nodes[id],
          top = n && n.root !== id ? nodes[n.root] : null;
        return {
          id: id,
          name: n ? n.name : id,
          url: n ? root + P.url(id) : '',
          native: n && n.nativeNames.length ? n.nativeNames[0].text : '',
          family: top ? { name: top.name, url: root + P.url(top.id) } : null,
          iso: n ? n.iso : '',
        };
      });
    });
  }

  // One record in the drawer: its name linked to its page, its own name for itself, the
  // top-level family it belongs to and its ISO 639-3 code, each only where the data has it.
  // Its place is left out: the map already shows it (the owner's choice).
  function link(text, url) {
    var a = document.createElement(url ? 'a' : 'span');
    a.className = 'lname';
    a.textContent = text;
    if (url) a.href = url;
    return a;
  }
  function recordEntry(r) {
    var item = document.createElement('article');
    item.className = 'lmap-drawer-record';
    var h = document.createElement('h2');
    h.appendChild(link(r.name, r.url));
    item.appendChild(h);
    if (r.native) {
      var own = document.createElement('p');
      own.className = 'notranslate';
      own.dir = 'auto';
      own.textContent = r.native;
      item.appendChild(own);
    }
    if (r.family) {
      var fam = document.createElement('p');
      fam.appendChild(link(r.family.name, r.family.url));
      item.appendChild(fam);
    }
    if (r.iso) {
      var table = document.createElement('table'),
        row = table.insertRow(),
        th = document.createElement('th');
      th.scope = 'row';
      th.textContent = 'ISO 639-3';
      row.appendChild(th);
      row.insertCell().textContent = r.iso;
      item.appendChild(table);
    }
    return item;
  }

  function icon(d) {
    var s = el('svg', {
      viewBox: '0 0 16 16',
      width: '16',
      height: '16',
      'aria-hidden': 'true',
      focusable: 'false',
    });
    s.appendChild(
      el('path', {
        d: d,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.6',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    return s;
  }
  var ICON_OPEN = 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4';
  var ICON_CLOSE = 'M3.5 3.5l9 9M12.5 3.5l-9 9';
  // The bar's symbols are drawn, not typed, so they look the same in every font and browser
  // (the owner's request, 2026-11-23). PREV, NEXT and RESET point left or right; record-page.css
  // mirrors them on right-to-left pages, as the < and > characters were mirrored there.
  var ICON_ZOOM_IN = 'M8 3v10M3 8h10';
  var ICON_ZOOM_OUT = 'M3 8h10';
  var ICON_PREV = 'M10 3L5 8l5 5';
  var ICON_NEXT = 'M6 3l5 5-5 5';
  // A back arrow that turns (↩), for Reset.
  var ICON_RESET = 'M6 3L3 6l3 3M3 6h6.5a3.5 3.5 0 0 1 0 7H6';
  var ICON_DOWNLOAD = 'M8 2v8M4.5 6.5L8 10l3.5-3.5M3 13.5h10';
  // A globe with its equator and a meridian, for the button that shows the globe.
  var ICON_GLOBE =
    'M8 1.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M1.5 8h13M8 1.5c-2.6 2-2.6 11 0 13M8 1.5c2.6 2 2.6 11 0 13';
  function viewHash(h) {
    return h === HASH || h === GLOBE_HASH;
  }

  function loadManifest(base, done) {
    if (manifest) return done(manifest);
    manifestWait.push(done);
    if (manifestWait.length > 1) return;
    fetch(base + 'tiles.json')
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .catch(function () {
        return null;
      })
      .then(function (m) {
        manifest = m || { grid: [1, 1], bounds: [0, 0, 1, 1], tiles: {} };
        manifestWait.splice(0).forEach(function (f) {
          f(manifest);
        });
      });
  }

  function el(name, attrs) {
    var e = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  function reducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function ease(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function mount(svg) {
    if (svg.__lmap) return svg.__lmap;
    var vb = svg.viewBox.baseVal;
    var home = { x: vb.x, y: vb.y, w: vb.width, h: vb.height };
    var homeAspect = home.w / home.h,
      aspect = homeAspect;
    // Map view: px is the width of the map on screen divided by its width in the page, so
    // points, tiles and zoom limits keep their size on screen.
    var full = false,
      px = 1,
      pageW = 0;
    // Sizes come only from the attributes tools/components/map.mjs writes; a map without them is not mounted.
    var name = svg.getAttribute('data-map');
    var base = svg.getAttribute('data-base');
    var minW = parseFloat(svg.getAttribute('data-min'));
    var wb = (svg.getAttribute('data-world') || '').split(' ').map(parseFloat);
    if (!name || base === null || !(minW > 0) || wb.length !== 4 || wb.some(isNaN)) return null;
    var world = { x: wb[0], y: wb[1], w: wb[2], h: wb[3] };
    var W = world.w;
    // The starting view may lie east of the 180th meridian (tools/components/map.py keeps a group of
    // points together); measure it on the middle copy of the world, as clamp() does.
    home.x -= W * Math.floor((home.x + home.w / 2 - world.x) / W);
    var view = { x: home.x, y: home.y, w: home.w, h: home.h };
    var raf = 0,
      glide = 0;
    // The globe (dist/components/globe/globe.js), made below when the page loads its script, and
    // whether it is shown instead of the flat map.
    var globe = null,
      globeOn = false;

    // Background: every layer three times, one world apart.
    var bg = svg.querySelector('.lmap-bg');
    if (!bg) {
      bg = el('g', { 'class': 'lmap-bg' });
      svg.insertBefore(bg, svg.querySelector(':scope > use'));
    }
    // The layers, in the order the page draws them (LAYERS in tools/components/map.mjs): each <use>
    // names its file, its layer (#sphere, #land, ...) and its class. Copies of a layer share a class.
    var layers = [],
      seen = {};
    Array.prototype.forEach.call(
      svg.querySelectorAll(':scope > use, .lmap-bg > use'),
      function (u) {
        var cls = u.getAttribute('class'),
          href = u.getAttribute('href').split('#');
        if (!seen[cls]) {
          seen[cls] = true;
          layers.push({ file: href[0], id: href[1], cls: cls });
        }
        u.parentNode.removeChild(u);
      },
    );
    // The copies of the world and the tiles (tools/build_land.py) hold the same layers, with
    // a sea that overlaps the neighbours in place of the square world.
    var tileLayers = layers.map(function (p) {
      return { id: p.id === 'sphere' ? 'sea' : p.id, cls: p.cls };
    });
    tileLayers.forEach(function (p, i) {
      [-1, 0, 1].forEach(function (k) {
        var u = el('use', { href: layers[i].file + '#' + p.id, 'class': p.cls });
        if (k) u.setAttribute('x', k * W);
        bg.appendChild(u);
      });
    });
    var tiles = el('g', { 'class': 'lmap-tiles' });
    tileLayers.forEach(function () {
      tiles.appendChild(el('g', {}));
    });
    // Tiles cover the whole world map under them, borders included, and carry their own.
    bg.appendChild(tiles);
    var shown = {};

    // Every point with its size relative to a member point (data-r: the member radius the
    // page was written with; without it every point is a member point), and their own x.
    var unitR = parseFloat(svg.getAttribute('data-r'));
    var scaled = null;
    function scaledPoints() {
      if (!scaled)
        scaled = allPoints().map(function (c) {
          if (c.__share === undefined) c.__share = unitR ? pointR(c) / unitR : 1;
          return [c, c.__share];
        });
      return scaled;
    }
    // The point whose drawer is open (PICK_SHARE), or null. It is moved to the end of its group so
    // that it is drawn over its neighbours.
    var picked = null;
    function pick(c) {
      if (c === picked) return;
      if (picked) picked.classList.remove(PICKED);
      picked = c;
      if (c) {
        c.classList.add(PICKED);
        c.parentNode.appendChild(c);
      }
      schedule();
      if (globeOn) globe.schedule();
    }
    var points = null;
    function allPoints() {
      if (!points) {
        points = Array.prototype.slice.call(svg.querySelectorAll(POINTS));
        points.forEach(function (c) {
          if (c.__x0 === undefined) {
            c.__x0 = pointXY(c)[0];
            c.__k = 0;
          }
        });
      }
      return points;
    }

    var inset = svg.querySelector('.lmap-inset > svg');
    var insetRects = inset ? Array.prototype.slice.call(inset.querySelectorAll('rect')) : [];
    if (inset && insetRects.length === 1) {
      insetRects.push(insetRects[0].cloneNode(false));
      inset.appendChild(insetRects[1]);
    }

    // Widest view: the whole world once, and never taller than the world.
    function lim(w) {
      return Math.min(Math.max(w, minW * px), W, world.h * aspect);
    }

    function fit(v) {
      v.w = lim(v.w);
      v.h = v.w / aspect;
      // East and west: keep the centre on the middle copy of the world.
      var c = v.x + v.w / 2;
      v.x -= W * Math.floor((c - world.x) / W);
      if (v.h >= world.h) v.y = world.y + (world.h - v.h) / 2;
      else v.y = Math.min(Math.max(v.y, world.y), world.y + world.h - v.h);
      return v;
    }
    function clamp() {
      fit(view);
    }
    // The starting view at the present size: its centre, at its scale on screen.
    function homeView() {
      var w = lim(home.w * px);
      return fit({ x: home.x + home.w / 2 - w / 2, y: home.y + home.h / 2 - w / aspect / 2, w: w });
    }

    function draw() {
      raf = 0;
      svg.setAttribute(
        'viewBox',
        [view.x, view.y, view.w, view.h]
          .map(function (v) {
            return +v.toFixed(2);
          })
          .join(' '),
      );
      var k = view.w / (home.w * px),
        e = view.w / px;
      // SVG units per CSS pixel; nothing to size while the map is not laid out.
      var box = svg.getBoundingClientRect(),
        unit = box.width && box.height ? Math.max(view.w / box.width, view.h / box.height) : 0;
      var sized = scaledPoints(),
        size = unit ? pointPx(box.width, sized.length) * unit : 0;
      for (var i = 0; size && i < sized.length; i++)
        setPointR(
          sized[i][0],
          +(size * sized[i][1] * (sized[i][0] === picked ? PICK_SHARE : 1)).toFixed(3),
        );
      // Each point goes to the copy of the world nearest the centre of the view.
      var cx = view.x + view.w / 2,
        ps = allPoints();
      for (var j = 0; j < ps.length; j++) {
        var p = ps[j],
          n = Math.round((cx - p.__x0) / W);
        if (n !== p.__k) {
          p.__k = n;
          setPointX(p, +(p.__x0 + n * W).toFixed(2));
        }
      }
      if (inset) {
        var show = e < W * 0.5;
        inset.parentNode.classList.toggle('lmap-inset-off', !show);
        if (show) {
          var iw = Math.min(view.w, view.h * 2) * 0.22,
            ih = iw / 2;
          inset.setAttribute('x', view.x + view.w - iw - view.w * 0.015);
          inset.setAttribute('y', view.y + view.h - ih - view.w * 0.015);
          inset.setAttribute('width', iw);
          inset.setAttribute('height', ih);
          var nx = view.x - W * Math.floor((view.x - world.x) / W);
          insetRects.forEach(function (r, i) {
            r.setAttribute('x', nx - i * W);
            r.setAttribute('y', view.y);
            r.setAttribute('width', view.w);
            r.setAttribute('height', view.h);
          });
        }
      }
      var hv = homeView();
      var moved =
        Math.abs(view.w - hv.w) > 0.01 ||
        Math.abs(view.x - hv.x) > 0.01 ||
        Math.abs(view.y - hv.y) > 0.01;
      if (!globeOn) svg.classList.toggle('lmap-moved', moved);
      svg.classList.toggle('lmap-in', e < home.w - 0.01);
      updateTiles(e);
      svg.dispatchEvent(
        new CustomEvent('lmap:view', {
          detail: { k: k, x: view.x, y: view.y, w: view.w, h: view.h },
        }),
      );
    }

    function schedule() {
      clamp();
      if (!raf) raf = requestAnimationFrame(draw);
    }

    function updateTiles(e) {
      if (e >= TILE_BELOW) {
        tiles.style.display = 'none';
        return;
      }
      tiles.style.display = '';
      loadManifest(base, function (m) {
        var have = m.tiles[name] || [];
        var gx = m.grid[0],
          gy = m.grid[1],
          b = m.bounds,
          tw = b[2] / gx,
          th = b[3] / gy;
        // Columns run on past the edge of the world; column c is tile c mod gx, one world over.
        var c0 = Math.floor((view.x - b[0]) / tw),
          c1 = Math.floor((view.x + view.w - b[0]) / tw);
        var r0 = Math.max(0, Math.floor((view.y - b[1]) / th)),
          r1 = Math.min(gy - 1, Math.floor((view.y + view.h - b[1]) / th));
        for (var c = c0; c <= c1; c++)
          for (var r = r0; r <= r1; r++) {
            var col = ((c % gx) + gx) % gx,
              shift = Math.floor(c / gx) * b[2];
            var id = col + '-' + r,
              key = id + '@' + Math.round(shift);
            if (shown[key] || have.indexOf(id) < 0) continue;
            shown[key] = true;
            var href = base + 'tiles/' + name + '/' + id + '.svg';
            // One group per layer, so no tile's sea covers the edge of its neighbour's land.
            tileLayers.forEach(function (p, i) {
              var u = el('use', { href: href + '#' + p.id, 'class': p.cls });
              if (shift) u.setAttribute('x', shift);
              tiles.childNodes[i].appendChild(u);
            });
          }
      });
    }

    function stop() {
      if (glide) {
        cancelAnimationFrame(glide);
        glide = 0;
      }
    }

    // Move smoothly to the view {x, y, w}: the centre slides along the shorter way round
    // the world while the width changes at an even rate of zoom.
    // done (optional) runs once the view is there.
    function glideTo(to, ms, done) {
      stop();
      to.w = lim(to.w);
      if (reducedMotion()) {
        view = { x: to.x, y: to.y, w: to.w, h: to.w / aspect };
        clamp();
        draw();
        if (done) done();
        return;
      }
      var fw = view.w,
        tw = to.w;
      var fx = view.x + view.w / 2,
        tx = to.x + to.w / 2;
      fx -= W * Math.round((fx - tx) / W);
      var fy = view.y + view.h / 2,
        ty = to.y + to.w / aspect / 2;
      var t0 = performance.now();
      function frame(now) {
        var t = Math.min(1, (now - t0) / ms),
          e = ease(t);
        var w = Math.exp(Math.log(fw) + (Math.log(tw) - Math.log(fw)) * e);
        var cx = fx + (tx - fx) * e,
          cy = fy + (ty - fy) * e;
        view = { x: cx - w / 2, y: cy - w / aspect / 2, w: w, h: w / aspect };
        clamp();
        draw();
        glide = t < 1 ? requestAnimationFrame(frame) : 0;
        if (!glide && done) done();
      }
      glide = requestAnimationFrame(frame);
    }

    // The view after zooming by factor f (>1 zooms in) keeping the SVG point (px, py) where it is.
    function zoomed(f, px, py) {
      if (px === undefined) {
        px = view.x + view.w / 2;
        py = view.y + view.h / 2;
      }
      var w = lim(view.w / f);
      var s = w / view.w;
      return { x: px - (px - view.x) * s, y: py - (py - view.y) * s, w: w };
    }
    function zoom(f, px, py) {
      stop();
      var v = zoomed(f, px, py);
      view.x = v.x;
      view.y = v.y;
      view.w = v.w;
      schedule();
    }
    function zoomSmooth(f) {
      if (globeOn) globe.zoom(f);
      else glideTo(zoomed(f), STEP_MS);
    }

    function toSvg(clientX, clientY) {
      var r = svg.getBoundingClientRect();
      // preserveAspectRatio meet: the view fills the box when the box has the same aspect.
      var scale = Math.max(view.w / r.width, view.h / r.height);
      var ox = (r.width - view.w / scale) / 2,
        oy = (r.height - view.h / scale) / 2;
      return [
        view.x + (clientX - r.left - ox) * scale,
        view.y + (clientY - r.top - oy) * scale,
        scale,
      ];
    }

    function reset() {
      if (globeOn) globe.reset();
      else glideTo(homeView(), GLIDE_MS);
    }

    // Pointers: one pans (a finger too, from the start: touch-action is none on the map,
    // so the page scrolls from outside the map), two pinch.
    var pts = {},
      start = null;
    function snapshot() {
      var ids = Object.keys(pts);
      if (!ids.length) {
        start = null;
        return;
      }
      var a = pts[ids[0]],
        b = pts[ids[1]] || a;
      start = {
        n: ids.length,
        view: { x: view.x, y: view.y, w: view.w },
        mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1,
      };
      start.at = toSvg(start.mid[0], start.mid[1]);
    }
    svg.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button !== 0) return;
      stop();
      pts[e.pointerId] = [e.clientX, e.clientY];
      try {
        svg.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is already gone */
      }
      svg.classList.add('lmap-drag');
      snapshot();
    });
    svg.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId] || !start) return;
      pts[e.pointerId] = [e.clientX, e.clientY];
      var ids = Object.keys(pts);
      if (start.n !== ids.length) snapshot();
      var a = pts[ids[0]],
        b = pts[ids[1]] || a;
      var mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      var f = ids.length > 1 ? Math.hypot(a[0] - b[0], a[1] - b[1]) / start.dist : 1;
      var w = lim(start.view.w / f),
        s = w / start.view.w;
      var scale = start.at[2] * s;
      view.w = w;
      view.x = start.at[0] - (start.at[0] - start.view.x) * s - (mid[0] - start.mid[0]) * scale;
      view.y = start.at[1] - (start.at[1] - start.view.y) * s - (mid[1] - start.mid[1]) * scale;
      schedule();
      e.preventDefault();
    });
    function up(e) {
      delete pts[e.pointerId];
      if (!Object.keys(pts).length) svg.classList.remove('lmap-drag');
      snapshot();
    }
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    svg.addEventListener(
      'wheel',
      function (e) {
        // Plain wheel scrolls the page; Ctrl/Cmd + wheel (and trackpad pinch, which browsers
        // report as Ctrl + wheel) zooms the map.
        // In the map view there is no page to scroll, so every wheel zooms.
        if (!full && !e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        var p = toSvg(e.clientX, e.clientY);
        zoom(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025)), p[0], p[1]);
      },
      { passive: false },
    );
    // Safari trackpad pinch.
    var g0 = null;
    svg.addEventListener('gesturestart', function (e) {
      e.preventDefault();
      stop();
      g0 = { w: view.w, at: toSvg(e.clientX, e.clientY) };
    });
    svg.addEventListener('gesturechange', function (e) {
      if (!g0) return;
      e.preventDefault();
      var w = lim(g0.w / e.scale);
      zoom(view.w / w, g0.at[0], g0.at[1]);
    });
    svg.addEventListener('gestureend', function () {
      g0 = null;
    });
    svg.addEventListener('dblclick', function (e) {
      var p = toSvg(e.clientX, e.clientY);
      glideTo(zoomed(e.shiftKey ? 1 / STEP : STEP, p[0], p[1]), STEP_MS);
    });
    svg.setAttribute('tabindex', '0');
    svg.setAttribute('data-shortcut', 'map');
    svg.addEventListener('keydown', function (e) {
      var d = view.w * 0.15,
        used = true;
      if (e.key === '+' || e.key === '=') zoomSmooth(STEP);
      else if (e.key === '-' || e.key === '_') zoomSmooth(1 / STEP);
      else if (e.key === '0') reset();
      else if (e.key === 'Escape' && full) closeView();
      else if (e.key === 'ArrowLeft') {
        stop();
        view.x -= d;
        schedule();
      } else if (e.key === 'ArrowRight') {
        stop();
        view.x += d;
        schedule();
      } else if (e.key === 'ArrowUp') {
        stop();
        view.y -= d;
        schedule();
      } else if (e.key === 'ArrowDown') {
        stop();
        view.y += d;
        schedule();
      } else used = false;
      if (used) e.preventDefault();
    });

    // Buttons, placed over the top right corner of the map.
    var bar = document.createElement('div');
    bar.className = 'lmap-tools';
    // Every button shows an icon and carries its label for screen readers and as a tooltip.
    // `shortcut` names the keyboard shortcut that presses it (dist/components/shortcuts/).
    function toolButton(path, text, onClick, shortcut) {
      var btn = document.createElement('button');
      btn.type = 'button';
      if (shortcut) btn.setAttribute('data-shortcut', shortcut);
      btn.appendChild(icon(path));
      btn.setAttribute('aria-label', text);
      btn.title = text;
      btn.addEventListener('click', onClick);
      return btn;
    }
    // The Download menu: the markup of download_menu() in tools/components/download_menu.py,
    // with one entry per format, named by its format alone (the owner's choice, 2026-11-28);
    // both save the current view.
    function downloadMenu() {
      var menu = document.createElement('details');
      menu.className = 'menu downloads';
      var summary = document.createElement('summary');
      summary.setAttribute('aria-label', 'Download');
      summary.title = 'Download';
      summary.appendChild(icon(ICON_DOWNLOAD));
      menu.appendChild(summary);
      var panel = document.createElement('div');
      panel.className = 'menu-panel';
      [
        ['PNG', exportPNG],
        ['SVG', exportSVG],
      ].forEach(function (entry) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = entry[0];
        b.addEventListener('click', function () {
          menu.open = false;
          entry[1]();
        });
        panel.appendChild(b);
      });
      menu.appendChild(panel);
      return menu;
    }
    // Two buttons in one box with a line between them, [ - | + ] and [ < | > ] (the owner's
    // requests, 2026-11-23); each half stays its own button, for the keyboard and screen
    // readers (record-page.css draws the box).
    function pair(className, first, second) {
      var box = document.createElement('span');
      box.className = className;
      box.appendChild(first);
      box.appendChild(second);
      bar.appendChild(box);
    }
    // Reset comes first, at the start of the bar: the left end, or the right end on
    // right-to-left pages (the owner's request, 2026-11-23).
    var resetBtn = toolButton(ICON_RESET, 'Reset view', reset);
    resetBtn.className = 'lmap-reset';
    bar.appendChild(resetBtn);
    // - and + only where a mouse or trackpad exists; on phones and tablets people pinch.
    var fine = !window.matchMedia || window.matchMedia('(any-pointer: fine)').matches;
    if (fine)
      pair(
        'lmap-pair',
        toolButton(ICON_ZOOM_OUT, 'Zoom out', function () {
          zoomSmooth(1 / STEP);
        }),
        toolButton(ICON_ZOOM_IN, 'Zoom in', function () {
          zoomSmooth(STEP);
        }),
      );
    pair(
      'lmap-pair lmap-step',
      toolButton(
        ICON_PREV,
        'Previous point',
        function () {
          step(-1);
        },
        'previous-point',
      ),
      toolButton(
        ICON_NEXT,
        'Next point',
        function () {
          step(1);
        },
        'next-point',
      ),
    );
    bar.appendChild(downloadMenu());
    var fullBtn = document.createElement('button');
    fullBtn.type = 'button';
    fullBtn.className = 'lmap-full-btn';
    fullBtn.setAttribute('data-shortcut', 'map-view');
    bar.appendChild(fullBtn);
    function label(open) {
      var t = open ? 'Close map view' : 'Map view';
      fullBtn.textContent = '';
      fullBtn.appendChild(icon(open ? ICON_CLOSE : ICON_OPEN));
      fullBtn.setAttribute('aria-label', t);
      fullBtn.title = t;
      fullBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    label(false);
    var parent = svg.parentNode;
    var wrap = document.createElement('div');
    wrap.className = 'lmap-wrap';
    parent.insertBefore(wrap, svg);
    wrap.appendChild(svg);
    wrap.appendChild(bar);
    // The key under the map (written by build_paths.py on record pages, filled by
    // dist/components/explorer/explorer.js on the top page) moves into the box with it, so the map view shows it
    // too (record-page.css places it over the map there).
    var key = wrap.parentNode.querySelector(':scope > .lmap-key');
    if (key) wrap.appendChild(key);
    // The globe: the same points on a globe, in the same box, turned on and off by its button
    // in the bar. Its svg goes before the map's, so the bar still follows the map's svg
    // (.lmap-moved + .lmap-tools in map.css).
    var globeBtn = null;
    if (window.LangLogGlobe) {
      globe = window.LangLogGlobe.create({
        flat: svg,
        points: allPoints,
        where: pointXY,
        radius: function (c, width) {
          var n = scaledPoints().length;
          return pointPx(width, n) * c.__share * (c === picked ? PICK_SHARE : 1);
        },
        home: function () {
          var hv = homeView();
          return [hv.x + hv.w / 2, hv.y + hv.h / 2];
        },
        free: function () {
          return full;
        },
        ease: ease,
        reducedMotion: reducedMotion,
        step: STEP,
        glideMs: GLIDE_MS,
        stepMs: STEP_MS,
        changed: function () {
          svg.classList.toggle('lmap-moved', globe.moved());
        },
      });
      wrap.insertBefore(globe.svg, svg);
      globeBtn = toolButton(ICON_GLOBE, 'Globe', function () {
        setGlobe(!globeOn);
      });
      globeBtn.className = 'lmap-globe-btn';
      globeBtn.setAttribute('aria-pressed', 'false');
      bar.insertBefore(globeBtn, fullBtn);
      pointEvents(globe.svg);
    }
    // Show the globe (on) or the flat map. The globe starts at the centre of the flat map's view.
    function setGlobe(on) {
      if (!globe || on === globeOn) return;
      stop();
      hidePop();
      globeOn = on;
      wrap.classList.toggle('lmap-globe-on', on);
      globeBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      // The keyboard shortcut that focuses the map goes to the one shown.
      (on ? globe.svg : svg).setAttribute('data-shortcut', 'map');
      (on ? svg : globe.svg).removeAttribute('data-shortcut');
      if (on) globe.show(view.x + view.w / 2, view.y + view.h / 2);
      else {
        globe.hide();
        draw();
      }
      if (full && location.hash !== (on ? GLOBE_HASH : HASH))
        try {
          history.replaceState(
            history.state,
            '',
            location.pathname + location.search + (on ? GLOBE_HASH : HASH),
          );
        } catch {
          /* keep the address as it is */
        }
    }
    // Each key entry that names its points becomes a button that steps through them; run
    // again by refresh() for entries a page adds later.
    function keyButtons() {
      if (!key) return;
      Array.prototype.forEach.call(key.querySelectorAll('li[data-points]'), function (li) {
        if (li.querySelector(':scope > .lmap-key-btn')) return;
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'lmap-key-btn';
        while (li.firstChild) b.appendChild(li.firstChild);
        li.appendChild(b);
        b.addEventListener('click', function () {
          // On a narrow screen the map may be partly off screen: bring it into view first.
          var r = svg.getBoundingClientRect();
          if (!full && (r.top < 0 || r.bottom > window.innerHeight))
            svg.scrollIntoView({ block: 'center' });
          showGroup(svg.querySelectorAll(li.getAttribute('data-points')));
        });
      });
    }
    keyButtons();
    // The part of the page that fills the window in the map view: the map, or a larger
    // box marked lmap-host that holds the map and its own overlays (the top page's map view).
    var host = wrap.closest('.lmap-host') || wrap;

    // Map view. resize() keeps the centre and the scale on screen while the box changes.
    var pushed = false,
      boxW = 0;
    // The width and centre the last resize asked for, before fit() held them inside the world,
    // and the view that came out. While the view is still that one, the next resize starts from
    // what was asked, so zooming the browser far out (or in) and back brings back the same view.
    var asked = null;
    function resize(before) {
      var r = svg.getBoundingClientRect();
      if (!r.width || !r.height || !before) return;
      var from =
        asked && asked.x === view.x && asked.y === view.y && asked.w === view.w ? asked : null;
      var cx = from ? from.cx : view.x + view.w / 2,
        cy = from ? from.cy : view.y + view.h / 2,
        w = ((from ? from.want : view.w) * r.width) / before;
      aspect = full ? r.width / r.height : homeAspect;
      px = full ? r.width / pageW : 1;
      view.w = lim(w);
      view.h = view.w / aspect;
      view.x = cx - view.w / 2;
      view.y = cy - view.h / 2;
      boxW = r.width;
      clamp();
      asked = { cx: cx, cy: cy, want: w, x: view.x, y: view.y, w: view.w };
      schedule();
    }
    // The map view's buttons, key and lines keep their size on the screen when the browser
    // zooms (dist/components/record-page/record-page.css). The scale is the window's longer side over --lmap-screen-base,
    // or 1 where the stylesheet sets no base (touch screens). --lmap-screen-grow is the part
    // above 1 (zoomed out: lengths are multiplied) and --lmap-screen-shrink the part below 1
    // (zoomed in: the boxes are shrunk with transform), so neither the browser's smallest font
    // size nor its whole-pixel borders can make them grow.
    var SCREEN_VARS = ['--lmap-screen-grow', '--lmap-screen-shrink'];
    function screenScale() {
      var base = parseFloat(getComputedStyle(host).getPropertyValue('--lmap-screen-base')),
        s = base > 0 ? Math.max(window.innerWidth, window.innerHeight) / base : 1;
      host.style.setProperty(SCREEN_VARS[0], String(Math.max(s, 1)));
      host.style.setProperty(SCREEN_VARS[1], String(Math.min(s, 1)));
    }
    function openView(push) {
      if (full) return;
      if (opened && opened !== api) opened.close(false);
      stop();
      var before = svg.getBoundingClientRect().width;
      pageW = before;
      full = true;
      opened = api;
      host.classList.add('lmap-full');
      document.documentElement.classList.add('lmap-full-open');
      screenScale();
      label(true);
      resize(before);
      draw();
      var hash = globeOn ? GLOBE_HASH : HASH;
      if (push && location.hash !== hash) {
        try {
          history.pushState({ lmap: 1 }, '', location.pathname + location.search + hash);
          pushed = true;
        } catch {
          /* no history entry: Back leaves the page */
        }
      }
      var shown = globeOn ? globe.svg : svg;
      try {
        shown.focus({ preventScroll: true });
      } catch {
        shown.focus();
      }
      window.addEventListener('resize', onResize);
    }
    function close(fromHistory) {
      if (!full) return;
      stop();
      hidePop();
      var before = svg.getBoundingClientRect().width;
      full = false;
      if (opened === api) opened = null;
      host.classList.remove('lmap-full');
      document.documentElement.classList.remove('lmap-full-open');
      SCREEN_VARS.forEach(function (v) {
        host.style.removeProperty(v);
      });
      label(false);
      window.removeEventListener('resize', onResize);
      resize(before);
      draw();
      if (!fromHistory && viewHash(location.hash)) {
        // Leave the entry the map view added, or drop the mark from an address that came with it.
        if (pushed) history.back();
        else
          try {
            history.replaceState(history.state, '', location.pathname + location.search);
          } catch {
            /* keep the address as it is */
          }
      }
      pushed = false;
      fullBtn.focus();
    }
    function closeView() {
      close(false);
    }
    function onResize() {
      screenScale();
      resize(boxW);
    }
    fullBtn.addEventListener('click', function () {
      if (full) closeView();
      else openView(true);
    });

    // Taps on points: a tap (or click) that did not end a drag picks the nearest circle with
    // data-g within TAP_PX on screen (points are only a few pixels wide) and opens the drawer of
    // its records at the bottom of the window (the owner's choice, in place of a box next to
    // the point). A tap elsewhere, the close button, Escape, dragging the drawer down, closing
    // the map view or new points (refresh()) close it. The same on the record maps and the top
    // page's map view. When the drawer covers the point, the flat map glides so the point sits
    // in the part of the map left free (uncover()).
    var root = base.replace(/map\/$/, '');
    var pop = null,
      popBody = null,
      popFor = null,
      popStop = 1,
      downAt = null,
      tapAt = null;
    // Each drawer gets a number; records whose names arrive after a newer tap or after
    // hidePop() are dropped.
    var popTap = 0;
    function hidePop() {
      popTap++;
      popFor = null;
      pick(null);
      if (pop && !pop.hidden) {
        pop.hidden = true;
        window.removeEventListener('keydown', drawerKey, true);
      }
    }
    // Escape closes the drawer before anything else (the map view keeps its own Escape).
    function drawerKey(e) {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      hidePop();
      svg.focus();
    }
    // The drawer's height for each stop, in pixels, and the shift that shows only that much.
    function stopPx(i) {
      return window.innerHeight * DRAWER_STOPS[i];
    }
    function setStop(i) {
      popStop = i;
      pop.style.transform = 'translateY(' + (stopPx(DRAWER_STOPS.length - 1) - stopPx(i)) + 'px)';
      if (popFor) uncover(popFor);
    }
    function makeDrawer() {
      pop = document.createElement('section');
      pop.className = 'lmap-drawer';
      pop.hidden = true;
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Records at this point');
      var grip = document.createElement('div');
      grip.className = 'lmap-drawer-grip';
      grip.setAttribute('aria-hidden', 'true');
      var x = document.createElement('button');
      x.type = 'button';
      x.className = 'lmap-drawer-close';
      x.setAttribute('aria-label', 'Close');
      x.appendChild(icon(ICON_CLOSE));
      x.addEventListener('click', function () {
        hidePop();
        svg.focus();
      });
      popBody = document.createElement('div');
      popBody.className = 'lmap-drawer-body';
      pop.appendChild(grip);
      pop.appendChild(x);
      pop.appendChild(popBody);
      document.body.appendChild(pop);
      // The grip: a tap steps through the heights, a drag sets one (the nearest stop), and a
      // drag below the lowest stop closes the drawer.
      var from = null,
        base0 = 0,
        dragged = false;
      grip.addEventListener('pointerdown', function (e) {
        from = e.clientY;
        base0 = stopPx(DRAWER_STOPS.length - 1) - stopPx(popStop);
        dragged = false;
        pop.classList.add('lmap-drawer-drag');
        grip.setPointerCapture(e.pointerId);
      });
      grip.addEventListener('pointermove', function (e) {
        if (from === null) return;
        var d = e.clientY - from;
        if (Math.abs(d) > DRAG_PX) dragged = true;
        pop.style.transform = 'translateY(' + Math.max(0, base0 + d) + 'px)';
      });
      function release(e) {
        if (from === null) return;
        var d = e.clientY - from;
        from = null;
        pop.classList.remove('lmap-drawer-drag');
        if (!dragged) {
          setStop((popStop + 1) % DRAWER_STOPS.length);
          return;
        }
        var shown = stopPx(DRAWER_STOPS.length - 1) - Math.max(0, base0 + d),
          best = 0;
        if (shown < stopPx(0) / 2) {
          hidePop();
          return;
        }
        for (var i = 1; i < DRAWER_STOPS.length; i++)
          if (Math.abs(stopPx(i) - shown) < Math.abs(stopPx(best) - shown)) best = i;
        setStop(best);
      }
      grip.addEventListener('pointerup', release);
      grip.addEventListener('pointercancel', release);
    }
    // When the drawer covers the point: on the page, the page scrolls so the point is in the
    // middle of the window above the drawer; in the map view, the flat map glides so the point
    // is in the middle of the part of the map the drawer leaves free. The globe stays as it is.
    function uncover(c) {
      if (!pop || pop.hidden) return;
      var xy = onScreen(c),
        top = window.innerHeight - stopPx(popStop);
      if (!xy || xy[1] < top - TAP_PX) return;
      if (!full) {
        window.scrollBy({
          top: xy[1] - top / 2,
          behavior: reducedMotion() ? 'auto' : 'smooth',
        });
        return;
      }
      if (globeOn) return;
      var r = svg.getBoundingClientRect(),
        free = Math.min(r.bottom, top);
      if (free - r.top < 2 * TAP_PX) return;
      var dy = ((xy[1] - (r.top + free) / 2) * view.w) / r.width;
      glideTo({ x: view.x, y: view.y + dy, w: view.w }, GLIDE_MS);
    }
    // The centre of a point on screen, or null while it is on the far side of the globe.
    function onScreen(c) {
      if (globeOn) return globe.place(c);
      var r = c.getBoundingClientRect();
      return [r.left + r.width / 2, r.top + r.height / 2];
    }
    function nearest(clientX, clientY) {
      var cs = svg.querySelectorAll('circle[data-g], .lmap-ctx rect[data-g]'),
        best = null,
        bd = Infinity;
      if (globeOn) {
        for (var g = 0; g < cs.length; g++) {
          var q = globe.place(cs[g]);
          if (!q) continue;
          var dq = Math.hypot(q[0] - clientX, q[1] - clientY);
          if (dq <= Math.max(TAP_PX, q[2] + 4) && dq < bd) {
            bd = dq;
            best = cs[g];
          }
        }
        return best;
      }
      var p = toSvg(clientX, clientY);
      for (var i = 0; i < cs.length; i++) {
        var c = cs[i],
          xy = pointXY(c),
          dx = xy[0] - p[0],
          dy = xy[1] - p[1];
        var d = Math.sqrt(dx * dx + dy * dy) / p[2];
        var reach = Math.max(TAP_PX, pointR(c) / p[2] + 4);
        if (d <= reach && d < bd) {
          bd = d;
          best = c;
        }
      }
      return best;
    }
    // The drawer opens only once the records' names have loaded (records() fetches the atlas
    // data on the first tap), so it never shows the bare ids of data-g in the meantime.
    function showPop(c) {
      if (c === popFor) return;
      var ids = c.getAttribute('data-g').split(' ').filter(Boolean);
      hidePop();
      popFor = c;
      var tap = popTap;
      records(ids, root).then(
        function (rs) {
          if (tap !== popTap) return;
          if (!pop) makeDrawer();
          popBody.textContent = '';
          rs.forEach(function (r) {
            popBody.appendChild(recordEntry(r));
          });
          popBody.scrollTop = 0;
          pick(c);
          var opening = pop.hidden;
          if (opening) {
            pop.style.height = stopPx(DRAWER_STOPS.length - 1) + 'px';
            pop.style.transform = 'translateY(100%)';
            pop.hidden = false;
            window.addEventListener('keydown', drawerKey, true);
            // Read the layout once, so the drawer slides up from below.
            void pop.offsetHeight;
          }
          setStop(opening ? (rs.length > 1 ? 1 : 0) : popStop);
        },
        function () {},
      );
    }
    // Taps work alike on the flat map and on the globe (pointEvents() below).
    pointEvents(svg);
    function pointEvents(surface) {
      // Where the finger or pointer went down and came up decides, not the click: phone
      // browsers move a tap's click towards the nearest element they think it meant.
      surface.addEventListener('pointerdown', function (e) {
        downAt = [e.clientX, e.clientY];
        tapAt = null;
      });
      surface.addEventListener('pointerup', function (e) {
        // A press that moved more than DRAG_PX was a drag, not a tap.
        var moved = downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > DRAG_PX;
        tapAt = downAt && !moved ? downAt : null;
        downAt = null;
      });
      surface.addEventListener('click', function () {
        var at = tapAt;
        tapAt = null;
        if (!at) return;
        var c = nearest(at[0], at[1]);
        if (c) showPop(c);
        else hidePop();
      });
    }

    // Stepping through points: group is the points the < and > buttons go through, west to
    // east (all points until a key or legend entry chooses some), at the index of the last one.
    var group = null,
      at = -1;
    function byPlace(list) {
      allPoints();
      return Array.prototype.filter
        .call(list, function (c) {
          return c.hasAttribute('data-g');
        })
        .sort(function (a, b) {
          var ax = a.__x0 === undefined ? pointXY(a)[0] : a.__x0,
            bx = b.__x0 === undefined ? pointXY(b)[0] : b.__x0;
          return ax - bx || pointXY(a)[1] - pointXY(b)[1];
        });
    }
    function focusPoint(c) {
      hidePop();
      if (globeOn) {
        globe.turnTo(c, function () {
          showPop(c);
        });
        return;
      }
      allPoints();
      var w = lim(Math.min(view.w, W / FOCUS_SHARE)),
        x0 = c.__x0 === undefined ? pointXY(c)[0] : c.__x0,
        cx = view.x + view.w / 2,
        x = x0 + W * Math.round((cx - x0) / W),
        y = pointXY(c)[1];
      glideTo({ x: x - w / 2, y: y - w / aspect / 2, w: w }, GLIDE_MS, function () {
        showPop(c);
      });
    }
    function step(d) {
      if (!group || !group.length || !group[0].isConnected) {
        group = byPlace(svg.querySelectorAll(POINTS));
        at = -1;
      }
      if (!group.length) return;
      at = at < 0 ? (d > 0 ? 0 : group.length - 1) : (at + d + group.length) % group.length;
      focusPoint(group[at]);
    }
    function showGroup(list) {
      group = byPlace(list);
      at = -1;
      step(1);
    }

    // PNG: the background layers (each <use> of a map file, in the order drawn) and the
    // points, painted on a canvas with the colours and line widths the page's CSS gives them.
    // A line with non-scaling-stroke (in the CSS, or written on a map file's path) keeps its
    // width on screen, as on the map; any other line is as wide in the units of the map as the
    // SVG draws it. Every point's outline is non-scaling (dist/components/record-page/record-page.css).
    var files = {};
    function mapFile(href) {
      if (!files[href])
        files[href] = fetch(new URL(href, document.baseURI))
          .then(function (r) {
            if (!r.ok) throw new Error(href);
            return r.text();
          })
          .then(function (t) {
            return new DOMParser().parseFromString(t, 'image/svg+xml');
          });
      return files[href];
    }
    // A number from computed style, or 1 when it has none.
    function share(v) {
      var n = parseFloat(v);
      return isNaN(n) ? 1 : n;
    }
    // The map as it is on screen, in the units of the map: the background colour and every
    // shape drawn (land and borders from the map files, then the points), each with the
    // colours, lines and opacity its CSS gives it. The drawer, and so the mark of its point, is
    // left out.
    // On the globe: its sea, land and borders, in the pixels of the globe's svg.
    function scene() {
      if (globeOn)
        return Promise.resolve(
          globe.layers().map(function (p) {
            return look(p, getComputedStyle(p), p.getAttribute('d') || '', 0, 1);
          }),
        ).then(withPoints);
      var uses = Array.prototype.filter.call(svg.querySelectorAll('.lmap-bg use'), function (u) {
        return getComputedStyle(u).display !== 'none' && !u.closest('[style*="display: none"]');
      });
      return Promise.all(
        uses.map(function (u) {
          return mapFile(u.getAttribute('href').split('#')[0]);
        }),
      )
        .then(function (docs) {
          var shapes = [];
          uses.forEach(function (u, i) {
            var own = docs[i].getElementById(u.getAttribute('href').split('#')[1]);
            if (!own || !own.getAttribute('d')) return;
            shapes.push(
              look(
                own,
                getComputedStyle(u),
                own.getAttribute('d'),
                parseFloat(u.getAttribute('x')) || 0,
                1,
              ),
            );
          });
          return shapes;
        })
        .then(withPoints);
    }
    // The points as drawn, without the mark of the point whose box is open.
    function withPoints(shapes) {
      var shown = globeOn ? globe.svg : svg;
      var redraw = globeOn ? globe.draw : draw;
      var was = picked;
      pick(null);
      redraw();
      Array.prototype.forEach.call(shown.querySelectorAll(POINTS), function (c) {
        if (c.closest('.lmap-inset')) return;
        var cs = getComputedStyle(c);
        if (cs.display === 'none') return;
        var xy = pointXY(c),
          r = pointR(c),
          d = isSquare(c)
            ? 'M' + (xy[0] - r) + ' ' + (xy[1] - r) + 'h' + 2 * r + 'v' + 2 * r + 'h' + -2 * r + 'Z'
            : 'M' +
              (xy[0] - r) +
              ' ' +
              xy[1] +
              'a' +
              r +
              ' ' +
              r +
              ' 0 1 0 ' +
              2 * r +
              ' 0' +
              'a' +
              r +
              ' ' +
              r +
              ' 0 1 0 ' +
              -2 * r +
              ' 0Z';
        shapes.push(look(c, cs, d, 0, share(cs.opacity)));
      });
      if (was && was.isConnected) {
        pick(was);
        redraw();
      }
      return { background: getComputedStyle(shown).backgroundColor, shapes: shapes };
    }
    // One shape of scene(): own is the drawn element (a map file's path or a point); a fill,
    // stroke or vector-effect written on it wins over the CSS, as in the SVG. A line that does
    // not scale (fixed) is in CSS pixels; the others are in units of the map.
    function look(own, cs, d, dx, opacity) {
      return {
        d: d,
        dx: dx,
        fill: own.getAttribute('fill') === 'none' ? 'none' : cs.fill,
        fillOpacity: share(cs.fillOpacity),
        stroke: own.getAttribute('stroke') === 'none' ? 'none' : cs.stroke,
        width: parseFloat(cs.strokeWidth) || 0,
        fixed: (own.getAttribute('vector-effect') || cs.vectorEffect) === 'non-scaling-stroke',
        opacity: opacity,
      };
    }
    // The size of the map on screen, in CSS pixels, or null while it has none.
    function screenBox() {
      var box = svg.getBoundingClientRect();
      return box.width && box.height ? box : null;
    }
    // The view of the map shown: the flat map's, or the globe's.
    function shownView() {
      return globeOn ? globe.view() : view;
    }
    function save(blob, ext) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = FILE_NAME + '.' + ext;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () {
        URL.revokeObjectURL(a.href);
      });
    }
    function exportPNG() {
      var box = screenBox();
      if (!box) return;
      var px = PNG_WIDTH_PX / box.width; // pixels of the PNG per CSS pixel on screen
      var canvas = document.createElement('canvas');
      canvas.width = PNG_WIDTH_PX;
      canvas.height = Math.round(box.height * px);
      var ctx = canvas.getContext('2d');
      var view = shownView();
      // preserveAspectRatio meet: the view, centred, as large as fits.
      var s = Math.min(canvas.width / view.w, canvas.height / view.h),
        ox = (canvas.width - view.w * s) / 2 - view.x * s,
        oy = (canvas.height - view.h * s) / 2 - view.y * s;
      scene()
        .then(function (m) {
          ctx.fillStyle = m.background;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          m.shapes.forEach(function (p) {
            // k turns CSS pixels of a fixed line into units of the map.
            var k = p.fixed ? px / s : 1;
            ctx.setTransform(s, 0, 0, s, ox + p.dx * s, oy);
            var shape = new Path2D(p.d);
            ctx.globalAlpha = p.opacity * p.fillOpacity;
            if (p.fill && p.fill !== 'none') {
              ctx.fillStyle = p.fill;
              ctx.fill(shape);
            }
            ctx.globalAlpha = p.opacity;
            if (p.stroke && p.stroke !== 'none' && p.width > 0) {
              ctx.strokeStyle = p.stroke;
              ctx.lineWidth = p.width * k;
              ctx.stroke(shape);
            }
          });
          canvas.toBlob(function (blob) {
            if (blob) save(blob, 'png');
          }, 'image/png');
        })
        .catch(function () {});
    }
    // The SVG has the size of the map on screen and its view, so fixed lines keep their width
    // in CSS pixels (vector-effect), and it can be enlarged without loss.
    function exportSVG() {
      var box = screenBox();
      if (!box) return;
      var view = shownView();
      scene()
        .then(function (m) {
          var NS = 'http://www.w3.org/2000/svg';
          var doc = document.implementation.createDocument(NS, 'svg', null);
          var root = doc.documentElement;
          function attrs(e, a) {
            Object.keys(a).forEach(function (n) {
              e.setAttribute(n, a[n]);
            });
            return e;
          }
          attrs(root, {
            viewBox: [view.x, view.y, view.w, view.h].join(' '),
            width: Math.round(box.width),
            height: Math.round(box.height),
          });
          root.appendChild(
            attrs(doc.createElementNS(NS, 'rect'), {
              x: view.x,
              y: view.y,
              width: view.w,
              height: view.h,
              fill: m.background,
            }),
          );
          m.shapes.forEach(function (p) {
            var e = attrs(doc.createElementNS(NS, 'path'), {
              d: p.d,
              fill: p.fill || 'none',
              stroke: p.width > 0 && p.stroke ? p.stroke : 'none',
            });
            if (p.dx) e.setAttribute('transform', 'translate(' + p.dx + ' 0)');
            if (p.fillOpacity !== 1) e.setAttribute('fill-opacity', p.fillOpacity);
            if (p.opacity !== 1) e.setAttribute('opacity', p.opacity);
            if (p.width > 0) e.setAttribute('stroke-width', p.width);
            if (p.fixed) e.setAttribute('vector-effect', 'non-scaling-stroke');
            root.appendChild(e);
          });
          var text = new XMLSerializer().serializeToString(doc);
          save(new Blob([text], { type: 'image/svg+xml' }), 'svg');
        })
        .catch(function () {});
    }

    var api = {
      svg: svg,
      zoom: zoom,
      reset: reset,
      // globe: show the globe (true) or the flat map (false) as the view opens.
      open: function (asGlobe) {
        if (asGlobe !== undefined) setGlobe(asGlobe);
        openView(true);
      },
      close: close,
      isOpen: function () {
        return full;
      },
      refresh: function () {
        // The points changed: a drawer for a point that may be gone is closed, and stepping
        // starts again from all points.
        hidePop();
        points = null;
        scaled = null;
        group = null;
        keyButtons();
        at = -1;
        schedule();
        if (globeOn) globe.refresh();
      },
      showGroup: showGroup,
      view: function () {
        return { x: view.x, y: view.y, w: view.w, h: view.h };
      },
    };
    svg.__lmap = api;
    // The size of the points depends on the width of the map on screen (pointPx()).
    window.addEventListener('resize', schedule);
    schedule();
    // An address with #map-view opens the first map in the map view, with #globe-view as a globe.
    if (viewHash(location.hash) && !opened) {
      if (location.hash === GLOBE_HASH) setGlobe(true);
      openView(false);
    }
    return api;
  }

  // Back and Forward move between the page and its map view.
  window.addEventListener('popstate', function () {
    if (viewHash(location.hash)) {
      if (!opened) {
        var s = document.querySelector('svg.lmap[data-map]');
        if (s && s.__lmap) s.__lmap.open(location.hash === GLOBE_HASH);
      }
    } else if (opened) opened.close(true);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && opened && !e.defaultPrevented) opened.close(false);
  });

  window.LangLogMap = { mount: mount };
  function all() {
    Array.prototype.forEach.call(document.querySelectorAll('svg.lmap[data-map]'), mount);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all);
  else all();
})();
