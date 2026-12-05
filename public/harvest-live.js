/* harvest-live.js — live wiring for the 5 finished harvest families (lane 08R, 2026-11-29).
 *
 * Wires ShaddaiCharacterModel, ShaddaiWorldAuthoring, ShaddaiMaterials,
 * ShaddaiWaterSky and ShaddaiOptimization (+ ShaddaiModularBuildings) into the
 * live realm as the Harvest Proving Grounds: a small additive yard SE of the
 * city centre where each family does real work —
 *   character-model : validates the shipped 15-character roster at boot and
 *                     audits the pedestal bot's measured proportions; the
 *                     pedestal turntable + 8 turnaround shot markers come
 *                     from planTurnaround.
 *   world-authoring : seeded min-distance scatter (lanterns + blooms) with
 *                     avoid-zones, a spline stepping-stone path, and a zone
 *                     overlap audit over the yard layout.
 *   materials       : PBR recipes bound to the modular-building material
 *                     slots (wall/trim-metal/glass/roof/banner-cloth) and
 *                     applied to three composed buildings (one weathered).
 *   water/sky       : animated reflecting pool (waveHeight + waveNormal per
 *                     vertex), a buoy riding buoyancy(), pool tint from the
 *                     time-of-day sky palette.
 *   optimization    : per-building LOD ladders picked with hysteresis,
 *                     instancing plan for the scatter, a live budget audit
 *                     of this module's own draw cost, and a frame-time gate
 *                     that steps pool/scatter quality down under load.
 *
 * Additive only: nothing existing is modified or removed. ?harvest=0 = off.
 * Each family is fail-closed: if a harvest global is missing, that family is
 * reported 'missing' in the HUD and skipped; the realm still boots.
 * Classic script (like world-biome-scatter.js). Node: pure helpers exported
 * for tools/tests/harvest-live.test.cjs.
 */
(function (root) {
  'use strict';

  var U = 7 / 1.8;                 // world units per metre (scale law, world-main V4_U)
  var SITE = { x: 86, z: 86 };     // yard centre, metres from world origin (SE of centre)

  /* ---- pure data / helpers (node-testable) ------------------------------ */

  // The shipped roster: 7 council GLBs + 8 forge archetypes (files verified
  // on disk by the node test). heightM = nominal standing height band input.
  var ROSTER = [
    { id: 'shaddai', name: 'SHADDAI', glb: 'assets/agents/SHADDAI.glb', heightM: 1.8, role: 'agent' },
    { id: 'zerox', name: 'ZEROX', glb: 'assets/agents/ZEROX.glb', heightM: 1.8, role: 'agent' },
    { id: 'oracle', name: 'ORACLE', glb: 'assets/agents/ORACLE.glb', heightM: 1.8, role: 'agent' },
    { id: 'nexus', name: 'NEXUS', glb: 'assets/agents/NEXUS.glb', heightM: 1.8, role: 'agent' },
    { id: 'turtle', name: 'TURTLE', glb: 'assets/agents/TURTLE.glb', heightM: 1.8, role: 'agent' },
    { id: 'quill', name: 'QUILL', glb: 'assets/agents/QUILL.glb', heightM: 1.8, role: 'agent' },
    { id: 'pikadon', name: 'PIKADON', glb: 'assets/agents/PIKADON.glb', heightM: 1.8, role: 'agent' },
    { id: 'artisan', name: 'Artisan', glb: 'assets/forge-models/artisan.glb', heightM: 1.8, role: 'archetype' },
    { id: 'gaia-link', name: 'Gaia Link', glb: 'assets/forge-models/gaia-link.glb', heightM: 1.8, role: 'archetype' },
    { id: 'ghost', name: 'Ghost', glb: 'assets/forge-models/ghost.glb', heightM: 1.8, role: 'archetype' },
    { id: 'harvester', name: 'Harvester', glb: 'assets/forge-models/harvester.glb', heightM: 1.8, role: 'archetype' },
    { id: 'oracle-forge', name: 'Oracle (Forge)', glb: 'assets/forge-models/oracle.glb', heightM: 1.8, role: 'archetype' },
    { id: 'psionic', name: 'Psionic', glb: 'assets/forge-models/psionic.glb', heightM: 1.8, role: 'archetype' },
    { id: 'street-deity', name: 'Street Deity', glb: 'assets/forge-models/street-deity.glb', heightM: 1.8, role: 'archetype' },
    { id: 'vanguard', name: 'Vanguard', glb: 'assets/forge-models/vanguard.glb', heightM: 1.8, role: 'archetype' }
  ];

  // Modular-building material slots -> harvest PBR recipes.
  var SLOT_MAP = {
    'wall': 'stone-granite',
    'trim-metal': 'steel-brushed',
    'glass': 'emerald-glass',
    'roof': 'stone-sand',
    'banner-cloth': 'cloth-linen'
  };

  var BUILDINGS = [
    { key: 'civic', spec: { w: 16, d: 12, floors: 5, style: 'civic', roof: 'crown', seed: 11, banner: true }, at: [-19, -11], weatherAge: 0 },
    { key: 'terrace', spec: { w: 13, d: 10, floors: 3, style: 'terrace', roof: 'gable', seed: 23 }, at: [0, -13], weatherAge: 0.25 },
    { key: 'hall', spec: { w: 18, d: 12, floors: 2, style: 'hall', roof: 'hip', seed: 37, banner: true }, at: [20, -10], weatherAge: 0.55 }
  ];

  var POND = { at: [0, 15], sizeM: 16 };
  var PEDESTAL = { at: [-17, 13] };

  // Deterministic yard plan from the world-authoring family. Pure: same
  // inputs -> same plan (seeded). WA = ShaddaiWorldAuthoring api.
  function planSite(WA) {
    var avoid = BUILDINGS.map(function (b) { return { x: b.at[0], z: b.at[1], r: 12 }; })
      .concat([{ x: POND.at[0], z: POND.at[1], r: 12 }, { x: PEDESTAL.at[0], z: PEDESTAL.at[1], r: 5 }]);
    var rect = { minX: -34, maxX: 34, minZ: -26, maxZ: 30 };
    var lanterns = WA.scatterPoints({ rect: rect, count: 48, minDist: 5.5, seed: 808, avoid: avoid });
    var blooms = WA.scatterPoints({ rect: rect, count: 64, minDist: 3.2, seed: 909, avoid: avoid });
    var path = WA.buildPath([[-32, 28], [-14, 22], [-4, 18], [0, 13]], 1.6);
    var zones = BUILDINGS.map(function (b) { return { id: b.key, x: b.at[0], z: b.at[1], r: Math.max(b.spec.w, b.spec.d) / 2 + 0.6 }; })
      .concat([{ id: 'pond', x: POND.at[0], z: POND.at[1], r: 9 }, { id: 'pedestal', x: PEDESTAL.at[0], z: PEDESTAL.at[1], r: 4 }]);
    return { lanterns: lanterns, blooms: blooms, path: path, zoneAudit: WA.auditZones(zones) };
  }

  // LOD ladder for one building (optimization family).
  function lodLadderFor(OPT, partCount) {
    return OPT.buildLodLadder({ levels: 3, firstDistM: 45, growth: 2.2, baseTris: Math.max(12, partCount * 12) });
  }

  // Budget audit of this module's own cost vs the mobile budget table.
  function budgetReport(OPT, counts) {
    return OPT.auditBudget(counts, OPT.BUDGETS.mobile);
  }

  function hourNow() {
    try {
      var m = /[?&]time=([\d.]+)/.exec(location.search);
      if (m) return ((+m[1]) % 1) * 24;
    } catch (e) { /* node */ }
    var d = new Date();
    return d.getHours() + d.getMinutes() / 60;
  }

  /* ---- browser build ----------------------------------------------------- */

  var built = false;

  function build(o) {
    if (built) return root.__harvestLive || null;
    if (typeof location !== 'undefined' && /[?&]harvest=0\b/.test(location.search)) return null;
    var THREE = o && o.THREE, scene = o && o.scene;
    if (!THREE || !scene) return null;
    built = true;

    var CM = root.ShaddaiCharacterModel, WA = root.ShaddaiWorldAuthoring,
        MT = root.ShaddaiMaterials, WS = root.ShaddaiWaterSky,
        OPT = root.ShaddaiOptimization, MB = root.HarvestModularBuildings || root.ShaddaiModularBuildings;
    var fam = {
      character: CM ? 'ok' : 'missing', authoring: WA ? 'ok' : 'missing',
      materials: MT ? 'ok' : 'missing', watersky: WS ? 'ok' : 'missing',
      optimization: OPT ? 'ok' : 'missing', buildings: MB ? 'ok' : 'missing'
    };
    var H = o.heightAt || function () { return 0; };
    var getPlayer = o.getPlayer || function () { return null; };
    var cx = SITE.x * U, cz = SITE.z * U;
    var group = new THREE.Group(); group.name = 'harvest-proving-grounds'; scene.add(group);
    var stats = { families: fam, lanterns: 0, blooms: 0, pathStones: 0, buildings: [], roster: null, proportions: null, budget: null, lod: {}, frameGate: 'hold' };
    function groundY(mx, mz) { return H(cx + mx * U, cz + mz * U); }
    function at(mx, mz, dy) { return [cx + mx * U, groundY(mx, mz) + (dy || 0), cz + mz * U]; }

    /* materials: bind recipes to slots once; weathered variants per building */
    var slotMats = {}, slotMatsWeathered = {};
    function matFor(slot, weatherAge) {
      if (!MT) return new THREE.MeshStandardMaterial({ color: 0x8a8f98, roughness: 0.85 });
      var cache = weatherAge > 0 ? slotMatsWeathered : slotMats;
      var key = slot + '@' + weatherAge;
      if (cache[key]) return cache[key];
      var bound = MT.bindSlots(SLOT_MAP);
      var recipe = bound.bindings[slot];
      if (!recipe) return new THREE.MeshStandardMaterial({ color: 0x8a8f98, roughness: 0.85 });
      if (weatherAge > 0) recipe = MT.weather(recipe, weatherAge);
      var p = MT.toMaterialParams(recipe);
      var m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(p.color[0], p.color[1], p.color[2]),
        roughness: p.roughness, metalness: p.metalness
      });
      if (p.emissive) { m.emissive = new THREE.Color(p.emissive[0], p.emissive[1], p.emissive[2]); m.emissiveIntensity = 1; }
      if (p.transparent) { m.transparent = true; m.opacity = 0.55; }
      cache[key] = m;
      return m;
    }
    var litGlass = new THREE.MeshStandardMaterial({ color: 0x0d3b2a, emissive: 0x2effa8, emissiveIntensity: 1.4, roughness: 0.2, metalness: 0 });

    /* buildings + LOD (materials + optimization families) */
    var lodUnits = [];
    if (MB) BUILDINGS.forEach(function (b) {
      var composed = MB.composeBuilding(b.spec);
      var base = at(b.at[0], b.at[1], 0);
      var tiers = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
      tiers.forEach(function (t, i) { t.name = 'harvest-bldg-' + b.key + '-lod' + i; t.position.set(base[0], base[1], base[2]); group.add(t); });
      // merge parts per material per tier: one draw per (tier, material)
      // instead of one per part — the optimization family's instancing math
      // applied to static geometry (377 near-tier parts -> ~15 draws).
      function mergedMesh(parts, structuralOnly) {
        var byMat = {};
        parts.forEach(function (p) {
          if (structuralOnly && !p.structural) return;
          var key = (p.kind === 'window' && p.lit) ? '__lit' : p.mat;
          (byMat[key] = byMat[key] || []).push(p);
        });
        var meshes = [];
        Object.keys(byMat).forEach(function (key) {
          var pos = [], nor = [], uv = [];
          byMat[key].forEach(function (p) {
            var geo = (p.kind === 'roof' && (p.shape === 'hip' || p.shape === 'spire'))
              ? new THREE.ConeGeometry(Math.max(p.w, p.d) * 0.72 * U, p.h * U, 4)
              : new THREE.BoxGeometry(p.w * U, p.h * U, p.d * U);
            var g = geo.index ? geo.toNonIndexed() : geo;
            var m = new THREE.Matrix4();
            if (p.kind === 'roof' && (p.shape === 'hip' || p.shape === 'spire')) m.makeRotationY(Math.PI / 4);
            m.setPosition(p.x * U, p.y * U, p.z * U);
            g.applyMatrix4(m);
            pos.push.apply(pos, g.attributes.position.array);
            nor.push.apply(nor, g.attributes.normal.array);
            if (g.attributes.uv) uv.push.apply(uv, g.attributes.uv.array);
          });
          var merged = new THREE.BufferGeometry();
          merged.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
          merged.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
          if (uv.length) merged.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
          var mesh = new THREE.Mesh(merged, key === '__lit' ? litGlass : matFor(key, b.weatherAge));
          mesh.castShadow = true; mesh.receiveShadow = true;
          meshes.push(mesh);
        });
        return meshes;
      }
      mergedMesh(composed.parts, false).forEach(function (m) { tiers[0].add(m); });
      mergedMesh(composed.parts, true).forEach(function (m) { tiers[1].add(m); });
      var mass = new THREE.Mesh(
        new THREE.BoxGeometry(composed.bounds.w * U, composed.bounds.h * U, composed.bounds.d * U),
        matFor('wall', b.weatherAge));
      mass.position.set(0, composed.bounds.h * U / 2, 0); mass.castShadow = true;
      tiers[2].add(mass);
      tiers[1].visible = false; tiers[2].visible = false;
      var ladder = OPT ? lodLadderFor(OPT, composed.stats.parts) : null;
      lodUnits.push({ key: b.key, tiers: tiers, ladder: ladder, level: 0, x: base[0], z: base[2] });
      stats.buildings.push({ key: b.key, parts: composed.stats.parts, windows: composed.stats.windows, heightM: +composed.stats.heightM.toFixed(1) });
    });

    /* scatter + path (world-authoring family) */
    var plan = WA ? planSite(WA) : null;
    var scatterMeshes = [];
    if (plan) {
      stats.zoneAudit = plan.zoneAudit;
      var postGeo = new THREE.CylinderGeometry(0.09 * U, 0.13 * U, 2.4 * U, 6);
      var lampGeo = new THREE.SphereGeometry(0.3 * U, 10, 8);
      var postMat = matFor('trim-metal', 0);
      var lampMat = new THREE.MeshStandardMaterial({ color: 0x201a08, emissive: 0xffc94a, emissiveIntensity: 2.2, roughness: 0.4 });
      var nL = plan.lanterns.points.length;
      var posts = new THREE.InstancedMesh(postGeo, postMat, nL);
      var lamps = new THREE.InstancedMesh(lampGeo, lampMat, nL);
      var bloomGeo = new THREE.IcosahedronGeometry(0.55 * U, 0);
      var bloomMat = new THREE.MeshStandardMaterial({ color: 0x3f7d35, roughness: 0.9, flatShading: true });
      var nB = plan.blooms.points.length;
      var blooms = new THREE.InstancedMesh(bloomGeo, bloomMat, nB);
      var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
      plan.lanterns.points.forEach(function (p, i) {
        var g = at(p.x, p.z, 0);
        m4.compose(v.set(g[0], g[1] + 1.2 * U, g[2]), q.setFromAxisAngle(up, p.rotY), s.setScalar(p.scale)); posts.setMatrixAt(i, m4);
        m4.compose(v.set(g[0], g[1] + 2.55 * U, g[2]), q, s); lamps.setMatrixAt(i, m4);
      });
      plan.blooms.points.forEach(function (p, i) {
        var g = at(p.x, p.z, 0);
        m4.compose(v.set(g[0], g[1] + 0.35 * U, g[2]), q.setFromAxisAngle(up, p.rotY), s.setScalar(p.scale)); blooms.setMatrixAt(i, m4);
      });
      [posts, lamps, blooms].forEach(function (im) { im.instanceMatrix.needsUpdate = true; im.castShadow = true; im.receiveShadow = true; group.add(im); scatterMeshes.push(im); });
      stats.lanterns = nL; stats.blooms = nB;
      if (OPT) stats.instancing = OPT.planInstancing(
        plan.lanterns.points.map(function () { return { geometry: 'lantern', material: 'lamp' }; })
          .concat(plan.blooms.points.map(function () { return { geometry: 'bloom', material: 'leaf' }; })), 4);
      var stoneGeo = new THREE.CylinderGeometry(0.85 * U, 0.95 * U, 0.16 * U, 9);
      var stoneMat = matFor('roof', 0.3);
      var stones = new THREE.InstancedMesh(stoneGeo, stoneMat, plan.path.stations.length);
      plan.path.stations.forEach(function (st, i) {
        var g = at(st.x, st.z, 0);
        m4.compose(v.set(g[0], g[1] + 0.08 * U, g[2]), q.setFromAxisAngle(up, st.heading), s.setScalar(1)); stones.setMatrixAt(i, m4);
      });
      stones.instanceMatrix.needsUpdate = true; stones.receiveShadow = true; group.add(stones); scatterMeshes.push(stones);
      stats.pathStones = plan.path.stations.length; stats.pathLengthM = +plan.path.lengthM.toFixed(1);
    }

    /* pool + buoy (water/sky family) */
    var pool = null, buoy = null, poolBaseY = 0;
    if (WS) {
      var pg = at(POND.at[0], POND.at[1], 0);
      poolBaseY = pg[1] + 0.85 * U;   // rim top (0.3U) + wave trough headroom (summed amp 0.4m)
      var rim = new THREE.Mesh(new THREE.BoxGeometry((POND.sizeM + 1.6) * U, 0.5 * U, (POND.sizeM + 1.6) * U), matFor('wall', 0.15));
      rim.position.set(pg[0], pg[1] + 0.05 * U, pg[2]); rim.receiveShadow = true; group.add(rim);
      var pal = WS.skyPalette(hourNow());
      var poolMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(
          pal.horizon[0] * 0.4 + pal.zenith[0] * 0.6,
          pal.horizon[1] * 0.4 + pal.zenith[1] * 0.6,
          pal.horizon[2] * 0.4 + pal.zenith[2] * 0.6),
        roughness: 0.12, metalness: 0.15, transparent: true, opacity: 0.92
      });
      var geo = new THREE.PlaneGeometry(POND.sizeM * U, POND.sizeM * U, 26, 26);
      geo.rotateX(-Math.PI / 2);
      pool = new THREE.Mesh(geo, poolMat);
      pool.position.set(pg[0], poolBaseY, pg[2]); pool.name = 'harvest-pool'; group.add(pool);
      buoy = new THREE.Group();
      var hull = new THREE.Mesh(new THREE.CylinderGeometry(0.5 * U, 0.65 * U, 0.7 * U, 10), matFor('trim-metal', 0));
      var beacon = new THREE.Mesh(new THREE.SphereGeometry(0.3 * U, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0x201a08, emissive: new THREE.Color(pal.sunColor[0], pal.sunColor[1], pal.sunColor[2]), emissiveIntensity: 2.4, roughness: 0.4 }));
      beacon.position.y = 0.75 * U;
      buoy.add(hull); buoy.add(beacon); buoy.name = 'harvest-buoy'; group.add(buoy);
      stats.sky = { hour: +hourNow().toFixed(2), sunIntensity: +pal.sunIntensity.toFixed(2) };
    }

    /* pedestal turntable + roster audit (character-model family) */
    var turntable = null;
    if (CM) {
      stats.roster = CM.validateRoster(ROSTER);
      var pp = at(PEDESTAL.at[0], PEDESTAL.at[1], 0);
      var ped = new THREE.Mesh(new THREE.CylinderGeometry(2.2 * U, 2.5 * U, 0.8 * U, 18), matFor('wall', 0));
      ped.position.set(pp[0], pp[1] + 0.4 * U, pp[2]); ped.castShadow = true; ped.receiveShadow = true; group.add(ped);
      turntable = new THREE.Group(); turntable.position.set(pp[0], pp[1] + 0.8 * U, pp[2]); group.add(turntable);
      var botH = 1.8;
      if (root.WorldBotBodies) {
        try {
          var bot = root.WorldBotBodies.build(THREE, 'scrap');
          bot.root.scale.setScalar(U);
          turntable.add(bot.root);
          botH = bot.height || 1.8;
          var box = new THREE.Box3().setFromObject(bot.root);
          stats.proportions = CM.auditProportions({
            min: [box.min.x / U, box.min.y / U, box.min.z / U],
            max: [box.max.x / U, box.max.y / U, box.max.z / U]
          });
        } catch (e) { stats.proportions = { ok: false, errors: [String(e && e.message)], warnings: [] }; }
      }
      var shots = CM.planTurnaround({ shots: 8, heightM: botH });
      var markerGeo = new THREE.ConeGeometry(0.22 * U, 0.7 * U, 6);
      var markerMat = new THREE.MeshStandardMaterial({ color: 0x10202c, emissive: 0x27e0ff, emissiveIntensity: 1.2, roughness: 0.5 });
      shots.forEach(function (sh) {
        var mk = new THREE.Mesh(markerGeo, markerMat);
        mk.position.set(pp[0] + sh.camera[0] * U, pp[1] + 0.35 * U, pp[2] + sh.camera[2] * U);
        group.add(mk);
      });
      stats.turnaroundShots = shots.length;
    }

    /* HUD badge */
    var hud = null;
    try {
      hud = document.createElement('div');
      hud.id = 'harvest-live-hud';
      hud.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9998;max-width:46vw;padding:8px 11px;background:rgba(5,10,8,.82);border:1px solid rgba(61,220,132,.5);border-radius:8px;color:#dfffe9;font:11px/1.5 monospace;pointer-events:none;white-space:pre-line';
      document.body.appendChild(hud);
    } catch (e) { hud = null; }
    function hudText() {
      var b = stats.budget, lines = ['HARVEST PROVING GROUNDS · ?harvest=0 off'];
      lines.push('roster ' + (stats.roster ? (stats.roster.ok ? ROSTER.length + '/' + ROSTER.length + ' OK' : 'FAIL ' + stats.roster.errors.length) : 'n/a')
        + ' · scatter ' + stats.lanterns + 'L/' + stats.blooms + 'B · path ' + stats.pathStones + ' stones');
      lines.push('buildings ' + stats.buildings.map(function (x) { return x.key + ' LOD' + (stats.lod[x.key] != null ? stats.lod[x.key] : 0); }).join(' · '));
      if (b) lines.push('budget(mobile): draws ' + b.metrics.drawCalls.status + ' ' + (b.metrics.drawCalls.value != null ? b.metrics.drawCalls.value : '?') + '/' + b.metrics.drawCalls.cap
        + ' · tris ' + b.metrics.triangles.status + ' · gate ' + stats.frameGate);
      return lines.join('\n');
    }

    /* tick: pool waves, buoy, turntable, LOD picks, budget + frame gate */
    var frameTimes = [], lastT = performance.now(), tickN = 0, quality = 1, lastAuditT = 0;
    function harvestCounts() {
      var draws = 0, tris = 0, mats = {};
      group.traverse(function (obj) {
        if (!obj.isMesh || !obj.visible) return;
        var vis = true, p = obj;
        while (p) { if (!p.visible) { vis = false; break; } p = p.parent; }
        if (!vis) return;
        draws++;
        var g = obj.geometry;
        if (g) {
          var idx = g.index ? g.index.count : (g.attributes.position ? g.attributes.position.count : 0);
          tris += Math.round(idx / 3) * (obj.isInstancedMesh ? obj.count : 1);
        }
        (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach(function (m) { if (m) mats[m.uuid] = true; });
      });
      return { drawCalls: draws, triangles: tris, materials: Object.keys(mats).length };
    }
    function tick(now) {
      requestAnimationFrame(tick);
      var dt = now - lastT; lastT = now;
      if (dt > 0 && dt < 250) { frameTimes.push(dt); if (frameTimes.length > 120) frameTimes.shift(); }
      tickN++;
      var t = now / 1000;
      if (pool && WS && (quality === 1 || tickN % 3 === 0)) {
        var pos = pool.geometry.attributes.position, nor = pool.geometry.attributes.normal;
        for (var i = 0; i < pos.count; i++) {
          var wx = pool.position.x + pos.getX(i), wz = pool.position.z + pos.getZ(i);
          pos.setY(i, WS.waveHeight(wx / U, wz / U, t) * U);
          var n = WS.waveNormal(wx / U, wz / U, t);
          nor.setXYZ(i, n[0], n[1], n[2]);
        }
        pos.needsUpdate = true; nor.needsUpdate = true;
      }
      if (buoy && WS) {
        var b = WS.buoyancy(pool.position.x / U, pool.position.z / U, t);
        buoy.position.set(pool.position.x, poolBaseY + b.height * U + 0.25 * U, pool.position.z);
        buoy.rotation.set(b.pitchRad, 0, b.rollRad);
      }
      if (turntable) turntable.rotation.y += dt * 0.00035;
      if (now - lastAuditT > 1000) {
        lastAuditT = now;
        var player = getPlayer();
        var px = player ? player.x : (o.camera ? o.camera.position.x : cx);
        var pz = player ? player.z : (o.camera ? o.camera.position.z : cz);
        lodUnits.forEach(function (u) {
          if (!u.ladder || !OPT) return;
          var distM = Math.hypot(px - u.x, pz - u.z) / U;
          var lvl = OPT.pickLod(u.ladder, distM, u.level, 0.12);
          if (lvl !== u.level) {
            u.level = lvl;
            u.tiers.forEach(function (tier, i) { tier.visible = i === lvl; });
          }
          stats.lod[u.key] = u.level;
        });
        if (OPT) {
          stats.budget = budgetReport(OPT, harvestCounts());
          var gate = OPT.frameGate(frameTimes, 16.7);
          stats.frameGate = gate.action;
          if (gate.action === 'step-down') quality = 0;
          else if (gate.action === 'step-up') quality = 1;
          scatterMeshes.forEach(function (im) { im.visible = quality === 1 || im === scatterMeshes[0]; });
        }
        if (hud) hud.textContent = hudText();
      }
    }
    requestAnimationFrame(tick);
    if (hud) hud.textContent = hudText();
    console.info('[harvest-live]', stats);
    root.__harvestLive = { group: group, stats: stats, site: { x: cx, z: cz, U: U } };
    return root.__harvestLive;
  }

  /* fallback self-attach if world-main never calls build (stale bundle) */
  var tries = 0;
  (function poll() {
    if (built) return;
    var D = root.__w3dDebug;
    if (D && D.scene && D.THREE && root.__loadPlayable) {
      build({
        THREE: D.THREE, scene: D.scene, camera: D.camera, renderer: D.renderer,
        getPlayer: function () { return D.camera ? D.camera.position : null; },
        heightAt: function (x, z) { return D.terrain && D.terrain.heightAt ? D.terrain.heightAt(x, z) : 0; }
      });
      return;
    }
    if (++tries < 120) setTimeout(poll, 1000);
  })();

  var api = { build: build, ROSTER: ROSTER, SLOT_MAP: SLOT_MAP, BUILDINGS: BUILDINGS, planSite: planSite, lodLadderFor: lodLadderFor, budgetReport: budgetReport, SITE: SITE, U: U };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HarvestLive = api;
})(typeof window !== 'undefined' ? window : globalThis);
