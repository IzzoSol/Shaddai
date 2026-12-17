/**
 * harvest-world-authoring.js — procedural world layout helpers.
 *
 * Shaddai original implementation. Clean-room: techniques re-derived from
 * general level-authoring practice (seeded scatter with minimum spacing,
 * spline path sampling, zone overlap audits, bilinear heightfield sampling)
 * and written from scratch. No third-party code or assets are reproduced.
 *
 * Browser: exposes window.ShaddaiWorldAuthoring. Node: module.exports.
 */
(function (global) {
  'use strict';

  function mulberry32(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * Seeded scatter: place up to `count` points inside rect {minX,maxX,minZ,maxZ}
   * keeping pairwise distance >= minDist (dart throwing with attempt cap).
   * Deterministic for a given seed. Returns { points, placed, attempts }.
   */
  function scatterPoints(opts) {
    opts = opts || {};
    var rect = opts.rect || { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
    var count = Math.max(0, Math.floor(opts.count || 0));
    var minDist = typeof opts.minDist === 'number' && opts.minDist > 0 ? opts.minDist : 2;
    var maxAttempts = Math.max(count, Math.floor(opts.maxAttempts || count * 30));
    var avoid = Array.isArray(opts.avoid) ? opts.avoid : []; // [{x,z,r}]
    var rand = mulberry32(opts.seed || 1);
    var pts = [], attempts = 0;
    var minD2 = minDist * minDist;
    while (pts.length < count && attempts < maxAttempts) {
      attempts++;
      var x = rect.minX + rand() * (rect.maxX - rect.minX);
      var z = rect.minZ + rand() * (rect.maxZ - rect.minZ);
      var ok = true;
      for (var i = 0; i < avoid.length; i++) {
        var dx = x - avoid[i].x, dz = z - avoid[i].z;
        if (dx * dx + dz * dz < avoid[i].r * avoid[i].r) { ok = false; break; }
      }
      if (!ok) continue;
      for (var j = 0; j < pts.length; j++) {
        var ddx = x - pts[j].x, ddz = z - pts[j].z;
        if (ddx * ddx + ddz * ddz < minD2) { ok = false; break; }
      }
      if (ok) pts.push({ x: x, z: z, rotY: rand() * Math.PI * 2, scale: 0.85 + rand() * 0.3 });
    }
    return { points: pts, placed: pts.length, attempts: attempts, complete: pts.length === count };
  }

  /** Catmull-Rom sample through control points [[x,z],...] at parameter t in [0,1]. */
  function sampleSpline(points, t) {
    if (!Array.isArray(points) || points.length < 2) throw new Error('spline needs >= 2 points');
    var n = points.length;
    var seg = Math.min(n - 2, Math.floor(t * (n - 1)));
    var u = t * (n - 1) - seg;
    function P(i) { return points[Math.max(0, Math.min(n - 1, i))]; }
    var p0 = P(seg - 1), p1 = P(seg), p2 = P(seg + 1), p3 = P(seg + 2);
    function cr(a, b, c, d) {
      return 0.5 * ((2 * b) + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u +
        (-a + 3 * b - 3 * c + d) * u * u * u);
    }
    return [cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])];
  }

  /** Sample a path into evenly spaced stations with heading; returns stations + total length. */
  function buildPath(points, stepM) {
    var step = typeof stepM === 'number' && stepM > 0 ? stepM : 2;
    var dense = [];
    var SEG = 200;
    for (var i = 0; i <= SEG; i++) dense.push(sampleSpline(points, i / SEG));
    var stations = [{ x: dense[0][0], z: dense[0][1], dist: 0, heading: 0 }];
    var acc = 0, nextAt = step;
    for (var j = 1; j < dense.length; j++) {
      var dx = dense[j][0] - dense[j - 1][0], dz = dense[j][1] - dense[j - 1][1];
      acc += Math.sqrt(dx * dx + dz * dz);
      if (acc >= nextAt) {
        stations.push({ x: dense[j][0], z: dense[j][1], dist: acc, heading: Math.atan2(dx, dz) });
        nextAt += step;
      }
    }
    var last = dense[dense.length - 1];
    stations.push({ x: last[0], z: last[1], dist: acc, heading: stations[stations.length - 1].heading });
    return { stations: stations, lengthM: acc };
  }

  /**
   * Zone overlap audit: zones are circles { id, x, z, r }.
   * Returns overlapping pairs with overlap depth; touching (depth 0) is clean.
   */
  function auditZones(zones) {
    var overlaps = [];
    if (!Array.isArray(zones)) return { ok: false, overlaps: [], error: 'zones must be an array' };
    for (var i = 0; i < zones.length; i++) {
      for (var j = i + 1; j < zones.length; j++) {
        var a = zones[i], b = zones[j];
        var dx = a.x - b.x, dz = a.z - b.z;
        var dist = Math.sqrt(dx * dx + dz * dz);
        var depth = (a.r + b.r) - dist;
        if (depth > 0) overlaps.push({ a: a.id, b: b.id, overlapM: depth, distM: dist });
      }
    }
    return { ok: overlaps.length === 0, overlaps: overlaps };
  }

  /**
   * Bilinear heightfield sampler. grid: { heights: Float32Array|number[],
   * cols, rows, originX, originZ, cellM }. Outside the grid clamps to edge.
   */
  function sampleHeight(grid, x, z) {
    var fx = (x - grid.originX) / grid.cellM, fz = (z - grid.originZ) / grid.cellM;
    var x0 = Math.max(0, Math.min(grid.cols - 2, Math.floor(fx)));
    var z0 = Math.max(0, Math.min(grid.rows - 2, Math.floor(fz)));
    var tx = Math.max(0, Math.min(1, fx - x0)), tz = Math.max(0, Math.min(1, fz - z0));
    function H(cx, cz) { return grid.heights[cz * grid.cols + cx]; }
    var top = H(x0, z0) * (1 - tx) + H(x0 + 1, z0) * tx;
    var bot = H(x0, z0 + 1) * (1 - tx) + H(x0 + 1, z0 + 1) * tx;
    return top * (1 - tz) + bot * tz;
  }

  /** Slope at a point via central differences; returns { slopeDeg, normal:[x,y,z] }. */
  function sampleSlope(grid, x, z) {
    var e = grid.cellM;
    var dx = (sampleHeight(grid, x + e, z) - sampleHeight(grid, x - e, z)) / (2 * e);
    var dz = (sampleHeight(grid, x, z + e) - sampleHeight(grid, x, z - e)) / (2 * e);
    var inv = 1 / Math.sqrt(dx * dx + 1 + dz * dz);
    return {
      slopeDeg: Math.atan(Math.sqrt(dx * dx + dz * dz)) * 180 / Math.PI,
      normal: [-dx * inv, inv, -dz * inv]
    };
  }

  var api = {
    mulberry32: mulberry32, scatterPoints: scatterPoints, sampleSpline: sampleSpline,
    buildPath: buildPath, auditZones: auditZones, sampleHeight: sampleHeight, sampleSlope: sampleSlope
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ShaddaiWorldAuthoring = api;
})(typeof window !== 'undefined' ? window : globalThis);
