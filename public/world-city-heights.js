/* world-city-heights.js — O(1) "what is the tallest building top at (x,z)?" lookup for the race track (plan step S2.2, 2026-10-09).
 *
 *   var H = WorldCityHeights.build({ plan, footprints?, U?, cell? })
 *   H.topAt(x, z)  -> building top in WORLD units above local ground (flat Grid disc: ~absolute y), or -Infinity if open air
 *   H.stats        -> { cells, bytes, mb, bbox:{x0,x1,z0,z1}, cellU, cellM, boxes, filledCells }
 *
 * plan       the grid-city-v4.json object: buildings[] with { x_m, y_m (north), rot_deg (CCW), w_m, d_m, h_m, tiers:[[w,d,z0,h,ox,oy,type],...] } in METRES.
 *            Each tier is rasterised as its own rotated rectangle (top = z0 + h), so set-back crowns/podiums are honoured; type 2/4 (crown, needle)
 *            are treated as full boxes (conservative). Buildings without tiers fall back to one w_m x d_m x h_m box.
 *            world x = east_m * U, world z = -north_m * U (same as world-grid-city-v4.js).
 * footprints optional extra obstacles in WORLD units (x, z, h = top height in world units):
 *              { x, z, w, d, rot?, h }   rotated box, w across local-x, d across local-z, rot = radians about +y (THREE rotation.y; world-space CCW seen from +y)
 *              { x, z, r, h }            circle
 * cell       raster cell in METRES (default 2). Storage = one Float32Array over the occupied bbox only; cells are padded by half a cell
 *            diagonal so thin walls are never missed (the lookup errs on the high side, never low).
 */
(function (root) {
  'use strict';
  var M = 7 / 1.8;
  function nowMs() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
  function fin(n, dflt) { return (typeof n === 'number' && isFinite(n)) ? n : dflt; }
  function finPos(n, dflt) { var v = fin(n, dflt); return (v > 0) ? v : dflt; }
  // Finite raster cap: 2^24 cells = 64 MiB Float32. The real city at 2 m
  // is 2,472,646 cells / 9.4 MB, so the cap is ~6.8x every real caller;
  // a tampered plan that would exceed it fails closed to an empty
  // heights object instead of throwing RangeError from Float32Array.
  var MAX_CELLS = 16777216;
  // WAVE2 (issue #4): build() is split into prepare / rasterBox / finish so buildAsync() can rasterise the
  // same boxes in time-sliced chunks. The raster is order-independent per box (each cell keeps the max top),
  // so a sliced build produces a byte-identical grid to the synchronous one.
  function prepare(o) {
    o = o || {};
    var U = finPos(o.U, M), cellM = finPos(o.cell, 2), C = cellM * U, pad = C * 0.7072, boxes = [], i, k;
    // 1. collect oriented rects in world space: { cx, cz, ax, az (unit axis of w), hw, hd, h }
    function addRect(cx, cz, ux, uz, hw, hd, h) {
      if (!isFinite(cx) || !isFinite(cz) || !isFinite(hw) || !isFinite(hd) || !isFinite(h)) return;   // overflowed dims: drop the box, keep the rest
      boxes.push({ cx: cx, cz: cz, ux: ux, uz: uz, hw: hw, hd: hd, h: h, r2: 0 });
    }
    var plan = o.plan, B = plan && plan.buildings || [];
    for (i = 0; i < B.length; i++) {
      var b = B[i], bx = fin(b.x_m), by = fin(b.y_m), rho = fin(b.rot_deg, 0) * Math.PI / 180;
      if (bx === undefined || by === undefined) continue;   // bad position: skip the building, keep the rest
      var c = Math.cos(rho), s = Math.sin(rho), tiers = b.tiers && b.tiers.length ? b.tiers : [[b.w_m, b.d_m, 0, b.h_m || 0, 0, 0, 0]];
      for (k = 0; k < tiers.length; k++) {
        var t = tiers[k], tw = fin(t[0]), td = fin(t[1]), tz = fin(t[2]), th = fin(t[3]), ox = fin(t[4], 0), oy = fin(t[5], 0);
        if (tw === undefined || td === undefined || tz === undefined || th === undefined || tw < 0 || td < 0 || th < 0) continue;
        var e = bx + ox * c - oy * s, nth = by + ox * s + oy * c;
        // local +x axis in world (east, north) = (c, s) -> world (x, z) = (c, -s)
        addRect(e * U, -nth * U, c, -s, tw * 0.5 * U, td * 0.5 * U, (tz + th) * U);
      }
    }
    var F = o.footprints || [];
    for (i = 0; i < F.length; i++) {
      var f = F[i], fx = fin(f.x), fz = fin(f.z), fh = fin(f.h);
      if (fx === undefined || fz === undefined || fh === undefined || fh < 0) continue;
      if (f.r != null) {
        var fr = fin(f.r);
        if (fr === undefined || fr < 0) continue;
        var n0 = boxes.length;
        addRect(fx, fz, 1, 0, fr, fr, fh);   // circle -> bounding square, then trimmed below
        if (boxes.length > n0) boxes[boxes.length - 1].circle = true;
      } else {
        var fw = fin(f.w), fd = fin(f.d), fa = fin(f.rot, 0);
        if (fw === undefined || fd === undefined || fw < 0 || fd < 0) continue;
        addRect(fx, fz, Math.cos(fa), -Math.sin(fa), fw * 0.5, fd * 0.5, fh);
      }
    }
    // 2. bbox -> grid
    var x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (i = 0; i < boxes.length; i++) {
      var q = boxes[i], ex = Math.abs(q.ux) * q.hw + Math.abs(q.uz) * q.hd, ez = Math.abs(q.uz) * q.hw + Math.abs(q.ux) * q.hd;
      q.ex = ex; q.ez = ez;
      if (q.cx - ex < x0) x0 = q.cx - ex; if (q.cx + ex > x1) x1 = q.cx + ex; if (q.cz - ez < z0) z0 = q.cz - ez; if (q.cz + ez > z1) z1 = q.cz + ez;
    }
    if (!boxes.length) return { empty: true, C: C, cellM: cellM, capped: false };
    x0 -= C; z0 -= C; x1 += C; z1 += C;
    var nx = Math.ceil((x1 - x0) / C) + 1, nz = Math.ceil((z1 - z0) / C) + 1;
    if (!isFinite(nx) || !isFinite(nz) || nx < 1 || nz < 1 || nx * nz > MAX_CELLS) return { empty: true, C: C, cellM: cellM, capped: true };
    var grid = new Float32Array(nx * nz).fill(-Infinity);
    return { boxes: boxes, grid: grid, nx: nx, nz: nz, x0: x0, z0: z0, x1: x1, z1: z1, C: C, cellM: cellM, pad: pad, filled: 0, capped: false };
  }
  // 3. rasterise ONE box (cell centre inside the rect inflated by pad)
  function rasterBox(st, r) {
    var grid = st.grid, nx = st.nx, x0 = st.x0, z0 = st.z0, C = st.C, pad = st.pad;
    var ia = Math.max(0, Math.floor((r.cx - r.ex - pad - x0) / C)), ib = Math.min(nx - 1, Math.floor((r.cx + r.ex + pad - x0) / C)),
      ja = Math.max(0, Math.floor((r.cz - r.ez - pad - z0) / C)), jb = Math.min(st.nz - 1, Math.floor((r.cz + r.ez + pad - z0) / C));
    for (var j = ja; j <= jb; j++) for (var ii = ia; ii <= ib; ii++) {
      var px = x0 + (ii + 0.5) * C - r.cx, pz = z0 + (j + 0.5) * C - r.cz;
      var u = px * r.ux + pz * r.uz, v = -px * r.uz + pz * r.ux;
      if (r.circle ? (px * px + pz * pz > (r.hw + pad) * (r.hw + pad)) : (Math.abs(u) > r.hw + pad || Math.abs(v) > r.hd + pad)) continue;
      var idx = j * nx + ii; if (grid[idx] === -Infinity) st.filled++; if (r.h > grid[idx]) grid[idx] = r.h;
    }
  }
  function finish(st) {
    if (st.empty) return { topAt: function () { return -Infinity; }, stats: { cells: 0, bytes: 0, mb: 0, boxes: 0, filledCells: 0, cellU: st.C, cellM: st.cellM, capped: !!st.capped } };
    var grid = st.grid, nx = st.nx, nz = st.nz, x0 = st.x0, z0 = st.z0, C = st.C;
    return {
      topAt: function (x, z) {
        if (typeof x !== 'number' || typeof z !== 'number' || !isFinite(x) || !isFinite(z)) return -Infinity;
        var ii = Math.floor((x - x0) / C), j = Math.floor((z - z0) / C);
        if (ii < 0 || j < 0 || ii >= nx || j >= nz) return -Infinity;
        return grid[j * nx + ii];
      },
      stats: { cells: nx * nz, nx: nx, nz: nz, bytes: grid.byteLength, mb: grid.byteLength / 1048576, bbox: { x0: x0, x1: st.x1, z0: z0, z1: st.z1 }, cellU: C, cellM: st.cellM, boxes: st.boxes.length, filledCells: st.filled, capped: false }
    };
  }
  function build(o) {
    var st = prepare(o);
    if (!st.empty) for (var i = 0; i < st.boxes.length; i++) rasterBox(st, st.boxes[i]);
    return finish(st);
  }
  // Same result as build(), but the raster loop yields to the event loop every `sliceMs` (default 8 ms)
  // so a 2-4 s raster no longer freezes the page when a city race is started.
  function buildAsync(o, sliceMs) {
    var st = prepare(o), budget = sliceMs > 0 ? sliceMs : 8;
    if (st.empty) return Promise.resolve(finish(st));
    var i = 0;
    return new Promise(function (resolve) {
      (function step() {
        var t0 = nowMs();
        while (i < st.boxes.length) {
          rasterBox(st, st.boxes[i]); i++;
          if (nowMs() - t0 >= budget) break;
        }
        if (i < st.boxes.length) setTimeout(step, 0);
        else resolve(finish(st));
      })();
    });
  }
  var api = { build: build, buildAsync: buildAsync };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WorldCityHeights = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
