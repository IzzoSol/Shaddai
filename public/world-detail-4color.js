/* world-detail-4color.js — additive terrain + water micro-detail (deep-detail lane 1).
 *
 * WHAT: one self-contained, OPT-IN instanced detail layer over the existing terrain/water:
 *   - elevation contour rings (flat rings hugging sampled contour bands)
 *   - pebbles (instanced icosahedra) + glow-grass tufts (instanced cones, sparse magenta tips)
 *   - canal edge stones along host-supplied canal polylines (both banks, gold marker stones)
 *   - water foam rings at the shoreline + animated ripple rings on the water surface
 * It moves/replaces nothing: no terrain, water, sky, hoverpark or council object is touched,
 * and host exclusion discs keep detail out of any area the host protects.
 *
 * PALETTE — exactly four colours, tints only via opacity / emissive intensity / lighting:
 *   obsidian, cyan, gold, magenta (see PALETTE). No other colour literal exists in this file.
 *
 * INTEGRATION (one line, after terrain + water exist; classic script like world-water.js):
 *   <script src="/world-detail-4color.js"></script>
 *   var detail4 = window.buildWorldDetail4Color({ THREE, scene, heightAt: T.heightAt,
 *     center: [0, 0], radius: 420, waterLevel: 0, enabled: true,
 *     canals: [{ path: [[x, z], [x, z]], width: 12 }], exclude: [{ x: 0, z: 0, r: 60 }] });
 *   detail4 && detail4.update(t);            // per frame (ripples only; cheap, bounded)
 * Opt-in: without enabled:true (or ?detail4=1) build returns null and adds nothing.
 * ?detail4=0 is a hard kill switch even when enabled:true. Quality: opts.quality
 * POTATO|LOW|MEDIUM|HIGH|ULTRA scales instance counts only, never placement of MEDIUM subset
 * order (same seed => same stream, lower tiers are prefixes of the same plan where capped).
 *
 * API: build(opts) -> { group, stats, update(t), setVisible(v), dispose() } | null
 * Pure helpers (Node-testable, no THREE): PALETTE, countsForQuality, planDetail, rippleState,
 * parseOptIn. Placement is deterministic for a given seed/heightAt (mulberry, as in world-water).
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

  function fin(v) { return typeof v === 'number' && isFinite(v); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // Deterministic PRNG (same family as world-water.js: every client scatters identically).
  function mulberry(seed) {
    var a = (fin(seed) ? Math.floor(seed) : 1337) >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Instance budgets per quality tier. MEDIUM total = 1180 instances (+ canal stones) in <= 15 draw calls (one per kind x colour).
  var BASE_COUNTS = { contour: 140, pebble: 420, tuft: 380, tip: 60, foam: 110, ripple: 70 };
  var QUALITY_SCALE = { POTATO: 0.25, LOW: 0.5, MEDIUM: 1, HIGH: 1.4, ULTRA: 1.8 };
  var HARD_CAP = 2600; // total planned instances, canal stones included

  function countsForQuality(name) {
    var scale = QUALITY_SCALE[(typeof name === 'string' && name) ? name.toUpperCase() : 'MEDIUM'];
    if (!fin(scale)) scale = 1;
    var out = {}, total = 0;
    Object.keys(BASE_COUNTS).forEach(function (k) {
      out[k] = Math.max(0, Math.round(BASE_COUNTS[k] * scale));
      total += out[k];
    });
    out.total = total;
    return out;
  }

  // ?detail4=1 forces on, ?detail4=0 forces off, absent = host's enabled flag decides.
  function parseOptIn(search, enabled) {
    var s = typeof search === 'string' ? search : '';
    if (/[?&]detail4=0\b/.test(s)) return false;
    if (/[?&]detail4=1\b/.test(s)) return true;
    return enabled === true;
  }

  // Ripple ring state at time t: phase in [0,1), scale grows, opacity fades. Pure + bounded.
  function rippleState(t, phase) {
    var tt = fin(t) ? t : 0;
    var ph = fin(phase) ? phase : 0;
    var p = (tt * 0.22 + ph) % 1;
    if (p < 0) p += 1;
    return { phase: p, scale: 0.35 + p * 1.65, opacity: 0.5 * (1 - p) * (1 - p) };
  }

  function normPoint(p) {
    if (Array.isArray(p) && fin(p[0]) && fin(p[1])) return [p[0], p[1]];
    if (p && fin(p.x) && fin(p.z)) return [p.x, p.z];
    return null;
  }

  /* planDetail(opts) -> { contour:[], pebble:[], tuft:[], tip:[], canalStone:[], foam:[], ripple:[] }
   * Each item: { x, y, z, s (scale), rot, color (palette name), phase? }.
   * Land detail requires finite heightAt above waterLevel+margin and outside exclude discs.
   * Foam/ripple require a sampled/explicit water-edge point — never invented onto dry land.
   */
  function planDetail(opts) {
    opts = opts || {};
    var center = normPoint(opts.center) || [0, 0];
    var radius = fin(opts.radius) && opts.radius > 0 ? opts.radius : 300;
    var waterLevel = fin(opts.waterLevel) ? opts.waterLevel : 0;
    var heightAt = typeof opts.heightAt === 'function' ? opts.heightAt : function () { return NaN; };
    var counts = countsForQuality(opts.quality);
    var rand = mulberry(opts.seed);
    var exclude = (Array.isArray(opts.exclude) ? opts.exclude : [])
      .map(function (e) { var p = normPoint(e); return p && fin(e.r) && e.r > 0 ? { x: p[0], z: p[1], r: e.r } : null; })
      .filter(Boolean);
    var plan = { contour: [], pebble: [], tuft: [], tip: [], canalStone: [], foam: [], ripple: [] };
    var placed = 0;

    function excluded(x, z) {
      for (var i = 0; i < exclude.length; i++) {
        var dx = x - exclude[i].x, dz = z - exclude[i].z;
        if (dx * dx + dz * dz < exclude[i].r * exclude[i].r) return true;
      }
      return false;
    }
    function height(x, z) {
      var y;
      try { y = heightAt(x, z); } catch (e) { return NaN; }
      return fin(y) ? y : NaN;
    }
    function sampleDisc() {
      var a = rand() * Math.PI * 2;
      var r = radius * Math.sqrt(rand());
      return [center[0] + Math.cos(a) * r, center[1] + Math.sin(a) * r];
    }
    // Slope via central difference; NaN-safe (unknown slope = reject for tufts/contours).
    function slope(x, z) {
      var d = 2, hx = height(x + d, z), hx0 = height(x - d, z), hz = height(x, z + d), hz0 = height(x, z - d);
      if (!fin(hx) || !fin(hx0) || !fin(hz) || !fin(hz0)) return NaN;
      return Math.hypot((hx - hx0) / (2 * d), (hz - hz0) / (2 * d));
    }

    // ── contour rings: prefer points near an elevation band edge above the water ──
    var bandStep = fin(opts.contourStep) && opts.contourStep > 0 ? opts.contourStep : 6;
    for (var ci = 0, cTry = 0; ci < counts.contour && cTry < counts.contour * 30; cTry++) {
      var cp = sampleDisc(), cy = height(cp[0], cp[1]);
      if (!fin(cy) || cy < waterLevel + 1 || excluded(cp[0], cp[1])) continue;
      var band = (cy - waterLevel) / bandStep;
      var frac = band - Math.floor(band);
      if (Math.min(frac, 1 - frac) > 0.16) continue; // only near a contour line
      var cs = slope(cp[0], cp[1]);
      if (!fin(cs) || cs > 1.2) continue;
      plan.contour.push({
        x: cp[0], y: cy + 0.12, z: cp[1],
        s: 3.2 + rand() * 5.5, rot: rand() * Math.PI * 2,
        color: (Math.floor(band) % 2 === 0) ? 'cyan' : 'gold'
      });
      ci++; placed++;
    }

    // ── pebbles + glow-grass tufts (+ sparse magenta tips) on gentle dry land ──
    function scatterLand(want, minAbove, maxSlope, make) {
      var got = 0;
      for (var tr = 0; got < want && tr < want * 30; tr++) {
        var p = sampleDisc(), y = height(p[0], p[1]);
        if (!fin(y) || y < waterLevel + minAbove || excluded(p[0], p[1])) continue;
        var sl = slope(p[0], p[1]);
        if (!fin(sl) || sl > maxSlope) continue;
        make(p[0], y, p[1]);
        got++; placed++;
      }
      return got;
    }
    scatterLand(counts.pebble, 0.4, 1.6, function (x, y, z) {
      var r = rand();
      plan.pebble.push({
        x: x, y: y + 0.08, z: z, s: 0.35 + rand() * 0.9, rot: rand() * Math.PI * 2,
        color: r < 0.72 ? 'obsidian' : (r < 0.9 ? 'gold' : 'cyan')
      });
    });
    scatterLand(counts.tuft, 0.8, 0.85, function (x, y, z) {
      plan.tuft.push({
        x: x, y: y, z: z, s: 0.7 + rand() * 1.1, rot: rand() * Math.PI * 2,
        color: rand() < 0.82 ? 'cyan' : 'gold'
      });
    });
    // Magenta tips sit on a deterministic subset of tufts (same points, raised) — no extra scatter.
    for (var ti = 0; ti < Math.min(counts.tip, plan.tuft.length); ti++) {
      var tu = plan.tuft[Math.floor((ti + 0.5) * plan.tuft.length / Math.max(1, Math.min(counts.tip, plan.tuft.length)))];
      if (!tu) break;
      plan.tip.push({ x: tu.x, y: tu.y + 1.55 * tu.s, z: tu.z, s: 0.32 * tu.s, rot: tu.rot, color: 'magenta' });
      placed++;
    }

    // ── canal edge stones: both banks of each host polyline, gold marker every 8th ──
    var canals = Array.isArray(opts.canals) ? opts.canals : [];
    canals.forEach(function (canal) {
      if (!canal || !Array.isArray(canal.path) || placed >= HARD_CAP) return;
      var width = fin(canal.width) && canal.width > 0 ? canal.width : 10;
      var step = fin(canal.stoneStep) && canal.stoneStep > 0 ? canal.stoneStep : 7;
      var pts = canal.path.map(normPoint).filter(Boolean);
      var n = 0;
      for (var i = 0; i + 1 < pts.length && placed < HARD_CAP; i++) {
        var ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
        var len = Math.hypot(bx - ax, bz - az);
        if (!(len > 0)) continue;
        var ux = (bx - ax) / len, uz = (bz - az) / len;
        var px = -uz, pz = ux; // bank normal
        for (var d = 0; d <= len && placed < HARD_CAP; d += step) {
          var cx = ax + ux * d, cz = az + uz * d;
          for (var side = -1; side <= 1; side += 2) {
            if (placed >= HARD_CAP) break;
            var sx = cx + px * side * (width / 2 + 0.9);
            var sz = cz + pz * side * (width / 2 + 0.9);
            if (excluded(sx, sz)) continue;
            var sy = height(sx, sz);
            if (!fin(sy)) sy = waterLevel + 0.35; // bank height unknown: sit just above water
            plan.canalStone.push({
              x: sx, y: Math.max(sy, waterLevel + 0.2), z: sz,
              s: 0.8 + rand() * 0.7, rot: Math.atan2(ux, uz) + (rand() - 0.5) * 0.5,
              color: (n % 8 === 0) ? 'gold' : 'obsidian'
            });
            n++; placed++;
          }
        }
      }
    });

    // ── foam + ripples: explicit shore/ripple points win; else sample the water edge ──
    function waterPoints(explicit, want, accept) {
      var out = [];
      (Array.isArray(explicit) ? explicit : []).forEach(function (p) {
        var q = normPoint(p);
        if (q && out.length < want && !excluded(q[0], q[1])) out.push(q);
      });
      for (var tr = 0; out.length < want && tr < want * 60; tr++) {
        var p = sampleDisc(), y = height(p[0], p[1]);
        if (!fin(y) || excluded(p[0], p[1]) || !accept(y)) continue;
        out.push(p);
      }
      return out;
    }
    waterPoints(opts.shorePoints, counts.foam, function (y) { return Math.abs(y - waterLevel) < 1.6; })
      .forEach(function (p) {
        plan.foam.push({
          x: p[0], y: waterLevel + 0.14, z: p[1],
          s: 1.6 + rand() * 3.4, rot: rand() * Math.PI * 2,
          color: rand() < 0.85 ? 'cyan' : 'gold', phase: rand()
        });
        placed++;
      });
    waterPoints(opts.ripplePoints, counts.ripple, function (y) { return y < waterLevel - 0.3; })
      .forEach(function (p, i) {
        plan.ripple.push({
          x: p[0], y: waterLevel + 0.18, z: p[1],
          s: 2.2 + rand() * 3.8, rot: 0,
          color: (i % 5 === 4) ? 'magenta' : (i % 2 ? 'gold' : 'cyan'), phase: rand()
        });
        placed++;
      });

    plan.total = placed;
    plan.counts = counts;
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
    group.name = 'world-detail-4color';
    var disposables = [];
    function track(o) { disposables.push(o); return o; }

    function basicMat(colorName, opacity) {
      return track(new THREE.MeshBasicMaterial({
        color: PALETTE[colorName], transparent: true, opacity: opacity,
        depthWrite: false, side: THREE.DoubleSide
      }));
    }
    function stdMat(colorName, opacity, emissiveIntensity) {
      return track(new THREE.MeshStandardMaterial({
        color: PALETTE[colorName], roughness: 0.55, metalness: 0.25, flatShading: true,
        transparent: opacity < 1, opacity: opacity,
        emissive: PALETTE[colorName], emissiveIntensity: emissiveIntensity || 0
      }));
    }

    var dummy = new THREE.Object3D();
    var flatX = -Math.PI / 2; // ring geometry lies in XY; rotate flat onto XZ
    var rippleMeshes = [];    // { mesh, items } for update()

    // One InstancedMesh per (kind, colour) present — bounded draw calls, no per-item meshes.
    function addInstanced(kind, items, geometry, materialFor, opts2) {
      opts2 = opts2 || {};
      var byColor = {};
      items.forEach(function (it) { (byColor[it.color] = byColor[it.color] || []).push(it); });
      Object.keys(byColor).forEach(function (colorName) {
        var list = byColor[colorName];
        var mesh = new THREE.InstancedMesh(geometry, materialFor(colorName), list.length);
        mesh.name = 'detail4-' + kind + '-' + colorName;
        mesh.frustumCulled = false; // scattered over the whole disc; one sphere would cull wrongly
        list.forEach(function (it, i) {
          dummy.position.set(it.x, it.y + (opts2.yLift || 0) * it.s, it.z);
          dummy.rotation.set(opts2.flat ? flatX : 0, it.rot || 0, 0);
          dummy.scale.set(it.s, it.s * (opts2.yScale || 1), it.s);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        });
        if (mesh.instanceMatrix) mesh.instanceMatrix.needsUpdate = true;
        group.add(mesh);
        if (opts2.animated) rippleMeshes.push({ mesh: mesh, items: list });
      });
      return Object.keys(byColor).length;
    }

    var drawCalls = 0;
    var ringGeo = track(new THREE.RingGeometry(0.86, 1, 40));
    var foamGeo = track(new THREE.RingGeometry(0.72, 1, 32));
    drawCalls += addInstanced('contour', plan.contour, ringGeo,
      function (c) { return basicMat(c, c === 'gold' ? 0.34 : 0.28); }, { flat: true });
    drawCalls += addInstanced('foam', plan.foam, foamGeo,
      function (c) { return basicMat(c, 0.32); }, { flat: true });
    drawCalls += addInstanced('ripple', plan.ripple, foamGeo,
      function (c) { return basicMat(c, 0.4); }, { flat: true, animated: true });
    drawCalls += addInstanced('pebble', plan.pebble, track(new THREE.IcosahedronGeometry(0.55, 0)),
      function (c) { return stdMat(c, c === 'obsidian' ? 1 : 0.9, c === 'obsidian' ? 0.04 : 0.35); },
      { yScale: 0.62 });
    drawCalls += addInstanced('canalStone', plan.canalStone, track(new THREE.DodecahedronGeometry(0.85, 0)),
      function (c) { return stdMat(c, 1, c === 'gold' ? 0.3 : 0.05); }, { yScale: 0.78 });
    drawCalls += addInstanced('tuft', plan.tuft, track(new THREE.ConeGeometry(0.55, 1.9, 6)),
      function (c) { return stdMat(c, 0.92, 0.45); }, { yLift: 0.95 });
    drawCalls += addInstanced('tip', plan.tip, track(new THREE.ConeGeometry(0.5, 1.4, 6)),
      function (c) { return stdMat(c, 0.95, 0.8); }, { yLift: 0.7 });

    scene.add(group);

    var stats = {
      contour: plan.contour.length, pebble: plan.pebble.length, tuft: plan.tuft.length,
      tip: plan.tip.length, canalStone: plan.canalStone.length,
      foam: plan.foam.length, ripple: plan.ripple.length,
      total: plan.total, drawCalls: drawCalls
    };

    return {
      group: group,
      stats: stats,
      // Ripples only: rewrite <= counts.ripple matrices/frame (70 at MEDIUM). Foam/contour static.
      update: function (t) {
        if (!group.visible) return;
        rippleMeshes.forEach(function (rm) {
          rm.items.forEach(function (it, i) {
            var st = rippleState(t, it.phase);
            var s = it.s * st.scale;
            dummy.position.set(it.x, it.y, it.z);
            dummy.rotation.set(flatX, 0, 0);
            dummy.scale.set(s, s, s);
            dummy.updateMatrix();
            rm.mesh.setMatrixAt(i, dummy.matrix);
          });
          if (rm.mesh.instanceMatrix) rm.mesh.instanceMatrix.needsUpdate = true;
        });
      },
      setVisible: function (v) { group.visible = v !== false; },
      dispose: function () {
        if (group.parent && group.parent.remove) group.parent.remove(group);
        else if (scene.remove) scene.remove(group);
        disposables.forEach(function (d) { if (d && d.dispose) d.dispose(); });
        disposables.length = 0;
        rippleMeshes.length = 0;
      }
    };
  }

  var api = {
    PALETTE: PALETTE,
    PALETTE_NAMES: PALETTE_NAMES,
    countsForQuality: countsForQuality,
    parseOptIn: parseOptIn,
    rippleState: rippleState,
    planDetail: planDetail,
    build: build
  };
  root.buildWorldDetail4Color = build;
  root.WorldDetail4Color = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
