/* world-void-dungeon.js — THE VOID CASTLE DUNGEON (Israel 2026-11-30: "finish
 * the castle build and dungeon for that too" — the dark castle with the blue
 * orb on the purple shore is the Void Castle, world-void-castle.js).
 *
 * The undercroft beneath the Void Castle plinth: entry stair on the plinth's
 * gate face, keep hall (throne room), west cellars, east crypt, north vault,
 * a flooded west drain (the long unkeyed route) and the Deep Gate chamber.
 * The Deep Gate connects to the Darkrealm Keep's flooded deep — the serpent
 * arena (world-castle-deep.js) — through the host seam.
 *
 * Difficulty law matches the castle-deep law: keys open shortcuts; without
 * them the run stays possible but long and guard-heavy. No invented numbers:
 * guards use existing world-mobs TYPES stats, loot stays grant-gated through
 * the mobs system, doors gate on the existing 9 realm keys.
 *
 *   var vd = window.buildWorldVoidDungeon({ THREE, scene, castle, hasKey?,
 *     getPlayer?, onDeepGate? })
 *   vd.update(dt) · vd.setDoorOpen(id, open) · vd.state() · vd.dispose()
 *   window.WorldVoidDungeon = { ROOMS, DOORS, CAMPS, ROUTES, canPass,
 *     reachable, routeGuardCount, deepGateTarget }
 */
(function (root) {
  'use strict';
  var U = 7 / 1.8;

  /* ── layout (castle-local metres; u east, v north; floor 14 m below the
   * plinth top, inside the plinth footprint) ── */
  var FLOOR_DY = -14, WALL_H = 6;
  var ROOMS = [
    { id: 'entry',      name: 'Gate Stair Landing', u0: -6,  u1: 6,   v0: -34, v1: -24 },
    { id: 'hall',       name: 'Keep Hall',          u0: -16, u1: 16,  v0: -24, v1: -6 },
    { id: 'west',       name: 'West Cellars',       u0: -34, u1: -16, v0: -24, v1: -6 },
    { id: 'east',       name: 'East Crypt',         u0: 16,  u1: 34,  v0: -24, v1: -6 },
    { id: 'vault',      name: 'North Vault',        u0: -16, u1: 16,  v0: -6,  v1: 14 },
    /* Loop 3 route fix: the drain runs north to the gate-chamber wall and
     * the chamber reaches west to meet it, so the unkeyed drain route
     * physically connects (previously drain and chamber shared no wall
     * and the drain-gate door opened onto un-roomed space). */
    { id: 'drain',      name: 'West Drain',         u0: -34, u1: -16, v0: -6,  v1: 30 },
    { id: 'deep-gate',  name: 'Deep Gate Chamber',  u0: -16, u1: 10,  v0: 14,  v1: 30 }
  ];

  /* Doors: multi-key doors need every named key (boss-vault precedent). */
  var DOORS = [
    { id: 'entry-hall',  from: 'entry', to: 'hall',      keys: [],                 gates: 'gate stair into the keep hall', u: 0,   v: -24, axis: 'v' },
    { id: 'hall-west',   from: 'hall',  to: 'west',      keys: [],                 gates: 'keep hall into the west cellars', u: -16, v: -15, axis: 'u' },
    { id: 'hall-east',   from: 'hall',  to: 'east',      keys: [],                 gates: 'keep hall into the east crypt', u: 16,  v: -15, axis: 'u' },
    { id: 'vault-door',  from: 'hall',  to: 'vault',     keys: ['key-void'],       gates: 'the Deep Void Key opens the north vault', u: 0, v: -6, axis: 'v' },
    /* Loop 3 route fix: every door sits on the shared wall of both rooms
     * it connects. The arctic sluice crosses the drain/vault wall; the
     * Crystal Sea sluice crosses the hall/vault wall at its east end
     * (its old east-crypt position opened onto un-roomed space). */
    { id: 'west-sluice', from: 'drain', to: 'vault',     keys: ['key-arctic'],     gates: 'the Arctic Vault Key sluice from the drain into the north vault', u: -16, v: 4, axis: 'u' },
    { id: 'east-sluice', from: 'hall',  to: 'vault',     keys: ['key-ocean'],      gates: 'the Crystal Sea Key sluice from the hall into the north vault', u: 14, v: -6, axis: 'v' },
    { id: 'west-drain',  from: 'west',  to: 'drain',     keys: [],                 gates: 'the long flooded drain north (no key, heavy guards)', u: -25, v: -6, axis: 'v' },
    { id: 'drain-gate',  from: 'drain', to: 'deep-gate', keys: [],                 gates: 'the drain climbs into the Deep Gate chamber', u: -16, v: 22, axis: 'u' },
    { id: 'vault-gate',  from: 'vault', to: 'deep-gate', keys: ['key-darkforest'], gates: 'the Darkforest Key opens the vault stair to the Deep Gate', u: 0, v: 14, axis: 'v' }
  ];

  /* Guard presence — existing world-mobs TYPES only. */
  var CAMPS = [
    { id: 'void-entry-guard', kind: 'skeleton',      room: 'entry',     u: 0,   v: -29, n: 2, spread_m: 5 },
    { id: 'void-hall-guard',  kind: 'cultist',       room: 'hall',      u: 0,   v: -15, n: 3, spread_m: 8 },
    { id: 'void-west-guard',  kind: 'skeleton',      room: 'west',      u: -25, v: -15, n: 3, spread_m: 7 },
    { id: 'void-east-guard',  kind: 'skeleton',      room: 'east',      u: 25,  v: -15, n: 2, spread_m: 7 },
    { id: 'void-east-wraith', kind: 'shadow_wraith', room: 'east',      u: 28,  v: -10, n: 1, spread_m: 6 },
    { id: 'void-drain-guard', kind: 'stalker',       room: 'drain',     u: -25, v: 4,   n: 3, spread_m: 8 },
    { id: 'void-vault-guard', kind: 'gate_guardian', room: 'vault',     u: 0,   v: 4,   n: 1, spread_m: 8 },
    { id: 'void-gate-wraith', kind: 'shadow_wraith', room: 'deep-gate', u: 0,   v: 22,  n: 1, spread_m: 7 }
  ];

  var ROUTES = {
    keyed:   { name: 'Keyed clear path', doors: ['vault-door', 'vault-gate'], rooms: ['entry', 'hall', 'vault', 'deep-gate'], guardCampsPassed: ['void-entry-guard', 'void-hall-guard', 'void-vault-guard', 'void-gate-wraith'], note: 'Deep Void + Darkforest keys: hall → vault → Deep Gate' },
    unkeyed: { name: 'No-keys run (long way)', doors: [], rooms: ['entry', 'hall', 'west', 'drain', 'deep-gate'], guardCampsPassed: ['void-entry-guard', 'void-hall-guard', 'void-west-guard', 'void-drain-guard', 'void-gate-wraith'], note: 'no shortcuts: west cellars and the flooded drain, full guard presence' }
  };

  function canPass(door, keys) {
    var have = {}; (keys || []).forEach(function (k) { have[k] = true; });
    return door.keys.every(function (k) { return !!have[k]; });
  }
  function reachable(keys) {
    var seen = { entry: true }, changed = true;
    while (changed) { changed = false;
      DOORS.forEach(function (d) { if (!canPass(d, keys)) return;
        if (seen[d.from] && !seen[d.to]) { seen[d.to] = true; changed = true; }
        if (seen[d.to] && !seen[d.from]) { seen[d.from] = true; changed = true; } });
    }
    return Object.keys(seen);
  }
  function routeGuardCount(route) {
    var byId = {}; CAMPS.forEach(function (c) { byId[c.id] = c; });
    return route.guardCampsPassed.reduce(function (n, id) { return n + ((byId[id] && byId[id].n) || 0); }, 0);
  }
  /* The Deep Gate lands the player on the Darkrealm deep landing
   * (world-castle-deep LAYOUT: landing y -32, camp at lx 6 / lz -52). */
  function deepGateTarget(castleOrigin) {
    return { x: castleOrigin.x + 6, y: -32, z: castleOrigin.z - 52 };
  }

  root.WorldVoidDungeon = { ROOMS: ROOMS, DOORS: DOORS, CAMPS: CAMPS, ROUTES: ROUTES,
    FLOOR_DY: FLOOR_DY, canPass: canPass, reachable: reachable,
    routeGuardCount: routeGuardCount, deepGateTarget: deepGateTarget };

  root.buildWorldVoidDungeon = function (opts) {
    var THREE = opts.THREE, scene = opts.scene, castle = opts.castle;
    var A = castle.anchors.castle;                       // game units; A.y = plinth top
    var floorY = A.y + FLOOR_DY * U;
    function gx(u) { return A.x + u * U; }
    function gz(v) { return A.z - v * U; }                // v north → game -z (castle dirY = 1 layout)
    var group = new THREE.Group(); group.name = 'void-dungeon';
    /* layered stone recipe (material-lighting technique: coherent PBR maps
     * moving together — one procedural block-course canvas rides as map +
     * bump on every stone surface so walls read as coursed stone, not flat
     * colour). Original canvas, generated here. */
    function stoneTex(rep) {
      try {
        if (typeof document === 'undefined') return null;
        var c = document.createElement('canvas'); c.width = 256; c.height = 256;
        var g = c.getContext('2d'); if (!g) return null;
        g.fillStyle = '#241c4a'; g.fillRect(0, 0, 256, 256);
        var tones = ['#5a4f96', '#4a3f82', '#665aa8', '#52468c'];
        for (var r = 0; r < 4; r++) for (var i = 0; i < 3; i++) {
          var x = i * 86 + (r % 2) * 43 - 20, y = r * 64;
          g.fillStyle = tones[(i + r * 2) % 4]; g.fillRect(x + 3, y + 3, 80, 58);
          g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(x + 3, y + 3, 80, 8);
          g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x + 3, y + 52, 80, 9);
        }
        for (var s = 0; s < 260; s++) { g.fillStyle = 'rgba(190,175,255,' + (0.03 + (s % 5) * 0.012) + ')'; g.fillRect((s * 37) % 256, (s * 61) % 256, 2, 2); }
        var t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep);
        return t;
      } catch (e) { return null; }
    }
    function drainTex() {
      try {
        if (typeof document === 'undefined') return null;
        var c = document.createElement('canvas'); c.width = 256; c.height = 256;
        var g = c.getContext('2d'); if (!g) return null;
        g.fillStyle = '#0d3d5c'; g.fillRect(0, 0, 256, 256);
        for (var i = 0; i < 70; i++) {
          var x = (i * 47) % 256, y = (i * 67) % 256, r = 8 + (i % 5) * 5;
          g.strokeStyle = 'rgba(140,240,255,' + (0.10 + (i % 4) * 0.05) + ')'; g.lineWidth = 1.5 + (i % 3);
          g.beginPath(); g.ellipse(x, y, r * 1.6, r * 0.5, (i % 7) * 0.4, 0, Math.PI * 2); g.stroke();
        }
        for (var s = 0; s < 160; s++) { g.fillStyle = 'rgba(220,255,250,' + (0.04 + (s % 4) * 0.02) + ')'; g.fillRect((s * 83) % 256, (s * 47) % 256, 3, 2); }
        var t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
        return t;
      } catch (e) { return null; }
    }
    var stoneMap = stoneTex(2), trimMap = stoneTex(3), drainMap = drainTex();
    var stoneMat = new THREE.MeshStandardMaterial({ color: 0xb0a4dc, roughness: 0.62, metalness: 0.28, emissive: 0x0c0620, emissiveIntensity: 0.45, bumpScale: 0.55 });
    if (stoneMap) { stoneMat.map = stoneMap; stoneMat.bumpMap = stoneMap; }
    /* Loop 3 night read: trim + cloth carry a violet emissive floor so
     * hall detail survives aurora-main light (castle-owned materials;
     * the lighting rig itself is read-only for this lane). */
    var trimMat = new THREE.MeshStandardMaterial({ color: 0x8f84c8, roughness: 0.5, metalness: 0.4, emissive: 0x241457, emissiveIntensity: 0.35, bumpScale: 0.4 });
    if (trimMap) { trimMat.map = trimMap; trimMat.bumpMap = trimMap; }
    var glowMat = new THREE.MeshBasicMaterial({ color: 0x7a3dff, toneMapped: false });
    var cyanMat = new THREE.MeshBasicMaterial({ color: 0x3dfff0, toneMapped: false });
    var emberMat = new THREE.MeshBasicMaterial({ color: 0xff4a1a, toneMapped: false });
    /* finish pass 2026-11-30: richer dressing palette (presentation only) */
    var darkStoneMat = new THREE.MeshStandardMaterial({ color: 0x6a5fa8, roughness: 0.75, metalness: 0.25, emissive: 0x08041a, emissiveIntensity: 0.4, bumpScale: 0.5 });
    var darkMap = stoneTex(2);
    if (darkMap) { darkStoneMat.map = darkMap; darkStoneMat.bumpMap = darkMap; }
    var goldMat = new THREE.MeshStandardMaterial({ color: 0x9a7430, roughness: 0.35, metalness: 0.75 });
    var clothMat = new THREE.MeshStandardMaterial({ color: 0x3a1a6e, roughness: 0.92, metalness: 0.0, emissive: 0x2a0f4d, emissiveIntensity: 0.35, side: THREE.DoubleSide });
    var cyanDSMat = new THREE.MeshBasicMaterial({ color: 0x3dfff0, toneMapped: false, side: THREE.DoubleSide });
    var glowDSMat = new THREE.MeshBasicMaterial({ color: 0x7a3dff, toneMapped: false, side: THREE.DoubleSide });
    var drainWaterMat = new THREE.MeshStandardMaterial({ color: 0x1a6a8a, roughness: 0.22, metalness: 0.12, transparent: true, opacity: 0.58, emissive: 0x0a2a4a, emissiveIntensity: 0.6, bumpScale: 0.22 });
    if (drainMap) { drainWaterMat.map = drainMap; drainWaterMat.bumpMap = drainMap; drainWaterMat.emissiveMap = drainMap; }
    var drainCausticMat = new THREE.MeshBasicMaterial({ color: 0x8fe8ff, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    if (drainMap) drainCausticMat.map = drainMap;
    var drainFoamMat = new THREE.MeshBasicMaterial({ color: 0xdffcf4, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide });
    /* keyed-door gem colours: presentation read only, keys stay the real 9 */
    var KEY_GLOW = { 'key-void': 0x9a5bff, 'key-arctic': 0xbfefff, 'key-ocean': 0x3dfff0, 'key-darkforest': 0x3dff7a };
    var keyGlowMats = {};
    Object.keys(KEY_GLOW).forEach(function (k) { keyGlowMats[k] = new THREE.MeshBasicMaterial({ color: KEY_GLOW[k], toneMapped: false, side: THREE.DoubleSide }); });
    var dress = { braziers: 0, vaultOrbs: 0, sarcophagi: 0, barrels: 0, crates: 0, doorFrames: 0, gatePetals: 0, lightEmitters: 0, entryGate: false, drainWater: false, bays: 0 };
    var flames = [], drainWater = null, drainCaustics = null, drainFoams = [], gateInner = null, gateOuter = null, clock = 0;
    var colliders = [], tops = [], doorMeshes = {}, doorColliders = {};
    var boxGeo = new THREE.BoxGeometry(1, 1, 1);
    function box(mat, u, v, y0, y1, su, sv, name) {
      var m = new THREE.Mesh(boxGeo, mat);
      m.scale.set(su * U, (y1 - y0) * U, sv * U);
      m.position.set(gx(u), floorY + (y0 + y1) / 2 * U, gz(v));
      if (name) m.name = name;
      group.add(m); return m;
    }
    function addObb(u, v, hu, hv, top, label, deckOnly) {
      var r = { x: gx(u), z: gz(v), hx: hu * U, hz: hv * U, rot: 0, top: floorY + top * U, label: 'void-dungeon:' + label };
      if (!deckOnly) colliders.push(r);
      tops.push({ type: 'obb', x: r.x, z: r.z, hx: r.hx, hz: r.hz, rot: 0, top: r.top, kind: 'void-dungeon:' + label, deck: !!deckOnly || undefined });
      return r;
    }
    /* Static dressing batcher (finish pass): hundreds of trim pieces merge
     * into one mesh per material — detail without draw-call growth. Dressing
     * carries no colliders (same precedent as the dais/table/braziers). */
    var cylGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
    var bowlGeo = new THREE.CylinderGeometry(1, 0.45, 1, 10);
    var coneGeo = new THREE.ConeGeometry(1, 1, 10);
    var sphGeo = new THREE.SphereGeometry(1, 10, 8);
    var ringGeo = new THREE.RingGeometry(0.88, 1, 28);
    var discGeo = new THREE.CircleGeometry(1, 20);
    var torusGeo = new THREE.TorusGeometry(1, 0.1, 6, 24);
    var batches = {};
    function batch(matKey, mat, geo, px, py, pz, sx, sy, sz, rx, ry, rz) {
      var q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
      var m = new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), q, new THREE.Vector3(sx, sy, sz));
      (batches[matKey] = batches[matKey] || { mat: mat, items: [] }).items.push({ geo: geo, m: m });
    }
    function dbox(matKey, mat, u, v, y0, y1, su, sv) { batch(matKey, mat, boxGeo, gx(u), floorY + (y0 + y1) / 2 * U, gz(v), su * U, (y1 - y0) * U, sv * U); }
    function dcyl(matKey, mat, u, v, y0, y1, r) { batch(matKey, mat, cylGeo, gx(u), floorY + (y0 + y1) / 2 * U, gz(v), r * U, (y1 - y0) * U, r * U); }
    function dcone(matKey, mat, u, v, y0, y1, r) { batch(matKey, mat, coneGeo, gx(u), floorY + (y0 + y1) / 2 * U, gz(v), r * U, (y1 - y0) * U, r * U); }
    function dsph(matKey, mat, u, v, yc, r) { batch(matKey, mat, sphGeo, gx(u), floorY + yc * U, gz(v), r * U, r * U, r * U); }
    function dring(matKey, mat, u, v, y, r) { batch(matKey, mat, ringGeo, gx(u), floorY + y * U, gz(v), r * U, r * U, 1, -Math.PI / 2, 0, 0); }
    function ddisc(matKey, mat, u, v, y, r) { batch(matKey, mat, discGeo, gx(u), floorY + y * U, gz(v), r * U, r * U, 1, -Math.PI / 2, 0, 0); }
    function dtorusV(matKey, mat, u, v, yc, r) { batch(matKey, mat, torusGeo, gx(u), floorY + yc * U, gz(v), r * U, r * U, r * U); }
    function mergeItems(items) {
      var pos = [], nor = [], uv = [], idx = [], voff = 0;
      items.forEach(function (it) {
        var g = it.geo, pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv;
        var nm = new THREE.Matrix3().getNormalMatrix(it.m), v3 = new THREE.Vector3(), n3 = new THREE.Vector3();
        for (var i = 0; i < pa.count; i++) {
          v3.fromBufferAttribute(pa, i).applyMatrix4(it.m); pos.push(v3.x, v3.y, v3.z);
          n3.fromBufferAttribute(na, i).applyMatrix3(nm).normalize(); nor.push(n3.x, n3.y, n3.z);
          uv.push(ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0);
        }
        var gi = g.index.array;
        for (var j = 0; j < gi.length; j++) idx.push(gi[j] + voff);
        voff += pa.count;
      });
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      return geo;
    }
    function itemAt(geo, px, py, pz, sx, sy, sz, rx, ry, rz) {
      var q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
      return { geo: geo, m: new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), q, new THREE.Vector3(sx, sy, sz)) };
    }
    function flushBatches() {
      Object.keys(batches).forEach(function (key) {
        var B = batches[key];
        var mesh = new THREE.Mesh(mergeItems(B.items), B.mat); mesh.name = 'void-dungeon-dressing-' + key; group.add(mesh);
      });
      batches = {};
    }
    /* walls with a centred 3 m gap where a door sits on that edge.
     * Loop 2 perf pass: wall/floor/ceiling/stair boxes ride the static
     * batcher (one merged mesh per material) instead of one mesh per box —
     * same geometry, same colliders, far fewer draw calls.
     * Loop 3 route fix: an edge can carry several gaps (the hall/vault
     * wall holds two keyed doors; the drain wall holds a sluice and the
     * gate door), and the entry south wall carries the 4 m stair mouth —
     * previously that wall was solid, so the stair route never entered. */
    function gapsOn(room, edge) {
      var gaps = [];
      for (var i = 0; i < DOORS.length; i++) { var d = DOORS[i];
        if (d.from !== room.id && d.to !== room.id) continue;
        if (edge === 'n' && d.v === room.v1) gaps.push({ at: d.u - room.u0, half: 1.5 });
        if (edge === 's' && d.v === room.v0) gaps.push({ at: d.u - room.u0, half: 1.5 });
        if (edge === 'e' && d.u === room.u1) gaps.push({ at: d.v - room.v0, half: 1.5 });
        if (edge === 'w' && d.u === room.u0) gaps.push({ at: d.v - room.v0, half: 1.5 });
      }
      if (room.id === 'entry' && edge === 's') gaps.push({ at: 0 - room.u0, half: 2.0 });
      return gaps.sort(function (a, b) { return a.at - b.at; });
    }
    function gapOn(room, edge) { var g = gapsOn(room, edge); return g.length ? g[0].at : null; }
    function wall(u0, v0, u1, v1, gaps) {
      var horiz = (v0 === v1), len = horiz ? (u1 - u0) : (v1 - v0);
      var segs = [], cur = 0;
      (gaps || []).forEach(function (g) { segs.push([cur, g.at - g.half]); cur = g.at + g.half; });
      segs.push([cur, len]);
      segs.forEach(function (s) {
        if (s[1] - s[0] < 0.3) return;
        var mid = (s[0] + s[1]) / 2, sl = s[1] - s[0];
        if (horiz) { dbox('stone', stoneMat, u0 + mid, v0, 0, WALL_H, sl, 0.6); addObb(u0 + mid, v0, sl / 2, 0.3, WALL_H, 'wall'); }
        else { dbox('stone', stoneMat, u0, v0 + mid, 0, WALL_H, 0.6, sl); addObb(u0, v0 + mid, 0.3, sl / 2, WALL_H, 'wall'); }
      });
    }
    ROOMS.forEach(function (r) {
      var w = r.u1 - r.u0, d = r.v1 - r.v0, cu = (r.u0 + r.u1) / 2, cv = (r.v0 + r.v1) / 2;
      dbox('trim', trimMat, cu, cv, -0.4, 0, w, d);
      addObb(cu, cv, w / 2, d / 2, 0, 'floor-' + r.id, true);
      dbox('stone', stoneMat, cu, cv, WALL_H, WALL_H + 0.4, w, d);             // ceiling slab
      wall(r.u0, r.v1, r.u1, r.v1, gapsOn(r, 'n'));
      wall(r.u0, r.v0, r.u1, r.v0, gapsOn(r, 's'));
      wall(r.u1, r.v0, r.u1, r.v1, gapsOn(r, 'e'));
      wall(r.u0, r.v0, r.u0, r.v1, gapsOn(r, 'w'));
      /* finish pass: room trim — floor border, cornice, ceiling beams,
       * corner pilasters, sacred-geometry floor inlay (concentric rings +
       * seed discs; geometry, never rune styling) */
      var hero = (r.id === 'hall' || r.id === 'vault' || r.id === 'deep-gate');
      dbox('trim', trimMat, cu, r.v0 + 0.55, 0, 0.07, w - 0.6, 0.35); dbox('trim', trimMat, cu, r.v1 - 0.55, 0, 0.07, w - 0.6, 0.35);
      dbox('trim', trimMat, r.u0 + 0.55, cv, 0, 0.07, 0.35, d - 0.6); dbox('trim', trimMat, r.u1 - 0.55, cv, 0, 0.07, 0.35, d - 0.6);
      if (hero) {
        dbox('cyan', cyanDSMat, cu, r.v0 + 1.05, 0.01, 0.05, w - 1.6, 0.09); dbox('cyan', cyanDSMat, cu, r.v1 - 1.05, 0.01, 0.05, w - 1.6, 0.09);
        dbox('cyan', cyanDSMat, r.u0 + 1.05, cv, 0.01, 0.05, 0.09, d - 1.6); dbox('cyan', cyanDSMat, r.u1 - 1.05, cv, 0.01, 0.05, 0.09, d - 1.6);
      }
      dbox('dark', darkStoneMat, cu, r.v0 + 0.12, 5.35, 6, w, 0.5); dbox('dark', darkStoneMat, cu, r.v1 - 0.12, 5.35, 6, w, 0.5);
      dbox('dark', darkStoneMat, r.u0 + 0.12, cv, 5.35, 6, 0.5, d); dbox('dark', darkStoneMat, r.u1 - 0.12, cv, 5.35, 6, 0.5, d);
      /* bay rhythm (modular-building technique: pier/panel/spandrel bays in
       * local coords, never a plain wall) — recessed panels between piers
       * plus a continuous spandrel band; bays skip door gaps */
      dbox('trim', trimMat, cu, r.v0 + 0.36, 4.05, 4.3, w - 0.4, 0.14); dbox('trim', trimMat, cu, r.v1 - 0.36, 4.05, 4.3, w - 0.4, 0.14);
      dbox('trim', trimMat, r.u0 + 0.36, cv, 4.05, 4.3, 0.14, d - 0.4); dbox('trim', trimMat, r.u1 - 0.36, cv, 4.05, 4.3, 0.14, d - 0.4);
      function bayRow(edge) {
        var horiz = (edge === 'n' || edge === 's'), len = horiz ? w : d, gaps = gapsOn(r, edge);
        var n = Math.max(2, Math.round(len / 5.3)), bw = len / n;
        for (var bi2 = 0; bi2 < n; bi2++) {
          var bc = (bi2 + 0.5) * bw;
          /* Loop 3 frame-review fix: a bay panel must clear the whole gap
           * (panel half-width + gap half-width), not just its centre —
           * wide panels dressed across the stair mouth edges. */
          if (gaps.some(function (g) { return Math.abs(bc - g.at) < (bw - 1.1) / 2 + g.half + 0.3; })) continue;
          var pu = horiz ? r.u0 + bc : (edge === 'e' ? r.u1 - 0.34 : r.u0 + 0.34);
          var pv = horiz ? (edge === 'n' ? r.v1 - 0.34 : r.v0 + 0.34) : r.v0 + bc;
          if (horiz) {
            dbox('dark', darkStoneMat, pu, pv, 1.15, 3.85, bw - 1.1, 0.1);
            dbox('trim', trimMat, pu, pv, 3.85, 4.02, bw - 0.9, 0.14); dbox('trim', trimMat, pu, pv, 0.98, 1.15, bw - 0.9, 0.14);
            dbox('gold', goldMat, pu, pv, 2.42, 2.58, 0.5, 0.16);
            dbox(hero ? 'cyan' : 'glow', hero ? cyanDSMat : glowDSMat, pu, pv + (edge === 'n' ? -0.06 : 0.06), 1.6, 3.4, 0.16, 0.06);
          } else {
            dbox('dark', darkStoneMat, pu, pv, 1.15, 3.85, 0.1, bw - 1.1);
            dbox('trim', trimMat, pu, pv, 3.85, 4.02, 0.14, bw - 0.9); dbox('trim', trimMat, pu, pv, 0.98, 1.15, 0.14, bw - 0.9);
            dbox('gold', goldMat, pu, pv, 2.42, 2.58, 0.16, 0.5);
            dbox(hero ? 'cyan' : 'glow', hero ? cyanDSMat : glowDSMat, pu + (edge === 'e' ? -0.06 : 0.06), pv, 1.6, 3.4, 0.06, 0.16);
          }
          dress.bays++;
        }
      }
      bayRow('n'); bayRow('s');
      if (hero) { bayRow('e'); bayRow('w'); }
      [-0.25, 0.25].forEach(function (f) { dbox('trim', trimMat, cu, cv + f * d, 5.55, 6, w - 0.4, 0.45); });
      [-0.25, 0.25].forEach(function (f) { dbox('trim', trimMat, cu + f * w, cv, 5.62, 6, 0.45, d - 0.4); });
      /* skirting segments that stop at door gaps (finished wall base) */
      ['n', 's', 'e', 'w'].forEach(function (edge) {
        var horiz2 = (edge === 'n' || edge === 's'), len2 = horiz2 ? w : d, gaps2 = gapsOn(r, edge);
        var segs2 = [], cur2 = 0;
        gaps2.forEach(function (g) { segs2.push([cur2, g.at - g.half - 0.2]); cur2 = g.at + g.half + 0.2; });
        segs2.push([cur2, len2]);
        segs2.forEach(function (sg2) {
          if (sg2[1] - sg2[0] < 0.4) return;
          var mid2 = (sg2[0] + sg2[1]) / 2, sl2 = sg2[1] - sg2[0];
          if (horiz2) dbox('dark', darkStoneMat, r.u0 + mid2, edge === 'n' ? r.v1 - 0.34 : r.v0 + 0.34, 0, 0.45, sl2, 0.1);
          else dbox('dark', darkStoneMat, edge === 'e' ? r.u1 - 0.34 : r.u0 + 0.34, r.v0 + mid2, 0, 0.45, 0.1, sl2);
        });
      });
      [[r.u0 + 0.55, r.v0 + 0.55], [r.u1 - 0.55, r.v0 + 0.55], [r.u0 + 0.55, r.v1 - 0.55], [r.u1 - 0.55, r.v1 - 0.55]].forEach(function (p) {
        dbox('trim', trimMat, p[0], p[1], 0, 5.35, 0.55, 0.55);
        dbox('gold', goldMat, p[0], p[1], 4.9, 5.15, 0.75, 0.75);
      });
      dring('cyan', cyanDSMat, cu, cv, 0.06, hero ? 2.0 : 1.4);
      dring('glow', glowDSMat, cu, cv, 0.06, hero ? 2.8 : 2.0);
      if (hero) for (var si = 0; si < 6; si++) { var sa = si / 6 * Math.PI * 2; ddisc('cyan', cyanDSMat, cu + Math.cos(sa) * 2.4, cv + Math.sin(sa) * 2.4, 0.06, 0.22); }
      /* braziers: pedestal + bowl + flickering flame cone at room corners */
      [[r.u0 + 1.4, r.v0 + 1.4], [r.u1 - 1.4, r.v1 - 1.4]].forEach(function (p) {
        dcyl('dark', darkStoneMat, p[0], p[1], 0, 1.0, 0.34);
        batch('trim', trimMat, bowlGeo, gx(p[0]), floorY + 1.15 * U, gz(p[1]), 0.55 * U, 0.4 * U, 0.55 * U);
        var fl = new THREE.Mesh(coneGeo, emberMat); fl.name = 'void-dungeon-brazier-flame';
        fl.scale.set(0.34 * U, 0.65 * U, 0.34 * U); fl.position.set(gx(p[0]), floorY + 1.6 * U, gz(p[1]));
        fl.userData.phase = flames.length * 1.7; group.add(fl); flames.push(fl); dress.braziers++;
      });
    });
    /* keep hall dressing: throne dais + long table (the keep's throne room).
     * The throne stays a named mesh (test/host seam); dais + table merge. */
    dbox('trim', trimMat, 0, -9, 0, 0.5, 8, 3);
    box(stoneMat, 0, -8.4, 0.5, 2.6, 1.6, 0.8, 'void-dungeon-throne');
    dbox('cyan', cyanDSMat, 0, -8.4, 2.6, 3.1, 0.5, 0.3);
    dbox('trim', trimMat, 0, -16, 0, 0.9, 2, 8);
    /* finish pass: throne reads as a throne — stepped dais, high pointed
     * back, armrests, gold trim, banner pair; table gains benches + inlay */
    dbox('dark', darkStoneMat, 0, -10.9, 0, 0.18, 5, 0.7); dbox('dark', darkStoneMat, 0, -10.4, 0, 0.34, 5, 0.7);
    dbox('stone', stoneMat, 0, -8.05, 2.6, 4.3, 1.7, 0.35);
    batch('stone', stoneMat, coneGeo, gx(0), floorY + 4.75 * U, gz(-8.05), 0.85 * U, 0.9 * U, 0.3 * U);
    dbox('gold', goldMat, 0, -8.05, 4.15, 4.3, 1.85, 0.45);
    dbox('trim', trimMat, -1.05, -8.4, 0.5, 1.5, 0.35, 1.1); dbox('trim', trimMat, 1.05, -8.4, 0.5, 1.5, 0.35, 1.1);
    dbox('gold', goldMat, 0, -8.85, 0.55, 0.75, 1.5, 0.5);
    [-3.4, 3.4].forEach(function (bu) {
      dcyl('gold', goldMat, bu, -8.2, 0.5, 4.6, 0.09);
      dbox('cloth', clothMat, bu, -8.2, 1.7, 4.4, 1.15, 0.08);
      dbox('cyan', cyanDSMat, bu, -8.2, 1.7, 1.95, 1.15, 0.1);
      dsph('gold', goldMat, bu, -8.2, 4.7, 0.16);
    });
    dbox('cloth', clothMat, 0, -8.55, 1.05, 1.3, 1.3, 0.65);
    dbox('gold', goldMat, 0, -8.02, 3.2, 4.05, 0.35, 0.42);
    dbox('dark', darkStoneMat, -1.7, -16, 0, 0.45, 0.6, 7); dbox('dark', darkStoneMat, 1.7, -16, 0, 0.45, 0.6, 7);
    dbox('cloth', clothMat, 0, -16, 0.9, 0.95, 1.5, 7.6);
    dbox('gold', goldMat, -1.02, -16, 0.82, 0.92, 0.1, 8); dbox('gold', goldMat, 1.02, -16, 0.82, 0.92, 0.1, 8);
    dbox('cyan', cyanDSMat, 0, -16, 0.95, 1.0, 0.35, 7.4);
    [-19.4, -12.6].forEach(function (tv) { dcone('ember', emberMat, 0, tv, 0.97, 1.35, 0.14); dcyl('gold', goldMat, 0, tv, 0.9, 1.0, 0.2); });
    /* throne hall finish (2026-12-05 K9/K10): backdrop panel with cyan
     * inlay behind the throne, flanking pillars, and a carpet runner from
     * the table to the dais steps — the hall reads finished from the door */
    dbox('dark', darkStoneMat, 0, -7.55, 0.5, 5.6, 5.2, 0.22);
    dbox('trim', trimMat, 0, -7.6, 5.3, 5.6, 5.5, 0.3);
    dbox('cyan', cyanDSMat, 0, -7.62, 1.2, 4.9, 0.28, 0.12);
    dbox('cyan', cyanDSMat, -2.2, -7.62, 1.2, 4.9, 0.18, 0.12); dbox('cyan', cyanDSMat, 2.2, -7.62, 1.2, 4.9, 0.18, 0.12);
    [-3.1, 3.1].forEach(function (pu3) {
      dbox('trim', trimMat, pu3, -7.7, 0.5, 5.6, 0.55, 0.55);
      dbox('gold', goldMat, pu3, -7.7, 5.35, 5.6, 0.7, 0.7);
      dsph('cyan', cyanDSMat, pu3, -7.7, 5.85, 0.18);
    });
    dbox('cloth', clothMat, 0, -13.2, 0.02, 0.09, 2.2, 5.4);
    dbox('gold', goldMat, -1.05, -13.2, 0.02, 0.1, 0.12, 5.4); dbox('gold', goldMat, 1.05, -13.2, 0.02, 0.1, 0.12, 5.4);
    /* north vault: orb plinths + wall ring — the vault reads as a vault */
    [[-9, -1], [9, -1], [-9, 9], [9, 9]].forEach(function (p, i) {
      dbox('trim', trimMat, p[0], p[1], 0, 1.1, 0.9, 0.9);
      dbox('gold', goldMat, p[0], p[1], 1.1, 1.22, 1.05, 1.05);
      dbox('dark', darkStoneMat, p[0], p[1], 0.25, 0.85, 0.96, 0.96);
      for (var ci = 0; ci < 3; ci++) {
        var ca2 = ci / 3 * Math.PI * 2;
        batch('gold', goldMat, coneGeo, gx(p[0] + Math.cos(ca2) * 0.34), floorY + 1.45 * U, gz(p[1] + Math.sin(ca2) * 0.34), 0.09 * U, 0.5 * U, 0.09 * U, Math.sin(ca2) * 0.5, 0, -Math.cos(ca2) * 0.5);
      }
      dsph(i % 2 ? 'glow' : 'cyan', i % 2 ? glowDSMat : cyanDSMat, p[0], p[1], 1.62, 0.42); dress.vaultOrbs++;
    });
    dtorusV('cyan', cyanDSMat, 9.5, 13.55, 3.4, 1.1); dtorusV('glow', glowDSMat, 9.5, 13.55, 3.4, 1.55);
    dtorusV('glow', glowDSMat, -9.5, 13.55, 3.4, 1.1); dtorusV('cyan', cyanDSMat, -9.5, 13.55, 3.4, 1.55);
    /* east crypt: sarcophagi with lids + glow seams */
    [[22, -19], [28, -19], [25, -10.5]].forEach(function (p, i) {
      dbox('stone', stoneMat, p[0], p[1], 0, 0.8, 1.15, 2.5);
      dbox('trim', trimMat, p[0], p[1] + (i === 1 ? 0.35 : 0), 0.8, 1.0, 1.3, 2.65);
      dbox('glow', glowDSMat, p[0], p[1], 0.8, 0.88, 1.32, 0.12);
      dress.sarcophagi++;
    });
    /* west cellars: barrels, crates, wall shelf */
    [[-32.5, -20], [-32.5, -18.4], [-31, -19.2], [-32.5, -10]].forEach(function (p) {
      dcyl('dark', darkStoneMat, p[0], p[1], 0, 1.15, 0.55); dcyl('gold', goldMat, p[0], p[1], 0.5, 0.62, 0.57); dress.barrels++;
    });
    [[-20, -21.5, 0], [-20, -21.5, 1], [-18.6, -21.5, 0]].forEach(function (p) {
      dbox('trim', trimMat, p[0], p[1], p[2] * 1.05, p[2] * 1.05 + 1.05, 1.05, 1.05); dress.crates++;
    });
    dbox('dark', darkStoneMat, -33.4, -14, 1.6, 1.75, 0.7, 6);
    [-16, -14, -12].forEach(function (sv) { dcyl('trim', trimMat, -33.4, sv, 1.75, 2.15, 0.17); });
    /* interior finish pass (2026-11-30): hall lanterns + runner + candelabra,
     * vault chandelier ring, gate path lanterns, entry torches */
    [-19, -15, -11].forEach(function (lv) {
      dcyl('dark', darkStoneMat, 0, lv, 4.6, 5.6, 0.05);
      dbox('gold', goldMat, 0, lv, 4.35, 4.6, 0.42, 0.42);
      dsph('cyan', cyanDSMat, 0, lv, 4.15, 0.2);
    });
    dbox('cloth', clothMat, 0, -17.5, 0.02, 0.07, 2.2, 13);
    dbox('gold', goldMat, -1.15, -17.5, 0.02, 0.08, 0.1, 13); dbox('gold', goldMat, 1.15, -17.5, 0.02, 0.08, 0.1, 13);
    [-4.6, 4.6].forEach(function (cu2) {
      dcyl('gold', goldMat, cu2, -10.2, 0, 2.2, 0.09);
      [-0.35, 0, 0.35].forEach(function (co) { dcone('ember', emberMat, cu2 + co, -10.2, 2.2, 2.6, 0.11); });
      dbox('dark', darkStoneMat, cu2, -10.2, 0, 0.18, 0.6, 0.6);
    });
    batch('gold', goldMat, torusGeo, gx(0), floorY + 4.4 * U, gz(4), 2.2 * U, 2.2 * U, 2.2 * U, Math.PI / 2, 0, 0);
    dcyl('dark', darkStoneMat, 0, 4, 4.4, 5.6, 0.05);
    for (var li = 0; li < 6; li++) { var la = li / 6 * Math.PI * 2; dsph('cyan', cyanDSMat, Math.cos(la) * 2.2, 4 + Math.sin(la) * 2.2, 4.25, 0.17); }
    [[-9, -1], [9, -1], [-9, 9], [9, 9]].forEach(function (p) { dbox('gold', goldMat, p[0], p[1], 0.45, 0.6, 0.98, 0.98); });
    [-2.6, 2.6].forEach(function (pu2) {
      [18.5, 23].forEach(function (pv2) {
        dcyl('dark', darkStoneMat, pu2, pv2, 0, 1.9, 0.11);
        dsph('glow', glowDSMat, pu2, pv2, 2.1, 0.2);
        dbox('gold', goldMat, pu2, pv2, 1.85, 1.98, 0.34, 0.34);
      });
    });
    dbox('cyan', cyanDSMat, -1.6, 21.5, 0.02, 0.06, 0.09, 13); dbox('cyan', cyanDSMat, 1.6, 21.5, 0.02, 0.06, 0.09, 13);
    [[-4.5, -29], [4.5, -29]].forEach(function (p) {
      dbox('dark', darkStoneMat, p[0], p[1], 2.4, 2.7, 0.3, 0.3);
      dcone('ember', emberMat, p[0], p[1], 2.7, 3.3, 0.2);
    });
    /* density pass: crypt niches, cellar lantern + jars, entry runner */
    [-20, -15, -10].forEach(function (nv) {
      dbox('dark', darkStoneMat, 33.55, nv, 1.2, 3.6, 0.12, 1.6);
      dbox('trim', trimMat, 33.5, nv, 3.6, 3.8, 0.16, 1.85);
      dbox('glow', glowDSMat, 33.48, nv, 1.7, 3.1, 0.06, 0.18);
      dsph('cyan', cyanDSMat, 33.3, nv, 1.45, 0.14);
    });
    dcyl('dark', darkStoneMat, -25, -15, 4.5, 5.6, 0.05);
    dsph('glow', glowDSMat, -25, -15, 4.3, 0.22);
    [-17, -15, -13, -11].forEach(function (sv2) { dcyl('trim', trimMat, -33.4, sv2, 2.15, 2.5, 0.13); });
    dbox('cloth', clothMat, 0, -29, 0.02, 0.07, 2.4, 9);
    dbox('gold', goldMat, -1.25, -29, 0.02, 0.08, 0.1, 9); dbox('gold', goldMat, 1.25, -29, 0.02, 0.08, 0.1, 9);
    /* Loop 2 interior deepening (merged batches only — zero new draw
     * calls): sacred-geometry ceiling medallions over the hall + vault
     * (concentric flat rings + seed discs, geometry never rune styling),
     * niche candles in the crypt, a second hoop band on the cellar
     * barrels, and a floor medallion ring in the gate chamber path. */
    [[0, -15], [0, 4]].forEach(function (mc) {
      dring('cyan', cyanDSMat, mc[0], mc[1], 5.93, 2.6);
      dring('glow', glowDSMat, mc[0], mc[1], 5.93, 3.5);
      for (var mi = 0; mi < 6; mi++) { var ma = mi / 6 * Math.PI * 2; ddisc('gold', goldMat, mc[0] + Math.cos(ma) * 3.05, mc[1] + Math.sin(ma) * 3.05, 5.93, 0.2); }
      ddisc('cyan', cyanDSMat, mc[0], mc[1], 5.93, 0.45);
    });
    [-20, -15, -10].forEach(function (nv2) {
      dcyl('gold', goldMat, 33.35, nv2, 1.2, 1.32, 0.09);
      dcone('ember', emberMat, 33.35, nv2, 1.32, 1.62, 0.08);
    });
    [[-32.5, -20], [-32.5, -18.4], [-31, -19.2], [-32.5, -10]].forEach(function (bp) { dcyl('gold', goldMat, bp[0], bp[1], 0.9, 1.0, 0.56); });
    dring('cyan', cyanDSMat, 0, 21.5, 0.06, 1.5);
    dring('glow', glowDSMat, 0, 21.5, 0.06, 2.1);
    /* west drain: living water sheet + stepping stones (the flooded route).
       Segmented waves ride around the same mean height (floorY + 0.14U); a caustic
       sheet under the surface and foam edges carry the refraction/shore reads. */
    drainWater = new THREE.Mesh(new THREE.PlaneGeometry(17.4 * U, 19.4 * U, 24, 28), drainWaterMat);
    drainWater.name = 'void-dungeon-drain-water'; drainWater.rotation.x = -Math.PI / 2;
    drainWater.position.set(gx(-25), floorY + 0.14 * U, gz(4)); drainWater.renderOrder = 2;
    drainWater.userData.base = new Float32Array(drainWater.geometry.attributes.position.array);
    group.add(drainWater); dress.drainWater = true;
    drainCaustics = new THREE.Mesh(new THREE.PlaneGeometry(17.4 * U, 19.4 * U), drainCausticMat);
    drainCaustics.name = 'void-dungeon-drain-caustics'; drainCaustics.rotation.x = -Math.PI / 2;
    drainCaustics.position.set(gx(-25), floorY + 0.05 * U, gz(4)); drainCaustics.renderOrder = 1; group.add(drainCaustics);
    [[-33.4, 4], [-16.6, 4]].forEach(function (fp, fi) {
      var foamStrip = new THREE.Mesh(new THREE.PlaneGeometry(0.55 * U, 19.4 * U), drainFoamMat.clone());
      foamStrip.name = 'void-dungeon-drain-foam-' + fi; foamStrip.rotation.x = -Math.PI / 2;
      foamStrip.position.set(gx(fp[0]), floorY + 0.17 * U, gz(fp[1])); foamStrip.renderOrder = 3; group.add(foamStrip); drainFoams.push(foamStrip);
    });
    [-2, 4, 10].forEach(function (sv) { dcyl('stone', stoneMat, -25, sv, 0.05, 0.3, 0.85); });
    dbox('cyan', cyanDSMat, -33.6, 4, 0.3, 0.42, 0.15, 18); dbox('cyan', cyanDSMat, -16.4, 4, 0.3, 0.42, 0.15, 18);
    /* drain finish: stone curbs framing the channel + ripple rings at the stones */
    dbox('stone', stoneMat, -33.1, 4, 0, 0.38, 0.55, 19); dbox('stone', stoneMat, -16.9, 4, 0, 0.38, 0.55, 19);
    dbox('trim', trimMat, -33.1, 4, 0.38, 0.48, 0.7, 19); dbox('trim', trimMat, -16.9, 4, 0.38, 0.48, 0.7, 19);
    [-2, 4, 10].forEach(function (sv) { dring('cyan', cyanDSMat, -25, sv, 0.2, 1.35); ddisc('gold', goldMat, -25, sv, 0.31, 0.22); });
    /* Loop 3 route fix dressing: the drain's dry north rise to the gate
     * door keeps the stepping-stone read (merged batches, no colliders) */
    [18, 24].forEach(function (sv) { dcyl('stone', stoneMat, -25, sv, 0.05, 0.3, 0.85); dring('cyan', cyanDSMat, -25, sv, 0.2, 1.35); ddisc('gold', goldMat, -25, sv, 0.31, 0.22); });
    dbox('cyan', cyanDSMat, -33.6, 22, 0.3, 0.42, 0.15, 14); dbox('cyan', cyanDSMat, -16.4, 22, 0.3, 0.42, 0.15, 14);
    /* door slabs: keyed doors start closed (visible + solid); open doors free.
     * Finish pass: every doorway gets a readable frame (posts + lintel +
     * threshold); keyed doors carry a stone slab with a key-coloured seam,
     * ring handle and lintel gem so the lock reads at a glance. */
    DOORS.forEach(function (d) {
      var horiz = d.axis === 'v';
      var keyMat = d.keys.length ? (keyGlowMats[d.keys[0]] || glowMat) : cyanMat;
      /* frame (stays visible whether the door is open or shut) */
      [-1.68, 1.68].forEach(function (off) {
        if (horiz) dbox('trim', trimMat, d.u + off, d.v, 0, 3.75, 0.36, 0.75);
        else dbox('trim', trimMat, d.u, d.v + off, 0, 3.75, 0.75, 0.36);
      });
      dbox('trim', trimMat, d.u, d.v, 3.4, 3.85, horiz ? 3.7 : 0.75, horiz ? 0.75 : 3.7);
      /* one gold accent per frame (sh-ui window standard) */
      dbox('gold', goldMat, d.u, d.v, 3.56, 3.7, horiz ? 3.7 : 0.8, horiz ? 0.8 : 3.7);
      dbox('dark', darkStoneMat, d.u, d.v, 0, 0.08, horiz ? 3.2 : 0.9, horiz ? 0.9 : 3.2);
      dress.doorFrames++;
      if (d.keys.length) {
        /* lintel gems ride the static batch (perf: no per-gem draw call) */
        [-0.42, 0.42].forEach(function (off) {
          if (horiz) batch('key-' + d.keys[0], keyMat, discGeo, gx(d.u), floorY + 3.62 * U, gz(d.v + off), 0.3 * U, 0.3 * U, 1, 0, off > 0 ? Math.PI : 0, 0);
          else batch('key-' + d.keys[0], keyMat, discGeo, gx(d.u + off), floorY + 3.62 * U, gz(d.v), 0.3 * U, 0.3 * U, 1, 0, off > 0 ? -Math.PI / 2 : Math.PI / 2, 0);
        });
        dress['doorgem-' + d.id] = true;
      }
      /* slab group: stone leaf + merged glowing seam/handles (2 draw calls) */
      var slab = new THREE.Group(); slab.name = 'void-dungeon-door-' + d.id;
      var leaf = new THREE.Mesh(boxGeo, stoneMat);
      leaf.scale.set((horiz ? 3 : 0.3) * U, 3.4 * U, (horiz ? 0.3 : 3) * U);
      leaf.position.set(gx(d.u), floorY + 1.7 * U, gz(d.v)); slab.add(leaf);
      var glowItems = [itemAt(boxGeo, gx(d.u), floorY + 1.7 * U, gz(d.v), (horiz ? 0.16 : 0.36) * U, 3.2 * U, (horiz ? 0.36 : 0.16) * U)];
      [-0.24, 0.24].forEach(function (off) {
        if (horiz) glowItems.push(itemAt(torusGeo, gx(d.u + 0.9), floorY + 1.55 * U, gz(d.v + off), 0.3 * U, 0.3 * U, 0.3 * U));
        else glowItems.push(itemAt(torusGeo, gx(d.u + off), floorY + 1.55 * U, gz(d.v + 0.9), 0.3 * U, 0.3 * U, 0.3 * U, 0, Math.PI / 2, 0));
      });
      slab.add(new THREE.Mesh(mergeItems(glowItems), keyMat));
      /* leaf finish: border + horizontal bands so the slab reads as a door
       * against the coursed wall (frame-review rework) */
      var leafItems = [];
      [-0.19, 0.19].forEach(function (off) {
        [0.35, 1.7, 3.05].forEach(function (by) {
          if (horiz) leafItems.push(itemAt(boxGeo, gx(d.u), floorY + by * U, gz(d.v + off), 2.85 * U, 0.22 * U, 0.06 * U));
          else leafItems.push(itemAt(boxGeo, gx(d.u + off), floorY + by * U, gz(d.v), 0.06 * U, 0.22 * U, 2.85 * U));
        });
        [-1.42, 1.42].forEach(function (so) {
          if (horiz) leafItems.push(itemAt(boxGeo, gx(d.u + so), floorY + 1.7 * U, gz(d.v + off), 0.22 * U, 3.3 * U, 0.06 * U));
          else leafItems.push(itemAt(boxGeo, gx(d.u + off), floorY + 1.7 * U, gz(d.v + so), 0.06 * U, 3.3 * U, 0.22 * U));
        });
      });
      slab.add(new THREE.Mesh(mergeItems(leafItems), trimMat));
      group.add(slab);
      var col = addObb(d.u, d.v, horiz ? 1.5 : 0.15, horiz ? 0.15 : 1.5, 3.4, 'door-' + d.id);
      doorMeshes[d.id] = slab; doorColliders[d.id] = col;
      if (!d.keys.length) { slab.visible = false; col.hx = 0; col.hz = 0; }
    });
    /* entrance stair: plinth top (gate face) down to the entry landing.
     * Finish pass fix: step tops now run plinth top (+14) down to the entry
     * floor (0) — the previous tops (0..-13) buried the stair below the
     * dungeon floor, so the plinth-to-landing route never connected. */
    var steps = 14;
    for (var i = 0; i < steps; i++) {
      var v = -40 + i * 0.45, top = steps - i;
      dbox('trim', trimMat, 0, v, top - 1, top, 4, 0.5);
      addObb(0, v, 2, 0.25, top, 'stair', true);
      dbox('cyan', cyanDSMat, 0, v - 0.26, top - 0.09, top, 4, 0.07);
      /* Loop 2 interior finish: stair stringers + side trim so the entry
       * stair reads finished from the plinth face (merged, no new calls) */
      dbox('dark', darkStoneMat, -2.15, v, top - 1, top + 0.32, 0.3, 0.5);
      dbox('dark', darkStoneMat, 2.15, v, top - 1, top + 0.32, 0.3, 0.5);
    }
    /* entry gate frame on the plinth gate face: the dungeon mouth reads
     * from the castle front */
    /* flanking marker posts only — no lintel: a crossbar here bars across
     * the portcullis behind it (rejected in frame review) */
    [-2.6, 2.6].forEach(function (pu) {
      dbox('trim', trimMat, pu, -39.9, 13.9, 16.3, 0.85, 0.85);
      dbox('gold', goldMat, pu, -39.9, 16.3, 16.55, 1.1, 1.1);
      dsph('cyan', cyanDSMat, pu, -39.9, 16.95, 0.34);
    });
    /* paired gate gems (2026-12-05 K7): both posts crown with the same
     * octahedron over their sphere — the single left gem read as a mismatch */
    [-2.6, 2.6].forEach(function (pu, gi) {
      var entryGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.5 * U, 0), cyanMat);
      entryGem.name = gi === 0 ? 'void-dungeon-entry-gate' : 'void-dungeon-entry-gate-r';
      entryGem.position.set(gx(pu), floorY + 17.75 * U, gz(-39.9)); group.add(entryGem);
    });
    dress.entryGate = true;
    /* Deep Gate: portal ring in the chamber's north wall. Finish pass:
     * sacred-geometry gate — outer ring, six seed petals, counter-rotating
     * inner ring, flanking pillars, floor rings (geometry, no rune styling) */
    var ring = new THREE.Mesh(new THREE.TorusGeometry(2.2 * U, 0.18 * U, 6, 28), cyanMat);
    ring.name = 'void-deep-gate'; ring.position.set(gx(0), floorY + 2.6 * U, gz(29.4)); group.add(ring);
    var disc = new THREE.Mesh(new THREE.CircleGeometry(2.0 * U, 28), glowMat);
    disc.name = 'void-deep-gate-disc'; disc.position.copy(ring.position); group.add(disc);
    gateOuter = new THREE.Mesh(new THREE.TorusGeometry(2.95 * U, 0.09 * U, 6, 36), glowMat);
    gateOuter.name = 'void-deep-gate-outer'; gateOuter.position.copy(ring.position); group.add(gateOuter);
    gateInner = new THREE.Mesh(new THREE.TorusGeometry(1.45 * U, 0.07 * U, 6, 28), cyanMat);
    gateInner.name = 'void-deep-gate-inner'; gateInner.position.copy(ring.position); group.add(gateInner);
    var petals = new THREE.Group(); petals.name = 'void-deep-gate-petals'; group.add(petals);
    /* Loop 2 perf pass: the six seed petals merge into one mesh inside the
     * named group (static geometry, no per-petal draw call) */
    var petalGeo = new THREE.TorusGeometry(0.55 * U, 0.05 * U, 5, 18), petalItems = [];
    for (var pi = 0; pi < 6; pi++) {
      var pa = pi / 6 * Math.PI * 2;
      petalItems.push(itemAt(petalGeo, gx(Math.cos(pa) * 2.58), floorY + (2.6 + Math.sin(pa) * 2.58) * U, gz(29.4), 1, 1, 1));
      dress.gatePetals++;
    }
    var petalMesh = new THREE.Mesh(mergeItems(petalItems), cyanMat); petalMesh.name = 'void-deep-gate-petals-merged'; petals.add(petalMesh);
    [-3.6, 3.6].forEach(function (pu) {
      dbox('trim', trimMat, pu, 29.1, 0, 5.2, 0.7, 0.7);
      dbox('gold', goldMat, pu, 29.1, 5.2, 5.45, 0.95, 0.95);
      dbox('dark', darkStoneMat, pu, 29.1, 0, 0.35, 0.95, 0.95);
      dsph('cyan', cyanDSMat, pu, 29.1, 5.75, 0.22);
    });
    /* disc face detail: concentric rings + centre gem so the portal reads
     * as a finished gate, not a flat disc (floor rings come from the room
     * inlay alone — double ring centres read as clutter) */
    [[1.15, cyanMat], [0.55, glowMat]].forEach(function (dr) {
      var dring2 = new THREE.Mesh(new THREE.TorusGeometry(dr[0] * U, 0.045 * U, 5, 28), dr[1]);
      dring2.name = 'void-deep-gate-disc-ring'; dring2.position.set(gx(0), floorY + 2.6 * U, gz(29.28)); group.add(dring2);
    });
    var gateGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.3 * U, 0), cyanMat);
    gateGem.name = 'void-deep-gate-gem'; gateGem.position.set(gx(0), floorY + 2.6 * U, gz(29.22)); group.add(gateGem);
    /* dungeon lights (3): hall violet, vault cyan, gate violet — rooms readable, never black.
     * Finish pass: each light gains a visible ceiling emitter disc (motivated light). */
    [[0, -15, 0x9a5bff, 260], [0, 4, 0x3dfff0, 200], [0, 24, 0x9a5bff, 220]].forEach(function (L) {
      var pl = new THREE.PointLight(L[2], L[3], 60 * U, 1.4);
      pl.position.set(gx(L[0]), floorY + 5 * U, gz(L[1])); pl.name = 'void-dungeon-light'; group.add(pl);
      batch(L[2] === 0x3dfff0 ? 'cyan' : 'glow', L[2] === 0x3dfff0 ? cyanDSMat : glowDSMat, discGeo, gx(L[0]), floorY + 5.9 * U, gz(L[1]), 0.55 * U, 0.55 * U, 1, Math.PI / 2, 0, 0);
      dress.lightEmitters++;
    });
    flushBatches();
    var gatePos = { x: gx(0), y: floorY + 2.6 * U, z: gz(29.4) };
    var gateCooldown = 0;

    var camps = CAMPS.map(function (c) {
      /* Encounter law (2026-12-06): guards defend their own room (bounds =
       * the room rect inset 1.2 m, world units) and dungeon rewards are
       * items/XP only — noSparks stops the kill loot roll minting Sparks. */
      var rm = ROOMS.filter(function (r) { return r.id === c.room; })[0], IN = 1.2 * U;
      var bnd = rm ? { x0: gx(rm.u0) + IN, x1: gx(rm.u1) - IN, z0: gz(rm.v1) + IN, z1: gz(rm.v0) - IN } : null;
      return { id: c.id, kind: c.kind, x: gx(c.u), z: gz(c.v), y: floorY, n: c.n, spread_m: c.spread_m, bounds: bnd, noSparks: true };
    });
    function setDoorOpen(id, open) {
      var m = doorMeshes[id], c = doorColliders[id]; if (!m || !c) return;
      m.visible = !open;
      var d = DOORS.filter(function (x) { return x.id === id; })[0];
      var horiz = d && d.axis === 'v';
      c.hx = open ? 0 : (horiz ? 1.5 : 0.15) * U; c.hz = open ? 0 : (horiz ? 0.15 : 1.5) * U;
    }
    function update(dt) {
      clock += dt || 0;
      DOORS.forEach(function (d) {
        if (!d.keys.length) return;
        var open = d.keys.every(function (k) { return opts.hasKey ? !!opts.hasKey(k) : false; });
        setDoorOpen(d.id, open);
      });
      ring.rotation.z += (dt || 0) * 0.4;
      if (gateInner) gateInner.rotation.z -= (dt || 0) * 0.7;
      if (gateOuter) gateOuter.rotation.z += (dt || 0) * 0.18;
      flames.forEach(function (fl) { var s = 1 + Math.sin(clock * 7 + fl.userData.phase) * 0.16; fl.scale.set(0.34 * U, 0.65 * U * s, 0.34 * U); });
      if (drainWater) {
        drainWater.position.y = floorY + 0.14 * U;   // mean height fixed; waves displace vertices around it
        var dpos = drainWater.geometry.attributes.position, dbase = drainWater.userData.base;
        if (dbase) {
          for (var di = 0; di < dpos.count; di++) {
            var dx2 = dbase[di * 3] / U, dy2 = dbase[di * 3 + 1] / U;
            dpos.array[di * 3 + 2] = (Math.sin(dx2 * 1.4 + clock * 2.1) * 0.035 + Math.cos(dy2 * 1.1 - clock * 1.6) * 0.028 + Math.sin((dx2 + dy2) * 0.7 + clock) * 0.018) * U;
          }
          dpos.needsUpdate = true; drainWater.geometry.computeVertexNormals();
        }
        drainWaterMat.opacity = 0.52 + Math.sin(clock * 1.1) * 0.06;
        if (drainMap) { drainMap.offset.x = (clock * 0.014) % 1; drainMap.offset.y = (-clock * 0.009) % 1; }
        var dq = (typeof window !== 'undefined' && window.__quality) || 'MEDIUM';
        var dqk = dq === 'POTATO' ? 0.35 : dq === 'LOW' ? 0.6 : 1;
        if (drainCaustics) drainCausticMat.opacity = (0.18 + Math.sin(clock * 1.5) * 0.05) * dqk;
        drainFoams.forEach(function (f, fi) { f.material.opacity = (0.34 + Math.sin(clock * 1.7 + fi * 2.1) * 0.1) * dqk; });
      }
      gateCooldown = Math.max(0, gateCooldown - (dt || 0));
      var pp = opts.getPlayer ? opts.getPlayer() : null;
      if (pp && pp.pos && gateCooldown <= 0 && opts.onDeepGate) {
        var dx = pp.pos.x - gatePos.x, dz = pp.pos.z - gatePos.z, dy = (pp.pos.y || 0) - floorY;
        if (dx * dx + dz * dz < Math.pow(3.2 * U, 2) && Math.abs(dy) < 4 * U) { gateCooldown = 5; opts.onDeepGate(); }
      }
    }
    if (scene) scene.add(group);
    return {
      group: group, colliders: colliders, walkableTops: tops, camps: camps,
      anchors: { dungeon: { x: gx(0), y: floorY, z: gz(0) }, deepGate: gatePos, entry: { x: gx(0), y: floorY, z: gz(-29) } },
      setDoorOpen: setDoorOpen, update: update,
      state: function () { return { rooms: ROOMS.length, doors: DOORS.length, camps: camps.length, floorY: floorY, dressing: dress }; },
      dispose: function () {
        if (group.parent) group.parent.remove(group);
        group.traverse(function (o) { if (o.geometry && o.geometry.dispose) o.geometry.dispose(); });
      }
    };
  };
})(typeof window !== 'undefined' ? window : this);
