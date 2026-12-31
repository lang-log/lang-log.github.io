// The globe: the points of a map (svg.lmap, tools/components/map.py) drawn on a globe instead
// of the flat map, for dist/components/map/map.js, which owns the button that turns it on and
// off and asks this script for everything it needs while the globe is shown.
//
// - The globe is an orthographic projection (the earth as seen from far away) of the same
//   land and borders as the flat map (the 1:50m world map, map/land.svg, read once), with the
//   same points: each point of the flat map gets a copy here, in a group with the same class,
//   so the page's CSS gives it the same look, and it is put where its place is on the globe.
//   Points on the far side are hidden.
// - Drag turns the globe under the pointer; two fingers, Ctrl/Cmd + wheel (any wheel where
//   map.js says the page does not scroll), double click and zoom() enlarge it; the arrow keys
//   turn it, + and - zoom it and 0 goes back to the starting view.
// - Land is clipped at the edge of the visible half: each ring of land that crosses the edge
//   is closed along the edge, the way its hidden part turns round the centre, and a ring
//   that holds the point straight behind the globe gets the whole edge taken off again, so
//   only land in front is filled.
//
// Use: LangLogGlobe.create(o) with
//   o.flat      the svg.lmap of the flat map (its data-base and data-world are read);
//   o.points()  the flat map's points (elements), in drawing order;
//   o.where(p)  a point's position in the units of the flat map;
//   o.radius(p, w) a point's radius on screen, in CSS pixels, on a map w CSS pixels wide;
//   o.home()    the centre of the flat map's starting view, in its units;
//   o.free()    true when a plain wheel may zoom (no page to scroll);
//   o.ease, o.reducedMotion   the flat map's own easing and motion setting;
//   o.step, o.glideMs, o.stepMs   the flat map's zoom factor of one step and the lengths of its
//               glides (Reset and stepping, and one zoom step);
//   o.changed() called after every drawing.
// It returns an object whose svg goes into the page next to the flat map (map.js places it).
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  // Starting radius of the globe, as a share of half the map's shorter side.
  var FIT_SHARE = 0.92;
  // Largest zoom: the radius at most MAX_ZOOM times the starting one.
  var MAX_ZOOM = 12;
  // A straight edge of the flat map longer than EDGE_DEG degrees of longitude (the edges of the
  // map at the 180th meridian and the far south) is split, so it bends with the globe.
  var EDGE_DEG = 2;
  // A vertex closer than MIN_STEP_PX on screen to the last one drawn is left out.
  var MIN_STEP_PX = 0.5;
  // Arcs along the edge of the globe are drawn in pieces of at most a quarter turn.
  var ARC_PIECE = Math.PI / 2;
  // Share of the radius an arrow key turns the globe.
  var KEY_TURN = 0.15;
  var DEG = Math.PI / 180;

  function el(name, attrs) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  // An angle in (-PI, PI].
  function turn(a) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a <= -Math.PI) a += 2 * Math.PI;
    return a;
  }
  function round(v) {
    return Math.round(v * 10) / 10;
  }

  // Land and borders of map/land.svg (Web Mercator, as tools/components/map.py writes it) as
  // rings and lines of unit vectors. scale: SVG units per radian of longitude.
  var shapes = {};
  function landShapes(url, scale, south) {
    if (!shapes[url])
      shapes[url] = fetch(new URL(url, document.baseURI))
        .then(function (r) {
          if (!r.ok) throw new Error(url);
          return r.text();
        })
        .then(function (t) {
          var doc = new DOMParser().parseFromString(t, 'image/svg+xml');
          function d(id) {
            var p = doc.getElementById(id);
            return p ? p.getAttribute('d') || '' : '';
          }
          var land = parsePath(d('land'), scale);
          // The flat map ends at its southern edge; the cap of the earth beyond it is land
          // (the Antarctic), turned the same way as the other land.
          if (land.length) land.push(cap(south, sign(land), scale));
          return { land: land, borders: parsePath(d('borders'), scale) };
        });
    return shapes[url];
  }
  // [[x, y, x, y, ...], ...] in the units of the map, one list per M of a path of M, l and z.
  function parsePath(d, scale) {
    var out = [],
      cur = null,
      x = 0,
      y = 0,
      maxStep = EDGE_DEG * DEG * scale;
    var re = /([Mlz])([^Mlz]*)/g,
      m;
    while ((m = re.exec(d))) {
      var n = m[2].trim()
        ? m[2]
            .trim()
            .split(/[\s,]+/)
            .map(parseFloat)
        : [];
      if (m[1] === 'M') {
        x = n[0];
        y = n[1];
        cur = [x, y];
        out.push(cur);
      } else if (m[1] === 'l' && cur) {
        for (var i = 0; i + 1 < n.length; i += 2) {
          var pieces = Math.ceil(Math.abs(n[i]) / maxStep) || 1;
          for (var k = 1; k <= pieces; k++)
            cur.push(x + (n[i] * k) / pieces, y + (n[i + 1] * k) / pieces);
          x += n[i];
          y += n[i + 1];
        }
      }
    }
    return out;
  }
  // 1 or -1: the way the largest ring turns on the flat map.
  function sign(rings) {
    var best = 0;
    rings.forEach(function (r) {
      var a = 0;
      for (var i = 0; i < r.length; i += 2) {
        var j = (i + 2) % r.length;
        a += r[i] * r[j + 1] - r[j] * r[i + 1];
      }
      if (Math.abs(a) > Math.abs(best)) best = a;
    });
    return best < 0 ? -1 : 1;
  }
  // The ring along the southern edge of the flat map (y = edgeY), going east or west so that
  // the cap south of it is inside, as the land is inside its rings.
  function cap(edgeY, way, scale) {
    var out = [],
      n = Math.ceil(360 / EDGE_DEG);
    for (var i = 0; i < n; i++) {
      var lon = -Math.PI + (2 * Math.PI * i) / n;
      out.push(way * lon * scale, edgeY);
    }
    return out;
  }
  function create(o) {
    var flat = o.flat;
    var wb = flat.getAttribute('data-world').split(' ').map(parseFloat);
    var W = wb[2];
    var scale = W / (2 * Math.PI); // SVG units per radian of longitude
    var south = wb[1] + wb[3]; // y of the southern edge
    function lonLat(x, y) {
      return [x / scale, Math.atan(Math.sinh(-y / scale))];
    }
    function vector(x, y) {
      var ll = lonLat(x, y),
        c = Math.cos(ll[1]);
      return [c * Math.cos(ll[0]), c * Math.sin(ll[0]), Math.sin(ll[1])];
    }
    function toVectors(xy) {
      var v = new Float64Array((xy.length / 2) * 3),
        mean = [0, 0, 0];
      for (var i = 0, j = 0; i < xy.length; i += 2, j += 3) {
        var p = vector(xy[i], xy[i + 1]);
        v[j] = p[0];
        v[j + 1] = p[1];
        v[j + 2] = p[2];
        mean[0] += p[0];
        mean[1] += p[1];
        mean[2] += p[2];
      }
      return { v: v, mean: mean };
    }

    var svg = el('svg', {
      'class': 'lmap lmap-globe',
      role: 'img',
      'aria-label': flat.getAttribute('aria-label') || '',
      tabindex: '0',
    });
    var sea = el('path', { 'class': 'lmap-sphere' }),
      landEl = el('path', { 'class': 'lmap-land' }),
      bordersEl = el('path', { 'class': 'lmap-border' });
    svg.appendChild(sea);
    svg.appendChild(landEl);
    svg.appendChild(bordersEl);
    var dots = el('g', {});
    svg.appendChild(dots);

    var geo = null;
    var homeLL = [0, 0],
      lon0 = 0,
      lat0 = 0,
      zoomK = 1,
      shown = false,
      raf = 0,
      glide = 0;
    var box = { w: 0, h: 0, cx: 0, cy: 0, r: 0 };
    // The copies of the points: [{src, copy, v}] with the place last drawn (x, y, r) or null.
    var copies = [];

    function measure() {
      var r = svg.getBoundingClientRect();
      box.w = r.width;
      box.h = r.height;
      box.cx = r.width / 2;
      box.cy = r.height / 2;
      box.r = (Math.min(r.width, r.height) / 2) * FIT_SHARE * zoomK;
      if (r.width && r.height)
        svg.setAttribute('viewBox', '0 0 ' + round(r.width) + ' ' + round(r.height));
    }

    function refresh() {
      dots.textContent = '';
      copies = [];
      var groups = new Map();
      o.points().forEach(function (p) {
        var parent = p.parentNode;
        var g = groups.get(parent);
        if (!g) {
          g = el('g', {});
          if (parent && parent.getAttribute && parent.getAttribute('class'))
            g.setAttribute('class', parent.getAttribute('class'));
          groups.set(parent, g);
          dots.appendChild(g);
        }
        var c = p.cloneNode(false);
        // Hidden until drawn on the near side. Taps are found among the flat map's points
        // (dist/components/map/map.js), so the copy needs no Glottocodes.
        c.style.display = 'none';
        c.removeAttribute('data-g');
        g.appendChild(c);
        var xy = o.where(p);
        p.__globe = { src: p, copy: c, v: vector(xy[0], xy[1]), at: null };
        copies.push(p.__globe);
      });
      schedule();
    }

    // The rotation that brings (lon0, lat0) to the centre: rows of a 3 x 3 matrix.
    function rotation() {
      var sl = Math.sin(lon0),
        cl = Math.cos(lon0),
        sp = Math.sin(lat0),
        cp = Math.cos(lat0);
      return [-sl, cl, 0, -sp * cl, -sp * sl, cp, cp * cl, cp * sl, sp];
    }

    var buf = new Float64Array(0);
    // A closed ring of land, clipped to the visible half, added to out (path commands).
    function ringPath(rg, m, out) {
      var v = rg.v,
        n = v.length / 3;
      if (buf.length < n * 3) buf = new Float64Array(n * 3);
      var R = box.r,
        cx = box.cx,
        cy = box.cy,
        seen = 0,
        start = -1;
      for (var i = 0, j = 0; i < n; i++, j += 3) {
        var x = m[0] * v[j] + m[1] * v[j + 1] + m[2] * v[j + 2],
          y = m[3] * v[j] + m[4] * v[j + 1] + m[5] * v[j + 2],
          z = m[6] * v[j] + m[7] * v[j + 1] + m[8] * v[j + 2];
        buf[j] = x;
        buf[j + 1] = y;
        buf[j + 2] = z;
        if (z > 0) {
          seen++;
          if (start < 0 && i > 0 && buf[j - 1] <= 0) start = i;
        }
      }
      if (!seen) return;
      if (start < 0 && seen < n) start = 0; // the first vertex is visible and the last is not
      var lx = Infinity,
        ly = Infinity,
        total = 0,
        lastA = null;
      function to(px, py, first) {
        var sx = cx + px * R,
          sy = cy - py * R;
        if (!first && Math.abs(sx - lx) < MIN_STEP_PX && Math.abs(sy - ly) < MIN_STEP_PX) return;
        out.push((first ? 'M' : 'L') + round(sx) + ' ' + round(sy));
        lx = sx;
        ly = sy;
      }
      function angle(px, py) {
        var a = Math.atan2(py, px);
        if (lastA !== null) total += turn(a - lastA);
        lastA = a;
        return a;
      }
      if (seen === n) {
        for (var k = 0; k < n; k++) {
          to(buf[k * 3], buf[k * 3 + 1], k === 0);
          angle(buf[k * 3], buf[k * 3 + 1]);
        }
        angle(buf[0], buf[1]);
        out.push('Z');
        return;
      }
      // Where the edge from vertex a (visible or not) to b crosses the edge of the globe.
      function cross(a, b) {
        var za = buf[a * 3 + 2],
          zb = buf[b * 3 + 2],
          t = za / (za - zb),
          x = buf[a * 3] + t * (buf[b * 3] - buf[a * 3]),
          y = buf[a * 3 + 1] + t * (buf[b * 3 + 1] - buf[a * 3 + 1]),
          l = Math.hypot(x, y) || 1;
        return [x / l, y / l];
      }
      var prev = (start - 1 + n) % n,
        e = cross(prev, start),
        from = 0,
        sweep = 0;
      to(e[0], e[1], true);
      angle(e[0], e[1]);
      for (var s = 0; s <= n; s++) {
        var i2 = (start + s) % n,
          p2 = (i2 - 1 + n) % n,
          vis = buf[i2 * 3 + 2] > 0,
          was = buf[p2 * 3 + 2] > 0;
        if (s > 0 && vis && !was) {
          var en = cross(p2, i2);
          sweep += turn(Math.atan2(en[1], en[0]) - lastA);
          lastA = Math.atan2(en[1], en[0]);
          arc(from, sweep, out);
          total += sweep;
          lx = cx + en[0] * R;
          ly = cy - en[1] * R;
          if (s === n) break;
        }
        if (vis) {
          to(buf[i2 * 3], buf[i2 * 3 + 1], false);
          angle(buf[i2 * 3], buf[i2 * 3 + 1]);
        } else {
          if (was) {
            var ex = cross(p2, i2);
            to(ex[0], ex[1], false);
            from = angle(ex[0], ex[1]);
            sweep = 0;
          }
          var a = Math.atan2(buf[i2 * 3 + 1], buf[i2 * 3]);
          sweep += turn(a - lastA);
          lastA = a;
        }
      }
      out.push('Z');
      // The ring goes round the centre of the globe but holds the point behind it: take the
      // whole edge off again, turning the other way.
      var wind = Math.round(total / (2 * Math.PI));
      var mz = m[6] * rg.mean[0] + m[7] * rg.mean[1] + m[8] * rg.mean[2];
      if (wind && mz < 0) circle(-wind, out);
    }
    // An arc along the edge from angle a, turning by sweep (radians; positive turns against
    // the clock on screen).
    function arc(a, sweep, out) {
      var R = box.r,
        pieces = Math.ceil(Math.abs(sweep) / ARC_PIECE);
      for (var i = 1; i <= pieces; i++) {
        var b = a + (sweep * i) / pieces;
        out.push(
          'A' +
            round(R) +
            ' ' +
            round(R) +
            ' 0 0 ' +
            (sweep > 0 ? 0 : 1) +
            ' ' +
            round(box.cx + Math.cos(b) * R) +
            ' ' +
            round(box.cy - Math.sin(b) * R),
        );
      }
    }
    // The whole edge, once round, against the clock when way is 1.
    function circle(way, out) {
      out.push('M' + round(box.cx + box.r) + ' ' + round(box.cy));
      arc(0, way * 2 * Math.PI, out);
      out.push('Z');
    }
    // An open line (a border), only its visible parts.
    function linePath(rg, m, out) {
      var v = rg.v,
        n = v.length / 3,
        R = box.r,
        on = false,
        px = 0,
        py = 0,
        pz = 0,
        lx = 0,
        ly = 0;
      for (var i = 0, j = 0; i < n; i++, j += 3) {
        var x = m[0] * v[j] + m[1] * v[j + 1] + m[2] * v[j + 2],
          y = m[3] * v[j] + m[4] * v[j + 1] + m[5] * v[j + 2],
          z = m[6] * v[j] + m[7] * v[j + 1] + m[8] * v[j + 2];
        if (z > 0) {
          var sx = box.cx + x * R,
            sy = box.cy - y * R;
          if (!on) {
            if (i > 0) {
              var t = pz / (pz - z),
                l = Math.hypot(px + t * (x - px), py + t * (y - py)) || 1;
              out.push(
                'M' +
                  round(box.cx + ((px + t * (x - px)) / l) * R) +
                  ' ' +
                  round(box.cy - ((py + t * (y - py)) / l) * R),
              );
            } else out.push('M' + round(sx) + ' ' + round(sy));
            on = true;
            out.push('L' + round(sx) + ' ' + round(sy));
            lx = sx;
            ly = sy;
          } else if (Math.abs(sx - lx) >= MIN_STEP_PX || Math.abs(sy - ly) >= MIN_STEP_PX) {
            out.push('L' + round(sx) + ' ' + round(sy));
            lx = sx;
            ly = sy;
          }
        } else if (on) {
          var t2 = pz / (pz - z),
            l2 = Math.hypot(px + t2 * (x - px), py + t2 * (y - py)) || 1;
          out.push(
            'L' +
              round(box.cx + ((px + t2 * (x - px)) / l2) * R) +
              ' ' +
              round(box.cy - ((py + t2 * (y - py)) / l2) * R),
          );
          on = false;
        }
        px = x;
        py = y;
        pz = z;
      }
    }

    function draw() {
      raf = 0;
      if (!shown) return;
      measure();
      if (!box.w || !box.h) return;
      var R = box.r,
        m = rotation();
      var s = [];
      circle(1, s);
      sea.setAttribute('d', s.join(''));
      if (geo) {
        var land = [];
        geo.land.forEach(function (rg) {
          ringPath(rg, m, land);
        });
        landEl.setAttribute('d', land.join(''));
        var lines = [];
        geo.borders.forEach(function (rg) {
          linePath(rg, m, lines);
        });
        bordersEl.setAttribute('d', lines.join(''));
      }
      for (var i = 0; i < copies.length; i++) {
        var c = copies[i],
          p = c.v,
          z = m[6] * p[0] + m[7] * p[1] + m[8] * p[2];
        var cls = c.src.getAttribute('class');
        if (cls !== c.copy.getAttribute('class')) {
          if (cls) c.copy.setAttribute('class', cls);
          else c.copy.removeAttribute('class');
          // The point whose box is open is drawn over its neighbours, as on the flat map.
          if (cls) c.copy.parentNode.appendChild(c.copy);
        }
        if (z <= 0) {
          if (c.at) c.copy.style.display = 'none';
          c.at = null;
          continue;
        }
        var x = box.cx + (m[0] * p[0] + m[1] * p[1] + m[2] * p[2]) * R,
          y = box.cy - (m[3] * p[0] + m[4] * p[1] + m[5] * p[2]) * R,
          r = o.radius(c.src, box.w);
        if (!c.at) c.copy.style.display = '';
        c.at = [x, y, r];
        if (c.copy.tagName.toLowerCase() === 'rect') {
          c.copy.setAttribute('x', round(x - r));
          c.copy.setAttribute('y', round(y - r));
          c.copy.setAttribute('width', round(2 * r));
          c.copy.setAttribute('height', round(2 * r));
        } else {
          c.copy.setAttribute('cx', round(x));
          c.copy.setAttribute('cy', round(y));
          c.copy.setAttribute('r', round(r));
        }
      }
      o.changed();
    }
    function schedule() {
      if (!raf) raf = requestAnimationFrame(draw);
    }
    function stop() {
      if (glide) {
        cancelAnimationFrame(glide);
        glide = 0;
      }
    }
    function clampLat(v) {
      return Math.max(-Math.PI / 2, Math.min(Math.PI / 2, v));
    }
    function clampZoom(k) {
      return Math.max(1, Math.min(MAX_ZOOM, k));
    }
    // Glide to centre (lon, lat) and zoom k, the shorter way round.
    function glideTo(lon, lat, k, ms, done) {
      stop();
      k = clampZoom(k);
      lon = lon0 + turn(lon - lon0);
      if (o.reducedMotion()) {
        lon0 = lon;
        lat0 = clampLat(lat);
        zoomK = k;
        draw();
        if (done) done();
        return;
      }
      var f = [lon0, lat0, zoomK],
        t0 = performance.now();
      function frame(now) {
        var t = Math.min(1, (now - t0) / ms),
          e = o.ease(t);
        lon0 = f[0] + (lon - f[0]) * e;
        lat0 = clampLat(f[1] + (lat - f[1]) * e);
        zoomK = Math.exp(Math.log(f[2]) + (Math.log(k) - Math.log(f[2])) * e);
        draw();
        glide = t < 1 ? requestAnimationFrame(frame) : 0;
        if (!glide && done) done();
      }
      glide = requestAnimationFrame(frame);
    }
    function zoomBy(f) {
      stop();
      zoomK = clampZoom(zoomK * f);
      schedule();
    }

    // Pointers: one turns the globe so the place under it follows, two pinch.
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
        lon: lon0,
        lat: lat0,
        k: zoomK,
        mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
        dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1,
      };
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
      if (ids.length > 1)
        zoomK = clampZoom((start.k * Math.hypot(a[0] - b[0], a[1] - b[1])) / start.dist);
      var R = box.r || 1;
      lon0 = start.lon - (mid[0] - start.mid[0]) / R / Math.max(Math.cos(lat0), 0.2);
      lat0 = clampLat(start.lat + (mid[1] - start.mid[1]) / R);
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
        if (!o.free() && !e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        zoomBy(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025)));
      },
      { passive: false },
    );
    var g0 = null;
    svg.addEventListener('gesturestart', function (e) {
      e.preventDefault();
      stop();
      g0 = zoomK;
    });
    svg.addEventListener('gesturechange', function (e) {
      if (g0 === null) return;
      e.preventDefault();
      zoomK = clampZoom(g0 * e.scale);
      schedule();
    });
    svg.addEventListener('gestureend', function () {
      g0 = null;
    });
    svg.addEventListener('dblclick', function (e) {
      glideTo(lon0, lat0, zoomK * (e.shiftKey ? 1 / o.step : o.step), o.stepMs);
    });
    svg.addEventListener('keydown', function (e) {
      var d = KEY_TURN / zoomK,
        used = true;
      if (e.key === '+' || e.key === '=') glideTo(lon0, lat0, zoomK * o.step, o.stepMs);
      else if (e.key === '-' || e.key === '_') glideTo(lon0, lat0, zoomK / o.step, o.stepMs);
      else if (e.key === '0') reset();
      else if (e.key === 'ArrowLeft') lon0 -= d;
      else if (e.key === 'ArrowRight') lon0 += d;
      else if (e.key === 'ArrowUp') lat0 = clampLat(lat0 + d);
      else if (e.key === 'ArrowDown') lat0 = clampLat(lat0 - d);
      else used = false;
      if (used) {
        e.preventDefault();
        schedule();
      }
    });
    if (window.ResizeObserver) new ResizeObserver(schedule).observe(svg);

    function reset() {
      glideTo(homeLL[0], homeLL[1], 1, o.glideMs);
    }

    return {
      svg: svg,
      // Show the globe centred on (x, y) of the flat map.
      show: function (x, y) {
        var h = o.home();
        homeLL = lonLat(h[0], h[1]);
        var c = lonLat(x, y);
        lon0 = c[0];
        lat0 = c[1];
        zoomK = 1;
        shown = true;
        if (!geo)
          landShapes(flat.getAttribute('data-base') + 'land.svg', scale, south).then(
            function (g) {
              geo = {
                land: g.land.map(toVectors),
                borders: g.borders.map(toVectors),
              };
              schedule();
            },
            function () {},
          );
        refresh();
      },
      hide: function () {
        stop();
        shown = false;
      },
      refresh: refresh,
      draw: draw,
      schedule: schedule,
      zoom: function (f) {
        glideTo(lon0, lat0, zoomK * f, o.stepMs);
      },
      reset: reset,
      // Whether the view is not the starting one.
      moved: function () {
        return (
          zoomK > 1.001 ||
          Math.abs(turn(lon0 - homeLL[0])) > 1e-4 ||
          Math.abs(lat0 - homeLL[1]) > 1e-4
        );
      },
      // A point's centre on screen and its radius, in CSS pixels, or null on the far side.
      place: function (p) {
        var at = shown && p.__globe ? p.__globe.at : null;
        if (!at) return null;
        var r = svg.getBoundingClientRect();
        return [r.left + at[0], r.top + at[1], at[2]];
      },
      // Turn the globe until point p is at the centre, then run done.
      turnTo: function (p, done) {
        var xy = o.where(p),
          ll = lonLat(xy[0], xy[1]);
        glideTo(ll[0], ll[1], zoomK, o.glideMs, done);
      },
      // The view, in the units of the svg (CSS pixels).
      view: function () {
        return { x: 0, y: 0, w: box.w, h: box.h };
      },
      // The sea, land and borders, in the order drawn.
      layers: function () {
        return [sea, landEl, bordersEl];
      },
    };
  }

  window.LangLogGlobe = { create: create };
})();
