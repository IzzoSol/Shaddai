/* world-city-layout.js — ROADS + PLOTS of the designed district layout (owner 2026-10-16, ref image 66 / 34).
 *   WorldCityLayout.build({ THREE, scene, heightAt, U, layout })   layout = grid-fabric-districts-v1.json (tools/city-layout-gen.cjs)
 * Roads: dark paved ribbons with district-coloured edge lines, following the ground (one merged mesh each = 2 draws).
 * Plots (2026-11-30, Israel: "The plots are behind the city buildings... Work on how they look and the data
 * they hold"): the 159 designed plots sit in the two outer ring bands (r 1200/1300 m) behind the district
 * building field. Each plot reads by state — open (sandy pad, gold boundary), claimed (mint boundary, sign
 * plate + slice-stacked finial lit mint, claim ring), built/occupied (warm boundary framing its building),
 * listed (cyan), lapsed (grey). window.__cityPlots records carry the real plot data: id, district/zone,
 * position, size, state, claimable, occupant, owner_ref, deed_kind, record_ref, price_sparks. Deed state is
 * fetched read-only from /api/city-deeds/catalog (dashboard claims reflect here; this module never buys).
 * A plot whose pad overlaps a placed district building is an occupied parcel (built, not claimable).
 * ?citylayout=0 = off (and the old fabric comes back).
 */
(function (root) {
  'use strict';
  var EDGE = { academy: 0x4b8bf5, trade: 0xe67e22, forge: 0xc0392b, residential: 0x27ae60, ring: 0xe8c45c };   // TURTLE district palette
  // Plot state read (2026-11-30): boundary/pad/sign colours per state. Claimed mint matches the
  // SW beacon palette in world-city-v3.js so both plot systems read the same way.
  var STATE_STYLE = {
    open:    { pad: 0x8a7650, edge: 0xe8c45c },
    claimed: { pad: 0x6f7d5a, edge: 0x00ff9c },
    built:   { pad: 0x7d7264, edge: 0xfff2d0 },
    listed:  { pad: 0x5f7d7a, edge: 0x3dfff0 },
    lapsed:  { pad: 0x5a5a5a, edge: 0x8a8a8a }
  };
  function stateStyle(state) { return STATE_STYLE[state] || STATE_STYLE.open; }
  // Occupied = plot pad overlaps a placed district building footprint (same rule as
  // backend/city-deed-routes.js occupantFor, in layout metres).
  function occupantFor(p, items) {
    var half = (p.size_m || 70) / 2;
    for (var i = 0; i < (items || []).length; i++) {
      var it = items[i], ih = (it.len_m || 24) / 2;
      if (Math.hypot(p.x_m - it.x_m, p.y_m - it.y_m) < half + ih + 2) return it;
    }
    return null;
  }
  // Road-blocked = the plot pad crosses a road ribbon (R1 band saturated; flagged, not claimable).
  function roadBlockedFor(p, roads) {
    var half = (p.size_m || 70) / 2;
    for (var i = 0; i < (roads || []).length; i++) {
      var r = roads[i], dx = r.x1 - r.x0, dy = r.y1 - r.y0, l2 = dx * dx + dy * dy || 1;
      var t = ((p.x_m - r.x0) * dx + (p.y_m - r.y0) * dy) / l2; t = Math.max(0, Math.min(1, t));
      if (Math.hypot(p.x_m - (r.x0 + t * dx), p.y_m - (r.y0 + t * dy)) < half + (r.w || 24) / 2) return true;
    }
    return false;
  }
  // Merge one catalog/deed record into a plot record (pure; returns the plot).
  function normalizePlotRecord(plot, rec) {
    if (!plot || !rec) return plot;
    if (rec.state) plot.state = rec.state;
    if (rec.zone) plot.zone = rec.zone;
    if (rec.source) plot.source = rec.source;
    if (rec.area_m2 != null) plot.area_m2 = rec.area_m2;
    plot.claimable = rec.claimable != null ? !!rec.claimable : plot.state === 'open';
    plot.road_blocked = rec.road_blocked != null ? !!rec.road_blocked : !!plot.road_blocked;
    plot.occupant = rec.occupant != null ? rec.occupant : (plot.occupant || null);
    plot.owner_ref = rec.owner_ref != null ? rec.owner_ref : null;
    plot.deed_kind = rec.deed_kind != null ? rec.deed_kind : null;
    plot.record_ref = rec.record_ref != null ? rec.record_ref : null;
    plot.claimed_at = rec.claimed_at != null ? rec.claimed_at : null;
    plot.price_sparks = rec.price_sparks != null ? rec.price_sparks : null;
    return plot;
  }
  // Apply a list of catalog records to plot records (pure; returns applied count).
  function mergePlotData(plots, records) {
    var byId = {};
    (plots || []).forEach(function (p) { byId[p.id] = p; });
    var n = 0;
    (records || []).forEach(function (rec) {
      var p = byId[rec.plotId || rec.id];
      if (p) { normalizePlotRecord(p, rec); n++; }
    });
    return n;
  }
  // COBBLESTONE (2026-11-29, owner: "road and entry way cobblestone ... perfect entry ways and
  // accents"): procedural sett texture generated in-code (no external asset, no extra draws) —
  // offset rows of rounded stones with mortar joints and a lit top edge, tiled by road UVs so
  // rings/spokes stay organized from above and read as finished stone at street level.
  function cobbleTexture(THREE) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    var cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
    var cx = cv.getContext('2d'); if (!cx) return null;
    cx.fillStyle = '#232a36'; cx.fillRect(0, 0, 256, 256);           // mortar
    var tones = ['#4a5468', '#556178', '#414b5e', '#5d6880', '#4e5a6e'];
    var rowH = 32, colW = 42;
    for (var r2 = 0; r2 < 8; r2++) {
      var off = (r2 % 2) * (colW / 2);
      for (var c2 = -1; c2 < 7; c2++) {
        var x = c2 * colW + off + 3, y = r2 * rowH + 3, w = colW - 6, h = rowH - 6;
        cx.fillStyle = tones[(r2 * 7 + c2 + 7) % tones.length];
        cx.beginPath();
        if (cx.roundRect) cx.roundRect(x, y, w, h, 7); else cx.rect(x, y, w, h);
        cx.fill();
        cx.fillStyle = 'rgba(255,240,210,0.04)'; cx.fillRect(x + 3, y + 2, w - 6, 3);   // lit top edge (kept faint: at wide zoom the brighter edge aliased into white speckle)
        cx.fillStyle = 'rgba(0,0,0,0.22)'; cx.fillRect(x + 3, y + h - 4, w - 6, 3);     // shaded base
      }
    }
    var tx = new THREE.CanvasTexture(cv);
    tx.wrapS = THREE.RepeatWrapping; tx.wrapT = THREE.RepeatWrapping;
    tx.anisotropy = 8; tx.colorSpace = THREE.SRGBColorSpace || tx.colorSpace;
    return tx;
  }
  // ROAD JUNCTIONS (2026-11-30; crossings added 2026-12-01): a junction is any point where
  // 3+ road arms meet — shared endpoints (degree >= 3), proper segment crossings (4 arms),
  // and endpoints landing on another segment's interior (endpoint arms + 2 through arms).
  // Crossing points previously got no pad and no kerb break, so kerbs/glow ran straight
  // across those carriageways. degree = incident arm count; w = widest incident road.
  function roadJunctions(roads) {
    var byKey = {};
    function nodeAt(x, y) {
      var k = x.toFixed(1) + ',' + y.toFixed(1);
      return byKey[k] || (byKey[k] = { x_m: x, y_m: y, degree: 0, w: 0 });
    }
    (roads || []).forEach(function (r) {
      [[r.x0, r.y0], [r.x1, r.y1]].forEach(function (p) {
        var j = nodeAt(p[0], p[1]);
        j.degree++; j.w = Math.max(j.w, r.w || 24);
      });
    });
    var list = roads || [];
    for (var i = 0; i < list.length; i++) {
      var a = list[i], adx = a.x1 - a.x0, ady = a.y1 - a.y0;
      for (var b2 = i + 1; b2 < list.length; b2++) {
        var b = list[b2];
        if (Math.max(a.x0, a.x1) < Math.min(b.x0, b.x1) - 0.6 || Math.max(b.x0, b.x1) < Math.min(a.x0, a.x1) - 0.6 ||
            Math.max(a.y0, a.y1) < Math.min(b.y0, b.y1) - 0.6 || Math.max(b.y0, b.y1) < Math.min(a.y0, a.y1) - 0.6) continue;
        var bdx = b.x1 - b.x0, bdy = b.y1 - b.y0, den = adx * bdy - ady * bdx;
        if (Math.abs(den) < 1e-9) continue;
        var t = ((b.x0 - a.x0) * bdy - (b.y0 - a.y0) * bdx) / den, u = ((b.x0 - a.x0) * ady - (b.y0 - a.y0) * adx) / den;
        if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) continue;
        var ti = t > 0.001 && t < 0.999, ui = u > 0.001 && u < 0.999;
        if (!ti && !ui) continue;   // shared endpoint: arms already counted
        var j2 = nodeAt(a.x0 + adx * t, a.y0 + ady * t);
        j2.degree += (ti ? 2 : 0) + (ui ? 2 : 0);
        j2.w = Math.max(j2.w, a.w || 24, b.w || 24);
      }
    }
    return Object.keys(byKey).map(function (k) { return byKey[k]; }).filter(function (j) { return j.degree >= 3; });
  }
  // CITY WALL PLAN (2026-11-30): a detailed outer wall just beyond the r1,350 m ring road,
  // with 48 m openings centred on the four diagonal gate boulevards. Pure so tests can prove
  // every opening aligns with a gate axis and no segment crosses a boulevard.
  function wallPlan() {
    var radiusM = 1385, segDeg = 0.5, gates = [45, 135, 225, 315], segments = [], piers = [];
    function angDist(a, b) { var d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }
    for (var i = 0; i < 720; i++) {
      var deg = (i + 0.5) * segDeg;
      if (gates.some(function (g) { return angDist(deg, g) < 1.0; })) continue;
      var a = deg * Math.PI / 180;
      segments.push({ deg: deg, x_m: Math.cos(a) * radiusM, y_m: Math.sin(a) * radiusM, yaw: a - Math.PI / 2, len_m: radiusM * segDeg * Math.PI / 180 });
    }
    for (var p = 0; p < 360; p += 2) {
      if (gates.some(function (g) { return angDist(p, g) < 1.5; })) continue;   // wall end towers stand at the ±1° opening edges
      var pa = p * Math.PI / 180;
      piers.push({ deg: p, x_m: Math.cos(pa) * radiusM, y_m: Math.sin(pa) * radiusM, yaw: pa - Math.PI / 2 });
    }
    return { radiusM: radiusM, segDeg: segDeg, gates: gates, gapM: radiusM * 2 * Math.PI / 180, segments: segments, piers: piers };
  }
  function build(o) {
    if (typeof location !== 'undefined' && /[?&]citylayout=0\b/.test(location.search)) return null;
    var THREE = o.THREE, U = o.U || 7 / 1.8, L = o.layout || {}, H = o.heightAt || function () { return 0; }, g = new THREE.Group(); g.name = 'city-layout'; o.scene.add(g);
    var pave = [], paveUV = [], glow = [], gcol = [], pads = [], padCols = [], bounds = [], boundCols = [], posts = [], signs = [], entries = 0;
    var kerbs = [], markings = [], junctionPads = roadJunctions(L.roads || []);   // physical road edges + centre dashes + junction pads (2026-11-30)
    function quad(out, ax, az, bx, bz, half, lift, col, colOut, uvOut) {
      var dx = bx - ax, dz = bz - az, L2 = Math.hypot(dx, dz) || 1, nx = -dz / L2 * half, nz = dx / L2 * half, n = Math.max(1, Math.ceil(L2 / (8 * U)));
      for (var i = 0; i < n; i++) { var t0 = i / n, t1 = (i + 1) / n, P = [[t0, -1], [t0, 1], [t1, 1], [t1, -1]].map(function (q) { var x = ax + dx * q[0] + nx * q[1], z = az + dz * q[0] + nz * q[1]; return [x, H(x, z) + lift * U, z]; });
        [0, 1, 2, 0, 2, 3].forEach(function (k) { out.push(P[k]); if (colOut) colOut.push(col);
          if (uvOut) { var q2 = [[t0, -1], [t0, 1], [t1, 1], [t1, -1]][k]; uvOut.push([q2[0] * L2 / (4 * U), q2[1] * half / (4 * U)]); } }); }
    }
    // MITERED ROAD JOINS (2026-12-01): roads are split at every node (shared endpoints +
    // proper crossings) and each piece ends at miter corners — intersections of the
    // neighbouring arms' edge lines — so pave/glow tile without wedge gaps or coplanar
    // overlaps, and kerbs break at junction mouths instead of crossing carriageways.
    // Lifts unchanged (pave 0.30, glow 0.34); only the joins change.
    var roadNodes = [], nodeByKey = {};
    function nodeAtW(x, z) {
      var k = (x / U).toFixed(1) + ',' + (-z / U).toFixed(1);
      var nd = nodeByKey[k];
      if (!nd) { nd = { x: x, z: z, arms: [] }; nodeByKey[k] = nd; roadNodes.push(nd); }
      return nd;
    }
    var roadSegs = (L.roads || []).map(function (r) {
      return { ax: r.x0 * U, az: -r.y0 * U, bx: r.x1 * U, bz: -r.y1 * U, hw: (r.w || 24) / 2 * U, w: r.w || 24, col: new THREE.Color(EDGE[r.district] || 0x27e0ff), cuts: [] };
    });
    roadSegs.forEach(function (s) {
      s.n0 = nodeAtW(s.ax, s.az); s.n1 = nodeAtW(s.bx, s.bz);
      s.cuts.push({ t: 0, nd: s.n0 }, { t: 1, nd: s.n1 });
    });
    for (var ci = 0; ci < roadSegs.length; ci++) {
      var ca = roadSegs[ci], cdx = ca.bx - ca.ax, cdz = ca.bz - ca.az;
      for (var cj = ci + 1; cj < roadSegs.length; cj++) {
        var cb = roadSegs[cj];
        if (Math.max(ca.ax, ca.bx) < Math.min(cb.ax, cb.bx) - 0.6 * U || Math.max(cb.ax, cb.bx) < Math.min(ca.ax, ca.bx) - 0.6 * U ||
            Math.max(ca.az, ca.bz) < Math.min(cb.az, cb.bz) - 0.6 * U || Math.max(cb.az, cb.bz) < Math.min(ca.az, ca.bz) - 0.6 * U) continue;
        var cex = cb.bx - cb.ax, cez = cb.bz - cb.az, cden = cdx * cez - cdz * cex;
        if (Math.abs(cden) < 1e-9) continue;
        var ct = ((cb.ax - ca.ax) * cez - (cb.az - ca.az) * cex) / cden, cu = ((cb.ax - ca.ax) * cdz - (cb.az - ca.az) * cdx) / cden;
        if (ct < -1e-9 || ct > 1 + 1e-9 || cu < -1e-9 || cu > 1 + 1e-9) continue;
        var cti = ct > 0.001 && ct < 0.999, cui = cu > 0.001 && cu < 0.999;
        if (!cti && !cui) continue;
        var cnd = nodeAtW(ca.ax + cdx * ct, ca.az + cdz * ct);
        if (cti) ca.cuts.push({ t: ct, nd: cnd });
        if (cui) cb.cuts.push({ t: cu, nd: cnd });
      }
    }
    // Sub-segments between consecutive nodes; each registers an arm at both end nodes.
    var subSegs = [];
    roadSegs.forEach(function (s, sIdx) {
      s.idx = sIdx;
      s.cuts.sort(function (p, q) { return p.t - q.t; });
      for (var si = 0; si + 1 < s.cuts.length; si++) {
        var t0 = s.cuts[si].t, t1 = s.cuts[si + 1].t;
        if (t1 - t0 < 1e-6) continue;
        var dx = s.bx - s.ax, dz = s.bz - s.az, len = Math.hypot(dx, dz) || 1;
        var sub = { x0: s.ax + dx * t0, z0: s.az + dz * t0, x1: s.ax + dx * t1, z1: s.az + dz * t1,
          ux: dx / len, uz: dz / len, hw: s.hw, w: s.w, col: s.col, n0: s.cuts[si].nd, n1: s.cuts[si + 1].nd, road: s };
        sub.len = Math.hypot(sub.x1 - sub.x0, sub.z1 - sub.z0) || 1;
        sub.yaw = Math.atan2(-sub.uz, sub.ux);
        subSegs.push(sub);
      }
    });
    // Node cleanup (2026-12-01): 0.1 m node rounding creates same-node cuts and sub-0.5 m
    // pieces whose duplicate arms blow up miter corners. Drop same-node pieces, fold
    // sub-0.5 m pieces' end nodes together, snap pieces to node positions, then register arms.
    subSegs = subSegs.filter(function (sub) { return sub.n0 !== sub.n1; });
    var mergedAny = true;
    while (mergedAny) {
      mergedAny = false;
      for (var mi = 0; mi < subSegs.length; mi++) {
        var msub = subSegs[mi];
        if (msub.len < 0.5 * U) {
          var keep = msub.n0, drop = msub.n1;
          keep.x = (keep.x + drop.x) / 2; keep.z = (keep.z + drop.z) / 2;
          subSegs.forEach(function (s2) { if (s2.n0 === drop) s2.n0 = keep; if (s2.n1 === drop) s2.n1 = keep; });
          subSegs.splice(mi, 1); mergedAny = true; break;
        }
      }
    }
    subSegs = subSegs.filter(function (sub) { return sub.n0 !== sub.n1; });
    roadNodes = roadNodes.filter(function (nd) { return subSegs.some(function (s2) { return s2.n0 === nd || s2.n1 === nd; }); });
    subSegs.forEach(function (sub, subIdx) {
      sub.idx = subIdx;
      sub.x0 = sub.n0.x; sub.z0 = sub.n0.z; sub.x1 = sub.n1.x; sub.z1 = sub.n1.z;
      var dx2 = sub.x1 - sub.x0, dz2 = sub.z1 - sub.z0, len2 = Math.hypot(dx2, dz2) || 1;
      sub.ux = dx2 / len2; sub.uz = dz2 / len2; sub.len = len2; sub.yaw = Math.atan2(-sub.uz, sub.ux);
      sub.n0.arms.push({ sub: sub, end: 0, ux: sub.ux, uz: sub.uz, hw: sub.hw });
      sub.n1.arms.push({ sub: sub, end: 1, ux: -sub.ux, uz: -sub.uz, hw: sub.hw });
    });
    roadNodes.forEach(function (nd) {
      nd.arms.sort(function (p, q) { return Math.atan2(p.uz, p.ux) - Math.atan2(q.uz, q.ux); });
      nd.arms.forEach(function (arm, ai) { arm.idx = ai; });
      nd.junction = nd.arms.length >= 3;
      nd.padR = nd.junction ? Math.max.apply(null, nd.arms.map(function (a) { return a.hw; })) * 2 * 0.62 : 0;
    });
    // Miter corner: intersection of this arm's offset line (signed lateral oI) with the
    // adjacent arm's facing offset line (oJOf(other) gives its signed lateral offset).
    // side +1 = next arm CCW in atan2(z,x) order.
    function miterCorner(nd, arm, side, oI, oJOf, ext) {
      var n = nd.arms.length;
      var nx = -arm.uz, nz = arm.ux;
      if (n < 2) return [nd.x + nx * oI + arm.ux * (ext == null ? 0.25 * U : ext), nd.z + nz * oI + arm.uz * (ext == null ? 0.25 * U : ext)];
      var other = nd.arms[(arm.idx + side + n) % n];
      var oJ = oJOf(other);
      var ox = -other.uz, oz = other.ux;
      var rx = ox * oJ - nx * oI, rz = oz * oJ - nz * oI;
      var det = arm.ux * (-other.uz) - arm.uz * (-other.ux);
      if (Math.abs(det) < 1e-9) return [nd.x + nx * oI, nd.z + nz * oI];
      var s = (rx * (-other.uz) - rz * (-other.ux)) / det;
      var lim = 12 * arm.hw + 20 * U;   // true corner intersections (shallow junctions reach ~60 m); pave/kerb clipping handles overshoot
      if (s > lim) s = lim; if (s < -lim) s = -lim;
      return [nd.x + nx * oI + arm.ux * s, nd.z + nz * oI + arm.uz * s];
    }
    function armOf(sub, end) {
      var nd = end === 0 ? sub.n0 : sub.n1;
      for (var ai = 0; ai < nd.arms.length; ai++) if (nd.arms[ai].sub === sub && nd.arms[ai].end === end) return nd.arms[ai];
      return null;
    }
    // Pave/glow triangle pipeline (2026-12-01): mitered quads can be concave when a corner
    // overshoots a short piece, so quads triangulate on the inside diagonal; junction fan
    // triangles fill the corner polygon the arm quads leave open; overlapping triangles
    // (overshoot / parallel-road lenses) resolve by priority subtraction so the union
    // tiles with no gaps and no coplanar overlaps. Emission subdivides for terrain height.
    function triArea2(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); }
    function quadTris(c00, c01, c11, c10) {
      var a1 = Math.abs(triArea2(c00, c01, c11)) + Math.abs(triArea2(c00, c11, c10));
      var a2 = Math.abs(triArea2(c01, c11, c10)) + Math.abs(triArea2(c01, c10, c00));
      return a1 <= a2 ? [[c00, c01, c11], [c00, c11, c10]] : [[c01, c11, c10], [c01, c10, c00]];
    }
    function clipHalf(poly, nx, nz, c) {
      var out = [];
      for (var i = 0; i < poly.length; i++) {
        var p = poly[i], q = poly[(i + 1) % poly.length];
        var dp = nx * p[0] + nz * p[1] - c, dq = nx * q[0] + nz * q[1] - c;
        if (dp <= 1e-9) out.push(p);
        if ((dp < 0) !== (dq < 0) && Math.abs(dp - dq) > 1e-12) {
          var t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
        }
      }
      var ded = [];
      out.forEach(function (p) { if (!ded.length || Math.hypot(p[0] - ded[ded.length - 1][0], p[1] - ded[ded.length - 1][1]) > 1e-9) ded.push(p); });
      if (ded.length > 1 && Math.hypot(ded[0][0] - ded[ded.length - 1][0], ded[0][1] - ded[ded.length - 1][1]) <= 1e-9) ded.pop();
      return ded;
    }
    function subtractTri(pieces, tri) {
      var a = tri[0], b = tri[1], c = tri[2];
      if (Math.abs(triArea2(a, b, c)) < 1e-9) return pieces;
      var gx = (a[0] + b[0] + c[0]) / 3, gz = (a[1] + b[1] + c[1]) / 3, edges = [];
      [[a, b], [b, c], [c, a]].forEach(function (e) {
        var nx = -(e[1][1] - e[0][1]), nz = e[1][0] - e[0][0];
        if (nx * (gx - e[0][0]) + nz * (gz - e[0][1]) > 0) { nx = -nx; nz = -nz; }
        edges.push([nx, nz, nx * e[0][0] + nz * e[0][1]]);   // interior: nx*x+nz*z <= c
      });
      var out = [];
      pieces.forEach(function (pc) {
        var cur = pc;
        for (var ei = 0; ei < 3; ei++) {
          var outside = clipHalf(cur, -edges[ei][0], -edges[ei][1], -edges[ei][2]);
          if (outside.length >= 3) out.push(outside);
          cur = clipHalf(cur, edges[ei][0], edges[ei][1], edges[ei][2]);
          if (cur.length < 3) break;
        }
      });
      return out;
    }
    function triGrid(tris) {
      var grid = {}, cell = 40 * U;
      tris.forEach(function (tr, i) {
        var xs = tr.pts.map(function (p) { return p[0]; }), zs = tr.pts.map(function (p) { return p[1]; });
        tr.bb = [Math.min.apply(null, xs), Math.min.apply(null, zs), Math.max.apply(null, xs), Math.max.apply(null, zs)];
        for (var gx = Math.floor(tr.bb[0] / cell); gx <= Math.floor(tr.bb[2] / cell); gx++)
          for (var gz = Math.floor(tr.bb[1] / cell); gz <= Math.floor(tr.bb[3] / cell); gz++) {
            var k = gx + ',' + gz; (grid[k] || (grid[k] = [])).push(i);
          }
      });
      return grid;
    }
    function priorityClip(tris) {
      var grid = triGrid(tris), cell = 40 * U, out = [];
      tris.forEach(function (tr, i) {
        var pieces = [[tr.pts[0], tr.pts[1], tr.pts[2]]], cand = {};
        for (var gx = Math.floor(tr.bb[0] / cell); gx <= Math.floor(tr.bb[2] / cell); gx++)
          for (var gz = Math.floor(tr.bb[1] / cell); gz <= Math.floor(tr.bb[3] / cell); gz++)
            (grid[gx + ',' + gz] || []).forEach(function (j) { cand[j] = 1; });
        Object.keys(cand).forEach(function (jk) {
          var j = +jk; if (j === i || !pieces.length) return;
          var o = tris[j];
          if (o.pri[0] > tr.pri[0] || (o.pri[0] === tr.pri[0] && (o.pri[1] > tr.pri[1] || (o.pri[1] === tr.pri[1] && j > i)))) return;
          if (o.bb[2] < tr.bb[0] || o.bb[0] > tr.bb[2] || o.bb[3] < tr.bb[1] || o.bb[1] > tr.bb[3]) return;
          pieces = subtractTri(pieces, o.pts);
        });
        pieces.forEach(function (pc) {
          for (var k = 1; k + 1 < pc.length; k++) out.push({ pts: [pc[0], pc[k], pc[k + 1]], sub: tr.sub });
        });
      });
      return out;
    }
    function emitTri(out, uvOut, colOut, a, b, c, lift, sub, depth) {
      // Longest-edge bisection: terrain following at a fraction of 4-split triangle count.
      var eab = Math.hypot(b[0] - a[0], b[1] - a[1]), ebc = Math.hypot(c[0] - b[0], c[1] - b[1]), eca = Math.hypot(a[0] - c[0], a[1] - c[1]);
      var maxE = Math.max(eab, ebc, eca);
      if (maxE > 8 * U && depth < 8) {
        if (maxE === eab) { var m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; emitTri(out, uvOut, colOut, a, m, c, lift, sub, depth + 1); emitTri(out, uvOut, colOut, m, b, c, lift, sub, depth + 1); }
        else if (maxE === ebc) { var m2 = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2]; emitTri(out, uvOut, colOut, a, b, m2, lift, sub, depth + 1); emitTri(out, uvOut, colOut, a, m2, c, lift, sub, depth + 1); }
        else { var m3 = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2]; emitTri(out, uvOut, colOut, a, b, m3, lift, sub, depth + 1); emitTri(out, uvOut, colOut, m3, b, c, lift, sub, depth + 1); }
        return;
      }
      [a, b, c].forEach(function (p) {
        out.push([p[0], H(p[0], p[1]) + lift * U, p[1]]);
        if (uvOut) { var lon = (p[0] - sub.x0) * sub.ux + (p[1] - sub.z0) * sub.uz, lat = (p[0] - sub.x0) * (-sub.uz) + (p[1] - sub.z0) * sub.ux; uvOut.push([lon / (4 * U), lat / (4 * U)]); }
        if (colOut) colOut.push(sub.col);
      });
    }
    function segTriInterval(p0, p1, tri) {
      var a = tri[0], b = tri[1], c = tri[2];
      if (Math.abs(triArea2(a, b, c)) < 1e-9) return null;
      var dx = p1[0] - p0[0], dz = p1[1] - p0[1], lo = 0, hi = 1;
      var gx = (a[0] + b[0] + c[0]) / 3, gz = (a[1] + b[1] + c[1]) / 3, bad = false;
      [[a, b], [b, c], [c, a]].forEach(function (e) {
        if (bad) return;
        var nx = -(e[1][1] - e[0][1]), nz = e[1][0] - e[0][0];
        if (nx * (gx - e[0][0]) + nz * (gz - e[0][1]) > 0) { nx = -nx; nz = -nz; }
        var v0 = nx * (p0[0] - e[0][0]) + nz * (p0[1] - e[0][1]), v1 = nx * dx + nz * dz;
        if (Math.abs(v1) < 1e-12) { if (v0 > 0) bad = true; return; }
        var t = -v0 / v1;
        if (v1 > 0) hi = Math.min(hi, t); else lo = Math.max(lo, t);
        if (lo > hi) bad = true;
      });
      return bad ? null : [lo, hi];
    }
    function subtractPaveTris(spans, tris, grid) {
      var cell = 40 * U, out = [];
      spans.forEach(function (sp) {
        var kx = sp[1][0] - sp[0][0], kz = sp[1][1] - sp[0][1], cand = {};
        var steps = Math.max(2, Math.floor(Math.hypot(kx, kz) / (20 * U)) + 1);
        for (var i = 0; i <= steps; i++) {
          var px = sp[0][0] + kx * i / steps, pz = sp[0][1] + kz * i / steps;
          for (var gx = Math.floor(px / cell) - 1; gx <= Math.floor(px / cell) + 1; gx++)
            for (var gz = Math.floor(pz / cell) - 1; gz <= Math.floor(pz / cell) + 1; gz++)
              (grid[gx + ',' + gz] || []).forEach(function (j) { cand[j] = 1; });
        }
        var ivs = [];
        Object.keys(cand).forEach(function (jk) { var iv = segTriInterval(sp[0], sp[1], tris[+jk].pts); if (iv) ivs.push(iv); });
        if (!ivs.length) { out.push(sp); return; }
        ivs.sort(function (p, q) { return p[0] - q[0]; });
        var cur = 0;
        ivs.forEach(function (iv) {
          if (iv[0] > cur + 0.001) out.push([[sp[0][0] + kx * cur, sp[0][1] + kz * cur], [sp[0][0] + kx * iv[0], sp[0][1] + kz * iv[0]]]);
          cur = Math.max(cur, iv[1]);
        });
        if (cur < 0.999) out.push([[sp[0][0] + kx * cur, sp[0][1] + kz * cur], sp[1]]);
      });
      return out;
    }
    // Kerb exclusion rects: plot entry aprons and gate plazas cross kerb lines, so kerbs
    // break there too (dropped kerb at entries). Rects in world coords with two axes.
    var kerbExclRects = [];
    (L.plots || []).forEach(function (p) {
      var x = p.x_m * U, z = -p.y_m * U, h = p.size_m / 2 * U, rr = Math.hypot(x, z);
      if (rr <= 1) return;
      var ix = -x / rr, iz = -z / rr;
      kerbExclRects.push({ cx: x + ix * (h + 2.2 * U), cz: z + iz * (h + 2.2 * U), ax: -iz, az: ix, ha: 3.2 * U, bx: ix, bz: iz, hb: 2.35 * U });
    });
    [45, 135, 225, 315].forEach(function (deg) {
      var a = deg * Math.PI / 180, rx = Math.cos(a), rz = -Math.sin(a);
      kerbExclRects.push({ cx: rx * 1350 * U, cz: rz * 1350 * U, ax: rx, az: rz, ha: 22 * U, bx: -rz, bz: rx, hb: 17 * U });
    });
    // Subtract param intervals of segment p0->p1 lying inside rect (centreline test).
    function subtractRect(spans, rc) {
      var out = [];
      spans.forEach(function (sp) {
        var kx = sp[1][0] - sp[0][0], kz = sp[1][1] - sp[0][1];
        var lo = 0, hi = 1, ok = true;
        [[rc.ax, rc.az, rc.ha], [rc.bx, rc.bz, rc.hb]].forEach(function (ax2) {
          var v0 = (sp[0][0] - rc.cx) * ax2[0] + (sp[0][1] - rc.cz) * ax2[1];
          var v1 = kx * ax2[0] + kz * ax2[1];
          if (Math.abs(v1) < 1e-12) { if (Math.abs(v0) > ax2[2]) ok = false; return; }
          var t1 = (-ax2[2] - v0) / v1, t2 = (ax2[2] - v0) / v1;
          lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2));
        });
        if (!ok || hi <= lo) { out.push(sp); return; }
        if (lo > 0.001) out.push([sp[0], [sp[0][0] + kx * lo, sp[0][1] + kz * lo]]);
        if (hi < 0.999) out.push([[sp[0][0] + kx * hi, sp[0][1] + kz * hi], sp[1]]);
      });
      return out;
    }
    // Dead-end plane clip: quad corners at a junction can overshoot past a short piece's
    // dead end, stubbing pave/glow past the terminus (over the cap kerb). Clip triangles
    // to the piece's longitudinal range at dead-end ends.
    function clipDeadEnds(tri, sub) {
      var pieces = [[tri[0], tri[1], tri[2]]];
      var c0 = sub.x0 * sub.ux + sub.z0 * sub.uz;
      if (sub.n0.arms.length === 1) pieces = pieces.map(function (pc) { return clipHalf(pc, -sub.ux, -sub.uz, -c0); }).filter(function (pc) { return pc.length >= 3; });
      if (sub.n1.arms.length === 1) pieces = pieces.map(function (pc) { return clipHalf(pc, sub.ux, sub.uz, c0 + sub.len); }).filter(function (pc) { return pc.length >= 3; });
      var out = [];
      pieces.forEach(function (pc) { for (var k = 1; k + 1 < pc.length; k++) out.push([pc[0], pc[k], pc[k + 1]]); });
      return out;
    }
    var paveTris = [], glowTris = [], kerbSpans = [];
    subSegs.forEach(function (sub) {
      var a0 = armOf(sub, 0), a1 = armOf(sub, 1), hw = sub.hw;
      // Pave at the established 0.30 lift, mitered at both ends. (End-node arms point
      // back along the piece, so their lateral signs flip vs the piece frame. Dead-end
      // pave/glow corners stop at the endpoint plane; only kerbs extend to the cap.)
      quadTris(
        miterCorner(sub.n0, a0, -1, -hw, function (o) { return o.hw; }, 0), miterCorner(sub.n0, a0, 1, hw, function (o) { return -o.hw; }, 0),
        miterCorner(sub.n1, a1, -1, -hw, function (o) { return o.hw; }, 0), miterCorner(sub.n1, a1, 1, hw, function (o) { return -o.hw; }, 0)
      ).forEach(function (t) { clipDeadEnds(t, sub).forEach(function (ct) { paveTris.push({ pts: ct, sub: sub, pri: [sub.road.idx, sub.idx] }); }); });
      // Edge glow: mitered so lines wrap junction corners instead of crossing mouths.
      [-1, 1].forEach(function (s) {
        var oIn = s * (hw - 1.15 * U), oOut = s * (hw - 0.05 * U);
        quadTris(
          miterCorner(sub.n0, a0, s, oIn, function (o) { return -s * (o.hw - 1.15 * U); }, 0), miterCorner(sub.n0, a0, s, oOut, function (o) { return -s * (o.hw - 0.05 * U); }, 0),
          miterCorner(sub.n1, a1, -s, -oOut, function (o) { return s * (o.hw - 0.05 * U); }, 0), miterCorner(sub.n1, a1, -s, -oIn, function (o) { return s * (o.hw - 1.15 * U); }, 0)
        ).forEach(function (t) { clipDeadEnds(t, sub).forEach(function (ct) { glowTris.push({ pts: ct, sub: sub, pri: [sub.road.idx, sub.idx] }); }); });
      });
      // Kerbs: corner-to-corner pieces (break at mouths by construction), with the
      // inner-ring band subtracted where district kerbs cross the ring carriageway.
      [-1, 1].forEach(function (s) {
        var ko = s * (hw + 0.35 * U);
        var p0 = miterCorner(sub.n0, a0, s, ko, function (o) { return -s * (o.hw + 0.35 * U); }), p1 = miterCorner(sub.n1, a1, -s, -ko, function (o) { return s * (o.hw + 0.35 * U); });
        var spans = [[p0, p1]];
        // subtract the inner-ring band (radius 567.3-584.7 m) along the kerb line:
        // interval inside the outer circle minus the part inside the inner circle.
        var kx = p1[0] - p0[0], kz = p1[1] - p0[1];
        var qa = (kx * kx + kz * kz), qb = 2 * (p0[0] * kx + p0[1] * kz);
        function bandSpan(rM) {
          var qc = p0[0] * p0[0] + p0[1] * p0[1] - rM * rM * U * U, disc = qb * qb - 4 * qa * qc;
          if (disc < 0) return null;
          var sq = Math.sqrt(disc);
          return [(-qb - sq) / (2 * qa), (-qb + sq) / (2 * qa)];
        }
        var bOut = bandSpan(584.7), bIn = bandSpan(567.3);
        if (bOut) {
          var cuts = bIn ? [[bOut[0], bIn[0]], [bIn[1], bOut[1]]] : [[bOut[0], bOut[1]]];
          cuts.forEach(function (ct2) {
            var lo = Math.max(0, ct2[0]), hi = Math.min(1, ct2[1]);
            if (hi <= lo) return;
            var next = [];
            spans.forEach(function (sp) {
              var sx = sp[1][0] - sp[0][0], sz = sp[1][1] - sp[0][1];
              // map global param [lo,hi] (along p0->p1) onto this span via projection
              var tA = ((sp[0][0] - p0[0]) * kx + (sp[0][1] - p0[1]) * kz) / qa;
              var tB = ((sp[1][0] - p0[0]) * kx + (sp[1][1] - p0[1]) * kz) / qa;
              var s0 = Math.max(0, (lo - tA) / (tB - tA || 1)), s1 = Math.min(1, (hi - tA) / (tB - tA || 1));
              if (s1 <= s0) { next.push(sp); return; }
              if (s0 > 0.001) next.push([sp[0], [sp[0][0] + sx * s0, sp[0][1] + sz * s0]]);
              if (s1 < 0.999) next.push([[sp[0][0] + sx * s1, sp[0][1] + sz * s1], sp[1]]);
            });
            spans = next;
          });
        }
        // Pave/spoke/entry subtraction happens after pave triangles exist (below):
        // kerb centrelines are cut exactly where they cross pave, so mouths, overshoot
        // stubs and spoke crossings break kerbs without eating legitimate corner runs.
        spans.forEach(function (sp) { kerbSpans.push({ sp: sp, sub: sub }); });
      });
      // Dead-end cap kerb across the road end (finished terminus), routed through the
      // kerb post pass so crossing pave (junction fans) drops the cap where it must.
      [0, 1].forEach(function (end) {
        var nd = end === 0 ? sub.n0 : sub.n1;
        if (nd.arms.length !== 1) return;
        var arm = armOf(sub, end);
        var cx = nd.x + arm.ux * 0.25 * U, cz = nd.z + arm.uz * 0.25 * U;
        var capYaw = Math.atan2(-arm.uz, arm.ux) + Math.PI / 2;
        var tx = Math.cos(capYaw), tz = -Math.sin(capYaw), half = hw + 0.35 * U;
        kerbSpans.push({ sp: [[cx - tx * half, cz - tz * half], [cx + tx * half, cz + tz * half]], sub: sub, yaw: capYaw });
      });
    });
    // Junction fan triangles fill the corner polygon between arm end edges (the green
    // wedge slivers pads alone could not cover), then priority clipping tiles pave/glow.
    roadNodes.forEach(function (nd) {
      if (!nd.junction) return;
      nd.arms.forEach(function (arm) {
        var cw = miterCorner(nd, arm, -1, -arm.hw, function (o) { return o.hw; }, 0);
        var ccw = miterCorner(nd, arm, 1, arm.hw, function (o) { return -o.hw; }, 0);
        clipDeadEnds([[nd.x, nd.z], cw, ccw], arm.sub).forEach(function (ct) { paveTris.push({ pts: ct, sub: arm.sub, pri: [arm.sub.road.idx, arm.sub.idx] }); });
      });
    });
    var paveFinal = priorityClip(paveTris);
    paveFinal.forEach(function (tr) { emitTri(pave, paveUV, null, tr.pts[0], tr.pts[1], tr.pts[2], 0.30, tr.sub, 0); });
    priorityClip(glowTris).forEach(function (tr) { emitTri(glow, null, gcol, tr.pts[0], tr.pts[1], tr.pts[2], 0.34, tr.sub, 0); });
    // Kerb post pass: cut centrelines inside district pave triangles, spoke pave rects
    // (district kerbs cross spokes at the r560 ring), and entry/gate exclusion rects.
    var paveGrid = triGrid(paveFinal);
    var spokeRects = [];
    for (var sk = 0; sk < 30; sk++) {
      var sa3 = sk / 30 * Math.PI * 2, sdx = Math.cos(sa3), sdz = -Math.sin(sa3);
      spokeRects.push({ cx: sdx * 376 * U, cz: sdz * 376 * U, ax: sdx, az: sdz, ha: 208 * U, bx: -sdz, bz: sdx, hb: 4 * U });
    }
    kerbSpans.forEach(function (ks) {
      var spans = subtractPaveTris([ks.sp], paveFinal, paveGrid);
      var mx0 = (ks.sp[0][0] + ks.sp[1][0]) / 2, mz0 = (ks.sp[0][1] + ks.sp[1][1]) / 2;
      spokeRects.forEach(function (rc) {
        if (Math.abs(rc.cx - mx0) > rc.ha + 80 * U || Math.abs(rc.cz - mz0) > rc.ha + 80 * U) return;
        spans = subtractRect(spans, rc);
      });
      kerbExclRects.forEach(function (rc) {
        if (Math.abs(rc.cx - mx0) > 60 * U || Math.abs(rc.cz - mz0) > 60 * U) return;
        spans = subtractRect(spans, rc);
      });
      spans.forEach(function (sp) {
        var mx = (sp[0][0] + sp[1][0]) / 2, mz = (sp[0][1] + sp[1][1]) / 2;
        var sl = Math.hypot(sp[1][0] - sp[0][0], sp[1][1] - sp[0][1]);
        if (sl < 0.8 * U) return;
        kerbs.push({ x: mx, y: H(mx, mz) + 0.22 * U, z: mz, yaw: ks.yaw != null ? ks.yaw : ks.sub.yaw, len: sl });
      });
    });
    // Centre dashes per designed road; dashes landing on junction pads or in the
    // inner-ring band are dropped instead of being clipped by the pad/ring pave.
    roadSegs.forEach(function (s) {
      if (s.w < 20) return;
      var dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz) || 1;
      var lenM = l / U, dashes = Math.max(1, Math.floor(lenM / 12));
      for (var di = 0; di < dashes; di++) {
        var t = (di + 0.5) / dashes, px = s.ax + dx * t, pz = s.az + dz * t;
        var rm = Math.hypot(px, pz) / U;
        if (rm > 566 && rm < 586) continue;
        var blocked = false;
        for (var ni = 0; ni < roadNodes.length; ni++) {
          var nd = roadNodes[ni];
          if (nd.junction && Math.hypot(px - nd.x, pz - nd.z) < nd.padR + 1.6 * U) { blocked = true; break; }
        }
        if (blocked) continue;
        markings.push({ x: px, y: H(px, pz) + 0.36 * U, z: pz, yaw: Math.atan2(-dz, dx) });
      }
    });
    // INNER SUBDIVISIONS (2026-11-28, city declutter): the designed roads stop at r 560 m, so the inner
    // plan buildings stand on open ground with no subdivision lines — Israel's clean photos show plot
    // subdivisions starting right outside the centre. The plan carries its own ring geometry
    // (grid-city-v4.json rings_m [576, 992], core_r_m 170): draw the inner ring road at 576 m (12 m wide,
    // the plan's ring width) and the core apron edge at 170 m, plus radial spokes on the plan's 12° lot
    // sector grid (tools/grid-city/grid-city-plan.cjs: 30 sectors) from the apron edge to the ring, so
    // the inner buildings read as seated inside subdivisions. Same merged pave/glow meshes — no extra
    // draw calls. Spokes stop at the ring; the district grid roads (560–1080 m) take over outside it.
    // Radii are read from the plan meta the host passes (o.planMeta); defaults match the shipped plan.
    // ?innersubdiv=0 = off.
    var PM = o.planMeta || {}, coreR = PM.core_r_m != null ? PM.core_r_m : 170, ringR = (PM.rings_m && PM.rings_m[0]) || 576;
    if (!(typeof location !== 'undefined' && /[?&]innersubdiv=0\b/.test(location.search))) {
      var SEG = 128, k, a0, a1;
      // Mouth intervals (2026-12-01): angular spans where a spoke or district carriageway
      // crosses a kerb circle, so ring kerbs break at those mouths. Lifts are separated
      // (district pave 0.30 < ring 0.307 < spoke 0.315; glow 0.34 < 0.342 < 0.346) so the
      // three pave systems never sit coplanar where they overlap at joins.
      var mouthRects = [];
      roadSegs.forEach(function (s) {
        var dx = s.bx - s.ax, dz = s.bz - s.az, l = Math.hypot(dx, dz) || 1;
        var minR = Math.min(Math.hypot(s.ax, s.az), Math.hypot(s.bx, s.bz)) / U;
        if (minR < 600) mouthRects.push({ ax: s.ax, az: s.az, ux: dx / l, uz: dz / l, len: l, hw: s.hw });
      });
      for (k = 0; k < 30; k++) {
        var saM = k / 30 * Math.PI * 2;
        mouthRects.push({ ax: Math.cos(saM) * 168 * U, az: -Math.sin(saM) * 168 * U, ux: Math.cos(saM), uz: -Math.sin(saM), len: (584 - 168) * U, hw: 4 * U });
      }
      function mouthIntervals(rM) {
        var steps = 9000, inside = new Array(steps), iv = [], start = -1;
        for (var i = 0; i < steps; i++) {
          var a = i / steps * Math.PI * 2, px = Math.cos(a) * rM * U, pz = -Math.sin(a) * rM * U, hit = false;
          for (var ri = 0; ri < mouthRects.length; ri++) {
            var rc = mouthRects[ri], cr = rc.ux * (pz - rc.az) - rc.uz * (px - rc.ax), tt = (px - rc.ax) * rc.ux + (pz - rc.az) * rc.uz;
            if (Math.abs(cr) <= rc.hw + 0.35 * U && tt >= -0.35 * U && tt <= rc.len + 0.35 * U) { hit = true; break; }
          }
          inside[i] = hit;
        }
        for (var i2 = 0; i2 < steps; i2++) {
          if (inside[i2] && start < 0) start = i2;
          if (!inside[i2] && start >= 0) { iv.push([start / steps * Math.PI * 2, i2 / steps * Math.PI * 2]); start = -1; }
        }
        if (start >= 0) iv.push([start / steps * Math.PI * 2, Math.PI * 2]);
        if (iv.length > 1 && iv[0][0] === 0 && iv[iv.length - 1][1] >= Math.PI * 2 - 1e-9) { iv[0][0] = iv[iv.length - 1][0] - Math.PI * 2; iv.pop(); }
        return iv;
      }
      function angleBlocked(iv, a) {
        for (var i = 0; i < iv.length; i++) {
          for (var sh = -1; sh <= 1; sh++) {
            var aa = a + sh * Math.PI * 2;
            if (aa >= iv[i][0] && aa <= iv[i][1]) return true;
          }
        }
        return false;
      }
      function ringRoad(rM, wM, col) {
        var kerbIv = wM >= 8 ? [-1, 1].map(function (s) { return mouthIntervals(rM + s * (wM / 2 + 0.35)); }) : null;
        var dashIv = wM >= 8 ? mouthIntervals(rM) : null;
        for (k = 0; k < SEG; k++) {
          a0 = k / SEG * Math.PI * 2; a1 = (k + 1) / SEG * Math.PI * 2;
          quad(pave, Math.cos(a0) * rM * U, -Math.sin(a0) * rM * U, Math.cos(a1) * rM * U, -Math.sin(a1) * rM * U, wM / 2 * U, 0.307, null, null, paveUV);
          if (col) {
            var c2 = new THREE.Color(col), e2 = (wM / 2 - 0.6) * U;
            quad(glow, Math.cos(a0) * (rM * U + e2), -Math.sin(a0) * (rM * U + e2), Math.cos(a1) * (rM * U + e2), -Math.sin(a1) * (rM * U + e2), 0.55 * U, 0.342, c2, gcol);
            quad(glow, Math.cos(a0) * (rM * U - e2), -Math.sin(a0) * (rM * U - e2), Math.cos(a1) * (rM * U - e2), -Math.sin(a1) * (rM * U - e2), 0.55 * U, 0.342, c2, gcol);
          }
          if (wM >= 8) {   // physical kerbs (broken at mouths) + a centre dash per segment
            var am = (a0 + a1) / 2;
            [-1, 1].forEach(function (s, si2) {
              var kr = (rM + s * (wM / 2 + 0.35)) * U, iv = kerbIv[si2];
              var pieces = [[a0, a1]];
              iv.forEach(function (m) {
                for (var sh = -1; sh <= 1; sh++) {
                  var m0 = m[0] + sh * Math.PI * 2, m1 = m[1] + sh * Math.PI * 2, next = [];
                  pieces.forEach(function (pc) {
                    if (m1 <= pc[0] || m0 >= pc[1]) { next.push(pc); return; }
                    if (m0 > pc[0]) next.push([pc[0], m0]);
                    if (m1 < pc[1]) next.push([m1, pc[1]]);
                  });
                  pieces = next;
                }
              });
              pieces.forEach(function (pc) {
                var pm = (pc[0] + pc[1]) / 2, plen = (pc[1] - pc[0]) * kr;
                if (plen < 0.8 * U) return;
                var kx = Math.cos(pm) * kr, kz = -Math.sin(pm) * kr;
                kerbs.push({ x: kx, y: H(kx, kz) + 0.22 * U, z: kz, yaw: pm - Math.PI / 2, len: plen + 0.5 * U });
              });
            });
            if (!angleBlocked(dashIv, am)) {
              var mx2 = Math.cos(am) * rM * U, mz2 = -Math.sin(am) * rM * U;
              markings.push({ x: mx2, y: H(mx2, mz2) + 0.36 * U, z: mz2, yaw: am - Math.PI / 2 });
            }
          }
        }
      }
      ringRoad(ringR, 16, EDGE.ring);      // inner ring road at the plan's 576 m ring
      ringRoad(coreR, 4, EDGE.ring);       // centre apron edge at the plan's 170 m core
      var spokeCol = new THREE.Color(EDGE.ring);
      var districtRects = mouthRects.filter(function (rc) { return rc.hw > 4 * U; });
      for (k = 0; k < 30; k++) {           // 30 sector spokes (plan lot grid), apron edge -> through the ring
        var sa = k / 30 * Math.PI * 2, ca2 = Math.cos(sa) * U, sa2 = -Math.sin(sa) * U;
        quad(pave, ca2 * 168, sa2 * 168, ca2 * 584, sa2 * 584, 4 * U, 0.315, null, null, paveUV);
        quad(glow, ca2 * 168, sa2 * 168, ca2 * 568, sa2 * 568, 0.5 * U, 0.346, spokeCol, gcol);
        // Spoke edge glow (2026-12-01, lane15 sector): rings carry lit edge lines, spokes only a
        // centre line, so from aerial distance the 8 m spokes read as hairlines on grass. Edge
        // lines at ±3.4 m (inside the ±4.35 m kerbs) make spokes read as roads like the rings.
        [-1, 1].forEach(function (s) {
          var ox = Math.sin(sa) * 3.4 * U * s, oz = Math.cos(sa) * 3.4 * U * s;
          quad(glow, ca2 * 168 + ox, sa2 * 168 + oz, ca2 * 568 + ox, sa2 * 568 + oz, 0.55 * U, 0.346, spokeCol, gcol);
        });
        [-1, 1].forEach(function (s) {   // spoke kerbs: apron -> inner ring kerb line, broken where district pave crosses
          var dirx = Math.cos(sa), dirz = -Math.sin(sa), nx2 = -dirz * s, nz2 = dirx * s;
          var spans = [[170, 567.65]];
          districtRects.forEach(function (rc) {
            // kerb point p(r) = dir*r*U + n*4.35*U; solve |cross|<=hw+0.35U and t in range (linear in r)
            var px0 = nx2 * 4.35 * U, pz0 = nz2 * 4.35 * U;
            var c0 = rc.ux * (pz0 - rc.az) - rc.uz * (px0 - rc.ax), c1 = (rc.ux * dirz - rc.uz * dirx) * U;
            var t0 = (px0 - rc.ax) * rc.ux + (pz0 - rc.az) * rc.uz, t1 = (dirx * rc.ux + dirz * rc.uz) * U;
            var lo = -Infinity, hi = Infinity, lim = rc.hw + 0.35 * U;
            function clip(v0, v1, a, b) {
              if (Math.abs(v1) < 1e-12) return v0 >= a && v0 <= b;
              var r1 = (a - v0) / v1, r2 = (b - v0) / v1;
              lo = Math.max(lo, Math.min(r1, r2)); hi = Math.min(hi, Math.max(r1, r2));
              return true;
            }
            if (clip(c0, c1, -lim, lim) && clip(t0, t1, -0.35 * U, rc.len + 0.35 * U) && hi > lo) {
              var next = [];
              spans.forEach(function (sp) {
                if (hi <= sp[0] || lo >= sp[1]) { next.push(sp); return; }
                if (lo > sp[0]) next.push([sp[0], lo]);
                if (hi < sp[1]) next.push([hi, sp[1]]);
              });
              spans = next;
            }
          });
          spans.forEach(function (sp) {
            if (sp[1] - sp[0] < 0.8) return;
            var midR = (sp[0] + sp[1]) / 2, kx = ca2 * midR + nx2 * 4.35 * U, kz = sa2 * midR + nz2 * 4.35 * U;
            kerbs.push({ x: kx, y: H(kx, kz) + 0.22 * U, z: kz, yaw: sa, len: (sp[1] - sp[0]) * U });
          });
        });
      }
    }
    var plots = [], plotByIdMap = {};
    (L.plots || []).forEach(function (p) {
      var x = p.x_m * U, z = -p.y_m * U, h = p.size_m / 2 * U, a = -p.yaw * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), C = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(function (q) { return [x + (q[0] * ca - q[1] * sa) * h, z + (q[0] * sa + q[1] * ca) * h]; });
      // Plot data (2026-11-30): occupied parcels (a placed building overlaps the pad) start as
      // built + not claimable; clear plots start open. Catalog records override on fetch.
      var occ = occupantFor(p, L.items || []);
      var rb = roadBlockedFor(p, L.roads || []);
      var rec = {
        id: p.id, district: p.district, zone: p.district, source: 'city-ring',
        x: x, z: z, x_m: p.x_m, y_m: p.y_m, size: p.size_m, area_m2: p.size_m * p.size_m,
        state: occ ? 'built' : 'open', claimable: !occ && !rb, road_blocked: rb, occupant: occ ? (occ.key || occ.id || null) : null,
        owner_ref: null, deed_kind: null, record_ref: null, claimed_at: null, price_sparks: null
      };
      var padStart = pads.length, boundStart = bounds.length;
      var stl = stateStyle(rec.state);
      quad(pads, (C[0][0] + C[3][0]) / 2, (C[0][1] + C[3][1]) / 2, (C[1][0] + C[2][0]) / 2, (C[1][1] + C[2][1]) / 2, h, 0.12, new THREE.Color(stl.pad), padCols);
      // darker inset panel (2026-12-05 audit A4): the pad reads as a built parcel — rim band + inset field, not a flat disc
      var _ix0 = x + (((C[0][0] + C[3][0]) / 2) - x) * 0.8, _iz0 = z + (((C[0][1] + C[3][1]) / 2) - z) * 0.8, _ix1 = x + (((C[1][0] + C[2][0]) / 2) - x) * 0.8, _iz1 = z + (((C[1][1] + C[2][1]) / 2) - z) * 0.8;
      quad(pads, _ix0, _iz0, _ix1, _iz1, h * 0.8, 0.17, new THREE.Color(stl.pad).multiplyScalar(0.55), padCols);
      // Boundary (2026-11-30): a state-coloured edge line on all four sides so the parcel reads
      // at phone size — gold open, mint claimed, warm built, cyan listed, grey lapsed.
      var edgeC = new THREE.Color(stl.edge);
      for (var ei = 0; ei < 4; ei++) {
        var cA = C[ei], cB = C[(ei + 1) % 4];
        quad(bounds, cA[0], cA[1], cB[0], cB[1], 0.35 * U, 0.22, edgeC, boundCols);
      }
      rec._padRange = [padStart, pads.length - padStart];
      rec._boundRange = [boundStart, bounds.length - boundStart];
      rec._idx = plots.length;
      // ENTRY ACCENT (2026-11-29): every plot gets a finished entry on its centre-facing edge —
      // a cobblestone apron strip (same pave mesh/UVs) with a gold threshold line, aligned to the
      // radial road direction so entries read organized from above. Visual only; pads/posts/plots
      // unmoved, no colliders.
      var rr = Math.hypot(x, z);
      if (rr > 1) {
        var idx = -x / rr, idz = -z / rr, tx2 = -idz, tz2 = idx;   // inward dir + tangent
        // Apron reach (2026-12-01): span h-0.15..h+4.55 so the strip meets the road
        // edge (max road-edge distance h+3.4) instead of stopping up to 1.2 m short.
        var ex = x + idx * (h + 2.2 * U), ez = z + idz * (h + 2.2 * U), ew = 3.2 * U;
        quad(pave, ex - tx2 * ew, ez - tz2 * ew, ex + tx2 * ew, ez + tz2 * ew, 2.35 * U, 0.32, null, null, paveUV);
        var gold = new THREE.Color(EDGE.ring);
        var gx2 = x + idx * (h + 0.35 * U), gz2 = z + idz * (h + 0.35 * U);
        quad(glow, gx2 - tx2 * ew, gz2 - tz2 * ew, gx2 + tx2 * ew, gz2 + tz2 * ew, 0.16 * U, 0.36, gold, gcol);
        // Sign plate at the entry (2026-11-30): state-coloured plate + slice-stacked finial,
        // facing the city centre so claimed vs open reads from the road.
        var sx3 = x + idx * (h + 1.4 * U), sz3 = z + idz * (h + 1.4 * U);
        signs.push({ x: sx3, z: sz3, y: H(sx3, sz3), yaw: Math.atan2(idx, idz) });
        entries++;
      }
      C.forEach(function (c) { posts.push([c[0], H(c[0], c[1]), c[1]]); });
      plots.push(rec); plotByIdMap[rec.id] = rec;
    });
    // GRAND CITY ENTRY (2026-11-29, Israel: "the roads need to be extravagant and amazing entry
    // to a city"): four monumental gateways on the existing diagonal district axes (45/135/225/315
    // in layout coords, where the district boulevards meet the outer ring at r 1,350 m). Each gate:
    // twin stone pylons with gold caps/inlay, a beam with emerald banners, a cobblestone entry
    // plaza, a ceremonial boulevard inlay (gold centre band + emerald edge bands + cross bands)
    // running inward to the boulevard head at r 1,080 m, and kerb lanterns along the approach.
    // Symmetric and aligned to the existing rings/spokes; visual only — no colliders, no layout
    // moves, instanced parts. ?citygates=0 = off.
    // FINISH PASS (2026-12-05, eye-level frame judgement): the approach outside the wall was
    // bare terrain and the gate read as plain dark slabs with flat banners. The ceremonial
    // approach now runs outward to r 1,620 m (cobble apron, inlay, lanterns, walls, beacon
    // pylons), pylons/beam/banners carry stone panels, gold architrave, hanger rods and lit
    // cap orbs, and every ground part is buried into H() so nothing floats on a slope.
    var gates = 0, gateLanterns = 0, gatePylons = [], gateBeams = [], gateCaps = [], gateBanners = [], gateLampPts = [];
    var gatePlinths = [], gateInlays = [], gateRings = [], gateSteps = [], approachWalls = [], approachCaps = [], wallTowers = [], wallTowerCaps = [];
    var gateBaseCourses = [], gatePanels = [], gateFacePanels = [], gateFaceStrips = [], gateArchitraves = [], gateFriezes = [];
    var gateBannerBacks = [], gateBannerRods = [], gateBannerHems = [], gateCapOrbs = [], gateBraziers = [], gateBrazierOrbs = [];
    var gateBeacons = [], gateBeaconCaps = [], gateBeaconPlinths = [], gateBeaconOrbs = [], approachBases = [], approachPanels = [], wallTowerPanels = [];
    var wall = wallPlan(), wallSegments = [], wallPiers = [], wallCaps = [], wallTrim = [], wallCrenels = [];
    if (!(typeof location !== 'undefined' && /[?&]citygates=0\b/.test(location.search))) {
      var goldC = new THREE.Color(EDGE.ring), emC = new THREE.Color(0x2bff88);
      [45, 135, 225, 315].forEach(function (deg) {
        var a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
        var rx = ca, rz = -sa, tx = sa, tz = ca;   // radial outward + tangent (world x,z; z = -y)
        var gx = rx * 1350 * U, gz = rz * 1350 * U, gy = H(gx, gz);
        // entry plaza: cobblestone apron across the ring road at the gate
        quad(pave, gx - rx * 22 * U, gz - rz * 22 * U, gx + rx * 22 * U, gz + rz * 22 * U, 17 * U, 0.33, null, null, paveUV);
        // ceremonial boulevard: one cobble apron under the inlay from the boulevard head
        // (r 1,080 m) through the gate to the outer approach end (r 1,620 m), so the bands
        // sit on finished stone instead of dark terrain on both sides of the wall.
        var ix = rx * 1080 * U, iz = rz * 1080 * U, ox = rx * 1620 * U, oz = rz * 1620 * U;
        quad(pave, ix, iz, ox, oz, 14.5 * U, 0.32, null, null, paveUV);
        // ceremonial boulevard inlay: gold centre band + emerald edge bands + cross bands
        quad(glow, ix, iz, ox, oz, 0.5 * U, 0.37, goldC, gcol);
        [-1, 1].forEach(function (s) { quad(glow, ix + tx * 9 * U * s, iz + tz * 9 * U * s, ox + tx * 9 * U * s, oz + tz * 9 * U * s, 0.3 * U, 0.37, emC, gcol); });
        for (var cb2 = 0; cb2 < 11; cb2++) { var cr = (1125 + cb2 * 45) * U, cx2 = rx * cr, cz2 = rz * cr;
          quad(glow, cx2 - tx * 9 * U, cz2 - tz * 9 * U, cx2 + tx * 9 * U, cz2 + tz * 9 * U, 0.22 * U, 0.37, goldC, gcol); }
        // kerb lanterns along the approach, both sides, inside and outside the wall
        for (var li = 0; li < 12; li++) { var lr = (1080 + li * 45) * U;
          [-1, 1].forEach(function (s) { var lx = rx * lr + tx * 13.5 * U * s, lz = rz * lr + tz * 13.5 * U * s; gateLampPts.push([lx, H(lx, lz), lz]); gateLanterns++; }); }
        // low entry walls flanking the approach, capped in gold, between the lantern piers;
        // buried base band + road-facing stone panel so each run reads as built masonry
        for (var wi = 0; wi < 11; wi++) { var wr = (1102.5 + wi * 45) * U;
          [-1, 1].forEach(function (s) {
            var wx = rx * wr + tx * 15 * U * s, wz = rz * wr + tz * 15 * U * s, wy = H(wx, wz);
            approachWalls.push({ x: wx, y: wy + 0.35 * U, z: wz, yaw: a });
            approachCaps.push({ x: wx, y: wy + 0.98 * U, z: wz, yaw: a });
            approachBases.push({ x: wx, y: wy + 0.05 * U, z: wz, yaw: a });
            approachPanels.push({ x: rx * wr + tx * 14.52 * U * s, y: wy + 0.38 * U, z: rz * wr + tz * 14.52 * U * s, yaw: a });
          }); }
        // beacon pylons marking the outer end of the approach (r 1,605 m)
        [-1, 1].forEach(function (s) {
          var bx = rx * 1605 * U + tx * 15 * U * s, bz = rz * 1605 * U + tz * 15 * U * s, by = H(bx, bz);
          gateBeacons.push({ x: bx, z: bz, y: by + 11 * U, yaw: a - Math.PI / 2 });
          gateBeaconCaps.push({ x: bx, z: bz, y: by + 22.6 * U, yaw: a - Math.PI / 2 });
          gateBeaconPlinths.push({ x: bx, z: bz, y: by + 0.3 * U, yaw: a - Math.PI / 2 });
          gateBeaconOrbs.push({ x: bx, z: bz, y: by + 24.1 * U, yaw: a - Math.PI / 2 });
        });
        // pylons flanking the road, beam across, banners under the beam. Stone face
        // panels + wider gold inlay on the road faces, panelled approach faces, stepped
        // buried bases and lit cap orbs so the gate reads finished at eye level, day/night.
        [-1, 1].forEach(function (s) {
          gatePylons.push({ x: gx + tx * 18 * U * s, z: gz + tz * 18 * U * s, y: gy, yaw: a - Math.PI / 2 });
          gateCaps.push({ x: gx + tx * 18 * U * s, z: gz + tz * 18 * U * s, y: gy + 51 * U, yaw: a - Math.PI / 2 });
          gateCapOrbs.push({ x: gx + tx * 18 * U * s, z: gz + tz * 18 * U * s, y: gy + 52.7 * U, yaw: a - Math.PI / 2 });
          gatePlinths.push({ x: gx + tx * 18 * U * s, z: gz + tz * 18 * U * s, y: gy + 0.4 * U, yaw: a - Math.PI / 2 });
          gateBaseCourses.push({ x: gx + tx * 18 * U * s, z: gz + tz * 18 * U * s, y: gy + 0.1 * U, yaw: a - Math.PI / 2 });
          gatePanels.push({ x: gx + tx * 14.95 * U * s, z: gz + tz * 14.95 * U * s, y: gy + 27 * U, yaw: a - Math.PI / 2 });
          gateInlays.push({ x: gx + tx * 14.65 * U * s, z: gz + tz * 14.65 * U * s, y: gy + 27 * U, yaw: a - Math.PI / 2 });
          gateFacePanels.push({ x: gx + rx * 3.1 * U + tx * 18 * U * s, z: gz + rz * 3.1 * U + tz * 18 * U * s, y: gy + 27 * U, yaw: a - Math.PI / 2 });
          gateFaceStrips.push({ x: gx + rx * 3.35 * U + tx * 18 * U * s, z: gz + rz * 3.35 * U + tz * 18 * U * s, y: gy + 27 * U, yaw: a - Math.PI / 2 });
        });
        gateBeams.push({ x: gx, z: gz, y: gy + 47 * U, yaw: a - Math.PI / 2 });
        gateArchitraves.push({ x: gx, z: gz, y: gy + 44.9 * U, yaw: a - Math.PI / 2 });
        [-1, 1].forEach(function (s) { gateFriezes.push({ x: gx + rx * 2.15 * U * s, z: gz + rz * 2.15 * U * s, y: gy + 47 * U, yaw: a - Math.PI / 2 }); });
        [-1, 1].forEach(function (s) { gateRings.push({ x: gx + rx * 2.7 * U * s, z: gz + rz * 2.7 * U * s, y: gy + 47 * U, yaw: a + Math.PI / 2 }); });
        [-1, 1].forEach(function (s) {
          gateBanners.push({ x: gx + tx * 8 * U * s, z: gz + tz * 8 * U * s, y: gy + 39 * U, yaw: a - Math.PI / 2 });
          [-3.6, 3.6].forEach(function (e) { gateBannerBacks.push({ x: gx + tx * (8 * s + e) * U, z: gz + tz * (8 * s + e) * U, y: gy + 39 * U, yaw: a - Math.PI / 2 }); });
          gateBannerRods.push({ x: gx + tx * 8 * U * s, z: gz + tz * 8 * U * s, y: gy + 45.2 * U, yaw: a - Math.PI / 2 });
          gateBannerHems.push({ x: gx + tx * 8 * U * s, z: gz + tz * 8 * U * s, y: gy + 33.2 * U, yaw: a - Math.PI / 2 });
        });
        // threshold braziers flanking the steps just inside the gate
        [-1, 1].forEach(function (s) {
          var bxx = gx - rx * 14 * U + tx * 12 * U * s, bzz = gz - rz * 14 * U + tz * 12 * U * s, byy = H(bxx, bzz);
          gateBraziers.push({ x: bxx, z: bzz, y: byy + 1.3 * U, yaw: a - Math.PI / 2 });
          gateBrazierOrbs.push({ x: bxx, z: bzz, y: byy + 3.4 * U, yaw: a - Math.PI / 2 });
        });
        // threshold steps rising into the city + wall end towers at the wall opening
        [[3, 0.18], [1, 0.36], [-1, 0.54]].forEach(function (st) {
          gateSteps.push({ x: gx + rx * st[0] * U, z: gz + rz * st[0] * U, y: gy + st[1] * U / 2, yaw: a - Math.PI / 2, h: st[1] });
        });
        [-1, 1].forEach(function (s) {
          var ta = a + s * (24 / wall.radiusM), trx = Math.cos(ta), trz = -Math.sin(ta);
          var wx2 = trx * wall.radiusM * U, wz2 = trz * wall.radiusM * U, wy2 = H(wx2, wz2);
          wallTowers.push({ x: wx2, z: wz2, y: wy2 + 6.2 * U, yaw: ta - Math.PI / 2 });
          wallTowerCaps.push({ x: wx2, z: wz2, y: wy2 + 13.9 * U, yaw: ta - Math.PI / 2 });
          wallTowerPanels.push({ x: wx2 + trx * 3.65 * U, z: wz2 + trz * 3.65 * U, y: wy2 + 6.5 * U, yaw: ta - Math.PI / 2 });
        });
        gates++;
      });
      // CITY WALL (2026-11-30): stone panels with piers, cap stones, gold trim band and
      // crenels along the wallPlan arc; openings stay centred on the four gate boulevards.
      wall.segments.forEach(function (s) {
        var x = s.x_m * U, z = -s.y_m * U, y = H(x, z);
        wallSegments.push({ x: x, y: y + 3.2 * U, z: z, yaw: s.yaw });
        wallCaps.push({ x: x, y: y + 7.2 * U, z: z, yaw: s.yaw });
        wallTrim.push({ x: x, y: y + 6.2 * U, z: z, yaw: s.yaw });
        wallCrenels.push({ x: x, y: y + 8.0 * U, z: z, yaw: s.yaw });
      });
      wall.piers.forEach(function (p) {
        var x = p.x_m * U, z = -p.y_m * U;
        wallPiers.push({ x: x, y: H(x, z) + 3.7 * U, z: z, yaw: p.yaw });
      });
    }
    function mesh(list, mat, cols, uvs) { if (!list.length) return; var a = new Float32Array(list.length * 3); list.forEach(function (v, i) { a[i * 3] = v[0]; a[i * 3 + 1] = v[1]; a[i * 3 + 2] = v[2]; });
      var geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(a, 3));
      if (cols) { var c = new Float32Array(cols.length * 3); cols.forEach(function (cc, i) { c[i * 3] = cc.r; c[i * 3 + 1] = cc.g; c[i * 3 + 2] = cc.b; }); geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
      if (uvs && uvs.length === list.length) { var uv = new Float32Array(uvs.length * 2); uvs.forEach(function (v, i) { uv[i * 2] = v[0]; uv[i * 2 + 1] = v[1]; }); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
      geo.computeVertexNormals(); var m = new THREE.Mesh(geo, mat); m.receiveShadow = true; g.add(m); return m; }
    var cobble = cobbleTexture(THREE);
    var paveMat = cobble ? new THREE.MeshStandardMaterial({ map: cobble, color: 0xb8bcc4, roughness: 0.92, metalness: 0.05, side: THREE.DoubleSide })
                         : new THREE.MeshStandardMaterial({ color: 0x2c333f, roughness: 0.85, metalness: 0.1, side: THREE.DoubleSide });
    // Pave spatial chunking (2026-12-02, lane1 refill-10 perf): one merged pave mesh
    // submitted all ~200k triangles at every camera (its bounding sphere spans the
    // city, so frustum culling never fires). Grouping the same triangles into 256 m
    // grid chunks lets the renderer skip off-screen districts; triangles, UVs,
    // material and per-triangle flat normals are unchanged.
    if (paveUV.length === pave.length) {
      var paveCell = 256 * U, paveChunks = {};
      for (var pi = 0; pi + 2 < pave.length; pi += 3) {
        var pcx = (pave[pi][0] + pave[pi + 1][0] + pave[pi + 2][0]) / 3, pcz = (pave[pi][2] + pave[pi + 1][2] + pave[pi + 2][2]) / 3;
        var pk = Math.floor(pcx / paveCell) + ',' + Math.floor(pcz / paveCell);
        var pch = paveChunks[pk] || (paveChunks[pk] = { v: [], uv: [] });
        pch.v.push(pave[pi], pave[pi + 1], pave[pi + 2]); pch.uv.push(paveUV[pi], paveUV[pi + 1], paveUV[pi + 2]);
      }
      Object.keys(paveChunks).forEach(function (k) { mesh(paveChunks[k].v, paveMat, null, paveChunks[k].uv); });
    } else {
      mesh(pave, paveMat, null, paveUV);
    }
    mesh(glow, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }), gcol);
    var padMesh = mesh(pads, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), padCols);
    var boundMesh = mesh(bounds, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false }), boundCols);
    // ROAD CONSTRUCTION (2026-11-30): instanced kerbs, centre dashes and junction pads.
    if (kerbs.length || markings.length || junctionPads.length) {
      var rm4 = new THREE.Matrix4(), rq = new THREE.Quaternion(), ryA = new THREE.Vector3(0, 1, 0), rv = new THREE.Vector3(), rs = new THREE.Vector3();
      function roadInst(geo, mat, list, name, scaleFn) {
        if (!list.length) return null;
        var im = new THREE.InstancedMesh(geo, mat, list.length); im.name = name;
        list.forEach(function (p, i) { rm4.compose(rv.set(p.x, p.y, p.z), rq.setFromAxisAngle(ryA, p.yaw || 0), scaleFn ? scaleFn(p) : rs.set(1, 1, 1)); im.setMatrixAt(i, rm4); });
        im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.receiveShadow = true; g.add(im); return im;
      }
      roadInst(new THREE.BoxGeometry(1, 0.45 * U, 0.7 * U), new THREE.MeshStandardMaterial({ color: 0x9a958a, roughness: 0.9 }), kerbs, 'city-road-kerbs', function (p) { return rs.set(p.len, 1, 1); });
      roadInst(new THREE.BoxGeometry(3 * U, 0.08 * U, 0.35 * U), new THREE.MeshBasicMaterial({ color: 0xd8c9a8 }), markings, 'city-road-markings');
      var padList = junctionPads.map(function (j) { var x = j.x_m * U, z = -j.y_m * U; return { x: x, y: H(x, z) + 0.34 * U, z: z, yaw: 0, r: j.w * 0.62 * U }; });
      roadInst(new THREE.CylinderGeometry(1, 1, 0.16 * U, 20), new THREE.MeshStandardMaterial({ color: 0x555f6e, roughness: 0.92 }), padList, 'city-road-junctions', function (p) { return rs.set(p.r, 1, p.r); });
      roadInst(new THREE.CylinderGeometry(2 * U, 2 * U, 0.2 * U, 16), new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.5, metalness: 0.5 }), padList.map(function (p) { return { x: p.x, y: p.y + 0.04 * U, z: p.z, yaw: 0 }; }), 'city-road-junction-medallions');
    }
    // Recolour handles: deed state changes repaint pads/boundaries without rebuilding geometry.
    var padGeo = padMesh ? padMesh.geometry : null, boundGeo = boundMesh ? boundMesh.geometry : null;
    var postMesh = null, signMesh = null, finMesh = null, ringMesh = null;
    if (posts.length) { var pm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.35 * U, 0.4 * U, 2.6 * U, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), posts.length), m4 = new THREE.Matrix4();
      posts.forEach(function (p, i) { m4.makeTranslation(p[0], p[1] + 1.3 * U, p[2]); pm.setMatrixAt(i, m4); pm.setColorAt(i, new THREE.Color(stateStyle(plots[Math.floor(i / 4)].state).edge)); }); pm.instanceMatrix.needsUpdate = true; if (pm.instanceColor) pm.instanceColor.needsUpdate = true; pm.computeBoundingSphere(); g.add(pm); postMesh = pm; }
    if (signs.length) {
      var sm4 = new THREE.Matrix4(), sq = new THREE.Quaternion(), syA = new THREE.Vector3(0, 1, 0), sv = new THREE.Vector3(), ss = new THREE.Vector3(1, 1, 1), ss0 = new THREE.Vector3(0, 0, 0);
      signMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6 * U, 1.7 * U, 0.25 * U), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), signs.length);
      // Sign posts (2026-12-03): the plate + finials floated with nothing under
      // them. One instanced stone post per sign, seated on H() at the sign
      // point and rising to the plate underside (plate centre +2.4U, half
      // height 0.85U → post top +1.55U). 1 draw for all 159.
      var postMeshSign = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16 * U, 0.22 * U, 1.55 * U, 6), new THREE.MeshStandardMaterial({ color: 0x8f8a7d, roughness: 0.9 }), signs.length);
      postMeshSign.name = 'city-plot-sign-posts';
      signs.forEach(function (s, i) { sm4.compose(sv.set(s.x, s.y + 0.775 * U, s.z), sq.setFromAxisAngle(syA, s.yaw), ss); postMeshSign.setMatrixAt(i, sm4); });
      postMeshSign.instanceMatrix.needsUpdate = true; postMeshSign.computeBoundingSphere(); postMeshSign.castShadow = true; postMeshSign.receiveShadow = true; g.add(postMeshSign);
      signMesh.name = 'city-plot-signs';
      finMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5 * U, 0.28 * U, 0.5 * U), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), signs.length * 3);
      finMesh.name = 'city-plot-finials';
      ringMesh = new THREE.InstancedMesh(new THREE.TorusGeometry(2.2 * U, 0.22 * U, 6, 20), new THREE.MeshBasicMaterial({ color: 0x00ff9c, toneMapped: false }), signs.length);
      ringMesh.name = 'city-plot-claim-rings';
      var flatQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
      signs.forEach(function (s, i) {
        var cEdge = new THREE.Color(stateStyle(plots[i].state).edge);
        sm4.compose(sv.set(s.x, s.y + 2.4 * U, s.z), sq.setFromAxisAngle(syA, s.yaw), ss); signMesh.setMatrixAt(i, sm4); signMesh.setColorAt(i, cEdge);
        for (var fi = 0; fi < 3; fi++) { sm4.compose(sv.set(s.x, s.y + (3.6 + fi * 0.42) * U, s.z), sq.setFromAxisAngle(syA, s.yaw + fi * 0.35), ss); finMesh.setMatrixAt(i * 3 + fi, sm4); finMesh.setColorAt(i * 3 + fi, cEdge); }
        var on = plots[i].state === 'claimed';
        sm4.compose(sv.set(s.x, s.y + 0.35 * U, s.z), flatQ, on ? ss : ss0); ringMesh.setMatrixAt(i, sm4);
      });
      [signMesh, finMesh, ringMesh].forEach(function (m) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.computeBoundingSphere(); g.add(m); });
    }
    // Deed reflection (2026-11-30): repaint one plot from its record; dashboard claims land here.
    function paintPlot(rec) {
      var stl = stateStyle(rec.state), pc = new THREE.Color(stl.pad), ec = new THREE.Color(stl.edge), i;
      if (padGeo && rec._padRange) { var pa = padGeo.attributes.color; for (i = 0; i < rec._padRange[1]; i++) pa.setXYZ(rec._padRange[0] + i, pc.r, pc.g, pc.b); pa.needsUpdate = true; }
      if (boundGeo && rec._boundRange) { var ba = boundGeo.attributes.color; for (i = 0; i < rec._boundRange[1]; i++) ba.setXYZ(rec._boundRange[0] + i, ec.r, ec.g, ec.b); ba.needsUpdate = true; }
      if (postMesh) { for (i = 0; i < 4; i++) postMesh.setColorAt(rec._idx * 4 + i, ec); if (postMesh.instanceColor) postMesh.instanceColor.needsUpdate = true; }
      if (signMesh && signs[rec._idx]) {
        signMesh.setColorAt(rec._idx, ec); if (signMesh.instanceColor) signMesh.instanceColor.needsUpdate = true;
        for (i = 0; i < 3; i++) finMesh.setColorAt(rec._idx * 3 + i, ec); if (finMesh.instanceColor) finMesh.instanceColor.needsUpdate = true;
        var s = signs[rec._idx], m4r = new THREE.Matrix4(), qr = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
        m4r.compose(new THREE.Vector3(s.x, s.y + 0.35 * U, s.z), qr, rec.state === 'claimed' ? new THREE.Vector3(1, 1, 1) : new THREE.Vector3(0, 0, 0));
        ringMesh.setMatrixAt(rec._idx, m4r); ringMesh.instanceMatrix.needsUpdate = true;
      }
    }
    function applyPlotRecords(records) {
      var n = mergePlotData(plots, records);
      (records || []).forEach(function (r) { var p = plotByIdMap[r.plotId || r.id]; if (p) paintPlot(p); });
      return n;
    }
    function plotCounts() {
      var c = { total: plots.length, open: 0, claimed: 0, built: 0, listed: 0, lapsed: 0 };
      plots.forEach(function (p) { if (c[p.state] != null) c[p.state]++; });
      return c;
    }
    if (gates) {   // grand-entry instanced parts: stone pylons+beams, gold caps, emerald banners, lanterns
      var gm4 = new THREE.Matrix4(), gq = new THREE.Quaternion(), gyA = new THREE.Vector3(0, 1, 0), gv = new THREE.Vector3(), gs = new THREE.Vector3(1, 1, 1);
      function gateInst(geo, mat, list, name) { var im = new THREE.InstancedMesh(geo, mat, list.length); im.name = name;
        list.forEach(function (p, i) { gm4.compose(gv.set(p.x, p.y, p.z), gq.setFromAxisAngle(gyA, p.yaw || 0), gs); im.setMatrixAt(i, gm4); });
        im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.castShadow = true; im.receiveShadow = true; g.add(im); return im; }
      var gateStone = new THREE.MeshStandardMaterial({ color: 0x9a958a, roughness: 0.88 });
      var gateGold = new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.45, metalness: 0.6 });
      gateInst(new THREE.BoxGeometry(6 * U, 50 * U, 6 * U), new THREE.MeshStandardMaterial({ color: 0x46505f, roughness: 0.85 }), gatePylons.map(function (p) { return { x: p.x, y: p.y + 25 * U, z: p.z, yaw: p.yaw }; }), 'city-gate-pylons');
      gateInst(new THREE.BoxGeometry(48 * U, 4 * U, 4 * U), new THREE.MeshStandardMaterial({ color: 0x39424f, roughness: 0.85 }), gateBeams, 'city-gate-beams');
      gateInst(new THREE.BoxGeometry(48 * U, 0.7 * U, 4.3 * U), gateGold, gateArchitraves, 'city-gate-architraves');
      gateInst(new THREE.BoxGeometry(40 * U, 2.2 * U, 0.35 * U), gateStone, gateFriezes, 'city-gate-friezes');
      gateInst(new THREE.BoxGeometry(6.4 * U, 1.6 * U, 6.4 * U), gateGold, gateCaps, 'city-gate-caps');
      gateInst(new THREE.SphereGeometry(1.0 * U, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe9a8, toneMapped: false }), gateCapOrbs, 'city-gate-cap-orbs');
      gateInst(new THREE.BoxGeometry(7 * U, 12 * U, 0.3 * U), new THREE.MeshStandardMaterial({ color: 0x0e5c3a, roughness: 0.85, side: THREE.DoubleSide }), gateBanners, 'city-gate-banners');
      gateInst(new THREE.BoxGeometry(0.35 * U, 12.4 * U, 0.42 * U), gateGold, gateBannerBacks, 'city-gate-banner-trims');
      gateInst(new THREE.BoxGeometry(8 * U, 0.35 * U, 0.35 * U), gateGold, gateBannerRods, 'city-gate-banner-rods');
      gateInst(new THREE.BoxGeometry(7.2 * U, 0.5 * U, 0.4 * U), gateGold, gateBannerHems, 'city-gate-banner-hems');
      gateInst(new THREE.BoxGeometry(9 * U, 2 * U, 9 * U), gateStone, gatePlinths, 'city-gate-plinths');
      gateInst(new THREE.BoxGeometry(11.5 * U, 1.0 * U, 11.5 * U), new THREE.MeshStandardMaterial({ color: 0x6f6a61, roughness: 0.9 }), gateBaseCourses, 'city-gate-base-courses');
      gateInst(new THREE.BoxGeometry(0.25 * U, 40 * U, 4.8 * U), gateStone, gatePanels, 'city-gate-panels');
      gateInst(new THREE.BoxGeometry(0.35 * U, 34 * U, 2.4 * U), gateGold, gateInlays, 'city-gate-inlays');
      gateInst(new THREE.BoxGeometry(4.4 * U, 38 * U, 0.3 * U), gateStone, gateFacePanels, 'city-gate-face-panels');
      gateInst(new THREE.BoxGeometry(0.8 * U, 30 * U, 0.2 * U), gateGold, gateFaceStrips, 'city-gate-face-strips');
      gateInst(new THREE.TorusGeometry(5.2 * U, 0.55 * U, 8, 28), new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.4, metalness: 0.65 }), gateRings, 'city-gate-crests');
      gateInst(new THREE.BoxGeometry(1.7 * U, 3.2 * U, 1.7 * U), gateStone, gateBraziers, 'city-gate-braziers');
      gateInst(new THREE.SphereGeometry(0.85 * U, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd98a, toneMapped: false }), gateBrazierOrbs, 'city-gate-brazier-orbs');
      gateInst(new THREE.BoxGeometry(4.5 * U, 22 * U, 4.5 * U), new THREE.MeshStandardMaterial({ color: 0x46505f, roughness: 0.85 }), gateBeacons, 'city-gate-beacons');
      gateInst(new THREE.BoxGeometry(5.1 * U, 1.3 * U, 5.1 * U), gateGold, gateBeaconCaps, 'city-gate-beacon-caps');
      gateInst(new THREE.BoxGeometry(6.8 * U, 1.6 * U, 6.8 * U), gateStone, gateBeaconPlinths, 'city-gate-beacon-plinths');
      gateInst(new THREE.SphereGeometry(0.9 * U, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe9a8, toneMapped: false }), gateBeaconOrbs, 'city-gate-beacon-orbs');
      gateInst(new THREE.BoxGeometry(44 * U, 1.1 * U, 0.8 * U), new THREE.MeshStandardMaterial({ color: 0x6f6a61, roughness: 0.9 }), approachWalls, 'city-approach-walls');
      gateInst(new THREE.BoxGeometry(44 * U, 0.16 * U, 1.0 * U), gateGold, approachCaps, 'city-approach-wall-caps');
      gateInst(new THREE.BoxGeometry(44 * U, 0.35 * U, 1.05 * U), new THREE.MeshStandardMaterial({ color: 0x4a4f58, roughness: 0.92 }), approachBases, 'city-approach-wall-bases');
      gateInst(new THREE.BoxGeometry(40 * U, 0.55 * U, 0.15 * U), gateStone, approachPanels, 'city-approach-wall-panels');
      gateInst(new THREE.BoxGeometry(12.3 * U, 8 * U, 2 * U), new THREE.MeshStandardMaterial({ color: 0x4a4f58, roughness: 0.92 }), wallSegments, 'city-wall-segments');
      gateInst(new THREE.BoxGeometry(2.6 * U, 9 * U, 3 * U), new THREE.MeshStandardMaterial({ color: 0x39414f, roughness: 0.9 }), wallPiers, 'city-wall-piers');
      gateInst(new THREE.BoxGeometry(12.5 * U, 0.8 * U, 2.4 * U), new THREE.MeshStandardMaterial({ color: 0x9a958a, roughness: 0.88 }), wallCaps, 'city-wall-caps');
      gateInst(new THREE.BoxGeometry(12.3 * U, 0.35 * U, 2.2 * U), new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.5, metalness: 0.5 }), wallTrim, 'city-wall-trim');
      gateInst(new THREE.BoxGeometry(3 * U, 1.2 * U, 2.2 * U), new THREE.MeshStandardMaterial({ color: 0x4a4f58, roughness: 0.92 }), wallCrenels, 'city-wall-crenels');
      gateInst(new THREE.BoxGeometry(7 * U, 14.4 * U, 7 * U), new THREE.MeshStandardMaterial({ color: 0x46505f, roughness: 0.85 }), wallTowers, 'city-wall-towers');
      gateInst(new THREE.BoxGeometry(7.6 * U, 1.4 * U, 7.6 * U), gateGold, wallTowerCaps, 'city-wall-tower-caps');
      gateInst(new THREE.BoxGeometry(4.6 * U, 9 * U, 0.35 * U), gateStone, wallTowerPanels, 'city-wall-tower-panels');
      if (gateSteps.length) { var stm = new THREE.InstancedMesh(new THREE.BoxGeometry(34 * U, 1, 2 * U), new THREE.MeshStandardMaterial({ color: 0xa79b83, roughness: 0.9 }), gateSteps.length); stm.name = 'city-gate-steps';
        gateSteps.forEach(function (p, i) { gm4.compose(gv.set(p.x, p.y - 0.125 * U, p.z), gq.setFromAxisAngle(gyA, p.yaw), gs.set(1, (p.h + 0.25) * U, 1)); stm.setMatrixAt(i, gm4); });
        stm.instanceMatrix.needsUpdate = true; stm.computeBoundingSphere(); stm.receiveShadow = true; g.add(stm); gs.set(1, 1, 1); }
      if (gateLampPts.length) { var lpm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14 * U, 0.2 * U, 3.6 * U, 6), new THREE.MeshStandardMaterial({ color: 0x2c333f, roughness: 0.7, metalness: 0.4 }), gateLampPts.length); lpm.name = 'city-gate-lantern-posts';
        gateLampPts.forEach(function (p, i) { gm4.makeTranslation(p[0], p[1] + 1.8 * U, p[2]); lpm.setMatrixAt(i, gm4); }); lpm.instanceMatrix.needsUpdate = true; lpm.computeBoundingSphere(); lpm.castShadow = true; g.add(lpm); }
      if (gateLampPts.length) { var lcm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55 * U, 0.55 * U, 0.18 * U, 8), new THREE.MeshStandardMaterial({ color: 0x2c333f, roughness: 0.7, metalness: 0.4 }), gateLampPts.length); lcm.name = 'city-gate-lantern-caps';
        gateLampPts.forEach(function (p, i) { gm4.makeTranslation(p[0], p[1] + 4.05 * U, p[2]); lcm.setMatrixAt(i, gm4); }); lcm.instanceMatrix.needsUpdate = true; lcm.computeBoundingSphere(); g.add(lcm); }
      if (gateLampPts.length) { var lm = new THREE.InstancedMesh(new THREE.SphereGeometry(0.38 * U, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe9a8, toneMapped: false }), gateLampPts.length); lm.name = 'city-gate-lanterns';
        gateLampPts.forEach(function (p, i) { gm4.makeTranslation(p[0], p[1] + 3.6 * U, p[2]); lm.setMatrixAt(i, gm4); }); lm.instanceMatrix.needsUpdate = true; lm.computeBoundingSphere(); g.add(lm); }
    }
    root.__cityPlots = plots;
    var api = {
      group: g, plots: plots, roads: (L.roads || []).length, entries: entries, signPosts: signs.length, cobblestone: !!cobble, gates: gates, gateLanterns: gateLanterns,
      kerbs: kerbs.length, markings: markings.length, junctions: junctionPads.length,
      wallSegments: wallSegments.length, wallPiers: wallPiers.length, wallTowers: wallTowers.length, approachWalls: approachWalls.length, gatePosts: gateLampPts.length, gateSteps: gateSteps.length,
      gateBeacons: gateBeacons.length, gateBraziers: gateBraziers.length, gatePanels: gatePanels.length + gateFacePanels.length,
      plotById: function (id) { return plotByIdMap[id] || null; },
      nearestPlot: function (x, z) {
        var best = null, bd = Infinity;
        plots.forEach(function (p) { var d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } });
        return best;
      },
      applyPlotRecords: applyPlotRecords,
      setPlotRecord: function (id, patch) { var p = plotByIdMap[id]; if (!p) return false; normalizePlotRecord(p, patch || {}); paintPlot(p); return true; },
      counts: plotCounts, ready: null
    };
    if (o.plotRecords) applyPlotRecords(o.plotRecords);
    // Read-only deed reflection: dashboard claims (POST /api/city-deeds/buy) show up here via the
    // public catalog. This module never buys. SW deeds also reflect into the SW beacon layer.
    if (o.fetchDeeds !== false && typeof fetch === 'function') {
      api.ready = fetch(o.deedsUrl || '/api/city-deeds/catalog').then(function (r) { return r.json(); }).then(function (j) {
        var recs = (j && j.plots) || [];
        applyPlotRecords(recs);
        if (root.__cityV3 && root.__cityV3.applyDeeds) {
          try { root.__cityV3.applyDeeds(recs.filter(function (r) { return r.source === 'city-sw'; })); } catch (e) { /* beacon layer optional */ }
        } else if (root.__cityV3 && root.__cityV3.setPlotState) {
          recs.forEach(function (r) {
            if (r.source !== 'city-sw') return;
            var st = r.state === 'open' ? 'empty' : r.state;
            try { root.__cityV3.setPlotState(r.plotId, st); } catch (e) { /* beacon layer optional */ }
          });
        }
        return recs.length;
      }).catch(function () { return 0; });
    }
    return api;
  }
  root.WorldCityLayout = { build: build, STATE_STYLE: STATE_STYLE, stateStyle: stateStyle, occupantFor: occupantFor, roadBlockedFor: roadBlockedFor, normalizePlotRecord: normalizePlotRecord, mergePlotData: mergePlotData, roadJunctions: roadJunctions, wallPlan: wallPlan };
})(typeof window !== 'undefined' ? window : globalThis);
