/* world-bookshelf-detail.js — additive bookshelf + book micro-detail (deep-detail, opt-in).
 *
 * WHAT: one self-contained, OPT-IN instanced detail layer. The host supplies shelf
 * anchors (real layout coords); this module dresses each anchor with:
 *   - gold shelf frames (uprights + shelf boards + top cornice)
 *   - instanced book spines in the four palette colours, deterministic heights/tilts,
 *     with occasional leaning books and gaps (never a uniform barcode wall)
 *   - gold finial caps on the uprights and a thin cyan glow strip under each cornice
 * It moves/replaces nothing: no building, NPC, council or existing prop is touched,
 * and host exclusion discs keep shelves out of any area the host protects.
 * No shelf anchors supplied => empty plan, nothing invented onto the realm.
 *
 * PALETTE — exactly four colours, tints only via opacity / emissive intensity / lighting:
 *   obsidian, cyan, gold, magenta (see PALETTE). No other colour literal exists in this file.
 *
 * INTEGRATION (one line, after the realm scene exists; classic script like world-water.js):
 *   <script src="/world-bookshelf-detail.js"></script>
 *   var shelves = window.buildWorldBookshelfDetail({ THREE, scene, enabled: true,
 *     shelves: [{ x: 0, z: 0, rot: 0, width: 6, levels: 4, baseY: 0 }],
 *     exclude: [{ x: 0, z: 0, r: 60 }] });
 *   shelves && shelves.update(t);            // per frame (glow pulse only; cheap, bounded)
 * Opt-in: without enabled:true (or ?bookshelf=1) build returns null and adds nothing.
 * ?bookshelf=0 is a hard kill switch even when enabled:true. Quality POTATO..ULTRA
 * scales book density only, never shelf placement (same seed => same stream).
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
  // Spine colour weights: obsidian-heavy shelves, gold/cyan common, magenta rare accent.
  var SPINE_COLORS = ['obsidian', 'obsidian', 'obsidian', 'gold', 'gold', 'cyan', 'cyan', 'magenta'];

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

  // Books planned per shelf level at each tier (density only; frames are fixed geometry).
  var BOOKS_PER_LEVEL = { POTATO: 6, LOW: 10, MEDIUM: 16, HIGH: 22, ULTRA: 28 };
  var HARD_CAP = 2400; // total planned instances, all shelves included
  var MAX_SHELVES = 48;

  function countsForQuality(name) {
    var key = (typeof name === 'string' && name) ? name.toUpperCase() : 'MEDIUM';
    var per = BOOKS_PER_LEVEL[key];
    if (!fin(per)) { key = 'MEDIUM'; per = BOOKS_PER_LEVEL.MEDIUM; }
    return { quality: key, booksPerLevel: per };
  }

  // ?bookshelf=1 forces on, ?bookshelf=0 forces off, absent = host's enabled flag decides.
  function parseOptIn(search, enabled) {
    var s = typeof search === 'string' ? search : '';
    if (/[?&]bookshelf=0\b/.test(s)) return false;
    if (/[?&]bookshelf=1\b/.test(s)) return true;
    return enabled === true;
  }

  // Cyan glow-strip pulse: opacity in [0.25, 0.6], pure + bounded for any t.
  function pulseState(t) {
    var tt = fin(t) ? t : 0;
    var p = 0.5 + 0.5 * Math.sin(tt * 1.4);
    return { phase: p, opacity: 0.25 + p * 0.35 };
  }

  function normShelf(s) {
    if (!s || !fin(s.x) || !fin(s.z)) return null;
    return {
      x: s.x, z: s.z,
      rot: fin(s.rot) ? s.rot : 0,
      width: clamp(fin(s.width) ? s.width : 6, 2, 14),
      levels: Math.round(clamp(fin(s.levels) ? s.levels : 4, 1, 6)),
      baseY: fin(s.baseY) ? s.baseY : 0
    };
  }

  /* planDetail(opts) -> { frame:[], spine:[], lean:[], cap:[], strip:[], total, counts }
   * Each item: { x, y, z, sx, sy, sz, rot, tilt, color (palette name) } in world space.
   * Shelves come only from host anchors; exclusion discs drop whole shelves.
   */
  function planDetail(opts) {
    opts = opts || {};
    var counts = countsForQuality(opts.quality);
    var rand = mulberry(opts.seed);
    var exclude = (Array.isArray(opts.exclude) ? opts.exclude : [])
      .map(function (e) {
        return (e && fin(e.x) && fin(e.z) && fin(e.r) && e.r > 0) ? { x: e.x, z: e.z, r: e.r } : null;
      }).filter(Boolean);
    var plan = { frame: [], spine: [], lean: [], cap: [], strip: [], total: 0, counts: counts };
    var placed = 0;
    function push(kind, item) { if (placed < HARD_CAP) { plan[kind].push(item); placed++; } }
    function excluded(x, z) {
      for (var i = 0; i < exclude.length; i++) {
        var dx = x - exclude[i].x, dz = z - exclude[i].z;
        if (dx * dx + dz * dz < exclude[i].r * exclude[i].r) return true;
      }
      return false;
    }

    var shelves = (Array.isArray(opts.shelves) ? opts.shelves : [])
      .map(normShelf).filter(Boolean).slice(0, MAX_SHELVES);

    shelves.forEach(function (sh) {
      if (excluded(sh.x, sh.z)) return;
      var cos = Math.cos(sh.rot), sin = Math.sin(sh.rot);
      var levelH = 1.15, depth = 0.55, half = sh.width / 2;
      var topY = sh.baseY + sh.levels * levelH;
      // local (lx along shelf, ly up, lz out) -> world
      function at(lx, ly, lz) {
        return { x: sh.x + lx * cos + lz * sin, y: ly, z: sh.z - lx * sin + lz * cos };
      }
      function item(kind, lx, ly, lz, sx, sy, sz, color, tilt) {
        var p = at(lx, ly, lz);
        push(kind, { x: p.x, y: p.y, z: p.z, sx: sx, sy: sy, sz: sz, rot: sh.rot, tilt: tilt || 0, color: color });
      }
      // frame: two uprights, one board per level + cornice, all gold structure
      [-half, half].forEach(function (lx) {
        item('frame', lx, sh.baseY + (topY - sh.baseY) / 2, 0, 0.16, topY - sh.baseY, depth, 'gold');
        item('cap', lx, topY + 0.22, 0, 0.3, 0.3, 0.3, 'gold'); // finial cap
      });
      for (var lv = 0; lv <= sh.levels; lv++) {
        item('frame', 0, sh.baseY + lv * levelH, 0, sh.width + 0.16, 0.12, depth, 'gold');
      }
      // cyan glow strip under the cornice (tech light as a line, never a filled area)
      item('strip', 0, topY - 0.14, depth / 2 + 0.03, sh.width, 0.06, 0.06, 'cyan');
      // books per level: deterministic spines, gaps, occasional lean
      for (var l = 0; l < sh.levels; l++) {
        var shelfY = sh.baseY + l * levelH + 0.06;
        var cursor = -half + 0.18;
        for (var b = 0; b < counts.booksPerLevel; b++) {
          var w = 0.14 + rand() * 0.16;
          if (cursor + w > half - 0.18) break;
          var h = 0.62 + rand() * 0.38;
          var color = SPINE_COLORS[Math.floor(rand() * SPINE_COLORS.length)];
          if (rand() < 0.08) { // gap: breathing room, cursor advances, no book
            cursor += w + 0.22; continue;
          }
          if (rand() < 0.07) { // leaning book against its neighbours
            item('lean', cursor + w / 2, shelfY + h / 2, 0, w, h, depth * 0.72, color, 0.28);
            cursor += w + 0.3;
          } else {
            item('spine', cursor + w / 2, shelfY + h / 2, 0, w, h, depth * 0.72, color, 0);
            cursor += w + 0.015;
          }
        }
      }
    });

    plan.total = placed;
    return plan;
  }

  // ── THREE build (opt-in) ──────────────────────────────────────────────────────
  function build(opts) {
    opts = opts || {};
    var search = (typeof location !== 'undefined' && location.search) || '';
    if (!parseOptIn(search, opts.enabled)) return null;
    var THREE = opts.THREE, scene = opts.scene;
    if (!THREE || !scene || typeof scene.add !== 'function') return null;

    var plan = planDetail(opts);
    var group = new THREE.Group();
    group.name = 'world-bookshelf-detail';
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
    var capGeo = track(new THREE.IcosahedronGeometry(0.5, 0));
    var drawCalls = 0;

    function addInstanced(kind, items, geometry, materialFor) {
      var byColor = {};
      items.forEach(function (it) { (byColor[it.color] = byColor[it.color] || []).push(it); });
      Object.keys(byColor).forEach(function (colorName) {
        var list = byColor[colorName];
        var mesh = new THREE.InstancedMesh(geometry, materialFor(colorName), list.length);
        mesh.name = 'bookshelf-' + kind + '-' + colorName;
        mesh.frustumCulled = false;
        list.forEach(function (it, i) {
          dummy.position.set(it.x, it.y, it.z);
          dummy.rotation.set(0, it.rot || 0, it.tilt || 0);
          dummy.scale.set(it.sx, it.sy, it.sz);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        });
        if (mesh.instanceMatrix) mesh.instanceMatrix.needsUpdate = true;
        group.add(mesh);
      });
      return Object.keys(byColor).length;
    }

    drawCalls += addInstanced('frame', plan.frame, boxGeo, function () { return stdMat('gold', 1, 0.18); });
    drawCalls += addInstanced('spine', plan.spine, boxGeo, function (c) {
      return stdMat(c, 1, c === 'obsidian' ? 0.05 : 0.32);
    });
    drawCalls += addInstanced('lean', plan.lean, boxGeo, function (c) {
      return stdMat(c, 1, c === 'obsidian' ? 0.05 : 0.32);
    });
    drawCalls += addInstanced('cap', plan.cap, capGeo, function () { return stdMat('gold', 1, 0.35); });
    drawCalls += addInstanced('strip', plan.strip, boxGeo, function () { return stripMat; });

    scene.add(group);
    var stats = {
      frame: plan.frame.length, spine: plan.spine.length, lean: plan.lean.length,
      cap: plan.cap.length, strip: plan.strip.length,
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
  root.buildWorldBookshelfDetail = build;
  root.WorldBookshelfDetail = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
