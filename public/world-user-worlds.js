'use strict';
/* world-user-worlds.js — 3D realm host seam for Shaddai Worlds (user-created worlds).
 * Consumes the realm handoff payload (GET /api/worlds-tab/worlds/:id/realm: grid +
 * seed + spawn + biome legend + features) and grows it as a real island in the realm:
 * displaced vertex-colored terrain, water, bridges where paths cross rivers, trees,
 * village houses, and stamp structures (campfire / windmill / tent / lighthouse).
 * Ticket-gated entry is honored: the payload only exists for walk-access holders;
 * a 402 answer is surfaced, never bypassed.
 *
 *   var plan = WorldUserWorlds.planWorld(realm);            // pure, deterministic
 *   var built = WorldUserWorlds.build(THREE, realm, { origin:{x,z}, baseY, unitsPerMeter });
 *   built.heightAt(x, z) -> island ground height or null outside the island
 *   WorldUserWorlds.fetchRealm(id, { userId }) -> { ok, realm } | { ok:false, status, error, quote }
 * Original code and geometry only. No balance numbers live here.
 */
(function (root) {
  var HEIGHT_SCALE_M = 1.4;      // metres of relief per biome height step
  var DECK_M = 0.35;             // bridge deck height above the island base, metres
  var WATER_DROP_M = 0.6;        // water surface below the island base, metres
  var BIOME_COLORS = {
    meadow: 0x58b368, forest: 0x2e7d46, flowers: 0x7ec850, water: 0x3a9ad9,
    sand: 0xe6cf8a, hills: 0x8a9a5b, mountain: 0x9aa3ad, path: 0xc2a878, village: 0xb5654d
  };
  function seeded(seed) { var s = (seed >>> 0) || 1; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // Bridges: path cells crossing water (same rule as the server growFeatures).
  function findBridges(grid, W, H) {
    function at(x, y) { return (x < 0 || y < 0 || x >= W || y >= H) ? -1 : Number(grid[y * W + x]); }
    var out = [];
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
      if (at(x, y) !== 7) continue;
      var crossH = at(x - 1, y) === 3 && at(x + 1, y) === 3;
      var crossV = at(x, y - 1) === 3 && at(x, y + 1) === 3;
      var waterN = [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].filter(function (v) { return v === 3; }).length;
      if (crossH || crossV || waterN >= 2) out.push({ x: x, y: y, axis: crossV && !crossH ? 'v' : 'h' });
    }
    return out;
  }

  // Deterministic world plan from a realm handoff payload. All coordinates are
  // local metres with the origin at the grid centre.
  function planWorld(realm) {
    var W = realm.gridW, H = realm.gridH, cell = realm.cellMeters || 4;
    var legend = {};
    (realm.biomeLegend || []).forEach(function (b) { legend[b.ink] = b; });
    var rawH = [], biomes = [];
    for (var i = 0; i < W * H; i++) {
      var ink = Number(realm.grid[i]);
      var b = legend[ink] || { biome: 'meadow', height: 0 };
      biomes.push(b.biome); rawH.push(b.height);
    }
    // Gentle 3x3 smoothing so biome steps read as slopes; water stays below 0.
    var heights = rawH.map(function (h, idx) {
      var x = idx % W, y = Math.floor(idx / W), sum = 0, n = 0;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        sum += rawH[ny * W + nx]; n++;
      }
      var s = h * 0.55 + (sum / n) * 0.45; // keep peaks/peaks present, slopes stay gentle
      return biomes[idx] === 'water' ? Math.min(s, -0.55) : Math.max(s, biomes[idx] === 'sand' ? -0.1 : 0);
    });
    var bridges = findBridges(realm.grid, W, H); // same rule as the server growFeatures
    var bridgeSet = {};
    bridges.forEach(function (b) { bridgeSet[b.y * W + b.x] = true; });
    var rnd = seeded(realm.seed || 1);
    var trees = [], houses = [], flowers = [];
    function local(cx, cy) { return { x: (cx - (W - 1) / 2) * cell, z: (cy - (H - 1) / 2) * cell }; }
    for (var y2 = 0; y2 < H; y2++) for (var x2 = 0; x2 < W; x2++) {
      var biome = biomes[y2 * W + x2], c = local(x2, y2);
      if (biome === 'forest') {
        var nT = 2 + Math.floor(rnd() * 3);
        for (var t = 0; t < nT; t++) trees.push({ x: c.x + (rnd() - 0.5) * cell * 0.7, z: c.z + (rnd() - 0.5) * cell * 0.7, s: 0.8 + rnd() * 0.7, autumn: rnd() > 0.82 });
      } else if (biome === 'village') {
        houses.push({ x: c.x + (rnd() - 0.5) * cell * 0.3, z: c.z + (rnd() - 0.5) * cell * 0.3, rot: Math.floor(rnd() * 4) * Math.PI / 2, s: 0.85 + rnd() * 0.4 });
      } else if (biome === 'flowers') {
        flowers.push({ x: c.x + (rnd() - 0.5) * cell * 0.8, z: c.z + (rnd() - 0.5) * cell * 0.8, hue: rnd() });
      }
    }
    var spawnCell = realm.spawn || { x: Math.floor(W / 2), y: Math.floor(H / 2) };
    var spawn = local(spawnCell.x, spawnCell.y);
    function heightAtLocal(lx, lz) {
      var fx = lx / cell + (W - 1) / 2, fy = lz / cell + (H - 1) / 2;
      if (fx < -0.5 || fy < -0.5 || fx > W - 0.5 || fy > H - 0.5) return null;
      var x0 = clamp(Math.floor(fx), 0, W - 1), y0 = clamp(Math.floor(fy), 0, H - 1);
      var x1 = clamp(x0 + 1, 0, W - 1), y1 = clamp(y0 + 1, 0, H - 1);
      var tx = clamp(fx - x0, 0, 1), ty = clamp(fy - y0, 0, 1);
      var h = heights[y0 * W + x0] * (1 - tx) * (1 - ty) + heights[y0 * W + x1] * tx * (1 - ty) +
              heights[y1 * W + x0] * (1 - tx) * ty + heights[y1 * W + x1] * tx * ty;
      var cellIdx = clamp(Math.round(fy), 0, H - 1) * W + clamp(Math.round(fx), 0, W - 1);
      if (bridgeSet[cellIdx]) return Math.max(h * HEIGHT_SCALE_M, DECK_M);
      return h * HEIGHT_SCALE_M;
    }
    return {
      W: W, H: H, cell: cell, biomes: biomes, heights: heights, bridges: bridges,
      trees: trees, houses: houses, flowers: flowers, spawn: spawn, spawnCell: spawnCell,
      widthM: W * cell, depthM: H * cell, heightAtLocal: heightAtLocal,
      stamps: realm.stamps || [], seed: realm.seed || 1
    };
  }

  function build(THREE, realm, opts) {
    opts = opts || {};
    var U = opts.unitsPerMeter || 1;
    var origin = opts.origin || { x: 0, z: 0 };
    var baseY = opts.baseY || 0;
    var plan = planWorld(realm);
    var group = new THREE.Group();
    group.name = 'user-world-' + (realm.worldId || 'world');
    group.position.set(origin.x, baseY, origin.z);

    // Terrain: displaced plane, vertex colours by biome.
    var segX = plan.W - 1, segY = plan.H - 1;
    var geo = new THREE.PlaneGeometry(plan.widthM * U, plan.depthM * U, segX, segY);
    geo.rotateX(-Math.PI / 2);
    var pos = geo.attributes.position;
    var colors = new Float32Array(pos.count * 3);
    var col = new THREE.Color();
    for (var i = 0; i < pos.count; i++) {
      var lx = pos.getX(i) / U, lz = pos.getZ(i) / U;
      var h = plan.heightAtLocal(lx, lz);
      pos.setY(i, (h == null ? -2 : h) * U);
      var cx = clamp(Math.round(lx / plan.cell + (plan.W - 1) / 2), 0, plan.W - 1);
      var cy = clamp(Math.round(lz / plan.cell + (plan.H - 1) / 2), 0, plan.H - 1);
      col.setHex(BIOME_COLORS[plan.biomes[cy * plan.W + cx]] || 0x58b368);
      colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    var terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    terrain.name = 'user-world-terrain';
    group.add(terrain);

    // Island skirt so the island reads as land rising from the sea.
    var skirt = new THREE.Mesh(
      new THREE.BoxGeometry(plan.widthM * U, 6 * U, plan.depthM * U),
      new THREE.MeshLambertMaterial({ color: 0x6b5a43 })
    );
    skirt.position.y = -6.4 * U; skirt.name = 'user-world-skirt'; // top stays below the deepest water bed
    group.add(skirt);

    // Water surface across the island bounds (rivers/lakes sit in the dips).
    var water = new THREE.Mesh(
      new THREE.PlaneGeometry(plan.widthM * U, plan.depthM * U),
      new THREE.MeshLambertMaterial({ color: 0x2f7fc4, transparent: true, opacity: 0.82 })
    );
    water.rotation.x = -Math.PI / 2; water.position.y = -WATER_DROP_M * U; water.name = 'user-world-water';
    group.add(water);

    function groundY(lx, lz) { var h = plan.heightAtLocal(lx, lz); return (h == null ? 0 : h) * U; }
    var dummy = new THREE.Object3D();

    // Trees: instanced trunks + canopies.
    if (plan.trees.length) {
      var trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14 * U, 0.2 * U, 1.2 * U, 5), new THREE.MeshLambertMaterial({ color: 0x6b4a2f }), plan.trees.length);
      var canopy = new THREE.InstancedMesh(new THREE.ConeGeometry(1.15 * U, 2.6 * U, 7), new THREE.MeshLambertMaterial({ color: 0xffffff }), plan.trees.length);
      plan.trees.forEach(function (t, ti) {
        var gy = groundY(t.x, t.z);
        dummy.position.set(t.x * U, gy + 0.6 * U * t.s, t.z * U); dummy.scale.setScalar(t.s); dummy.rotation.set(0, ti * 1.7, 0); dummy.updateMatrix();
        trunk.setMatrixAt(ti, dummy.matrix);
        dummy.position.y = gy + (1.2 + 1.3) * U * t.s; dummy.updateMatrix();
        canopy.setMatrixAt(ti, dummy.matrix);
        canopy.setColorAt(ti, col.setHex(t.autumn ? 0xc96f2e : 0x256b3a));
      });
      trunk.name = 'user-world-trunks'; canopy.name = 'user-world-canopies';
      group.add(trunk); group.add(canopy);
    }

    // Village houses: instanced walls + roofs.
    if (plan.houses.length) {
      var walls = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4 * U, 1.8 * U, 2.2 * U), new THREE.MeshLambertMaterial({ color: 0xe8dcc4 }), plan.houses.length);
      var roofs = new THREE.InstancedMesh(new THREE.ConeGeometry(2.1 * U, 1.3 * U, 4), new THREE.MeshLambertMaterial({ color: 0x8a4a38 }), plan.houses.length);
      plan.houses.forEach(function (hh, hi) {
        var gy = groundY(hh.x, hh.z);
        dummy.position.set(hh.x * U, gy + 0.9 * U * hh.s, hh.z * U); dummy.scale.setScalar(hh.s); dummy.rotation.set(0, hh.rot + Math.PI / 4, 0); dummy.updateMatrix();
        walls.setMatrixAt(hi, dummy.matrix);
        dummy.position.y = gy + (1.8 + 0.65) * U * hh.s; dummy.updateMatrix();
        roofs.setMatrixAt(hi, dummy.matrix);
      });
      walls.name = 'user-world-houses'; roofs.name = 'user-world-roofs';
      group.add(walls); group.add(roofs);
    }

    // Flower patches: small instanced blooms.
    if (plan.flowers.length) {
      var blooms = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22 * U, 6, 5), new THREE.MeshLambertMaterial({ color: 0xffffff }), plan.flowers.length);
      var palette = [0xff7eb6, 0xffd166, 0xc77dff, 0xffffff];
      plan.flowers.forEach(function (f, fi) {
        dummy.position.set(f.x * U, groundY(f.x, f.z) + 0.25 * U, f.z * U); dummy.scale.setScalar(1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
        blooms.setMatrixAt(fi, dummy.matrix);
        blooms.setColorAt(fi, col.setHex(palette[Math.floor(f.hue * 4) % 4]));
      });
      blooms.name = 'user-world-flowers';
      group.add(blooms);
    }

    // Bridges: plank decks over water at bridge cells.
    plan.bridges.forEach(function (b) {
      var lx = (b.x - (plan.W - 1) / 2) * plan.cell, lz = (b.y - (plan.H - 1) / 2) * plan.cell;
      var deck = new THREE.Mesh(new THREE.BoxGeometry(plan.cell * U, 0.22 * U, plan.cell * U), new THREE.MeshLambertMaterial({ color: 0xa98f62 }));
      deck.position.set(lx * U, DECK_M * U, lz * U); deck.name = 'user-world-bridge';
      group.add(deck);
    });

    // Stamp structures.
    plan.stamps.forEach(function (s) {
      var lx = (s.x - (plan.W - 1) / 2) * plan.cell, lz = (s.y - (plan.H - 1) / 2) * plan.cell;
      var gy = groundY(lx, lz);
      var g = new THREE.Group(); g.position.set(lx * U, gy, lz * U); g.name = 'user-world-stamp-' + s.kind;
      if (s.kind === 'campfire') {
        for (var li = 0; li < 3; li++) {
          var log = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * U, 0.09 * U, 1.1 * U, 5), new THREE.MeshLambertMaterial({ color: 0x6b4a2f }));
          log.rotation.z = Math.PI / 2; log.rotation.y = li * Math.PI / 3; log.position.y = 0.1 * U; g.add(log);
        }
        var flame = new THREE.Mesh(new THREE.ConeGeometry(0.42 * U, 1.1 * U, 7), new THREE.MeshLambertMaterial({ color: 0xe07b39, emissive: 0xb34d12 }));
        flame.position.y = 0.65 * U; g.add(flame);
      } else if (s.kind === 'windmill') {
        var tower = new THREE.Mesh(new THREE.CylinderGeometry(0.7 * U, 1.1 * U, 4.4 * U, 8), new THREE.MeshLambertMaterial({ color: 0xe8dcc4 }));
        tower.position.y = 2.2 * U; g.add(tower);
        for (var bi = 0; bi < 4; bi++) {
          var blade = new THREE.Mesh(new THREE.BoxGeometry(0.32 * U, 2.6 * U, 0.06 * U), new THREE.MeshLambertMaterial({ color: 0x7fb3d5 }));
          var a = bi * Math.PI / 2 + 0.5;
          blade.position.set(Math.cos(a) * 1.3 * U, 4.4 * U + Math.sin(a) * 1.3 * U, 0.85 * U);
          blade.rotation.z = a + Math.PI / 2; g.add(blade);
        }
      } else if (s.kind === 'tent') {
        var tent = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 1.5 * U, 2.6 * U, 3, 1), new THREE.MeshLambertMaterial({ color: 0x3f8f57 }));
        tent.rotation.z = Math.PI / 2; tent.rotation.y = Math.PI / 2; tent.position.y = 0.75 * U; g.add(tent);
      } else if (s.kind === 'lighthouse') {
        var lh = new THREE.Mesh(new THREE.CylinderGeometry(0.8 * U, 1.1 * U, 5 * U, 10), new THREE.MeshLambertMaterial({ color: 0xe8eefc }));
        lh.position.y = 2.5 * U; g.add(lh);
        var band = new THREE.Mesh(new THREE.CylinderGeometry(0.92 * U, 1.0 * U, 1 * U, 10), new THREE.MeshLambertMaterial({ color: 0xc0392b }));
        band.position.y = 3.4 * U; g.add(band);
        var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.5 * U, 8, 6), new THREE.MeshLambertMaterial({ color: 0xffd98a, emissive: 0xcc9420 }));
        lamp.position.y = 5.3 * U; g.add(lamp);
      }
      group.add(g);
    });

    function heightAt(wx, wz) {
      var lx = (wx - origin.x) / U, lz = (wz - origin.z) / U;
      var h = plan.heightAtLocal(lx, lz);
      return h == null ? null : baseY + h * U;
    }
    return {
      group: group, plan: plan, heightAt: heightAt,
      spawn: { x: origin.x + plan.spawn.x * U, z: origin.z + plan.spawn.z * U },
      bounds: { x: origin.x, z: origin.z, halfW: plan.widthM * U / 2, halfD: plan.depthM * U / 2 },
      waterY: baseY - WATER_DROP_M * U
    };
  }

  // Deterministic open-water spot search on the host terrain: first ring angle
  // whose centre + corners sit below sea level, inside the playable rim.
  function findWaterSpot(heightAt, seaLevel, edgeR, islandR) {
    var radii = [0.5, 0.62, 0.74, 0.38];
    for (var ri = 0; ri < radii.length; ri++) {
      var r = edgeR * radii[ri];
      if (r + islandR > edgeR - 40) continue;
      for (var ai = 0; ai < 24; ai++) {
        var a = ai * Math.PI / 12;
        var x = Math.cos(a) * r, z = Math.sin(a) * r;
        var pts = [[x, z], [x - islandR, z], [x + islandR, z], [x, z - islandR], [x, z + islandR]];
        var ok = pts.every(function (p) { var h = heightAt(p[0], p[1]); return isFinite(h) && h < seaLevel - 1; });
        if (ok) return { x: x, z: z };
      }
    }
    return null;
  }

  function fetchRealm(id, opts) {
    opts = opts || {};
    var f = opts.fetch || (typeof fetch !== 'undefined' ? fetch : null);
    if (!f) return Promise.resolve({ ok: false, status: 0, error: 'NO_FETCH' });
    var headers = {};
    if (opts.userId) headers['x-user-id'] = opts.userId;
    return f('/api/worlds-tab/worlds/' + encodeURIComponent(id) + '/realm', { headers: headers })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, json: j }; }); })
      .then(function (out) {
        if (out.json && out.json.ok) return { ok: true, status: out.status, realm: out.json.realm };
        return { ok: false, status: out.status, error: (out.json && out.json.error) || 'REALM_UNAVAILABLE', quote: out.json && out.json.quote };
      })
      .catch(function (e) { return { ok: false, status: 0, error: 'FETCH_FAILED' }; });
  }

  root.WorldUserWorlds = {
    planWorld: planWorld, build: build, findBridges: findBridges,
    findWaterSpot: findWaterSpot, fetchRealm: fetchRealm,
    HEIGHT_SCALE_M: HEIGHT_SCALE_M, DECK_M: DECK_M
  };
})(typeof window !== 'undefined' ? window : globalThis);
