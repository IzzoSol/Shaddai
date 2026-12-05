/**
 * harvest-optimization.js — render budgets, LOD ladders and cost gates.
 *
 * Shaddai original implementation. Clean-room: techniques re-derived from
 * general real-time performance practice (triangle/draw-call budgets, LOD
 * distance ladders with hysteresis, texture memory estimation, frame-cost
 * gating) and written from scratch. No third-party code or assets are
 * reproduced here.
 *
 * Browser: exposes window.ShaddaiOptimization. Node: module.exports.
 */
(function (global) {
  'use strict';

  function isFiniteNumber(x) { return typeof x === 'number' && isFinite(x); }

  /**
   * Build an LOD ladder: levels [{ maxDistM, triScale }] from a base triangle
   * count. Each level halves triangles (triScale 0.5^i); switch distances grow
   * geometrically from firstDistM by growth factor.
   */
  function buildLodLadder(opts) {
    opts = opts || {};
    var levels = Math.max(1, Math.min(6, Math.floor(opts.levels || 4)));
    var first = isFiniteNumber(opts.firstDistM) ? opts.firstDistM : 25;
    var growth = isFiniteNumber(opts.growth) && opts.growth > 1 ? opts.growth : 2;
    var baseTris = Math.max(1, Math.floor(opts.baseTris || 1000));
    var out = [];
    for (var i = 0; i < levels; i++) {
      out.push({
        level: i,
        maxDistM: i === levels - 1 ? Infinity : first * Math.pow(growth, i),
        triScale: Math.pow(0.5, i),
        tris: Math.max(12, Math.round(baseTris * Math.pow(0.5, i)))
      });
    }
    return out;
  }

  /**
   * Pick an LOD level for a distance, with hysteresis: when moving away use
   * the raw thresholds; when moving closer, require distance to drop below
   * threshold * (1 - hysteresis) before switching up. prevLevel may be null.
   */
  function pickLod(ladder, distM, prevLevel, hysteresis) {
    var h = isFiniteNumber(hysteresis) ? Math.max(0, Math.min(0.5, hysteresis)) : 0.1;
    var raw = ladder.length - 1;
    for (var i = 0; i < ladder.length; i++) {
      if (distM <= ladder[i].maxDistM) { raw = i; break; }
    }
    if (prevLevel == null || raw >= prevLevel) return raw;
    // moving closer: only step up if well inside the nearer band
    var threshold = ladder[raw].maxDistM;
    return distM <= threshold * (1 - h) ? raw : prevLevel;
  }

  /**
   * Texture memory estimate in bytes: RGBA8 base + full mip chain (~+1/3),
   * optionally compressed (BC7/ASTC ~1 byte/px). Includes all maps given.
   */
  function textureMemoryBytes(maps) {
    var total = 0;
    (maps || []).forEach(function (m) {
      var px = (m.width || 0) * (m.height || 0);
      var bpp = m.compressed ? 1 : 4;
      var bytes = px * bpp;
      if (m.mips !== false) bytes *= 4 / 3;
      total += Math.ceil(bytes);
    });
    return total;
  }

  /**
   * Scene budget audit. scene: { drawCalls, triangles, textureBytes,
   * materials }. budget: same keys as caps. Returns per-metric verdicts;
   * a metric is "over" only when it exceeds its cap (fail-closed: missing
   * scene numbers count as over, never as pass).
   */
  function auditBudget(scene, budget) {
    var metrics = ['drawCalls', 'triangles', 'textureBytes', 'materials'];
    var results = {}, ok = true;
    metrics.forEach(function (m) {
      var cap = budget && budget[m];
      var val = scene && scene[m];
      if (!isFiniteNumber(cap)) { results[m] = { status: 'no-budget' }; return; }
      if (!isFiniteNumber(val)) { results[m] = { status: 'unknown', cap: cap }; ok = false; return; }
      var ratio = val / cap;
      var status = ratio > 1 ? 'over' : (ratio > 0.85 ? 'near' : 'ok');
      if (status === 'over') ok = false;
      results[m] = { status: status, value: val, cap: cap, ratio: ratio };
    });
    return { ok: ok, metrics: results };
  }

  /** Default budgets per device tier (mobile-first, from general practice). */
  var BUDGETS = {
    mobile: { drawCalls: 150, triangles: 800000, textureBytes: 128 * 1024 * 1024, materials: 60 },
    desktop: { drawCalls: 600, triangles: 4000000, textureBytes: 512 * 1024 * 1024, materials: 200 }
  };

  /**
   * Frame-cost gate: given rolling frame times (ms), decide whether quality
   * should step down/up. Down when p95 exceeds target; up only when p95 is
   * comfortably below (hysteresis band), else hold.
   */
  function frameGate(frameTimesMs, targetMs) {
    var target = isFiniteNumber(targetMs) ? targetMs : 16.7;
    if (!Array.isArray(frameTimesMs) || frameTimesMs.length === 0) {
      return { action: 'hold', p95: null, reason: 'no frame samples' };
    }
    var sorted = frameTimesMs.slice().sort(function (a, b) { return a - b; });
    var p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    if (p95 > target) return { action: 'step-down', p95: p95, reason: 'p95 ' + p95.toFixed(1) + 'ms > target ' + target + 'ms' };
    if (p95 < target * 0.6) return { action: 'step-up', p95: p95, reason: 'p95 ' + p95.toFixed(1) + 'ms well under target' };
    return { action: 'hold', p95: p95, reason: 'p95 within hysteresis band' };
  }

  /**
   * Instancing plan: group repeated meshes by geometry+material key; groups
   * of >= minGroup become one instanced draw each. Returns draw-call math.
   */
  function planInstancing(items, minGroup) {
    var min = Math.max(2, Math.floor(minGroup || 4));
    var groups = {};
    (items || []).forEach(function (it) {
      var key = it.geometry + '|' + it.material;
      groups[key] = (groups[key] || 0) + 1;
    });
    var drawsBefore = (items || []).length, drawsAfter = 0, instanced = 0;
    Object.keys(groups).forEach(function (k) {
      if (groups[k] >= min) { drawsAfter += 1; instanced += groups[k]; }
      else drawsAfter += groups[k];
    });
    return { drawsBefore: drawsBefore, drawsAfter: drawsAfter, instancedItems: instanced, groups: groups };
  }

  var api = {
    buildLodLadder: buildLodLadder, pickLod: pickLod, textureMemoryBytes: textureMemoryBytes,
    auditBudget: auditBudget, BUDGETS: BUDGETS, frameGate: frameGate, planInstancing: planInstancing
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ShaddaiOptimization = api;
})(typeof window !== 'undefined' ? window : globalThis);
