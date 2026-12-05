/* world-village-npcs.js — living residents for the realm villages (Israel, 2026-11-30:
 * "We have to finish these buildings and NPCS there").
 *
 * Villages (world-realm-homes) had finished, enterable homes but nobody living
 * in them. This module finishes the village read:
 *   - Residents: glow bots (the standard resident body) with roles —
 *     Shopkeeper at the market stall, Worker at the workbench, Gardener at
 *     the garden beds, Villagers strolling door <-> village centre.
 *   - Character-design techniques applied as our own implementation
 *     (character-design roadmap: silhouette + readability at distance):
 *     each role reads at a glance — distinct glow colour, distinct body
 *     kind, a role prop/anchor, and a plain role nameplate. Secondary
 *     motion (work bob, stroll sway, idle breathe) comes from the bot
 *     rig clips + updateGlow, never from stand-in capsules.
 *   - Village finish dressing: market stall, workbench, garden beds,
 *     stepping-stone paths centre -> every door, lantern posts that
 *     brighten at dusk. Homes themselves are untouched (windows/floors/
 *     interiors stay with realm-homes + the real-buildings lane).
 *   - Day/night: villagers stroll by day and settle at their doors at
 *     night; the shopkeeper keeps the stall.
 *
 * Pure sim (createSim) is deterministic and testable without THREE.
 * ?villagenpcs=0 disables the host wiring.
 */
(function (root) {
  'use strict';
  var U = 7 / 1.8;
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function dist(ax, az, bx, bz) { return Math.hypot(bx - ax, bz - az); }
  function rng(seed) { var a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* Role reads: colour + body kind carry the role at distance (silhouette
     first, nameplate second). Kinds alternate scrap/lanky for shape variety. */
  var ROLES = {
    shopkeeper: { label: 'Shopkeeper', kind: 'scrap', eye: 0xffd166, accent: 0xe8c45c },
    worker:     { label: 'Worker',     kind: 'scrap', eye: 0xff9c4a, accent: 0xd4504a },
    gardener:   { label: 'Gardener',   kind: 'lanky', eye: 0x8fd06a, accent: 0x5f9a35 },
    villager:   { label: 'Villager',   kind: 'lanky', eye: 0x7dd8ff, accent: 0x49b8ff }
  };

  function doorOf(h) {
    if (h.spawn && isFinite(h.spawn.x)) return { x: h.spawn.x, z: h.spawn.z };
    var d = 9 * U, yaw = h.yaw || 0;
    return { x: h.x + Math.sin(yaw) * d, z: h.z + Math.cos(yaw) * d };
  }

  /* Cluster placed homes into villages by proximity (villages sit ~170-350
     units from their station, homes within ~110 units of each other). */
  function clusterVillages(homes, threshold) {
    threshold = threshold || 520;
    var parent = homes.map(function (_, i) { return i; });
    function find(i) { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; }
    for (var i = 0; i < homes.length; i++) for (var j = i + 1; j < homes.length; j++) {
      if (dist(homes[i].x, homes[i].z, homes[j].x, homes[j].z) < threshold) parent[find(i)] = find(j);
    }
    var groups = {};
    homes.forEach(function (h, i) { var r = find(i); (groups[r] = groups[r] || []).push(h); });
    return Object.keys(groups).map(function (k, vi) {
      var hs = groups[k], cx = 0, cz = 0;
      hs.forEach(function (h) { cx += h.x; cz += h.z; });
      cx /= hs.length; cz /= hs.length;
      return { id: 'village-' + vi, cx: cx, cz: cz, homes: hs };
    });
  }

  /* ── pure sim ────────────────────────────────────────────────────────── */
  function createSim(homes, opts) {
    opts = opts || {};
    var rand = rng(opts.seed || 20261130);
    var villages = clusterVillages(homes || []);
    var residents = [];
    var SPEED = 7;            // world units/sec while strolling
    var REACH = 4;            // arrival radius

    /* Anchors must sit on open ground, never inside a home footprint:
       spiral out from the wanted point until every home centre is clear. */
    function clearPoint(v, bx, bz, minClear) {
      for (var ring = 0; ring < 10; ring++) {
        for (var s = 0; s < 8; s++) {
          var a = s / 8 * Math.PI * 2 + ring * 0.4, r = ring * 5 * U;
          var x = bx + Math.cos(a) * r, z = bz + Math.sin(a) * r, ok = true;
          for (var i = 0; i < v.homes.length; i++) if (dist(x, z, v.homes[i].x, v.homes[i].z) < minClear) { ok = false; break; }
          if (ok) return { x: x, z: z };
        }
      }
      return { x: bx, z: bz };
    }

    villages.forEach(function (v, vi) {
      var doors = v.homes.map(doorOf);
      v.doors = doors;
      v.stall = clearPoint(v, v.cx, v.cz, 13 * U);
      var h0 = v.homes[0], od = Math.max(1, dist(doors[0].x, doors[0].z, h0.x, h0.z));
      v.bench = clearPoint(v, doors[0].x + (doors[0].x - h0.x) / od * 3 * U, doors[0].z + (doors[0].z - h0.z) / od * 3 * U, 10 * U);
      v.garden = [0, 1, 2].map(function (k) { var a = k * 2.1 + vi; return clearPoint(v, v.cx + Math.cos(a) * 14 * U, v.cz + Math.sin(a) * 14 * U, 11 * U); });
      function add(role, home, anchor) {
        var r = { id: 'vnpc-' + residents.length, role: role, label: ROLES[role].label, village: v.id,
          home: home || null, x: anchor.x, z: anchor.z, yaw: rand() * Math.PI * 2,
          state: 'dwell', t: 1 + rand() * 3, tx: anchor.x, tz: anchor.z, moving: false, ph: rand() * 6.28, spot: 0 };
        residents.push(r); return r;
      }
      add('shopkeeper', v.homes[0], { x: v.stall.x - 1.6 * U, z: v.stall.z });
      add('worker', v.homes[0], v.bench);
      add('gardener', v.homes[v.homes.length - 1], v.garden[0]);
      var nv = Math.min(v.homes.length, 4);
      for (var k = 0; k < nv; k++) add('villager', v.homes[k], doors[k]);
    });

    function nightOf(phase) { var sun = Math.sin(((phase == null ? 0.5 : phase) - 0.25) * Math.PI * 2); return clamp(-sun * 1.6, 0, 1); }

    function update(dt, phase) {
      var night = nightOf(phase);
      residents.forEach(function (r) {
        var v = villages.filter(function (x) { return x.id === r.village; })[0];
        r.t -= dt;
        if (r.state === 'stroll') {
          var d = dist(r.x, r.z, r.tx, r.tz);
          if (d < REACH) { r.state = r.role === 'villager' ? 'dwell' : 'work'; r.t = 3 + rand() * 5; r.moving = false; }
          else {
            var sp = SPEED * (r.role === 'villager' ? (1 - night * 0.4) : 1);
            r.x += (r.tx - r.x) / d * sp * dt; r.z += (r.tz - r.z) / d * sp * dt;
            r.yaw = Math.atan2(r.tx - r.x, r.tz - r.z); r.moving = true;
          }
          return;
        }
        r.moving = false;
        if (r.t > 0) return;
        /* choose the next beat */
        if (r.role === 'shopkeeper') { r.state = 'work'; r.t = 4 + rand() * 4; r.yaw = Math.atan2(v.cx - r.x, v.cz - r.z); }
        else if (r.role === 'worker') {
          if (rand() < 0.3 && night < 0.5) { r.state = 'stroll'; r.tx = v.cx; r.tz = v.cz; }
          else { r.state = 'work'; r.tx = v.bench.x; r.tz = v.bench.z; if (dist(r.x, r.z, r.tx, r.tz) > REACH) r.state = 'stroll'; r.t = 4 + rand() * 5; }
        } else if (r.role === 'gardener') {
          r.spot = (r.spot + 1) % v.garden.length;
          r.state = 'stroll'; r.tx = v.garden[r.spot].x; r.tz = v.garden[r.spot].z;
        } else { /* villager */
          var door = doorOf(r.home);
          if (night > 0.55) { r.state = 'stroll'; r.tx = door.x; r.tz = door.z; r.t = 6; }
          else if (dist(r.x, r.z, v.cx, v.cz) > 30) { r.state = 'stroll'; r.tx = v.cx + (rand() - 0.5) * 16 * U; r.tz = v.cz + (rand() - 0.5) * 16 * U; }
          else { var d2 = v.doors[Math.floor(rand() * v.doors.length)]; r.state = 'stroll'; r.tx = d2.x; r.tz = d2.z; }
          r.t = 3 + rand() * 4;
        }
        if (r.state === 'stroll' && dist(r.x, r.z, r.tx, r.tz) < REACH) { r.state = 'dwell'; r.t = 3 + rand() * 4; }
      });
      return { night: night };
    }
    return { villages: villages, residents: residents, update: update, nightOf: nightOf };
  }

  /* ── THREE build ─────────────────────────────────────────────────────── */
  function build(THREE, scene, opts) {
    opts = opts || {};
    var heightAt = opts.heightAt || function () { return 0; };
    var getPlayer = opts.getPlayer || function () { return null; };
    var sim = createSim(opts.homes || [], opts);
    var group = new THREE.Group(); group.name = 'village-npcs'; scene.add(group);
    var M = function (c, o) { return new THREE.MeshLambertMaterial(Object.assign({ color: c }, o || {})); };
    var wood = M(0xb58a55), woodDk = M(0x7a5530), stone = M(0x8c9088), soil = M(0x4a3a28), leaf = M(0x5f9a35), canopy = M(0x3f7a30);
    var lanternMat = M(0x2a2f36, { emissive: 0xffc477, emissiveIntensity: 0.2 });
    var lanterns = [];

    function box(w, h, d, mat, x, y, z, ry) { var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); if (ry) m.rotation.y = ry; group.add(m); return m; }

    sim.villages.forEach(function (v) {
      var gy = heightAt(v.cx, v.cz);
      /* market stall at the centre — the shopkeeper's anchor */
      box(4.4 * U, 0.25 * U, 2.2 * U, wood, v.stall.x, gy + 1.05 * U, v.stall.z);
      box(4.4 * U, 1.0 * U, 0.25 * U, woodDk, v.stall.x, gy + 0.5 * U, v.stall.z + 1.0 * U);
      [-2.0, 2.0].forEach(function (dx) { box(0.18 * U, 2.6 * U, 0.18 * U, woodDk, v.stall.x + dx * U, gy + 1.3 * U, v.stall.z); });
      box(5.2 * U, 0.16 * U, 3.0 * U, canopy, v.stall.x, gy + 2.7 * U, v.stall.z);
      box(0.9 * U, 0.9 * U, 0.9 * U, wood, v.stall.x + 1.4 * U, gy + 0.45 * U, v.stall.z - 1.8 * U);
      box(0.7 * U, 0.7 * U, 0.7 * U, woodDk, v.stall.x - 1.6 * U, gy + 0.35 * U, v.stall.z - 1.6 * U);
      /* workbench */
      box(2.2 * U, 0.18 * U, 1.0 * U, wood, v.bench.x, heightAt(v.bench.x, v.bench.z) + 0.9 * U, v.bench.z);
      box(0.5 * U, 0.4 * U, 0.5 * U, stone, v.bench.x + 0.5 * U, heightAt(v.bench.x, v.bench.z) + 1.2 * U, v.bench.z);
      /* garden beds */
      v.garden.forEach(function (g) {
        var y = heightAt(g.x, g.z);
        box(3.4 * U, 0.3 * U, 1.6 * U, soil, g.x, y + 0.15 * U, g.z, g.x * 0.01);
        for (var k = -1; k <= 1; k++) { var tuft = new THREE.Mesh(new THREE.ConeGeometry(0.35 * U, 0.8 * U, 6), leaf); tuft.position.set(g.x + k * 1.1 * U, y + 0.65 * U, g.z); group.add(tuft); }
      });
      /* stepping-stone paths centre -> each door + a lantern at each door */
      v.doors.forEach(function (d) {
        var len = dist(v.cx, v.cz, d.x, d.z), n = Math.max(2, Math.floor(len / (2.2 * U)));
        for (var i = 1; i < n; i++) {
          var t = i / n, x = v.cx + (d.x - v.cx) * t, z = v.cz + (d.z - v.cz) * t;
          var s = new THREE.Mesh(new THREE.CylinderGeometry(0.55 * U, 0.65 * U, 0.12 * U, 8), stone);
          s.position.set(x, heightAt(x, z) + 0.06 * U, z); group.add(s);
        }
        var ly = heightAt(d.x, d.z);
        box(0.14 * U, 2.2 * U, 0.14 * U, woodDk, d.x + 1.2 * U, ly + 1.1 * U, d.z);
        var lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22 * U, 10, 8), lanternMat);
        lamp.position.set(d.x + 1.2 * U, ly + 2.35 * U, d.z); group.add(lamp); lanterns.push(lamp);
      });
    });

    /* residents: real glow-bot bodies, role colours, role nameplates */
    function nameplate(text, colorCss) {
      var cv = document.createElement('canvas'); cv.width = 320; cv.height = 80;
      var x = cv.getContext('2d');
      x.fillStyle = 'rgba(8,14,20,0.78)'; x.beginPath(); x.roundRect(6, 10, 308, 60, 18); x.fill();
      x.strokeStyle = colorCss; x.lineWidth = 3; x.stroke();
      x.fillStyle = '#eef6ff'; x.font = '700 34px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(text, 160, 42);
      var tex = new THREE.CanvasTexture(cv);
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
      sp.scale.set(2.6 * U, 0.65 * U, 1); sp.renderOrder = 12; return sp;
    }
    var bodies = sim.residents.map(function (r) {
      var role = ROLES[r.role];
      var bot = root.WorldBotBodies ? root.WorldBotBodies.build(THREE, role.kind, { eye: role.eye, accent: role.accent }) : null;
      var holder = new THREE.Group(); holder.name = 'vnpc-' + r.role;
      var mixer = null, actions = {};
      if (bot) {
        bot.root.scale.setScalar(U * 0.92); holder.add(bot.root);
        if (bot.clips) { mixer = new THREE.AnimationMixer(bot.root); ['idle', 'walk'].forEach(function (c) { if (bot.clips[c]) actions[c] = mixer.clipAction(bot.clips[c]); }); if (actions.idle) actions.idle.play(); }
        if (bot.setExpression) bot.setExpression('happy');
      }
      var plate = nameplate(r.label, '#' + role.accent.toString(16).padStart(6, '0'));
      plate.position.y = 2.35 * U; holder.add(plate);
      group.add(holder);
      return { r: r, bot: bot, holder: holder, mixer: mixer, actions: actions, cur: 'idle' };
    });

    var tAcc = 0;
    function update(dt, phase) {
      tAcc += dt;
      var res = sim.update(dt, phase);
      lanternMat.emissiveIntensity = 0.15 + res.night * 1.5;
      var P = getPlayer(), pp = P && (P.pos || P);
      bodies.forEach(function (b) {
        var r = b.r, y = heightAt(r.x, r.z);
        var bob = r.state === 'work' ? Math.abs(Math.sin(tAcc * 3.2 + r.ph)) * 0.05 * U : (r.moving ? Math.abs(Math.sin(tAcc * 6 + r.ph)) * 0.04 * U : Math.sin(tAcc * 1.2 + r.ph) * 0.015 * U);
        b.holder.position.set(r.x, y + bob, r.z);
        b.holder.rotation.y = r.yaw;
        var want = r.moving ? 'walk' : 'idle';
        if (b.actions[want] && b.cur !== want) { b.actions[want].reset().fadeIn(0.18).play(); if (b.actions[b.cur]) b.actions[b.cur].fadeOut(0.18); b.cur = want; }
        if (b.mixer) b.mixer.update(dt);
        if (b.bot && b.bot.updateGlow) b.bot.updateGlow(tAcc, { moving: r.moving, working: r.state === 'work' });
        if (pp) b.holder.visible = dist(r.x, r.z, pp.x, pp.z) < 1100;
      });
      return res;
    }
    function stats() {
      var byRole = {}; sim.residents.forEach(function (r) { byRole[r.role] = (byRole[r.role] || 0) + 1; });
      return { villages: sim.villages.length, residents: sim.residents.length, byRole: byRole, lanterns: lanterns.length, bodies: bodies.filter(function (b) { return !!b.bot; }).length };
    }
    function dispose() { scene.remove(group); }
    return { update: update, stats: stats, dispose: dispose, sim: sim, group: group };
  }

  root.WorldVillageNpcs = { createSim: createSim, clusterVillages: clusterVillages, build: build, ROLES: ROLES, doorOf: doorOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WorldVillageNpcs;
})(typeof window !== 'undefined' ? window : globalThis);
