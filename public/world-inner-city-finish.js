/* world-inner-city-finish.js — INNER CITY FINISH (2026-12-08, Izzo reference:
 * glowing towers, water ring, market stalls, lit gateway arches, tree-lined
 * ring road, warm night lighting — the inner city, NOT the Colosseum).
 *
 *   var fin = window.buildWorldInnerCityFinish({ THREE, scene, heightAt, R, existing });
 *   fin.stats();  fin.dispose();
 *
 * AUDIT (2026-12-08, loop copy): world-agent-wings already builds the centre
 * ring — canal r406–450 in 12 segments, 36 ring stalls + 24 apron stalls,
 * 12 spoke gateway arches, 216 rim beads, 720 wedge trees at r>=640, 168
 * lamps (3,911 meshes). The weakest gaps vs the reference: stall roofs are
 * flat slabs, the arch glow is a small r4.5 ring that barely reads, the
 * court ring road (r490) has no tree lining, and warm lamp density on the
 * ring is sparse. Remote main has NO world-agent-wings at all, so this
 * module is self-contained: when the agent-wings build is present
 * (existing:true / window.__agentWings) it adds ONLY the polish layer;
 * when absent it also lays the canal water, stall bodies and arch pylons
 * at the same plan positions, so the ring still reads whole.
 *
 * Everything is instanced or single meshes: <=12 added draw calls.
 * Positions derive from the same plan math as world-agent-wings
 * (R=260 default, canal R+146..R+190, court ring R+230, 12 connectors
 * offset 0.13 rad, stalls at canal rOut+22). Deterministic seeded jitter,
 * no Math.random. No colliders, no economy, no plot state. ?innercity=0
 * in the host disables.
 */
(function (root) {
  'use strict';

  var CONNECTORS = 12, OFFSET = 0.13;
  var CANOPY_TONES = [0xd94f30, 0x35a35c, 0xe8b84a, 0x22b8a8, 0x9e5ac9, 0xd97a2e];

  function plan(R) {
    R = (typeof R === 'number' && isFinite(R) && R > 0) ? R : 260;
    var canal = { rIn: R + 146, rOut: R + 190 };
    var ringR = R + 230;
    var stalls = [], apronStalls = [], arches = [];
    for (var w = 0; w < CONNECTORS; w++) {
      var ca = w / CONNECTORS * Math.PI * 2 + OFFSET;
      var a0 = ca + 0.055, a1 = ca + Math.PI * 2 / CONNECTORS - 0.055;
      var mid = (a0 + a1) / 2;
      [-0.11, 0, 0.11].forEach(function (off, si) {
        stalls.push({ a: mid + off, r: canal.rOut + 22, w: 22, h: 7, d: 12, tone: (w + si) % CANOPY_TONES.length });
      });
      [-0.06, 0.06].forEach(function (off, si2) {
        apronStalls.push({ a: mid + off, r: canal.rIn - 52, w: 30, h: 9, d: 16, tone: (w + si2 + 1) % CANOPY_TONES.length });
      });
      arches.push({ a: ca, r: canal.rOut + 16 });
    }
    return { R: R, canal: canal, ringR: ringR, connectors: CONNECTORS, offset: OFFSET,
      stalls: stalls, apronStalls: apronStalls, arches: arches };
  }

  // Angular distance to the nearest spoke connector (roads stay clear).
  function spokeDist(a) {
    var step = Math.PI * 2 / CONNECTORS;
    var rel = ((a - OFFSET) % step + step) % step;
    return Math.min(rel, step - rel);
  }

  function build(opts) {
    opts = opts || {};
    var THREE = opts.THREE || root.THREE;
    var scene = opts.scene;
    if (!THREE || !scene || !scene.add) return null;
    var heightAt = typeof opts.heightAt === 'function' ? opts.heightAt : function () { return 0; };
    var existing = opts.existing != null ? !!opts.existing
      : !!(root.window && root.window.__agentWings);
    var P = plan(opts.R);
    var group = new THREE.Group(); group.name = 'inner-city-finish';
    var counts = { trees: 0, lamps: 0, canopies: 0, archArcs: 0, archLanterns: 0,
      waterGlow: 0, stallBodies: 0, archPylons: 0, canalWater: 0, meshes: 0 };
    var seed = 987654321;
    function rnd() { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }
    function gy(x, z) { try { return heightAt(x, z) || 0; } catch (e) { return 0; } }
    function mat(color, rough, emissive, ei) {
      return new THREE.MeshStandardMaterial({ color: color, roughness: rough == null ? 0.9 : rough,
        metalness: 0, emissive: emissive == null ? 0x000000 : emissive, emissiveIntensity: ei || 0 });
    }
    function add(m) { m.frustumCulled = false; group.add(m); counts.meshes++; return m; }
    var dummy = new THREE.Object3D();
    function instanced(geo, material, spots, name, place) {
      if (!spots.length) return null;
      var im = new THREE.InstancedMesh(geo, material, spots.length);
      im.name = name;
      spots.forEach(function (s, i) { place(s, i); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
      im.instanceMatrix.needsUpdate = true;
      return add(im);
    }

    // ── Tree-lined ring road: outer row r=ringR+32, inner row r=ringR-34
    // (between canal rim and road, clear of the stall line at rOut+22),
    // both skipping spoke crossings. Reference: dense dark-green mass
    // hugging the ring road, warm lamps inside it.
    var treeSpots = [];
    for (var ta = 0; ta < Math.PI * 2; ta += 0.052) {
      if (spokeDist(ta) < 0.045) continue;
      treeSpots.push({ a: ta + (rnd() - 0.5) * 0.02, r: P.ringR + 32 + (rnd() - 0.5) * 10, s: 1.15 + rnd() * 0.7 });
    }
    for (var tb = 0.026; tb < Math.PI * 2; tb += 0.068) {
      if (spokeDist(tb) < 0.05) continue;
      var nearStall = P.stalls.some(function (s) { return Math.abs(((tb - s.a + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.035; });
      if (nearStall) continue;
      treeSpots.push({ a: tb, r: P.ringR - 34, s: 0.85 + rnd() * 0.45 });
    }
    counts.trees = treeSpots.length;
    instanced(new THREE.CylinderGeometry(0.7, 1.0, 7, 6), mat(0x4a3421, 0.95), treeSpots,
      'inner-city-ring-tree-trunk', function (s) {
        var x = Math.cos(s.a) * s.r, z = Math.sin(s.a) * s.r;
        dummy.position.set(x, gy(x, z) + 3.5 * s.s, z); dummy.rotation.set(0, 0, 0);
        dummy.scale.set(s.s, s.s, s.s);
      });
    var canopyIM = instanced(new THREE.IcosahedronGeometry(6.4, 1),
      mat(0xffffff, 0.95, 0x0d2b16, 0.35), treeSpots, 'inner-city-ring-tree-canopy', function (s) {
        var x = Math.cos(s.a) * s.r, z = Math.sin(s.a) * s.r;
        dummy.position.set(x, gy(x, z) + (7 + 4.6) * s.s, z);
        dummy.rotation.set(0, s.a * 7, 0); dummy.scale.set(s.s, s.s * 0.82, s.s);
      });
    if (canopyIM && canopyIM.setColorAt) {
      var greens = [0x1e4d2a, 0x27633a, 0x173d22, 0x2f7040];
      treeSpots.forEach(function (s, i) { canopyIM.setColorAt(i, new THREE.Color(greens[i % greens.length])); });
      if (canopyIM.instanceColor) canopyIM.instanceColor.needsUpdate = true;
    }

    // ── Warm lamps along both edges of the ring road, alternating.
    var lampSpots = [];
    for (var la = 0.02, li = 0; la < Math.PI * 2; la += 0.085, li++) {
      if (spokeDist(la) < 0.04) continue;
      lampSpots.push({ a: la, r: P.ringR + (li % 2 ? 19 : -19) });
    }
    counts.lamps = lampSpots.length;
    instanced(new THREE.CylinderGeometry(0.32, 0.45, 11, 6), mat(0x2c3342, 0.9), lampSpots,
      'inner-city-ring-lamp-post', function (s) {
        var x = Math.cos(s.a) * s.r, z = Math.sin(s.a) * s.r;
        dummy.position.set(x, gy(x, z) + 5.5, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      });
    instanced(new THREE.SphereGeometry(1.25, 10, 8), mat(0xffe9a8, 0.35, 0xffc46b, 1.25), lampSpots,
      'inner-city-ring-lamp-globe', function (s) {
        var x = Math.cos(s.a) * s.r, z = Math.sin(s.a) * s.r;
        dummy.position.set(x, gy(x, z) + 11.8, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      });

    // ── Pitched stall canopies over the flat slab roofs (reference:
    // coloured pitched market canopies, red/green/gold/teal). A 4-sided
    // cone squashed to the stall footprint reads as a pitched canopy.
    var allStalls = P.stalls.concat(P.apronStalls);
    counts.canopies = allStalls.length;
    var canopyGeo = new THREE.ConeGeometry(0.72, 1, 4, 1);
    canopyGeo.rotateY(Math.PI / 4);
    var canopyMat = mat(0xffffff, 0.85, 0x2a1c0c, 0.55); canopyMat.flatShading = true;
    var stallCanopyIM = instanced(canopyGeo, canopyMat, allStalls,
      'inner-city-stall-canopy', function (s) {
        var x = Math.cos(s.a) * s.r, z = Math.sin(s.a) * s.r;
        dummy.position.set(x, gy(x, z) + s.h + 6.0, z);
        dummy.rotation.set(0, -s.a + Math.PI / 2, 0);
        dummy.scale.set(s.w + 7, 8.6, s.d + 7);
      });
    if (stallCanopyIM && stallCanopyIM.setColorAt) {
      allStalls.forEach(function (s, i) { stallCanopyIM.setColorAt(i, new THREE.Color(CANOPY_TONES[s.tone])); });
      if (stallCanopyIM.instanceColor) stallCanopyIM.instanceColor.needsUpdate = true;
    }

    // ── Lit gateway arcs: a full gold half-arch over each spoke gate
    // (existing pylons are 22 tall, beam at 21; the arc crowns them),
    // plus three hanging warm lanterns under each arc.
    counts.archArcs = P.arches.length;
    var arcGeo = new THREE.TorusGeometry(11.5, 0.65, 8, 28, Math.PI);
    instanced(arcGeo, mat(0xe8c45c, 0.45, 0xe8c45c, 0.85), P.arches,
      'inner-city-gateway-arc', function (s) {
        var x = Math.cos(s.a) * s.r, z = Math.sin(s.a) * s.r;
        dummy.position.set(x, gy(x, z) + 21.5, z);
        dummy.rotation.set(0, -s.a + Math.PI / 2, 0); dummy.scale.set(1, 1, 1);
      });
    var hangSpots = [];
    P.arches.forEach(function (s) {
      [-6.5, 0, 6.5].forEach(function (off) {
        var tx = -Math.sin(s.a), tz = Math.cos(s.a);
        hangSpots.push({ x: Math.cos(s.a) * s.r + tx * off, z: Math.sin(s.a) * s.r + tz * off,
          y: 21.5 + Math.sqrt(Math.max(0, 11.5 * 11.5 - off * off)) - 2.4 });
      });
    });
    counts.archLanterns = hangSpots.length;
    instanced(new THREE.SphereGeometry(0.95, 10, 8), mat(0xffe9a8, 0.35, 0xffc46b, 1.3), hangSpots,
      'inner-city-gateway-lantern', function (s) {
        dummy.position.set(s.x, gy(s.x, s.z) + s.y, s.z);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
      });

    // ── Water-ring readability: emissive teal glow bands hugging both
    // banks + a faint mid-channel sheen, so the ring reads as lit water
    // at night from oblique and level views alike.
    [[P.canal.rIn + 2, P.canal.rIn + 5, 0.34], [P.canal.rOut - 5, P.canal.rOut - 2, 0.34],
     [(P.canal.rIn + P.canal.rOut) / 2 - 3, (P.canal.rIn + P.canal.rOut) / 2 + 3, 0.16]
    ].forEach(function (band) {
      var m = new THREE.Mesh(new THREE.RingGeometry(band[0], band[1], 128),
        mat(0x0e5a66, 0.25, 0x1fd6c4, band[2]));
      m.material.side = THREE.DoubleSide;
      m.rotation.x = -Math.PI / 2; m.position.y = gy(P.canal.rIn, 0) + 0.62;
      m.name = 'inner-city-water-glow'; add(m); counts.waterGlow++;
    });

    // ── Standalone mode (no agent-wings build on this surface, e.g.
    // remote main): lay the canal water, stall bodies and arch pylons at
    // the same plan positions so the finish ring is whole, not floating.
    if (!existing) {
      var water = new THREE.Mesh(new THREE.RingGeometry(P.canal.rIn, P.canal.rOut, 128),
        mat(0x0b4a5a, 0.12, 0x083f4d, 0.6));
      water.material.side = THREE.DoubleSide;
      water.rotation.x = -Math.PI / 2; water.position.y = gy(P.canal.rIn, 0) + 0.46;
      water.name = 'inner-city-canal-water'; add(water); counts.canalWater = 1;
      counts.stallBodies = allStalls.length;
      instanced(new THREE.BoxGeometry(1, 1, 1), mat(0x8a5a33, 0.9, 0xff9a3c, 0.14), allStalls,
        'inner-city-stall-body', function (s) {
          var x = Math.cos(s.a) * s.r, z = Math.sin(s.a) * s.r;
          dummy.position.set(x, gy(x, z) + s.h / 2, z);
          dummy.rotation.set(0, -s.a + Math.PI / 2, 0); dummy.scale.set(s.w, s.h, s.d);
        });
      var pylonSpots = [];
      P.arches.forEach(function (s) {
        [-1, 1].forEach(function (side) {
          var tx = -Math.sin(s.a), tz = Math.cos(s.a);
          pylonSpots.push({ x: Math.cos(s.a) * s.r + tx * side * 11,
            z: Math.sin(s.a) * s.r + tz * side * 11, a: s.a });
        });
      });
      counts.archPylons = pylonSpots.length;
      instanced(new THREE.BoxGeometry(3.4, 22, 3.4), mat(0x39414f, 0.9), pylonSpots,
        'inner-city-gateway-pylon', function (s) {
          dummy.position.set(s.x, gy(s.x, s.z) + 11, s.z);
          dummy.rotation.set(0, -s.a, 0); dummy.scale.set(1, 1, 1);
        });
      instanced(new THREE.BoxGeometry(26, 2.2, 3), mat(0x39414f, 0.9, 0xe8c45c, 0.18), P.arches,
        'inner-city-gateway-beam', function (s) {
          var x = Math.cos(s.a) * s.r, z = Math.sin(s.a) * s.r;
          dummy.position.set(x, gy(x, z) + 21, z);
          dummy.rotation.set(0, -s.a + Math.PI / 2, 0); dummy.scale.set(1, 1, 1);
        });
    }

    scene.add(group);
    var api = {
      plan: P, group: group, existing: existing,
      stats: function () {
        return { mode: existing ? 'polish-over-agent-wings' : 'standalone',
          trees: counts.trees, lamps: counts.lamps, canopies: counts.canopies,
          archArcs: counts.archArcs, archLanterns: counts.archLanterns,
          waterGlow: counts.waterGlow, stallBodies: counts.stallBodies,
          archPylons: counts.archPylons, canalWater: counts.canalWater,
          drawCalls: counts.meshes };
      },
      dispose: function () {
        group.traverse(function (o) {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
        if (group.parent) group.parent.remove(group);
      }
    };
    if (root.window) root.window.__innerCityFinish = api;
    return api;
  }

  var api = { plan: plan, spokeDist: spokeDist, buildWorldInnerCityFinish: build,
    CANOPY_TONES: CANOPY_TONES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.WorldInnerCityFinish = api;
  root.buildWorldInnerCityFinish = build;
})(typeof window !== 'undefined' ? window : globalThis);
