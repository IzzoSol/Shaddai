/* world-ambient-life.js — living realm dynamics (Israel, 2026-11-30:
 * "NPC hover cars and NPCs walking along the roads and just cool dynamics").
 *
 *   - NPC hover cars travel the road network (spokes + agent ring), slowing
 *     at junctions, headlights/glow rising at dusk.
 *   - Road walkers stroll the same network on the road edge, pausing at
 *     nodes (stalls, benches, gardens) — townsfolk dressing, never council
 *     characters.
 *   - Dynamics: bird flocks circling the court, festival lanterns on the
 *     court ring, market bustle that swells by day, boats passing on a
 *     water loop, day/night life shifts (fewer walkers at night, more
 *     lantern glow).
 *
 * Pure sim (createSim) is deterministic and testable without THREE; the
 * THREE build is fully instanced (cars, walkers, birds, lanterns) with
 * distance culling. ?ambient=0 disables the host wiring.
 */
(function (root) {
  'use strict';

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function dist(ax, az, bx, bz) { return Math.hypot(bx - ax, bz - az); }
  function yawTo(x, z, tx, tz) { return Math.atan2(tx - x, tz - z); }
  // Deterministic RNG (mulberry32) so sims and tests agree.
  function rng(seed) { var a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* ── road network from WORLD_LAYOUT ─────────────────────────────────── */
  function buildNetwork(layout) {
    var nodes = {}, order = [];
    (layout.sectors || []).forEach(function (s) { nodes[s.code] = { code: s.code, x: +s.pos[0] || 0, z: +s.pos[1] || 0, name: s.name || s.code }; order.push(s.code); });
    var edges = [], seen = {};
    function addEdge(a, b, kind) {
      if (!nodes[a] || !nodes[b] || a === b) return;
      var k = [a, b].sort().join('|'); if (seen[k]) return; seen[k] = true;
      var A = nodes[a], B = nodes[b];
      edges.push({ a: a, b: b, kind: kind || 'spoke', len: dist(A.x, A.z, B.x, B.z) });
    }
    (layout.roads || []).forEach(function (r) { addEdge(r[0], r[1], 'spoke'); });
    // Agent ring: connect the six outer agents in angular order (the inner circle road).
    var outer = order.filter(function (c) { return c !== 'SHADDAI'; }).map(function (c) { return nodes[c]; })
      .sort(function (p, q) { return Math.atan2(p.z, p.x) - Math.atan2(q.z, q.x); });
    for (var i = 0; i < outer.length; i++) addEdge(outer[i].code, outer[(i + 1) % outer.length].code, 'ring');
    var R = outer.length ? dist(0, 0, outer[0].x, outer[0].z) : 340;
    return { nodes: nodes, edges: edges, R: R, courtR: R * 1.27 };
  }

  function edgePoint(net, e, t, lane) {
    var A = net.nodes[e.a], B = net.nodes[e.b];
    var x = A.x + (B.x - A.x) * t, z = A.z + (B.z - A.z) * t;
    if (lane) { var dx = B.x - A.x, dz = B.z - A.z, L = Math.hypot(dx, dz) || 1; x += (-dz / L) * lane; z += (dx / L) * lane; }
    return { x: x, z: z, yaw: yawTo(A.x, A.z, B.x, B.z) };
  }

  /* ── day/night factors: phase 0..1 (0.25 sunrise, 0.5 noon, 0.75 sunset) ── */
  function dayFactors(phase) {
    var sun = Math.sin((phase - 0.25) * Math.PI * 2); // -1..1, peak at noon
    var dusk = clamp(1 - Math.abs(sun) * 2.2, 0, 1);   // peaks near sunrise/sunset
    var night = clamp(-sun * 1.6, 0, 1);
    return {
      sun: sun,
      carLights: clamp(dusk * 0.7 + night, 0, 1),
      lanternGlow: clamp(dusk * 0.8 + night, 0, 1),
      walkerDensity: clamp(0.35 + (sun + 1) * 0.4, 0.3, 1),
      bustle: clamp(0.3 + (sun + 1) * 0.45, 0.3, 1),
      birds: clamp(sun * 1.4, 0, 1)
    };
  }

  /* ── pure sim ───────────────────────────────────────────────────────── */
  function createSim(net, opts) {
    opts = opts || {};
    var rand = rng(opts.seed || 20261130);
    var nCars = opts.cars != null ? opts.cars : 14;
    var nWalkers = opts.walkers != null ? opts.walkers : 36;
    var nBirds = opts.birds != null ? opts.birds : 24;
    var JUNCTION_SLOW = 60; // world units from a node where cars ease off
    var cars = [], walkers = [], birds = [], boats = [];
    var i, e;
    for (i = 0; i < nCars && net.edges.length; i++) {
      e = net.edges[Math.floor(rand() * net.edges.length)];
      cars.push({ edge: e, t: rand(), dir: rand() < 0.5 ? 1 : -1, speed: 26 + rand() * 14, lane: 7, hue: Math.floor(rand() * 8), x: 0, z: 0, yaw: 0, speedNow: 0 });
    }
    var pauseKinds = ['stall', 'bench', 'garden', 'chat'];
    for (i = 0; i < nWalkers && net.edges.length; i++) {
      e = net.edges[Math.floor(rand() * net.edges.length)];
      walkers.push({ edge: e, t: rand(), dir: rand() < 0.5 ? 1 : -1, speed: 4.2 + rand() * 2.2, lane: (rand() < 0.5 ? -1 : 1) * (13 + rand() * 4), pause: 0, pauseKind: null, ph: rand() * 6.28, x: 0, z: 0, yaw: 0, moving: true });
    }
    for (i = 0; i < nBirds; i++) birds.push({ ang: rand() * 6.28, rad: net.courtR * (0.5 + rand() * 0.9), h: 90 + rand() * 70, sp: 0.05 + rand() * 0.06, ph: rand() * 6.28, x: 0, z: 0, y: 0 });
    for (i = 0; i < 3; i++) boats.push({ ang: i * 2.1, rad: net.R * 1.9, sp: 0.012 + i * 0.004, x: 0, z: 0, yaw: 0 });

    function junctionFactor(car) {
      var A = net.nodes[car.edge.a], B = net.nodes[car.edge.b];
      var dEnd = Math.min(dist(car.x, car.z, A.x, A.z), dist(car.x, car.z, B.x, B.z));
      return dEnd >= JUNCTION_SLOW ? 1 : 0.35 + 0.65 * (dEnd / JUNCTION_SLOW);
    }
    function nextEdge(fromCode, avoid) {
      var cands = net.edges.filter(function (ed) { return (ed.a === fromCode || ed.b === fromCode) && ed !== avoid; });
      if (!cands.length) cands = net.edges.filter(function (ed) { return ed.a === fromCode || ed.b === fromCode; });
      return cands.length ? cands[Math.floor(rand() * cands.length)] : avoid;
    }
    function step(dt, phase) {
      var f = dayFactors(phase == null ? 0.5 : phase);
      cars.forEach(function (c) {
        var p = edgePoint(net, c.edge, c.t, c.lane * c.dir); c.x = p.x; c.z = p.z;
        c.speedNow = c.speed * junctionFactor(c);
        c.t += (c.speedNow * dt / (c.edge.len || 1)) * c.dir;
        if (c.t > 1 || c.t < 0) { var at = c.t > 1 ? c.edge.b : c.edge.a; var ne = nextEdge(at, c.edge); c.edge = ne; c.dir = ne.a === at ? 1 : -1; c.t = c.dir > 0 ? 0 : 1; }
        var q = edgePoint(net, c.edge, c.t, c.lane * c.dir); c.x = q.x; c.z = q.z; c.yaw = q.yaw + (c.dir < 0 ? Math.PI : 0);
      });
      var activeWalkers = Math.round(walkers.length * f.walkerDensity);
      walkers.forEach(function (w, idx) {
        w.moving = idx < activeWalkers && w.pause <= 0;
        if (w.pause > 0) w.pause -= dt;
        if (w.moving) {
          w.t += (w.speed * dt / (w.edge.len || 1)) * w.dir;
          if (w.t > 1 || w.t < 0) {
            var at = w.t > 1 ? w.edge.b : w.edge.a;
            if (rand() < 0.55) { w.pause = 3 + rand() * 7; w.pauseKind = pauseKinds[Math.floor(rand() * pauseKinds.length)]; }
            var ne = nextEdge(at, w.edge); w.edge = ne; w.dir = ne.a === at ? 1 : -1; w.t = w.dir > 0 ? 0 : 1;
          }
        }
        var p = edgePoint(net, w.edge, clamp(w.t, 0, 1), w.lane); w.x = p.x; w.z = p.z; w.yaw = p.yaw + (w.dir < 0 ? Math.PI : 0);
      });
      birds.forEach(function (b) { b.ang += b.sp * dt * (0.4 + f.birds); b.x = Math.cos(b.ang) * b.rad; b.z = Math.sin(b.ang) * b.rad; b.y = b.h + Math.sin(b.ang * 3 + b.ph) * 6; });
      boats.forEach(function (bt) { bt.ang += bt.sp * dt; bt.x = Math.cos(bt.ang) * bt.rad; bt.z = Math.sin(bt.ang) * bt.rad; bt.yaw = -bt.ang; });
      return f;
    }
    return { cars: cars, walkers: walkers, birds: birds, boats: boats, step: step, junctionFactor: junctionFactor };
  }

  /* ── THREE build (instanced, distance-culled) ───────────────────────── */
  function build(THREE, scene, opts) {
    opts = opts || {};
    var layout = opts.layout || root.WORLD_LAYOUT;
    var net = buildNetwork(layout);
    var sim = createSim(net, opts);
    var heightAt = opts.heightAt || function () { return 0; };
    var getPlayer = opts.getPlayer || function () { return { pos: { x: 0, z: 0 } }; };
    var SHOW = opts.showDist || 1400;
    var dummy = new THREE.Object3D();
    var CAR_COLORS = [0x27e0ff, 0xe8c45c, 0x34e5b0, 0xc084fc, 0xff5a6e, 0x5fa8ff, 0xff9a3a, 0xe9f4ee];

    // Hover cars: body + cabin + underglow + headlight glow (4 instanced draws).
    var carBody = new THREE.InstancedMesh(new THREE.BoxGeometry(4.6, 1.5, 10).translate(0, 1.4, 0), new THREE.MeshLambertMaterial({ vertexColors: false }), sim.cars.length);
    var carCabin = new THREE.InstancedMesh(new THREE.BoxGeometry(3.6, 1.3, 5).translate(0, 2.6, -0.4), new THREE.MeshLambertMaterial({ color: 0x18222e }), sim.cars.length);
    var carGlow = new THREE.InstancedMesh(new THREE.PlaneGeometry(6, 12).rotateX(-Math.PI / 2).translate(0, 0.25, 0), new THREE.MeshBasicMaterial({ color: 0x66ffe0, transparent: true, opacity: 0.35, depthWrite: false }), sim.cars.length);
    var carLight = new THREE.InstancedMesh(new THREE.SphereGeometry(0.55, 6, 5).translate(0, 1.6, 5.2), new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0 }), sim.cars.length);
    var col = new THREE.Color();
    sim.cars.forEach(function (c, i) { carBody.setColorAt(i, col.setHex(CAR_COLORS[c.hue % CAR_COLORS.length])); });
    [carBody, carCabin, carGlow, carLight].forEach(function (m) { m.frustumCulled = false; scene.add(m); });

    // Road walkers: torso + head + legs swing via matrix composition (3 draws).
    var wTorso = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.62, 1.1, 3, 8).translate(0, 3.4, 0), new THREE.MeshLambertMaterial({}), sim.walkers.length);
    var wHead = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 8, 6).translate(0, 5.1, 0), new THREE.MeshLambertMaterial({ color: 0xe8c9a8 }), sim.walkers.length);
    var wLegs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.24, 2.6, 6).translate(0, 1.3, 0), new THREE.MeshLambertMaterial({ color: 0x2a2f3a }), sim.walkers.length);
    var WALK_COLORS = [0x27e0ff, 0xe8c45c, 0x34e5b0, 0xc084fc, 0xff5a6e, 0xff9a3a, 0xe9f4ee, 0x8fa3b8];
    sim.walkers.forEach(function (w, i) { wTorso.setColorAt(i, col.setHex(WALK_COLORS[i % WALK_COLORS.length])); });
    [wTorso, wHead, wLegs].forEach(function (m) { m.frustumCulled = false; scene.add(m); });

    // Birds: simple two-wing instanced silhouettes.
    var birdMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(1.1, 3.4, 4).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x22303e }), sim.birds.length);
    birdMesh.frustumCulled = false; scene.add(birdMesh);

    // Boats on the water ring (2026-12-02: sim boats existed but were never rendered): hull + bow + sail + wake ring, bobbing on the water level.
    var WATER_Y = opts.waterY != null ? opts.waterY : 2 * (7 / 1.8);
    var boatHull = new THREE.InstancedMesh(new THREE.BoxGeometry(3.4, 1.6, 9).translate(0, 0.4, 0), new THREE.MeshLambertMaterial({ color: 0x6b4a2f }), sim.boats.length);
    var boatBow = new THREE.InstancedMesh(new THREE.ConeGeometry(1.7, 3.2, 4).rotateX(Math.PI / 2).rotateY(Math.PI / 4).translate(0, 0.4, 6), new THREE.MeshLambertMaterial({ color: 0x5d3f28 }), sim.boats.length);
    var boatSail = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.6, 5.2).translate(0, 4.2, 0.4), new THREE.MeshLambertMaterial({ color: 0xe9f4ee, side: THREE.DoubleSide }), sim.boats.length);
    var boatWake = new THREE.InstancedMesh(new THREE.RingGeometry(2.2, 4.6, 20).rotateX(-Math.PI / 2).translate(0, 0.15, -3), new THREE.MeshBasicMaterial({ color: 0xdff4ff, transparent: true, opacity: 0.35, depthWrite: false }), sim.boats.length);
    [boatHull, boatBow, boatSail, boatWake].forEach(function (m) { m.frustumCulled = false; scene.add(m); });

    // Festival lanterns on the court ring.
    var NL = 48;
    var lantern = new THREE.InstancedMesh(new THREE.SphereGeometry(1.5, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffc46b, transparent: true, opacity: 0.25 }), NL);
    lantern.frustumCulled = false; scene.add(lantern);
    var lanternPos = [];
    for (var li = 0; li < NL; li++) { var la = (li / NL) * Math.PI * 2; lanternPos.push({ x: Math.cos(la) * net.courtR, z: Math.sin(la) * net.courtR }); }

    var t = 0;
    function update(dt, phase) {
      t += dt;
      var f = sim.step(dt, phase);
      var P = (getPlayer() || {}).pos || { x: 0, z: 0 };
      var shownCars = 0, shownWalkers = 0;
      sim.cars.forEach(function (c, i) {
        var near = dist(c.x, c.z, P.x, P.z) < SHOW;
        dummy.position.set(c.x, heightAt(c.x, c.z) + 2.2 + Math.sin(t * 2 + i) * 0.25, c.z);
        dummy.rotation.set(0, c.yaw, 0); dummy.scale.setScalar(near ? 1 : 0.0001); dummy.updateMatrix();
        carBody.setMatrixAt(i, dummy.matrix); carCabin.setMatrixAt(i, dummy.matrix); carGlow.setMatrixAt(i, dummy.matrix); carLight.setMatrixAt(i, dummy.matrix);
        if (near) shownCars++;
      });
      carLight.material.opacity = 0.15 + f.carLights * 0.85;
      carGlow.material.opacity = 0.2 + f.carLights * 0.35;
      sim.walkers.forEach(function (w, i) {
        var near = dist(w.x, w.z, P.x, P.z) < SHOW;
        var bob = w.moving ? Math.abs(Math.sin(t * 6 + w.ph)) * 0.35 : 0;
        dummy.position.set(w.x, heightAt(w.x, w.z) + bob, w.z);
        dummy.rotation.set(0, w.yaw, w.moving ? Math.sin(t * 6 + w.ph) * 0.06 : 0); dummy.scale.setScalar(near ? 1 : 0.0001); dummy.updateMatrix();
        wTorso.setMatrixAt(i, dummy.matrix); wHead.setMatrixAt(i, dummy.matrix); wLegs.setMatrixAt(i, dummy.matrix);
        if (near) shownWalkers++;
      });
      sim.birds.forEach(function (b, i) {
        dummy.position.set(b.x, b.y, b.z); dummy.rotation.set(0, -b.ang, Math.sin(t * 9 + b.ph) * 0.5); dummy.scale.setScalar(f.birds > 0.05 ? 1 : 0.0001); dummy.updateMatrix();
        birdMesh.setMatrixAt(i, dummy.matrix);
      });
      sim.boats.forEach(function (bt, i) {
        var nearB = dist(bt.x, bt.z, P.x, P.z) < SHOW * 1.6;
        // shared wave field (water mechanics pass 2026-12-02): heave/pitch/roll from
        // 4-point surface sampling of the same Gerstner field the water renders;
        // sine bob only as the no-water fallback.
        var bobY = WATER_Y + Math.sin(t * 1.1 + i * 2.1) * 0.35 + Math.sin(t * 0.53 + bt.x * 0.05) * 0.2;
        var pitch = Math.sin(t * 0.9 + i) * 0.03, roll = Math.sin(t * 1.3 + i * 1.7) * 0.045, wakeY = WATER_Y + 0.12;
        if (opts.waterSampleAt) {
          var fx = Math.sin(bt.yaw), fz = Math.cos(bt.yaw), rx = Math.cos(bt.yaw), rz = -Math.sin(bt.yaw), HL = 4.5, HW = 1.7;
          var sC = opts.waterSampleAt(bt.x, bt.z), sB = opts.waterSampleAt(bt.x + fx * HL, bt.z + fz * HL), sS = opts.waterSampleAt(bt.x - fx * HL, bt.z - fz * HL), sP = opts.waterSampleAt(bt.x + rx * HW, bt.z + rz * HW), sT = opts.waterSampleAt(bt.x - rx * HW, bt.z - rz * HW);
          if (sC && sB && sS && sP && sT) {
            bobY = sC.height;
            pitch = Math.atan2(sS.height - sB.height, HL * 2) * 0.85;
            roll = Math.atan2(sP.height - sT.height, HW * 2) * 0.85;
            wakeY = sS.height + 0.12;
          }
        }
        dummy.position.set(bt.x, bobY, bt.z);
        dummy.rotation.set(pitch, bt.yaw, roll);
        dummy.scale.setScalar(nearB ? 1 : 0.0001); dummy.updateMatrix();
        boatHull.setMatrixAt(i, dummy.matrix); boatBow.setMatrixAt(i, dummy.matrix); boatSail.setMatrixAt(i, dummy.matrix);
        dummy.rotation.set(0, bt.yaw, 0); dummy.position.y = wakeY; var wk = 1 + Math.sin(t * 2 + i * 2.4) * 0.18; dummy.scale.set(wk, 1, wk); dummy.updateMatrix();
        boatWake.setMatrixAt(i, dummy.matrix);
      });
      boatWake.material.opacity = 0.25 + 0.12 * Math.sin(t * 1.7);
      lanternPos.forEach(function (lp, i) {
        dummy.position.set(lp.x, heightAt(lp.x, lp.z) + 26 + Math.sin(t * 1.4 + i * 0.7) * 1.2, lp.z);
        dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); lantern.setMatrixAt(i, dummy.matrix);
      });
      lantern.material.opacity = 0.15 + f.lanternGlow * 0.75;
      [carBody, carCabin, carGlow, carLight, wTorso, wHead, wLegs, birdMesh, lantern, boatHull, boatBow, boatSail, boatWake].forEach(function (m) { m.instanceMatrix.needsUpdate = true; });
      return { shownCars: shownCars, shownWalkers: shownWalkers, factors: f };
    }
    function stats() { return { cars: sim.cars.length, walkers: sim.walkers.length, birds: sim.birds.length, boats: sim.boats.length, lanterns: NL, edges: net.edges.length, drawCalls: 13 }; }
    function dispose() { [carBody, carCabin, carGlow, carLight, wTorso, wHead, wLegs, birdMesh, lantern, boatHull, boatBow, boatSail, boatWake].forEach(function (m) { scene.remove(m); }); }
    return { update: update, stats: stats, dispose: dispose, sim: sim, net: net };
  }

  root.WorldAmbientLife = { buildNetwork: buildNetwork, createSim: createSim, dayFactors: dayFactors, edgePoint: edgePoint, build: build };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WorldAmbientLife;
})(typeof window !== 'undefined' ? window : globalThis);
