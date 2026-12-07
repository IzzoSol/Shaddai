/* world-beauty-polish.js — REALM BEAUTY POLISH (2026-12-01, Israel: "polish the rest of
 * the realm and buildings bridges and terrains and just make it masterfully beautiful"
 * + "Really really really beautiful / Amazingly detailed and beautifully designed").
 *
 * Additive in-place richness layer over the EXISTING realm — nothing rebuilt, nothing
 * moved: Emberfall forge-station density (smelter stacks, workshops, ore/ingot yards,
 * rail loop, lava glow), dramatic ring-rock formation, mossy plank bridges with lanterns
 * and hex stone pads, lush cave pillars with glowing mushrooms, active station-cluster
 * dressing, and per-realm atmosphere (flower drifts, mist layers, light shafts, wind
 * particles, torii gate, snow pagoda accent). All placements seat on heightAt and clear
 * colliders/roads/stations. Instanced parts, shared materials, distance-culled groups,
 * two budgeted point lights total. No balance/price/gameplay changes.
 *
 *   window.buildWorldBeautyPolish({ THREE, scene, layout, heightAt, camera })
 *     -> { group, update(t, dt, camPos), stats(), plan, dispose() }
 * Pure planner exported for node tests: module.exports = CORE (planBeauty).
 */
(function (root) {
  'use strict';

  // ════════════════════════ PURE CORE (node-testable) ════════════════════════
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function biome(L, id) { return (L.biomes || []).find(function (b) { return b.id === id; }) || null; }

  /** Clearance: outside colliders, off road bearings (centre→biome spokes), away from stations. */
  function makeClear(L, heightAt) {
    var roads = (L.biomes || []).filter(function (b) { return b.id !== 'grid'; })
      .map(function (b) { return [Math.atan2(b.center[1], b.center[0]), Math.hypot(b.center[0], b.center[1])]; });
    var stations = (L.stations || []).map(function (s) { return s.pos; });
    var cols = L.realmColliders || [];
    return function clear(x, z, pad) {
      var r = Math.hypot(x, z);
      if (r < 700) return false;                       // inner city + plaza untouched
      for (var i = 0; i < roads.length; i++) {
        var a = roads[i][0], along = x * Math.cos(a) + z * Math.sin(a), off = Math.abs(-x * Math.sin(a) + z * Math.cos(a));
        if (along > 650 && along < roads[i][1] && off < 26 + pad) return false;
      }
      for (var s = 0; s < stations.length; s++) if (Math.hypot(x - stations[s][0], z - stations[s][1]) < 90 + pad) return false;
      for (var c = 0; c < cols.length; c++) if (Math.hypot(x - cols[c].x, z - cols[c].z) < cols[c].r + 10 + pad) return false;
      var h = heightAt(x, z); if (!isFinite(h)) return false;
      return true;
    };
  }
  function findSpot(rnd, clear, cx, cz, rMin, rMax, pad) {
    for (var t = 0; t < 240; t++) {
      var a = rnd() * Math.PI * 2, r = rMin + Math.sqrt(rnd()) * (rMax - rMin);
      var x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (clear(x, z, pad)) return [x, z];
    }
    return null;
  }
  function scatter(rnd, clear, cx, cz, rMax, n, pad, minSep) {
    var pts = [], tries = n * 14;
    while (pts.length < n && tries-- > 0) {
      var a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * rMax;
      var x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (!clear(x, z, pad)) continue;
      var ok = true; for (var i = 0; i < pts.length && ok; i++) if (Math.hypot(pts[i][0] - x, pts[i][1] - z) < minSep) ok = false;
      if (ok) pts.push([x, z]);
    }
    return pts;
  }

  function planBeauty(L, heightAt) {
    var rnd = mulberry32(20261201);
    var clear = makeClear(L, heightAt);
    var plan = { emberfall: null, rings: null, bridges: [], cave: null, stations: [], atmosphere: [], counts: {} };

    // ── Emberfall forge station (r2): full station density around the forge anchor ──
    var V = biome(L, 'volcano');
    if (V) {
      var models = (L.realmModelsFor ? L.realmModelsFor('volcano') : []) || [];
      var forge = models.find(function (m) { return /forge/.test(m.id); });
      var ax = forge ? forge.x : V.center[0] - V.radius * 0.3, az = forge ? forge.z : V.center[1] + V.radius * 0.2;
      var stacks = [], sheds = [], crates = [], ingots = [], slag = [], rails = [], ties = [], barrels = [], rocks = [], lamps = [], lavaRuns = [], smoke = [];
      for (var i = 0; i < 5; i++) { var a1 = 0.45 + i * 0.42; stacks.push([ax + Math.cos(a1) * 62, az + Math.sin(a1) * 62, 52 + (i % 3) * 11]); }
      for (var j = 0; j < 5; j++) { var a2 = 2.15 + j * 0.62; sheds.push([ax + Math.cos(a2) * (92 + (j % 2) * 22), az + Math.sin(a2) * (92 + (j % 2) * 22), a2 + Math.PI / 2, j]); }
      // ── Organized yard stock (2026-12-01, Israel on the plain tan crates: "Fix and
      // organize"): stock sits in aligned yard grids by type near the smelters and
      // workshops it serves, clear lanes between rows — no random piles. Yard cells
      // still pass clear() and keep clear of stacks, sheds, and the rail ring.
      var yards = [], crateStacks = [], ingotPallets = [], placedStock = [];
      function yardClear(x, z) {
        if (!clear(x, z, 3)) return false;
        for (var si2 = 0; si2 < stacks.length; si2++) if (Math.hypot(x - stacks[si2][0], z - stacks[si2][1]) < 16) return false;
        for (var sh2 = 0; sh2 < sheds.length; sh2++) if (Math.hypot(x - sheds[sh2][0], z - sheds[sh2][1]) < 44) return false;
        for (var ps2 = 0; ps2 < placedStock.length; ps2++) if (Math.hypot(x - placedStock[ps2][0], z - placedStock[ps2][1]) < 6) return false;
        if (Math.abs(Math.hypot(x - ax, z - az) - 132) < 12) return false;   // rail ring lane
        return true;
      }
      function yardGrid(ang, r, cols, rows, dx, dz) {
        var cx = ax + Math.cos(ang) * r, cz = az + Math.sin(ang) * r;
        var tx = -Math.sin(ang), tz = Math.cos(ang), rx2 = Math.cos(ang), rz2 = Math.sin(ang);
        var cells = [];
        for (var row = 0; row < rows; row++) for (var col = 0; col < cols; col++) {
          var ox = (col - (cols - 1) / 2) * dx, oz = (row - (rows - 1) / 2) * dz;
          var x = cx + tx * ox + rx2 * oz, z = cz + tz * ox + rz2 * oz;
          if (yardClear(x, z)) { cells.push([x, z, ang]); placedStock.push([x, z]); }
        }
        return cells;
      }
      [[1.05, 88, 8, 3], [5.9, 80, 7, 3], [0.0, 98, 6, 2]].forEach(function (yd) {   // ore crate yards
        var cells = yardGrid(yd[0], yd[1], yd[2], yd[3], 9.5, 12);
        yards.push({ kind: 'ore-crates', angle: yd[0], r: yd[1], cells: cells.length });
        cells.forEach(function (c) {
          var hgt = 2 + Math.floor(rnd() * 3);                                     // stacks of 2–4
          var size = [0.85, 1, 1, 1.18][Math.floor(rnd() * 4)], tone = Math.floor(rnd() * 3);
          crateStacks.push([c[0], c[1], c[2], hgt, size, tone]);
          for (var lv2 = 0; lv2 < hgt; lv2++) crates.push([c[0], c[1], c[2], size, lv2, tone]);
        });
      });
      [[1.45, 104, 7, 3], [5.6, 100, 6, 2]].forEach(function (yd) {               // ingot pallet yards
        var cells = yardGrid(yd[0], yd[1], yd[2], yd[3], 10.5, 12.5);
        yards.push({ kind: 'ingots', angle: yd[0], r: yd[1], cells: cells.length });
        cells.forEach(function (c) {
          ingotPallets.push([c[0], c[1], c[2]]);
          for (var layer = 0; layer < 3; layer++) for (var slot = 0; slot < 3; slot++) ingots.push([c[0], c[1], c[2], layer, slot]);
        });
      });
      [[5.2, 74, 10, 3], [0.75, 104, 10, 2], [2.45, 52, 8, 2]].forEach(function (yd) {   // barrel rows
        var cells = yardGrid(yd[0], yd[1], yd[2], yd[3], 6.4, 8.5);
        yards.push({ kind: 'barrels', angle: yd[0], r: yd[1], cells: cells.length });
        cells.forEach(function (c) { barrels.push([c[0], c[1], c[2], Math.floor(rnd() * 3)]); });
      });
      slag = scatter(rnd, clear, ax - 40, az + 34, 44, 46, 3, 5.2);
      rocks = scatter(rnd, clear, ax, az, 150, 84, 3, 6.5).map(function (p) { return [p[0], p[1], rnd() * Math.PI, 0.7 + rnd() * 1.8]; });
      for (var k = 0; k < 40; k++) { var a3 = k / 40 * Math.PI * 2; rails.push([ax + Math.cos(a3) * 132, az + Math.sin(a3) * 132, a3]); }
      for (var kt = 0; kt < 110; kt++) { var a4 = kt / 110 * Math.PI * 2; ties.push([ax + Math.cos(a4) * 132, az + Math.sin(a4) * 132, a4]); }
      for (var li = 0; li < 18; li++) { var a5 = li / 18 * Math.PI * 2 + 0.2; lamps.push([ax + Math.cos(a5) * (78 + (li % 3) * 24), az + Math.sin(a5) * (78 + (li % 3) * 24)]); }
      for (var lv = 0; lv < 4; lv++) { var a6 = 0.9 + lv * 1.45; lavaRuns.push([ax + Math.cos(a6) * 96, az + Math.sin(a6) * 96, a6 + Math.PI / 2, 58 + lv * 9]); }
      stacks.forEach(function (s, si) { for (var sm = 0; sm < 7; sm++) smoke.push([s[0] + sm * 2.2, s[1] + sm * 1.1, s[2] + 5 + sm * 5.5, 2.6 + sm * 0.85]); });
      plan.emberfall = { anchor: [ax, az], stacks: stacks, sheds: sheds, crates: crates, crateStacks: crateStacks, ingots: ingots, ingotPallets: ingotPallets, yards: yards, slag: slag, rails: rails, ties: ties, barrels: barrels, rocks: rocks, lamps: lamps, lavaRuns: lavaRuns, smoke: smoke };
    }

    // ── Ring rock formation (meadow): nested strata rings over grass ──
    var M = biome(L, 'meadow');
    if (M) {
      var spot = findSpot(rnd, clear, M.center[0], M.center[1], M.radius * 0.25, M.radius * 0.7, 60);
      if (spot) plan.rings = { anchor: spot, rings: [ { R: 150, tube: 22, tilt: 0.12 }, { R: 112, tube: 17, tilt: -0.2 }, { R: 76, tube: 13, tilt: 0.3 } ] };
    }

    // ── Forest plank bridges: span the deepest local dip on candidate lines ──
    var F = biome(L, 'forest');
    if (F) {
      var brnd = mulberry32(424242);   // own stream: upstream scatter changes must not starve bridge search
      var made = 0;
      for (var t = 0; t < 1400 && made < 3; t++) {
        var bx = F.center[0] + (brnd() - 0.5) * F.radius * 1.5, bz = F.center[1] + (brnd() - 0.5) * F.radius * 1.5;
        // Direction from the terrain gradient at the midpoint: bridges cross dips, not run along them.
        var gx = heightAt(bx + 6, bz) - heightAt(bx - 6, bz), gz = heightAt(bx, bz + 6) - heightAt(bx, bz - 6);
        var gl = Math.hypot(gx, gz); if (gl < 0.05) continue;
        var dx = gx / gl, dz = gz / gl, half = 62;
        var ax2 = bx - dx * half, az2 = bz - dz * half, bx2 = bx + dx * half, bz2 = bz + dz * half;
        if (!clear(ax2, az2, 8) || !clear(bx2, bz2, 8)) continue;
        var hA = heightAt(ax2, az2), hB = heightAt(bx2, bz2), hMid = heightAt(bx, bz);
        var dip = Math.min(hA, hB) - hMid;
        if (dip < 2.2) continue;                       // only real dips get a bridge
        plan.bridges.push({ a: [ax2, az2], b: [bx2, bz2], deckY: Math.max(hA, hB) + 1.2, dip: +dip.toFixed(2) });
        made++;
      }
    }

    // ── Cave pillars + glowing mushrooms + torii (darkforest) ──
    var D = biome(L, 'darkforest');
    if (D) {
      var cspot = findSpot(rnd, clear, D.center[0], D.center[1], D.radius * 0.15, D.radius * 0.55, 40);
      if (cspot) {
        var pillars = [];
        for (var p = 0; p < 8; p++) { var pa = p / 8 * Math.PI * 2; pillars.push([cspot[0] + Math.cos(pa) * (46 + (p % 2) * 26), cspot[1] + Math.sin(pa) * (46 + (p % 2) * 26), 46 + (p % 3) * 14]); }
        var shrooms = scatter(rnd, clear, cspot[0], cspot[1], 58, 240, 1, 2.3).map(function (s) { return [s[0], s[1], 0.7 + rnd() * 1.5]; });
        var ferns = scatter(rnd, clear, cspot[0], cspot[1], 64, 150, 1, 2.8);
        var crystals = scatter(rnd, clear, cspot[0], cspot[1], 52, 42, 2, 5);
        plan.cave = { anchor: cspot, pillars: pillars, mushrooms: shrooms, ferns: ferns, crystals: crystals, torii: [cspot[0] + 84, cspot[1] + 50] };
      }
    }

    // ── Station clusters: active dressing ring at each transit station ──
    (L.stations || []).forEach(function (s) {
      if (s.realm === 'grid') return;
      var accents = [];
      for (var i2 = 0; i2 < 6; i2++) { var sa = i2 / 6 * Math.PI * 2 + 0.3; accents.push([s.pos[0] + Math.cos(sa) * 115, s.pos[1] + Math.sin(sa) * 115, sa]); }
      plan.stations.push({ id: s.id, pos: s.pos, accents: accents, pagoda: s.realm === 'arctic' });
    });

    // ── Atmosphere: flower drifts, mist, light shafts, wind particles per realm ──
    var atmoDefs = [
      { realm: 'meadow', kind: 'flowers', color: 0xd92632, n: 2400, r: 170 },
      { realm: 'meadow', kind: 'flowers', color: 0xf2ead8, n: 1300, r: 140 },
      { realm: 'meadow', kind: 'tufts', color: 0x69b84e, n: 900, r: 150 },
      { realm: 'forest', kind: 'ferns', color: 0x2f9e5f, n: 1400, r: 150 },
      { realm: 'forest', kind: 'shafts', n: 9, r: 110 },
      { realm: 'darkforest', kind: 'mist', n: 14, r: 140 },
      { realm: 'darkforest', kind: 'spores', color: 0x9fe8ff, n: 650, r: 120 },
      { realm: 'arctic', kind: 'sparkle', color: 0xffffff, n: 800, r: 150 },
      { realm: 'arctic', kind: 'mist', n: 8, r: 130 },
      { realm: 'desert', kind: 'tufts', color: 0xc9a86a, n: 900, r: 150 },
      { realm: 'volcano', kind: 'ash', color: 0xff9a4a, n: 700, r: 140 },
      { realm: 'ocean', kind: 'flowers', color: 0xf2d38a, n: 800, r: 120 },
    ];
    atmoDefs.forEach(function (d) {
      var B = biome(L, d.realm); if (!B) return;
      var c = findSpot(rnd, clear, B.center[0], B.center[1], B.radius * 0.1, B.radius * 0.6, 20) || B.center;
      plan.atmosphere.push({ realm: d.realm, kind: d.kind, color: d.color || 0xffffff, center: c, n: d.n, r: d.r });
    });

    // ── Ground + terrain depth (2026-12-01, Israel: "ground and terrain very very very in depth"):
    // layered ground detail fields per realm — outcrops, strata shards, pebble fields,
    // slope scree, path-edge stones — seated on heightAt, colliders/roads/stations cleared.
    plan.groundDepth = [];
    var groundDefs = [
      { realm: 'volcano', outcrops: 46, shards: 220, pebbles: 900, scree: 260, edgeStones: 160 },
      { realm: 'meadow', outcrops: 30, shards: 120, pebbles: 700, scree: 120, edgeStones: 180 },
      { realm: 'forest', outcrops: 38, shards: 160, pebbles: 650, scree: 180, edgeStones: 170 },
      { realm: 'darkforest', outcrops: 34, shards: 150, pebbles: 550, scree: 160, edgeStones: 130 },
      { realm: 'arctic', outcrops: 40, shards: 190, pebbles: 600, scree: 220, edgeStones: 120 },
      { realm: 'desert', outcrops: 36, shards: 170, pebbles: 800, scree: 200, edgeStones: 150 },
      { realm: 'ocean', outcrops: 22, shards: 100, pebbles: 500, scree: 90, edgeStones: 110 },
      { realm: 'void', outcrops: 30, shards: 140, pebbles: 450, scree: 130, edgeStones: 90 },
    ];
    groundDefs.forEach(function (d) {
      var B = biome(L, d.realm); if (!B) return;
      var Rr = B.radius * 0.85;
      function field(n, pad, sep) {
        return scatter(rnd, clear, B.center[0], B.center[1], Rr, n, pad, sep).map(function (p) {
          return [p[0], p[1], rnd() * Math.PI * 2, 0.6 + rnd() * 1.7];
        });
      }
      plan.groundDepth.push({
        realm: d.realm,
        outcrops: field(d.outcrops, 6, 14),
        shards: field(d.shards, 2, 5),
        pebbles: field(d.pebbles, 1, 2.2),
        scree: field(d.scree, 2, 3.6),
        edgeStones: field(d.edgeStones, 2, 4.2),
      });
    });

    // ── Forest edge feathering (2026-12-06 realm polish lane): graded ecotone bands at
    // the forest/darkforest borders so the treeline thins into the neighbouring ground
    // instead of ending on a hard circle. Three bands by radius fraction — inner dense,
    // mid medium, outer sparse — each placement cleared and seated; own rnd stream so
    // upstream plans stay bit-identical.
    plan.edgeFeather = [];
    var ernd = mulberry32(20261206);
    ['forest', 'darkforest'].forEach(function (rid) {
      var B = biome(L, rid); if (!B) return;
      var bands = [
        { band: 0, r0: 0.86, r1: 0.97, n: 420, s0: 1.15, s1: 1.9 },
        { band: 1, r0: 0.97, r1: 1.06, n: 260, s0: 0.9, s1: 1.5 },
        { band: 2, r0: 1.06, r1: 1.18, n: 130, s0: 0.65, s1: 1.1 },
      ];
      var items = [];
      bands.forEach(function (bd) {
        var placed = 0, guard = 0;
        while (placed < bd.n && guard++ < bd.n * 30) {
          var a = ernd() * Math.PI * 2;
          var rr = B.radius * (bd.r0 + ernd() * (bd.r1 - bd.r0));
          var x = B.center[0] + Math.cos(a) * rr, z = B.center[1] + Math.sin(a) * rr;
          if (!clear(x, z, 2)) continue;
          items.push([x, z, ernd() * Math.PI * 2, bd.s0 + ernd() * (bd.s1 - bd.s0), bd.band]);
          placed++;
        }
      });
      plan.edgeFeather.push({ realm: rid, items: items });
    });

    plan.counts = {
      emberCrates: plan.emberfall ? plan.emberfall.crates.length : 0,
      emberCrateStacks: plan.emberfall ? plan.emberfall.crateStacks.length : 0,
      emberIngots: plan.emberfall ? plan.emberfall.ingots.length : 0,
      emberIngotPallets: plan.emberfall ? plan.emberfall.ingotPallets.length : 0,
      emberYards: plan.emberfall ? plan.emberfall.yards.length : 0,
      emberStacks: plan.emberfall ? plan.emberfall.stacks.length : 0,
      emberSheds: plan.emberfall ? plan.emberfall.sheds.length : 0,
      emberBarrels: plan.emberfall ? plan.emberfall.barrels.length : 0,
      emberRocks: plan.emberfall ? plan.emberfall.rocks.length : 0,
      emberSmoke: plan.emberfall ? plan.emberfall.smoke.length : 0,
      bridges: plan.bridges.length,
      caveMushrooms: plan.cave ? plan.cave.mushrooms.length : 0,
      cavePillars: plan.cave ? plan.cave.pillars.length : 0,
      stationClusters: plan.stations.length,
      atmosphereZones: plan.atmosphere.length,
      atmosphereInstances: plan.atmosphere.reduce(function (s, a) { return s + a.n; }, 0),
      groundRealms: plan.groundDepth.length,
      groundInstances: plan.groundDepth.reduce(function (s, g) { return s + g.outcrops.length + g.shards.length + g.pebbles.length + g.scree.length + g.edgeStones.length; }, 0),
      edgeFeatherRealms: plan.edgeFeather.length,
      edgeFeatherInstances: plan.edgeFeather.reduce(function (s, e) { return s + e.items.length; }, 0),
    };
    return plan;
  }

  var CORE = { planBeauty: planBeauty };
  if (typeof module !== 'undefined' && module.exports) module.exports = CORE;
  if (!root) return;
  root.WorldBeautyPolishCore = CORE;

  // ════════════════════════ THREE BUILDER ════════════════════════
  root.buildWorldBeautyPolish = function (opts) {
    var THREE = opts.THREE, scene = opts.scene, L = opts.layout || root.WORLD_LAYOUT, heightAt = opts.heightAt;
    if (!THREE || !scene || !L || !heightAt) return null;
    var plan = planBeauty(L, heightAt);
    var group = new THREE.Group(); group.name = 'world-beauty-polish'; scene.add(group);
    var features = [];   // { grp, x, z } for distance culling
    var disposables = [];
    function track(o) { disposables.push(o); return o; }
    function mat(c, o) { return track(new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.85, metalness: 0.05 }, o || {}))); }
    function glowMat(c, i) { return track(new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i || 1.4, roughness: 0.4 })); }
    var M = {
      iron: mat(0x5c4c40, { metalness: 0.4, roughness: 0.55 }), ironHot: glowMat(0xff6a1a, 2.3),
      rust: mat(0xa05c32, { metalness: 0.3, roughness: 0.62 }), brass: mat(0xc79a44, { metalness: 0.65, roughness: 0.38 }),
      basalt: mat(0x504136, { roughness: 0.92, flatShading: true }), lava: glowMat(0xff5a12, 2.7), lavaCore: glowMat(0xffc23a, 3.0),
      smoke: track(new THREE.MeshBasicMaterial({ color: 0xb8c2c6, transparent: true, opacity: 0.22, depthWrite: false })),
      shed: mat(0x745c42), shedRoof: mat(0x42525e, { metalness: 0.35, roughness: 0.5 }), crate: mat(0xa07a4a), ingot: mat(0xb9c0c8, { metalness: 0.75, roughness: 0.32 }),
      slag: mat(0x403228, { roughness: 0.95 }), rail: mat(0x8a7862, { metalness: 0.55 }),
      rock: mat(0x9aa0a4, { roughness: 0.95, flatShading: true }), rockDark: mat(0x6e7478, { roughness: 0.95, flatShading: true }), grassTop: mat(0x5f9e4e),
      wood: mat(0x7a5c38), woodDark: mat(0x4c3822), woodMoss: mat(0x5c7a3e), stone: mat(0x8b8f8a, { flatShading: true }), lantern: glowMat(0xffc46a, 1.8),
      caveStone: mat(0x5e6e5e, { roughness: 0.95, flatShading: true }), caveStone2: mat(0x71806e, { roughness: 0.95, flatShading: true }), moss: mat(0x3f8f4f), mossBright: mat(0x57b85e), shroom: glowMat(0x7fe8ff, 1.8), shroomStem: mat(0xd8e8dc), crystal: glowMat(0x8fe6ff, 1.1),
      torii: mat(0x8a3b2a, { roughness: 0.7 }), stationGlow: glowMat(0x2fe8a8, 1.3), stationBody: mat(0x39424e, { metalness: 0.4 }),
    };
    var _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
    function instanced(geo, material, list, place) {
      if (!list.length) return null;
      var im = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach(function (e, i) { place(e, i); _m.compose(_p, _q, _s); im.setMatrixAt(i, _m); });
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere();
      im.castShadow = false; im.receiveShadow = true;
      return im;
    }
    function feat(name, x, z, r) { var g = new THREE.Group(); g.name = 'beauty-' + name; group.add(g); features.push({ grp: g, x: x, z: z, r: r || 1500 }); return g; }
    function box(g, material, w, h, d, x, y, z, ry) {
      var m = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), material);
      m.position.set(x, y, z); if (ry) m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
    }

    // ── Emberfall forge station (r2): smelter complex + detailed workshops + yards ──
    if (plan.emberfall) {
      var E = plan.emberfall, gE = feat('emberfall', E.anchor[0], E.anchor[1]);
      var ah = heightAt(E.anchor[0], E.anchor[1]);
      // terrain-following yard kerbs mark the station floors without slab occlusion on the slope
      [58, 118].forEach(function (kr) {
        for (var ki = 0; ki < 44; ki++) {
          var ka = ki / 44 * Math.PI * 2, kx = E.anchor[0] + Math.cos(ka) * kr, kz = E.anchor[1] + Math.sin(ka) * kr;
          box(gE, M.basalt, 7.5, 1.6, 2.2, kx, heightAt(kx, kz) + 0.7, kz, -ka + Math.PI / 2);
        }
      });
      var drumBase = new THREE.Mesh(track(new THREE.CylinderGeometry(31, 35, 9, 16)), M.basalt);
      drumBase.position.set(E.anchor[0], ah + 1.5, E.anchor[1]); drumBase.receiveShadow = true; gE.add(drumBase);
      // central smelter: banded furnace drum, cone crown, glowing mouths, catwalk ring
      var drum = new THREE.Mesh(track(new THREE.CylinderGeometry(21, 26, 44, 16)), M.rust);
      drum.position.set(E.anchor[0], ah + 22, E.anchor[1]); drum.castShadow = true; gE.add(drum);
      [8, 20, 32].forEach(function (by) {
        var band = new THREE.Mesh(track(new THREE.TorusGeometry(24.6 - by * 0.16, 1.2, 6, 24)), M.brass);
        band.position.set(E.anchor[0], ah + by, E.anchor[1]); band.rotation.x = Math.PI / 2; gE.add(band);
      });
      var crown = new THREE.Mesh(track(new THREE.ConeGeometry(22, 13, 16)), M.iron);
      crown.position.set(E.anchor[0], ah + 50.5, E.anchor[1]); crown.castShadow = true; gE.add(crown);
      for (var mo = 0; mo < 6; mo++) { var ma = mo / 6 * Math.PI * 2 + 0.4; box(gE, M.lavaCore, 7.5, 6, 1.4, E.anchor[0] + Math.cos(ma) * 24.6, ah + 7, E.anchor[1] + Math.sin(ma) * 24.6, -ma + Math.PI / 2); }
      var walk = new THREE.Mesh(track(new THREE.TorusGeometry(28.5, 1.4, 5, 28)), M.rail);
      walk.position.set(E.anchor[0], ah + 35, E.anchor[1]); walk.rotation.x = Math.PI / 2; gE.add(walk);
      E.stacks.forEach(function (s) {
        var h = heightAt(s[0], s[1]);
        var cyl = new THREE.Mesh(track(new THREE.CylinderGeometry(3.4, 5.6, s[2], 12)), M.iron);
        cyl.position.set(s[0], h + s[2] / 2, s[1]); cyl.castShadow = true; gE.add(cyl);
        [0.25, 0.55, 0.85].forEach(function (f) {
          var ring = new THREE.Mesh(track(new THREE.TorusGeometry(5.2 - f * 1.7, 0.55, 5, 14)), M.rust);
          ring.position.set(s[0], h + s[2] * f, s[1]); ring.rotation.x = Math.PI / 2; gE.add(ring);
        });
        var core = new THREE.Mesh(track(new THREE.CylinderGeometry(1.6, 1.6, 2.6, 8)), M.ironHot);
        core.position.set(s[0], h + s[2] + 0.6, s[1]); gE.add(core);
        box(gE, M.iron, 13, 8, 13, s[0], h + 1.5, s[1], s[0] % 1);
        // pipe run from stack base toward the smelter drum
        var pa = Math.atan2(E.anchor[1] - s[1], E.anchor[0] - s[0]), pd2 = Math.hypot(E.anchor[0] - s[0], E.anchor[1] - s[1]);
        var pipe = new THREE.Mesh(track(new THREE.CylinderGeometry(1.1, 1.1, pd2 * 0.72, 7)), M.brass);
        pipe.position.set((s[0] + E.anchor[0]) / 2, h + 7, (s[1] + E.anchor[1]) / 2); pipe.rotation.z = Math.PI / 2; pipe.rotation.y = -pa; gE.add(pipe);
      });
      var smokeIm = instanced(track(new THREE.SphereGeometry(2.4, 8, 6)), M.smoke, E.smoke, function (s) {
        _q.identity(); _s.set(s[3], s[3] * 0.72, s[3]); _p.set(s[0], heightAt(s[0], s[1]) + s[2], s[1]);
      }); if (smokeIm) { smokeIm.castShadow = false; gE.add(smokeIm); }
      E.sheds.forEach(function (s) {
        var h = heightAt(s[0], s[1]), ry = s[2], kind = s[3] || 0;
        var W = 52 + (kind % 2) * 12, Dp = 30, Hh = 18 + (kind % 3) * 3;
        var fx = Math.sin(ry), fz = Math.cos(ry), rx = Math.cos(ry), rz = -Math.sin(ry);
        // stepped stone foundation seated into the slope + wall body + corner posts + panel seams
        box(gE, M.basalt, W + 6, 4, Dp + 6, s[0], h - 1.2, s[1], ry);
        box(gE, M.basalt, W + 3, 7, Dp + 3, s[0], h + 0.5, s[1], ry);
        box(gE, M.shed, W, Hh, Dp, s[0], h + Hh / 2 + 1.5, s[1], ry);
        [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) {
          box(gE, M.woodDark, 1.6, Hh, 1.6, s[0] + rx * sx * (W / 2 - 0.4) + fx * sz * (Dp / 2 - 0.4), h + Hh / 2 + 1.5, s[1] + rz * sx * (W / 2 - 0.4) + fz * sz * (Dp / 2 - 0.4), ry);
        }); });
        for (var ps = -2; ps <= 2; ps++) box(gE, M.woodDark, 0.7, Hh * 0.8, 0.35, s[0] + rx * ps * (W / 5.5) + fx * (Dp / 2 + 0.15), h + Hh * 0.5 + 1.5, s[1] + rz * ps * (W / 5.5) + fz * (Dp / 2 + 0.15), ry);
        box(gE, M.brass, W + 0.6, 0.9, Dp + 0.6, s[0], h + Hh * 0.78 + 1.5, s[1], ry);   // brass wall band
        // roof: two pitched planes + ridge cap + eave trim + gable vents
        [-1, 1].forEach(function (sd) {
          var roof = box(gE, M.shedRoof, W + 4, 1.1, Dp * 0.64, s[0] + fx * sd * Dp * 0.25, h + Hh + 4.2, s[1] + fz * sd * Dp * 0.25, ry);
          roof.rotation.order = 'YXZ'; roof.rotation.x = sd * 0.34;
          box(gE, M.brass, W + 4, 0.6, 0.8, s[0] + fx * sd * (Dp / 2 + 1.6), h + Hh + 1.7, s[1] + fz * sd * (Dp / 2 + 1.6), ry);
        });
        box(gE, M.rust, W + 2, 1.4, 2.2, s[0], h + Hh + 6.4, s[1], ry);
        box(gE, M.rust, 4, 7, 4, s[0] - rx * W * 0.3, h + Hh + 5, s[1] - rz * W * 0.3, ry);
        box(gE, M.ironHot, 2.2, 1, 2.2, s[0] - rx * W * 0.3, h + Hh + 8.6, s[1] - rz * W * 0.3, ry);
        // windows: brass frame + lit pane + sill, both long faces; door with frame, step, lantern pair
        [-1, 1].forEach(function (sd) {
          for (var w = -3; w <= 3; w++) {
            var wx = s[0] + rx * w * 8 + fx * sd * (Dp / 2 + 0.25), wz = s[1] + rz * w * 8 + fz * sd * (Dp / 2 + 0.25);
            box(gE, M.brass, 5.4, 4.8, 0.35, wx, h + Hh * 0.58 + 1.5, wz, ry);
            box(gE, M.lantern, 4.4, 3.8, 0.4, wx + fx * sd * 0.1, h + Hh * 0.58 + 1.5, wz + fz * sd * 0.1, ry);
            box(gE, M.woodDark, 5.8, 0.6, 0.8, wx + fx * sd * 0.2, h + Hh * 0.58 - 0.9, wz + fz * sd * 0.2, ry);
          }
        });
        box(gE, M.woodDark, 8, 10, 0.5, s[0] + fx * (Dp / 2 + 0.2), h + 6, s[1] + fz * (Dp / 2 + 0.2), ry);
        box(gE, M.iron, 6.4, 8.4, 0.6, s[0] + fx * (Dp / 2 + 0.35), h + 5.6, s[1] + fz * (Dp / 2 + 0.35), ry);
        box(gE, M.basalt, 10, 1.4, 4, s[0] + fx * (Dp / 2 + 2), h + 0.9, s[1] + fz * (Dp / 2 + 2), ry);
        [-1, 1].forEach(function (sd) {
          box(gE, M.iron, 0.45, 5.5, 0.45, s[0] + rx * sd * 5.2 + fx * (Dp / 2 + 1.2), h + 3.4, s[1] + rz * sd * 5.2 + fz * (Dp / 2 + 1.2), ry);
          box(gE, M.lantern, 1.2, 1.5, 1.2, s[0] + rx * sd * 5.2 + fx * (Dp / 2 + 1.2), h + 6.6, s[1] + rz * sd * 5.2 + fz * (Dp / 2 + 1.2), ry);
        });
        var awn = box(gE, M.wood, W * 0.55, 0.7, 6, s[0] + fx * (Dp / 2 + 3), h + 11.2, s[1] + fz * (Dp / 2 + 3), ry);
        awn.rotation.order = 'YXZ'; awn.rotation.x = 0.22;
        [-1, 1].forEach(function (sd) { box(gE, M.woodDark, 0.5, 10, 0.5, s[0] + rx * sd * W * 0.24 + fx * (Dp / 2 + 5.4), h + 5.6, s[1] + rz * sd * W * 0.24 + fz * (Dp / 2 + 5.4), ry); });
        for (var vc = 0; vc < 3; vc++) box(gE, M.brass, 1.1, 3.4, 1.1, s[0] + rx * (vc - 1) * 8, h + Hh + 3.6, s[1] + rz * (vc - 1) * 8, ry);
      });
      E.lavaRuns.forEach(function (lv) {
        var h = heightAt(lv[0], lv[1]);
        var run = box(gE, M.lava, lv[3], 0.9, 5.2, lv[0], h + 0.7, lv[1], lv[2]); run.castShadow = false;
        var core2 = box(gE, M.lavaCore, lv[3] * 0.92, 1.05, 2.3, lv[0], h + 0.8, lv[1], lv[2]); core2.castShadow = false;
        box(gE, M.basalt, lv[3], 1.1, 1, lv[0] - Math.sin(lv[2]) * 2.4, h + 0.4, lv[1] - Math.cos(lv[2]) * 2.4, lv[2]);
        box(gE, M.basalt, lv[3], 1.1, 1, lv[0] + Math.sin(lv[2]) * 2.4, h + 0.4, lv[1] + Math.cos(lv[2]) * 2.4, lv[2]);
      });
      // Detailed yard crates (2026-12-01 "Fix and organize"): plank body in three wood
      // tones + corner battens + top/bottom rims + lid slats + iron bands, instanced per
      // part over the organized stacks. Local offsets rotate with the yard angle.
      var CRW = 4.6, CRH = 3.4, CRD = 4.6;
      var crateTones = [mat(0xa87f4e), mat(0x8f6a3e), mat(0xb9925e)];
      var battenMat = mat(0x6e4f2c), lidMat = mat(0x9a7443), bandMat = mat(0x3f3833, { metalness: 0.5, roughness: 0.5 });
      function cratePlace(c, lx, ly, lz) {
        var cs = Math.cos(c[2]), sn = Math.sin(c[2]);
        _q.setFromAxisAngle(UP, c[2]); _s.set(c[3], c[3], c[3]);
        _p.set(c[0] + (lx * cs + lz * sn) * c[3], heightAt(c[0], c[1]) + ((c[4] + 0.5) * CRH + ly) * c[3], c[1] + (-lx * sn + lz * cs) * c[3]);
      }
      crateTones.forEach(function (tm, ti) {
        var list = E.crates.filter(function (c) { return c[5] === ti; });
        var im = instanced(track(new THREE.BoxGeometry(CRW, CRH, CRD)), tm, list, function (c) { cratePlace(c, 0, 0, 0); });
        if (im) gE.add(im);
      });
      var battens = [], rims = [], lids = [], bands = [];
      E.crates.forEach(function (c) {
        [-1, 1].forEach(function (sx) { [-1, 1].forEach(function (sz) { battens.push([c, sx * (CRW / 2 - 0.28), 0, sz * (CRD / 2 - 0.28)]); }); });
        rims.push([c, 0, CRH / 2 - 0.25, 0]); rims.push([c, 0, -CRH / 2 + 0.25, 0]);
        [-1.5, 0, 1.5].forEach(function (lz) { lids.push([c, 0, CRH / 2 + 0.11, lz]); });
        bands.push([c, 0, -CRH / 6, 0]); bands.push([c, 0, CRH / 6, 0]);
      });
      var batIm = instanced(track(new THREE.BoxGeometry(0.6, CRH + 0.06, 0.6)), battenMat, battens, function (e) { cratePlace(e[0], e[1], e[2], e[3]); });
      if (batIm) gE.add(batIm);
      var rimIm = instanced(track(new THREE.BoxGeometry(CRW + 0.36, 0.5, CRD + 0.36)), battenMat, rims, function (e) { cratePlace(e[0], e[1], e[2], e[3]); });
      if (rimIm) gE.add(rimIm);
      var lidIm = instanced(track(new THREE.BoxGeometry(CRW + 0.1, 0.22, 1.42)), lidMat, lids, function (e) { cratePlace(e[0], e[1], e[2], e[3]); });
      if (lidIm) gE.add(lidIm);
      var bandIm = instanced(track(new THREE.BoxGeometry(CRW + 0.16, 0.3, CRD + 0.16)), bandMat, bands, function (e) { cratePlace(e[0], e[1], e[2], e[3]); });
      if (bandIm) gE.add(bandIm);
      // Ingots as stacked metal bars on wood pallets: 3 layers of 3 bars, middle layer
      // turned 90°, so the yard reads as ingot stock, not boxes.
      var palletParts = [];
      E.ingotPallets.forEach(function (p) {
        [-1.9, 0, 1.9].forEach(function (lz) { palletParts.push([p, 0, 0.55, lz, 0]); });
        [-2.2, 2.2].forEach(function (lx) { palletParts.push([p, lx, 0.22, 0, 1]); });
      });
      function palletPlace(p, lx, ly, lz) {
        var cs = Math.cos(p[2]), sn = Math.sin(p[2]);
        _q.setFromAxisAngle(UP, p[2]); _s.set(1, 1, 1);
        _p.set(p[0] + lx * cs + lz * sn, heightAt(p[0], p[1]) + ly, p[1] - lx * sn + lz * cs);
      }
      var slatIm = instanced(track(new THREE.BoxGeometry(5.8, 0.35, 1.1)), M.woodDark, palletParts.filter(function (e) { return e[4] === 0; }), function (e) { palletPlace(e[0], e[1], e[2], e[3]); });
      if (slatIm) gE.add(slatIm);
      var bearerIm = instanced(track(new THREE.BoxGeometry(0.9, 0.45, 4.6)), M.woodDark, palletParts.filter(function (e) { return e[4] === 1; }), function (e) { palletPlace(e[0], e[1], e[2], e[3]); });
      if (bearerIm) gE.add(bearerIm);
      var ingotIm = instanced(track(new THREE.BoxGeometry(4.9, 0.8, 1.45)), M.ingot, E.ingots, function (c) {
        var off = (c[4] - 1) * 1.62, turned = c[3] % 2 === 1;
        var cs = Math.cos(c[2]), sn = Math.sin(c[2]);
        var lx = turned ? off : 0, lz = turned ? 0 : off;
        _q.setFromAxisAngle(UP, c[2] + (turned ? Math.PI / 2 : 0)); _s.set(1, 1, 1);
        _p.set(c[0] + lx * cs + lz * sn, heightAt(c[0], c[1]) + 1.12 + c[3] * 0.84, c[1] - lx * sn + lz * cs);
      }); if (ingotIm) gE.add(ingotIm);
      var slagIm = instanced(track(new THREE.ConeGeometry(3.4, 2.6, 7)), M.slag, E.slag, function (c) {
        _q.identity(); _s.set(1, 1, 1); _p.set(c[0], heightAt(c[0], c[1]) + 1.2, c[1]);
      }); if (slagIm) gE.add(slagIm);
      // Barrels in neat rows: rust-toned bodies with iron hoops and lids.
      var barrelTones = [M.rust, mat(0x8a4f2c, { metalness: 0.3, roughness: 0.62 }), mat(0xb06a38, { metalness: 0.3, roughness: 0.62 })];
      barrelTones.forEach(function (tm, ti) {
        var list = E.barrels.filter(function (c) { return c[3] === ti; });
        var im = instanced(track(new THREE.CylinderGeometry(1.9, 1.9, 4.2, 10)), tm, list, function (c) {
          _q.setFromAxisAngle(UP, c[2]); _s.set(1, 1, 1); _p.set(c[0], heightAt(c[0], c[1]) + 2.1, c[1]);
        }); if (im) gE.add(im);
      });
      var hoopParts = [];
      E.barrels.forEach(function (c) { hoopParts.push([c, 1.0]); hoopParts.push([c, 3.2]); });
      var _eul = new THREE.Euler(Math.PI / 2, 0, 0);
      var hoopIm = instanced(track(new THREE.TorusGeometry(1.96, 0.13, 5, 14)), bandMat, hoopParts, function (e) {
        _q.setFromEuler(_eul); _s.set(1, 1, 1); _p.set(e[0][0], heightAt(e[0][0], e[0][1]) + e[1], e[0][1]);
      }); if (hoopIm) gE.add(hoopIm);
      var blidIm = instanced(track(new THREE.CylinderGeometry(1.78, 1.78, 0.22, 10)), M.iron, E.barrels, function (c) {
        _q.identity(); _s.set(1, 1, 1); _p.set(c[0], heightAt(c[0], c[1]) + 4.3, c[1]);
      }); if (blidIm) gE.add(blidIm);
      var rockIm = instanced(track(new THREE.DodecahedronGeometry(2.2, 0)), M.basalt, E.rocks, function (c) {
        _q.setFromAxisAngle(UP, c[2]); _s.set(c[3], c[3] * 0.75, c[3]); _p.set(c[0], heightAt(c[0], c[1]) + 0.8 * c[3], c[1]);
      }); if (rockIm) gE.add(rockIm);
      var tieIm = instanced(track(new THREE.BoxGeometry(1.5, 0.55, 6.4)), M.woodDark, E.ties, function (c) {
        _q.setFromAxisAngle(UP, -c[2]); _s.set(1, 1, 1); _p.set(c[0], heightAt(c[0], c[1]) + 0.35, c[1]);
      }); if (tieIm) gE.add(tieIm);
      var railIm = instanced(track(new THREE.BoxGeometry(7.4, 0.85, 1.3)), M.rail, E.rails, function (c) {
        _q.setFromAxisAngle(UP, -c[2]); _s.set(1, 1, 1); _p.set(c[0], heightAt(c[0], c[1]) + 0.8, c[1]);
      }); if (railIm) gE.add(railIm);
      E.lamps.forEach(function (lp) {
        var h = heightAt(lp[0], lp[1]);
        box(gE, M.iron, 0.55, 6.5, 0.55, lp[0], h + 3.2, lp[1]);
        box(gE, M.lantern, 1.25, 1.5, 1.25, lp[0], h + 7, lp[1]);
      });
      var forgeLight = new THREE.PointLight(0xff7a2a, 1400, 340, 1.8);
      forgeLight.position.set(E.anchor[0], ah + 20, E.anchor[1]); gE.add(forgeLight);
    }

    // ── Ring rock formation ──
    if (plan.rings) {
      var R = plan.rings, gR = feat('rings', R.anchor[0], R.anchor[1]), baseY = heightAt(R.anchor[0], R.anchor[1]);
      R.rings.forEach(function (r, i) {
        var ring = new THREE.Mesh(track(new THREE.TorusGeometry(r.R, r.tube, 9, 42)), i % 2 ? M.rockDark : M.rock);
        ring.position.set(R.anchor[0], baseY + r.R * 0.72, R.anchor[1]);
        ring.rotation.set(r.tilt, i * 0.5, r.tilt * 0.6); ring.castShadow = true; ring.receiveShadow = true; gR.add(ring);
        // strata bands: alternating light/dark arcs riding the ring surface (reference: layered rock)
        for (var sb = 0; sb < 5; sb++) {
          var band = new THREE.Mesh(track(new THREE.TorusGeometry(r.R, r.tube * 1.02, 5, 20, Math.PI * (0.24 + sb * 0.05))), sb % 2 ? M.rock : M.rockDark);
          band.position.copy(ring.position); band.rotation.copy(ring.rotation); band.rotation.z += sb * 1.25 + i; gR.add(band);
        }
        var cap = new THREE.Mesh(track(new THREE.TorusGeometry(r.R, r.tube * 0.45, 6, 42, Math.PI * 0.7)), M.grassTop);
        cap.position.copy(ring.position); cap.rotation.copy(ring.rotation); cap.rotation.z += Math.PI * 0.15; gR.add(cap);
      });
      for (var rb = 0; rb < 8; rb++) { var ra = rb / 8 * Math.PI * 2; box(gR, M.rockDark, 5, 3, 4, R.anchor[0] + Math.cos(ra) * 52, heightAt(R.anchor[0] + Math.cos(ra) * 52, R.anchor[1] + Math.sin(ra) * 52) + 1.2, R.anchor[1] + Math.sin(ra) * 52, ra); }
    }

    // ── Forest plank bridges (r2): arched decks, stone abutments/piers, lanterns, hex pads ──
    plan.bridges.forEach(function (b, bi) {
      var mx = (b.a[0] + b.b[0]) / 2, mz = (b.a[1] + b.b[1]) / 2, gB = feat('bridge-' + bi, mx, mz);
      var ang = Math.atan2(b.b[1] - b.a[1], b.b[0] - b.a[0]), len = Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]);
      function deckYAt(t) { return b.deckY + Math.sin(t * Math.PI) * 2.2; }   // gentle arch, reference-style
      var planks = [];
      for (var pi = 0; pi < Math.floor(len / 2.2); pi++) planks.push(pi);
      var plankIm = instanced(track(new THREE.BoxGeometry(2.05, 0.55, 8.2)), M.wood, planks, function (pi) {
        var t = (pi + 0.5) / planks.length;
        _q.setFromAxisAngle(UP, -ang); _s.set(1, 1, 1);
        _p.set(b.a[0] + (b.b[0] - b.a[0]) * t, deckYAt(t), b.a[1] + (b.b[1] - b.a[1]) * t);
      }); if (plankIm) gB.add(plankIm);
      [-2.6, 2.6].forEach(function (off) {
        var beam = box(gB, M.woodDark, len, 0.9, 0.9, mx - Math.sin(ang) * off, b.deckY - 0.6, mz + Math.cos(ang) * off, -ang); beam.castShadow = true;
      });
      [-4.2, 4.2].forEach(function (side) {
        box(gB, M.woodMoss, len, 0.45, 0.45, mx - Math.sin(ang) * side, b.deckY + 3.4, mz + Math.cos(ang) * side, -ang);
        box(gB, M.wood, len, 0.3, 0.3, mx - Math.sin(ang) * side, b.deckY + 2.1, mz + Math.cos(ang) * side, -ang);
        var posts = [];
        for (var pp = 0; pp <= 10; pp++) posts.push(pp / 10);
        var postIm = instanced(track(new THREE.BoxGeometry(0.5, 3.6, 0.5)), M.wood, posts, function (t) {
          _q.identity(); _s.set(1, 1, 1);
          _p.set(b.a[0] + (b.b[0] - b.a[0]) * t - Math.sin(ang) * side, deckYAt(t) + 1.6, b.a[1] + (b.b[1] - b.a[1]) * t + Math.cos(ang) * side);
        }); if (postIm) gB.add(postIm);
        [0.08, 0.5, 0.92].forEach(function (t) {
          var lx = b.a[0] + (b.b[0] - b.a[0]) * t - Math.sin(ang) * side, lz = b.a[1] + (b.b[1] - b.a[1]) * t + Math.cos(ang) * side;
          box(gB, M.woodDark, 0.55, 5.6, 0.55, lx, deckYAt(t) + 2.6, lz);
          box(gB, M.lantern, 1.2, 1.5, 1.2, lx, deckYAt(t) + 5.6, lz);
          box(gB, M.stone, 1.7, 0.4, 1.7, lx, deckYAt(t) + 6.5, lz);
        });
      });
      var mossIm = instanced(track(new THREE.BoxGeometry(2.0, 0.2, 3.6)), M.woodMoss, planks.filter(function (p) { return p % 2 === 0; }), function (pi) {
        var t = (pi + 0.5) / planks.length;
        _q.setFromAxisAngle(UP, -ang); _s.set(1, 1, 1);
        _p.set(b.a[0] + (b.b[0] - b.a[0]) * t, deckYAt(t) + 0.36, b.a[1] + (b.b[1] - b.a[1]) * t);
      }); if (mossIm) gB.add(mossIm);
      [0.28, 0.72].forEach(function (t) {
        var px = b.a[0] + (b.b[0] - b.a[0]) * t, pz = b.a[1] + (b.b[1] - b.a[1]) * t, gy = heightAt(px, pz), ph = Math.max(2, deckYAt(t) - gy);
        var pier = new THREE.Mesh(track(new THREE.CylinderGeometry(3.4, 4.6, ph, 7)), M.stone);
        pier.position.set(px, gy + ph / 2, pz); pier.castShadow = true; gB.add(pier);
        var cap = new THREE.Mesh(track(new THREE.CylinderGeometry(4.4, 3.6, 1.1, 7)), M.woodMoss);
        cap.position.set(px, deckYAt(t) - 0.4, pz); gB.add(cap);
      });
      [b.a, b.b].forEach(function (e, ei) {
        var eh = heightAt(e[0], e[1]);
        for (var st = 0; st < 3; st++) {
          var pad = new THREE.Mesh(track(new THREE.CylinderGeometry(6.4 - st * 0.7, 7.2 - st * 0.7, 1.1, 6)), M.stone);
          pad.position.set(e[0], eh + 0.5 + st * 0.9, e[1]); pad.receiveShadow = true; gB.add(pad);
        }
        var dirx = ei === 0 ? -Math.cos(ang) : Math.cos(ang), dirz = ei === 0 ? -Math.sin(ang) : Math.sin(ang);
        for (var sp = 1; sp <= 4; sp++) {
          var sx = e[0] + dirx * sp * 7, sz = e[1] + dirz * sp * 7;
          var stone = new THREE.Mesh(track(new THREE.CylinderGeometry(2.6, 3.1, 0.8, 6)), M.stone);
          stone.position.set(sx, heightAt(sx, sz) + 0.35, sz); stone.receiveShadow = true; gB.add(stone);
        }
        [-4.6, 4.6].forEach(function (side) {
          var lx = e[0] - Math.sin(ang) * side, lz = e[1] + Math.cos(ang) * side;
          box(gB, M.woodDark, 0.6, 6, 0.6, lx, eh + 3, lz);
          box(gB, M.lantern, 1.25, 1.55, 1.25, lx, eh + 6.4, lz);
        });
      });
    });

    // ── Cave pillars + glowing flora + torii (r2): stacked stone, lintels, dense glow ──
    if (plan.cave) {
      var C = plan.cave, gC = feat('cave', C.anchor[0], C.anchor[1]);
      var pool = new THREE.Mesh(track(new THREE.CylinderGeometry(34, 38, 0.8, 18)), track(new THREE.MeshStandardMaterial({ color: 0x1d4a3a, roughness: 0.25, metalness: 0.35, emissive: 0x0d3a2c, emissiveIntensity: 0.5 })));
      pool.position.set(C.anchor[0], heightAt(C.anchor[0], C.anchor[1]) + 0.35, C.anchor[1]); gC.add(pool);
      C.pillars.forEach(function (p, pi2) {
        var h = heightAt(p[0], p[1]), segs = 5, segH = p[2] / segs;
        for (var sg = 0; sg < segs; sg++) {
          var rr = 11.5 - sg * 0.55 + (sg % 2) * 0.8;
          var seg = new THREE.Mesh(track(new THREE.CylinderGeometry(rr - 0.7, rr, segH + 0.4, 9)), sg % 2 ? M.caveStone2 : M.caveStone);
          seg.position.set(p[0], h + segH * (sg + 0.5), p[1]); seg.castShadow = true; seg.receiveShadow = true; gC.add(seg);
          var ring = new THREE.Mesh(track(new THREE.TorusGeometry(rr - 0.2, 0.5, 5, 14)), M.moss);
          ring.position.set(p[0], h + segH * (sg + 1), p[1]); ring.rotation.x = Math.PI / 2; gC.add(ring);
        }
        var capM = new THREE.Mesh(track(new THREE.CylinderGeometry(12, 9.5, 3.6, 9)), M.mossBright);
        capM.position.set(p[0], h + p[2] + 0.8, p[1]); gC.add(capM);
        for (var v = 0; v < 6; v++) box(gC, M.moss, 0.8, 10 + v * 2.2, 0.8, p[0] + Math.cos(v * 1.05 + pi2) * 10.4, h + p[2] - 6 - v * 1.6, p[1] + Math.sin(v * 1.05 + pi2) * 10.4);
        var base = new THREE.Mesh(track(new THREE.CylinderGeometry(14, 16, 2.4, 9)), M.moss);
        base.position.set(p[0], h + 0.8, p[1]); gC.add(base);
      });
      for (var li2 = 0; li2 < C.pillars.length; li2 += 2) {
        var pA = C.pillars[li2], pB = C.pillars[(li2 + 1) % C.pillars.length];
        var lx2 = (pA[0] + pB[0]) / 2, lz2 = (pA[1] + pB[1]) / 2, ld = Math.hypot(pB[0] - pA[0], pB[1] - pA[1]);
        var lintel = box(gC, M.caveStone2, ld, 3.2, 5, lx2, heightAt(lx2, lz2) + Math.min(pA[2], pB[2]) + 1.5, lz2, -Math.atan2(pB[1] - pA[1], pB[0] - pA[0]));
        lintel.castShadow = true;
      }
      var stemIm = instanced(track(new THREE.CylinderGeometry(0.34, 0.5, 2.6, 5)), M.shroomStem, C.mushrooms, function (s) {
        _q.identity(); _s.set(s[2], s[2], s[2]); _p.set(s[0], heightAt(s[0], s[1]) + 1.3 * s[2], s[1]);
      }); if (stemIm) gC.add(stemIm);
      var shIm = instanced(track(new THREE.SphereGeometry(1.35, 8, 5)), M.shroom, C.mushrooms, function (s) {
        _q.identity(); _s.set(s[2], s[2] * 0.72, s[2]); _p.set(s[0], heightAt(s[0], s[1]) + 2.7 * s[2], s[1]);
      }); if (shIm) gC.add(shIm);
      var fernIm = instanced(track(new THREE.ConeGeometry(2.6, 4.4, 6)), M.mossBright, C.ferns || [], function (s, i) {
        _q.setFromAxisAngle(UP, i * 0.7); var sc = 0.8 + (i % 4) * 0.25; _s.set(sc, sc, sc); _p.set(s[0], heightAt(s[0], s[1]) + 2.0 * sc, s[1]);
      }); if (fernIm) gC.add(fernIm);
      var cryIm = instanced(track(new THREE.ConeGeometry(1.5, 7, 6)), M.crystal, C.crystals || [], function (s, i) {
        _q.setFromAxisAngle(UP, i * 1.3); var sc = 0.7 + (i % 3) * 0.4; _s.set(sc, sc, sc); _p.set(s[0], heightAt(s[0], s[1]) + 3.0 * sc, s[1]);
      }); if (cryIm) gC.add(cryIm);
      var th = heightAt(C.torii[0], C.torii[1]);
      box(gC, M.torii, 3.6, 36, 3.6, C.torii[0] - 16, th + 18, C.torii[1]); box(gC, M.torii, 3.6, 36, 3.6, C.torii[0] + 16, th + 18, C.torii[1]);
      box(gC, M.torii, 48, 3.8, 4.6, C.torii[0], th + 37.5, C.torii[1]); box(gC, M.torii, 37, 2.9, 3.8, C.torii[0], th + 28, C.torii[1]);
      box(gC, M.torii, 3, 7, 3.4, C.torii[0], th + 32.5, C.torii[1]);
      [-16, 16].forEach(function (ox) {
        box(gC, M.woodDark, 0.5, 5, 0.5, C.torii[0] + ox, th + 24, C.torii[1] + 2.4);
        box(gC, M.lantern, 1.3, 1.6, 1.3, C.torii[0] + ox, th + 21.4, C.torii[1] + 2.4);
      });
      var caveLight = new THREE.PointLight(0x6fe8c8, 900, 260, 1.8);
      caveLight.position.set(C.anchor[0], heightAt(C.anchor[0], C.anchor[1]) + 12, C.anchor[1]); gC.add(caveLight);
    }

    // ── Station clusters ──
    plan.stations.forEach(function (s) {
      var gS = feat('station-' + s.id, s.pos[0], s.pos[1]);
      s.accents.forEach(function (a) {
        var h = heightAt(a[0], a[1]);
        box(gS, M.stationBody, 16, 10, 13, a[0], h + 5, a[1], a[2]);
        box(gS, M.stationGlow, 16.8, 1.1, 13.8, a[0], h + 10.4, a[1], a[2]);
        box(gS, M.lantern, 0.5, 4, 0.5, a[0] + 5, h + 2, a[1] + 5);
      });
      if (s.pagoda) {
        var ph = heightAt(s.pos[0] + 70, s.pos[1] + 40);
        for (var t = 0; t < 4; t++) {
          box(gS, M.stationBody, 12 - t * 2, 4, 12 - t * 2, s.pos[0] + 70, ph + 2 + t * 4.6, s.pos[1] + 40);
          var rf = box(gS, M.torii, 15 - t * 2.4, 0.8, 15 - t * 2.4, s.pos[0] + 70, ph + 4.4 + t * 4.6, s.pos[1] + 40); rf.rotation.y = Math.PI / 4;
        }
      }
    });

    // ── Ground + terrain depth builder (2026-12-01): instanced layered ground detail —
    // outcrops (stacked strata blocks), shards (tilted strata slabs), pebble fields,
    // slope scree (tilted to the local gradient), path-edge stones. All seated on
    // heightAt; visual only, heights/collision untouched. ~5 instanced draws per realm.
    (plan.groundDepth || []).forEach(function (g) {
      var B = biome(L, g.realm); if (!B) return;
      var gG = feat('ground-' + g.realm, B.center[0], B.center[1]);
      function tiltQ(x, z, yaw) {
        var gx = heightAt(x + 3, z) - heightAt(x - 3, z), gz = heightAt(x, z + 3) - heightAt(x, z - 3);
        var n = new THREE.Vector3(-gx, 6, -gz).normalize();
        _q.setFromUnitVectors(UP, n);
        var yq = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
        _q.multiply(yq);
      }
      var outIm = instanced(track(new THREE.DodecahedronGeometry(3.4, 0)), g.realm === 'volcano' ? M.basalt : M.rockDark, g.outcrops, function (c) {
        tiltQ(c[0], c[1], c[2]); _s.set(c[3] * 1.6, c[3] * 1.1, c[3] * 1.3); _p.set(c[0], heightAt(c[0], c[1]) + 1.2 * c[3], c[1]);
      }); if (outIm) gG.add(outIm);
      var shardIm = instanced(track(new THREE.BoxGeometry(2.8, 0.7, 1.9)), M.rock, g.shards, function (c) {
        tiltQ(c[0], c[1], c[2]); _s.set(c[3], 1, c[3]); _p.set(c[0], heightAt(c[0], c[1]) + 0.25, c[1]);
      }); if (shardIm) gG.add(shardIm);
      var pebIm = instanced(track(new THREE.DodecahedronGeometry(0.55, 0)), M.stone, g.pebbles, function (c) {
        _q.setFromAxisAngle(UP, c[2]); _s.set(c[3], c[3] * 0.6, c[3]); _p.set(c[0], heightAt(c[0], c[1]) + 0.15, c[1]);
      }); if (pebIm) gG.add(pebIm);
      var screeIm = instanced(track(new THREE.ConeGeometry(1.1, 0.9, 5)), g.realm === 'volcano' ? M.slag : M.rockDark, g.scree, function (c) {
        tiltQ(c[0], c[1], c[2]); _s.set(c[3] * 1.4, 1, c[3] * 1.4); _p.set(c[0], heightAt(c[0], c[1]) + 0.3, c[1]);
      }); if (screeIm) gG.add(screeIm);
      var edgeIm = instanced(track(new THREE.CylinderGeometry(1.5, 1.9, 0.8, 6)), M.stone, g.edgeStones, function (c) {
        tiltQ(c[0], c[1], c[2]); _s.set(c[3], 1, c[3]); _p.set(c[0], heightAt(c[0], c[1]) + 0.3, c[1]);
      }); if (edgeIm) gG.add(edgeIm);
    });

    // ── Forest edge feathering builder (2026-12-06; perf pass 2026-12-06,
    // ITEM 3): the 1,620 graded ecotone instances go in ONE InstancedMesh per
    // material (mossBright = bands 0+1, moss = band 2) across both realms —
    // 6 draw calls before, 2 after. Each mesh carries a 2-level LOD by
    // geometry swap: full 7-segment cone near, cheap 4-segment cone far,
    // switched in update() by distance to the nearest feather item (500 m
    // threshold). instanced() calls computeBoundingSphere(), so each mesh is
    // frustum-culled. NOTE the trade-off the merge buys: the two biomes sit
    // ~22 km apart in the live layout, so a merged mesh has a ~16 km bounding
    // sphere (measured 2026-12-06: 15,675 m mossBright / 16,620 m moss) and
    // frustum culling only skips the whole field when it is fully off-screen;
    // a per-realm split would cull finer at +2 draw calls. The feat-group
    // distance cull uses a radius computed from the real extent for the same
    // reason (see feat() r param).
    var featherMeshes = [];   // { im, near, far } — LOD swap state for update()
    var featherLodPts = [];   // flat [x, z, x, z, ...] of every feather item
    (function () {
      var byMat = { mossBright: [], moss: [] };
      var cx = 0, cz = 0, n = 0, maxR = 0;
      (plan.edgeFeather || []).forEach(function (e) {
        var B = biome(L, e.realm); if (!B) return;
        e.items.forEach(function (c) {
          (c[4] === 2 ? byMat.moss : byMat.mossBright).push(c);
          cx += c[0]; cz += c[1]; n++;
          featherLodPts.push(c[0], c[1]);
        });
      });
      if (!n) return;
      cx /= n; cz /= n;
      for (var i = 0; i < featherLodPts.length; i += 2) {
        var d = Math.hypot(featherLodPts[i] - cx, featherLodPts[i + 1] - cz);
        if (d > maxR) maxR = d;
      }
      var gF = feat('edge-feather', cx, cz, maxR + 200);
      function tiltQF(x, z, yaw) {
        var gx = heightAt(x + 3, z) - heightAt(x - 3, z), gz = heightAt(x, z + 3) - heightAt(x, z - 3);
        var n2 = new THREE.Vector3(-gx, 6, -gz).normalize();
        _q.setFromUnitVectors(UP, n2);
        _q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, yaw));
      }
      Object.keys(byMat).forEach(function (key) {
        var list = byMat[key]; if (!list.length) return;
        var geoNear = track(new THREE.ConeGeometry(2.6, 4.6, 7));
        var geoFar = track(new THREE.ConeGeometry(2.6, 4.6, 4));
        var im = instanced(geoNear, M[key], list, function (c) {
          tiltQF(c[0], c[1], c[2]);
          _s.set(c[3], c[3] * (c[4] === 0 ? 1.15 : 0.9), c[3]);
          _p.set(c[0], heightAt(c[0], c[1]) + 2.0 * c[3], c[1]);
        });
        if (!im) return;
        im.name = 'edge-feather-' + key;
        featherMeshes.push({ im: im, near: geoNear, far: geoFar });
        gF.add(im);
      });
    })();

    // ── Atmosphere ──
    var windPts = [];
    plan.atmosphere.forEach(function (a) {
      var gA = feat('atmo-' + a.realm + '-' + a.kind, a.center[0], a.center[1]);
      var rnd = mulberry32(7000 + a.n);
      if (a.kind === 'flowers' || a.kind === 'ferns' || a.kind === 'tufts') {
        var pts = [], clusters = [];
        for (var ci = 0; ci < 14; ci++) { var ca = rnd() * Math.PI * 2, cr = Math.sqrt(rnd()) * a.r * 0.8; clusters.push([a.center[0] + Math.cos(ca) * cr, a.center[1] + Math.sin(ca) * cr]); }
        for (var i = 0; i < a.n; i++) {
          var cl = clusters[i % clusters.length];
          var an = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * a.r * 0.34;
          pts.push([cl[0] + Math.cos(an) * rr, cl[1] + Math.sin(an) * rr, rnd()]);
        }
        if (a.kind === 'flowers') {
          var stemIm2 = instanced(track(new THREE.CylinderGeometry(0.18, 0.26, 3.6, 4)), mat(0x2f7a3a), pts, function (p) {
            _q.identity(); var sc = 0.9 + p[2] * 0.8; _s.set(sc, sc, sc); _p.set(p[0], heightAt(p[0], p[1]) + 1.7 * sc, p[1]);
          }); if (stemIm2) gA.add(stemIm2);
          var headIm = instanced(track(new THREE.SphereGeometry(1.7, 8, 5)), glowMat(a.color, 0.8), pts, function (p) {
            _q.identity(); var sc = 0.9 + p[2] * 0.9; _s.set(sc, sc * 0.45, sc); _p.set(p[0], heightAt(p[0], p[1]) + 3.7 * sc, p[1]);
          }); if (headIm) gA.add(headIm);
        } else {
          var geo = track(new THREE.ConeGeometry(2.0, 3.8, 6));
          var im = instanced(geo, glowMat(a.color, 0.14), pts, function (p) {
            _q.setFromAxisAngle(UP, p[2] * 6.28); var sc = 0.9 + p[2] * 1.1; _s.set(sc, sc, sc); _p.set(p[0], heightAt(p[0], p[1]) + 1.7 * sc, p[1]);
          }); if (im) gA.add(im);
        }
      } else if (a.kind === 'mist') {
        for (var mi = 0; mi < a.n; mi++) {
          var mx2 = a.center[0] + (rnd() - 0.5) * a.r * 1.7, mz2 = a.center[1] + (rnd() - 0.5) * a.r * 1.7;
          var mist = new THREE.Mesh(track(new THREE.PlaneGeometry(64, 13)), track(new THREE.MeshBasicMaterial({ color: 0xbfe8d8, transparent: true, opacity: 0.17, depthWrite: false, side: THREE.DoubleSide })));
          mist.position.set(mx2, heightAt(mx2, mz2) + 4, mz2); mist.rotation.y = rnd() * Math.PI; gA.add(mist);
          var mist2 = mist.clone(); mist2.rotation.y += Math.PI / 2; mist2.position.y += 1.6; gA.add(mist2);
        }
      } else if (a.kind === 'shafts') {
        for (var si = 0; si < a.n; si++) {
          var sx = a.center[0] + (rnd() - 0.5) * a.r * 1.5, sz = a.center[1] + (rnd() - 0.5) * a.r * 1.5;
          var shaft = new THREE.Mesh(track(new THREE.ConeGeometry(8.5, 52, 8, 1, true)), track(new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.13, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })));
          shaft.position.set(sx, heightAt(sx, sz) + 23, sz); shaft.rotation.z = 0.24; gA.add(shaft);
        }
      } else {   // spores / sparkle / ash — wind particles
        var n = a.n, arr = new Float32Array(n * 3);
        for (var wi = 0; wi < n; wi++) { arr[wi * 3] = (rnd() - 0.5) * a.r * 2; arr[wi * 3 + 1] = rnd() * 20 + 1; arr[wi * 3 + 2] = (rnd() - 0.5) * a.r * 2; }
        var gg = track(new THREE.BufferGeometry()); gg.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        var pp = new THREE.Points(gg, track(new THREE.PointsMaterial({ color: a.color, size: 0.85, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending })));
        pp.position.set(a.center[0], heightAt(a.center[0], a.center[1]), a.center[1]); gA.add(pp); windPts.push(pp);
      }
    });

    var acc = 1e9;
    function update(t, dt, camPos) {
      windPts.forEach(function (p, i) { p.rotation.y = t * (0.03 + i * 0.008); p.position.y += Math.sin(t * 0.7 + i) * 0.002; });
      acc += dt || 0;
      if (!camPos || acc < 0.5) return; acc = 0;
      features.forEach(function (f) { f.grp.visible = Math.hypot(camPos.x - f.x, camPos.z - f.z) < (f.r || 1500); });
      // Forest edge feathering 2-level LOD (ITEM 3): near = 7-seg cone, far =
      // 4-seg cone, by distance to the nearest feather item; evaluated on the
      // same 0.5 s cadence as the feature cull.
      var dMin = Infinity;
      for (var li = 0; li < featherLodPts.length; li += 2) {
        var dd = Math.hypot(camPos.x - featherLodPts[li], camPos.z - featherLodPts[li + 1]);
        if (dd < dMin) dMin = dd;
      }
      var far = dMin > 500;
      featherMeshes.forEach(function (fm) {
        var want = far ? fm.far : fm.near;
        if (fm.im.geometry !== want) fm.im.geometry = want;
      });
    }
    function stats() {
      var draws = 0, inst = 0;
      group.traverse(function (o) { if (o.isMesh || o.isPoints) draws++; if (o.isInstancedMesh) inst += o.count; });
      return { features: features.length, drawObjects: draws, instances: inst, counts: plan.counts, bridges: plan.bridges.map(function (b) { return b.dip; }),
        feather: featherMeshes.map(function (fm) { return { count: fm.im.count, lod: fm.im.geometry === fm.far ? 'far' : 'near', segments: fm.im.geometry.parameters.radialSegments, sphereRadius: fm.im.boundingSphere ? Math.round(fm.im.boundingSphere.radius) : null }; }) };
    }
    function dispose() {
      scene.remove(group);
      disposables.forEach(function (d) { if (d.dispose) d.dispose(); });
      try { if (root.__worldBeautyPolish === api) delete root.__worldBeautyPolish; } catch (e) {}
    }
    var api = { group: group, update: update, stats: stats, plan: plan, dispose: dispose };
    try { root.__worldBeautyPolish = api; } catch (e) {}
    return api;
  };
})(typeof window !== 'undefined' ? window : null);
