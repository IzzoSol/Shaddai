/* world-colosseum-detail.js — additive colosseum seat + railing micro-detail (deep-detail, opt-in).
 *
 * WHAT: one self-contained, OPT-IN instanced detail layer. The host supplies ring
 * anchors (real colosseum centre/radius coords); this module dresses each ring with:
 *   - instanced seat shells + seat backs per tier, in alternating palette sections
 *     with deterministic gaps (aisles) — never a uniform barcode ring
 *   - gold railing posts + rail segments along each tier front, thin cyan top-rail
 *     glow strip, cyan step lights at aisle gaps, magenta aisle markers
 * It moves/replaces nothing: no arena, NPC, council or existing prop is touched,
 * and host exclusion discs drop whole rings. No ring anchors supplied => empty
 * plan, nothing invented onto the realm.
 *
 * PALETTE — exactly four colours, tints only via opacity / emissive intensity / lighting:
 *   obsidian, cyan, gold, magenta (see PALETTE). No other colour literal exists in this file.
 *
 * INTEGRATION (one line, after the realm scene exists; classic script like world-water.js):
 *   <script src="/world-colosseum-detail.js"></script>
 *   var seats = window.buildWorldColosseumDetail({ THREE, scene, enabled: true,
 *     rings: [{ x: 0, z: 0, baseY: 0, radius: 42, tiers: 3 }],
 *     exclude: [{ x: 0, z: 0, r: 60 }] });
 *   seats && seats.update(t);              // per frame (glow pulse only; cheap, bounded)
 * Opt-in: without enabled:true (or ?colosseum=1) build returns null and adds nothing.
 * ?colosseum=0 is a hard kill switch even when enabled:true. Quality POTATO..ULTRA
 * scales seat density only, never ring placement (same seed => same stream).
 *
 * API: build(opts) -> { group, stats, update(t), setVisible(v), dispose() } | null
 * Pure helpers (Node-testable, no THREE): PALETTE, countsForQuality, planDetail,
 * pulseState, parseOptIn. Placement is deterministic for a given seed (mulberry).
 */
(function (root) {
  'use strict';

  var PALETTE = {
    obsidian: 0x0B1020,
    cyan: 0x00D4FF,
    gold: 0xD4AF37,
    magenta: 0xFF2E9E
  };
  var PALETTE_NAMES = Object.keys(PALETTE);
  // Seat section colours around the ring; magenta stays a rare accent via markers.
  var SECTION_COLORS = ['obsidian', 'gold', 'obsidian', 'cyan'];

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function mulberry(seed) {
    var a = (fin(seed) ? Math.floor(seed) : 4242) >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Seats planned per tier ring at each quality (density only; rails are fixed geometry).
  var SEATS_PER_TIER = { POTATO: 24, LOW: 40, MEDIUM: 64, HIGH: 96, ULTRA: 128 };
  var HARD_CAP = 3600; // total planned instances, all rings included
  var MAX_RINGS = 8;

  function countsForQuality(name) {
    var key = (typeof name === 'string' && name) ? name.toUpperCase() : 'MEDIUM';
    var per = SEATS_PER_TIER[key];
    if (!fin(per)) { key = 'MEDIUM'; per = SEATS_PER_TIER.MEDIUM; }
    return { quality: key, seatsPerTier: per };
  }

  // ?colosseum=1 forces on, ?colosseum=0 forces off, absent = host's enabled flag decides.
  function parseOptIn(search, enabled) {
    var s = typeof search === 'string' ? search : '';
    if (/[?&]colosseum=0\b/.test(s)) return false;
    if (/[?&]colosseum=1\b/.test(s)) return true;
    return enabled === true;
  }

  // Cyan glow-strip pulse: opacity in [0.25, 0.6], pure + bounded for any t.
  function pulseState(t) {
    var tt = fin(t) ? t : 0;
    var p = 0.5 + 0.5 * Math.sin(tt * 1.4);
    return { phase: p, opacity: 0.25 + p * 0.35 };
  }

  function normRing(r) {
    if (!r || !fin(r.x) || !fin(r.z)) return null;
    return {
      x: r.x, z: r.z,
      baseY: fin(r.baseY) ? r.baseY : 0,
      radius: clamp(fin(r.radius) ? r.radius : 42, 8, 160),
      tiers: Math.round(clamp(fin(r.tiers) ? r.tiers : 3, 1, 6)),
      arcStart: fin(r.arcStart) ? r.arcStart : 0,
      arcLength: clamp(fin(r.arcLength) ? r.arcLength : Math.PI * 2, 0.2, Math.PI * 2)
    };
  }

  /* planDetail(opts) -> { seat:[], back:[], post:[], rail:[], strip:[], marker:[], total, counts }
   * Each item: { x, y, z, sx, sy, sz, rot, tilt, color (palette name) } in world space.
   * Rings come only from host anchors; exclusion discs drop whole rings.
   */
  function planDetail(opts) {
    opts = opts || {};
    var counts = countsForQuality(opts.quality);
    var rand = mulberry(opts.seed);
    var exclude = (Array.isArray(opts.exclude) ? opts.exclude : [])
      .map(function (e) {
        return (e && fin(e.x) && fin(e.z) && fin(e.r) && e.r > 0) ? { x: e.x, z: e.z, r: e.r } : null;
      }).filter(Boolean);
    var plan = { seat: [], back: [], post: [], rail: [], strip: [], marker: [], total: 0, counts: counts };
    var placed = 0;
    function push(kind, item) { if (placed < HARD_CAP) { plan[kind].push(item); placed++; } }
    function excluded(x, z) {
      for (var i = 0; i < exclude.length; i++) {
        var dx = x - exclude[i].x, dz = z - exclude[i].z;
        if (dx * dx + dz * dz < exclude[i].r * exclude[i].r) return true;
      }
      return false;
    }

    var rings = (Array.isArray(opts.rings) ? opts.rings : [])
      .map(normRing).filter(Boolean).slice(0, MAX_RINGS);

    rings.forEach(function (ring) {
      if (excluded(ring.x, ring.z)) return;
      var tierH = 1.1, tierDepth = 1.6;
      for (var tier = 0; tier < ring.tiers; tier++) {
        var r = ring.radius + tier * tierDepth;
        var y = ring.baseY + tier * tierH;
        var seats = counts.seatsPerTier;
        var segLen = (ring.arcLength * r) / seats;
        for (var i = 0; i < seats; i++) {
          var a = ring.arcStart + (i + 0.5) * (ring.arcLength / seats);
          var cos = Math.cos(a), sin = Math.sin(a);
          var rot = -a + Math.PI / 2; // box tangent to the ring, facing centre
          var aisle = (i % 16 === 15); // deterministic aisle gap every 16 seats
          if (aisle) {
            // cyan step light + magenta marker in the aisle, no seat
            push('strip', { x: ring.x + cos * r, y: y + 0.08, z: ring.z + sin * r,
              sx: segLen * 0.7, sy: 0.07, sz: 0.18, rot: rot, tilt: 0, color: 'cyan' });
            if (tier === 0) {
              push('marker', { x: ring.x + cos * (r - 0.9), y: y + 0.55, z: ring.z + sin * (r - 0.9),
                sx: 0.16, sy: 1.1, sz: 0.16, rot: rot, tilt: 0, color: 'magenta' });
            }
          } else {
            var section = Math.floor(i / 16) % SECTION_COLORS.length;
            var color = SECTION_COLORS[section];
            var jitter = (rand() - 0.5) * 0.04;
            push('seat', { x: ring.x + cos * r, y: y + 0.32, z: ring.z + sin * r,
              sx: Math.min(segLen * 0.82, 0.85), sy: 0.14, sz: 0.55, rot: rot + jitter, tilt: 0, color: color });
            push('back', { x: ring.x + cos * (r + 0.34), y: y + 0.68, z: ring.z + sin * (r + 0.34),
              sx: Math.min(segLen * 0.82, 0.85), sy: 0.72, sz: 0.12, rot: rot + jitter, tilt: -0.12, color: color });
          }
          // railing: gold post every 4 seats, rail + cyan strip segment every seat
          if (i % 4 === 0) {
            push('post', { x: ring.x + cos * (r - 0.85), y: y + 0.5, z: ring.z + sin * (r - 0.85),
              sx: 0.09, sy: 1.0, sz: 0.09, rot: rot, tilt: 0, color: 'gold' });
          }
          var aMid = ring.arcStart + (i + 0.5) * (ring.arcLength / seats);
          push('rail', { x: ring.x + Math.cos(aMid) * (r - 0.85), y: y + 0.98, z: ring.z + Math.sin(aMid) * (r - 0.85),
            sx: segLen * 1.02, sy: 0.07, sz: 0.07, rot: rot, tilt: 0, color: 'gold' });
          push('strip', { x: ring.x + Math.cos(aMid) * (r - 0.85), y: y + 1.06, z: ring.z + Math.sin(aMid) * (r - 0.85),
            sx: segLen * 1.02, sy: 0.045, sz: 0.045, rot: rot, tilt: 0, color: 'cyan' });
        }
      }
    });

    plan.total = placed;
    return plan;
  }

  // ── THREE build (opt-in) ─────────────────────────────────────────────────────
  function build(opts) {
    opts = opts || {};
    var search = (typeof location !== 'undefined' && location.search) || '';
    if (!parseOptIn(search, opts.enabled)) return null;
    var THREE = opts.THREE, scene = opts.scene;
    if (!THREE || !scene || typeof scene.add !== 'function') return null;

    var plan = planDetail(opts);
    var group = new THREE.Group();
    group.name = 'world-colosseum-detail';
    var disposables = [];
    function track(o) { disposables.push(o); return o; }
    function stdMat(colorName, opacity, emissiveIntensity) {
      return track(new THREE.MeshStandardMaterial({
        color: PALETTE[colorName], roughness: 0.55, metalness: 0.25, flatShading: true,
        transparent: opacity < 1, opacity: opacity,
        emissive: PALETTE[colorName], emissiveIntensity: emissiveIntensity || 0
      }));
    }
    var stripMat = track(new THREE.MeshBasicMaterial({
      color: PALETTE.cyan, transparent: true, opacity: 0.4, depthWrite: false
    }));

    var dummy = new THREE.Object3D();
    var boxGeo = track(new THREE.BoxGeometry(1, 1, 1));
    var drawCalls = 0;

    function addInstanced(kind, items, materialFor) {
      var byColor = {};
      items.forEach(function (it) { (byColor[it.color] = byColor[it.color] || []).push(it); });
      Object.keys(byColor).forEach(function (colorName) {
        var list = byColor[colorName];
        var mesh = new THREE.InstancedMesh(boxGeo, materialFor(colorName), list.length);
        mesh.name = 'colosseum-' + kind + '-' + colorName;
        mesh.frustumCulled = false;
        list.forEach(function (it, i) {
          dummy.position.set(it.x, it.y, it.z);
          dummy.rotation.set(it.tilt || 0, it.rot || 0, 0);
          dummy.scale.set(it.sx, it.sy, it.sz);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        });
        if (mesh.instanceMatrix) mesh.instanceMatrix.needsUpdate = true;
        group.add(mesh);
      });
      return Object.keys(byColor).length;
    }

    drawCalls += addInstanced('seat', plan.seat, function (c) {
      return stdMat(c, 1, c === 'obsidian' ? 0.05 : 0.3);
    });
    drawCalls += addInstanced('back', plan.back, function (c) {
      return stdMat(c, 1, c === 'obsidian' ? 0.05 : 0.3);
    });
    drawCalls += addInstanced('post', plan.post, function () { return stdMat('gold', 1, 0.3); });
    drawCalls += addInstanced('rail', plan.rail, function () { return stdMat('gold', 1, 0.25); });
    drawCalls += addInstanced('marker', plan.marker, function () { return stdMat('magenta', 1, 0.45); });
    drawCalls += addInstanced('strip', plan.strip, function () { return stripMat; });

    scene.add(group);
    var stats = {
      seat: plan.seat.length, back: plan.back.length, post: plan.post.length,
      rail: plan.rail.length, strip: plan.strip.length, marker: plan.marker.length,
      total: plan.total, drawCalls: drawCalls
    };
    return {
      group: group,
      stats: stats,
      update: function (t) { if (group.visible) stripMat.opacity = pulseState(t).opacity; },
      setVisible: function (v) { group.visible = v !== false; },
      dispose: function () {
        if (group.parent && group.parent.remove) group.parent.remove(group);
        else if (scene.remove) scene.remove(group);
        disposables.forEach(function (d) { if (d && d.dispose) d.dispose(); });
        disposables.length = 0;
      }
    };
  }

  var api = {
    PALETTE: PALETTE,
    PALETTE_NAMES: PALETTE_NAMES,
    countsForQuality: countsForQuality,
    parseOptIn: parseOptIn,
    pulseState: pulseState,
    planDetail: planDetail,
    build: build
  };
  root.buildWorldColosseumDetail = build;
  root.WorldColosseumDetail = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
