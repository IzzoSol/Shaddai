/*
 * world-subterra-detail.js — opt-in deep-detail dressing for the underground
 * lava tunnel, water canal edges, and terrain rim (2026-12-20 loop lane 1).
 *
 * DEFAULT OFF, zero behaviour change: nothing loads or calls this yet, and
 * buildDetail() returns null unless a caller passes strength > 0 (wire-up
 * belongs after the open world-main.js PR #68 lands, to avoid conflicts).
 * Opt-in seam for that wire-up: ?subterra=1 (full) or ?subterra=0.5 (0..1).
 *
 * Four-colour discipline (user direction 2026-12-20): each area uses exactly
 * four colours, no more — see PALETTES. Placement is deterministic (seeded
 * hash, no Math.random) so screenshots/QA are reproducible run to run.
 * Pure helpers are Node-requireable; tests: tools/tests/world-subterra-detail.test.cjs
 */
(function (root) {
  'use strict';

  var PALETTES = {
    // basalt crust, cooled rock, lava glow, ember highlight
    lavaTunnel: [0x1a0d08, 0x3a2418, 0xff6a12, 0xffc46b],
    // deep canal, canal teal, foam edge, lantern gold
    waterCanal: [0x06222e, 0x0e5a6d, 0xbfeef2, 0xe8c45c],
    // soil, moss, stone, dry grass
    terrainEdge: [0x2e2118, 0x3f6b35, 0x8a8f96, 0xc9b26a]
  };

  function clamp(v, lo, hi) { v = +v; return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo; }

  // ?subterra=1 -> 1, ?subterra=0.5 -> 0.5, absent/garbage/0 -> 0 (off).
  function parseOptIn(search) {
    if (!search) return 0;
    var m = /[?&]subterra=([0-9.]+)/.exec(String(search));
    return m ? clamp(parseFloat(m[1]), 0, 1) : 0;
  }

  // Deterministic 0..1 hash of (seed, i) — stable across runs/browsers.
  function hash01(seed, i) {
    var h = (seed | 0) ^ Math.imul(i | 0, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h ^= h >>> 13;
    return (h >>> 0) / 4294967296;
  }

  // Tunnel arch ribs: `count` placements around a ring (arch cross-section),
  // jittered deterministically; colour cycles the 4-colour palette by hash.
  function ringPlacements(opts) {
    opts = opts || {};
    var count = Math.max(0, Math.min(512, Math.floor(opts.count == null ? 48 : opts.count)));
    var radius = clamp(opts.radius == null ? 6 : opts.radius, 0.5, 200);
    var cx = +opts.cx || 0, cy = +opts.cy || 0, cz = +opts.cz || 0, seed = opts.seed | 0 || 7;
    var out = [];
    for (var i = 0; i < count; i++) {
      var a = (i / Math.max(1, count)) * Math.PI * 2;
      var jitter = (hash01(seed, i) - 0.5) * 0.35;
      out.push({
        x: cx + Math.cos(a) * (radius + jitter),
        y: cy + Math.sin(a) * (radius + jitter),
        z: cz + (hash01(seed + 1, i) - 0.5) * 1.2,
        ry: -a,
        scale: 0.7 + hash01(seed + 2, i) * 0.7,
        colorIndex: Math.floor(hash01(seed + 3, i) * 4) % 4
      });
    }
    return out;
  }

  // Canal/terrain edge stones: placements along a straight run (x0,z0)->(x1,z1)
  // with alternating side offset, so edges read dressed, not bare.
  function edgePlacements(opts) {
    opts = opts || {};
    var count = Math.max(0, Math.min(512, Math.floor(opts.count == null ? 40 : opts.count)));
    var x0 = +opts.x0 || 0, z0 = +opts.z0 || 0, x1 = +opts.x1 || 0, z1 = +opts.z1 || 0;
    var y = +opts.y || 0, side = clamp(opts.side == null ? 0.6 : opts.side, 0, 10), seed = opts.seed | 0 || 11;
    var dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz) || 1;
    var px = -dz / len, pz = dx / len, out = [];
    for (var i = 0; i < count; i++) {
      var t = count === 1 ? 0 : i / (count - 1);
      var s = (i % 2 === 0 ? 1 : -1) * side * (0.7 + hash01(seed, i) * 0.6);
      out.push({
        x: x0 + dx * t + px * s,
        y: y + hash01(seed + 1, i) * 0.15,
        z: z0 + dz * t + pz * s,
        ry: Math.atan2(dx, dz) + (hash01(seed + 2, i) - 0.5) * 0.8,
        scale: 0.5 + hash01(seed + 3, i) * 0.9,
        colorIndex: Math.floor(hash01(seed + 4, i) * 4) % 4
      });
    }
    return out;
  }

  // Lava emissive pulse / water shimmer: smooth 0..1, phase-offset per stone.
  function pulse(t, phase) {
    var v = 0.5 + 0.5 * Math.sin((+t || 0) * 1.7 + (+phase || 0));
    return clamp(v, 0, 1);
  }

  function instanced(THREE, placements, palette, size) {
    var geo = new THREE.BoxGeometry(size, size, size);
    var mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05 });
    var mesh = new THREE.InstancedMesh(geo, mat, placements.length);
    var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    var pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
    placements.forEach(function (p, i) {
      e.set(0, p.ry, 0); q.setFromEuler(e);
      pos.set(p.x, p.y, p.z); scl.set(p.scale, p.scale, p.scale);
      m4.compose(pos, q, scl);
      mesh.setMatrixAt(i, m4);
      if (mesh.setColorAt) mesh.setColorAt(i, col.setHex(palette[p.colorIndex]));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  // Returns a THREE.Group of 3 instanced meshes (one draw call per area), or
  // null when disabled / THREE unavailable — callers add it only if non-null.
  function buildDetail(THREE, opts) {
    opts = opts || {};
    var strength = clamp(opts.strength == null ? 0 : opts.strength, 0, 1);
    if (!THREE || strength <= 0) return null;
    var group = new THREE.Group();
    group.name = 'world-subterra-detail';
    var n = function (full) { return Math.max(1, Math.round(full * strength)); };
    group.add(instanced(THREE, ringPlacements({ count: n(48), radius: opts.tunnelRadius, cx: opts.cx, cy: opts.cy, cz: opts.cz }), PALETTES.lavaTunnel, 0.55));
    group.add(instanced(THREE, edgePlacements({ count: n(40), x0: opts.canalX0, z0: opts.canalZ0, x1: opts.canalX1, z1: opts.canalZ1, y: opts.canalY }), PALETTES.waterCanal, 0.4));
    group.add(instanced(THREE, edgePlacements({ count: n(40), x0: opts.rimX0, z0: opts.rimZ0, x1: opts.rimX1, z1: opts.rimZ1, y: opts.rimY, seed: 23 }), PALETTES.terrainEdge, 0.45));
    return group;
  }

  var api = {
    PALETTES: PALETTES, parseOptIn: parseOptIn, hash01: hash01,
    ringPlacements: ringPlacements, edgePlacements: edgePlacements,
    pulse: pulse, buildDetail: buildDetail
  };
  root.WorldSubterraDetail = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
