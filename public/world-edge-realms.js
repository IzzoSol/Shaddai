/* world-edge-realms.js — the EDGE REALMS beyond the island rim (2026-10-23, owner: "the edge of the realms is blocked off but we can
 * make it visually stunning and a sky realm later on ... edge realms (not on map) not accessible ... after you get really close you
 * can only go by foot and have certain cosmetics that aren't out yet").
 *
 *   window.WorldEdgeRealms.build({ THREE, GLTFLoader, scene, heightAt, getPlayer, isOnFoot, meta }) -> Promise<api>
 *
 * Art: Blender kit K31 (Shaddai/public/assets/kits/_src/k31_edge_realms.py, headless export tools/k31_export_bg.py):
 *   shaddai_edge_{harbor,arch,veil,rise}_v01.glb — origin = causeway head on the rim, realm extends outward (GLB -z)
 *   shaddai_edge_cloudsea_v01.glb — cloud ring 4.8-8.6 km at cloud_sea_m + the world-edge monolith curtain
 * NOT on the map (nothing is registered with WORLD_LAYOUT / minimap). The rim clamp in SHADDAI-WORLD-3D.html stays closed.
 * GATE: within GATE_M of a causeway head the player gets the rule: foot only, and the bearer of the realm's cosmetic
 * (skyward-pilgrim-veil — not released, not in any catalog) may pass. Crossing itself is NOT built yet: when the cosmetic ships
 * the server must own the check (client inventory is localStorage) and the rim clamp + ground height need a causeway exception.
 * Perf: each GLB = one mesh per material (2-3 draws per realm, ~1 for the cloud sea). ?edgerealms=0 = off.
 */
(function (root) {
  'use strict';
  var U = 7 / 1.8, BASE = '/assets/kits/', V = '?v=20261128a', GATE_M = 60;
  // compass degrees (clockwise from north = -z) — each sits beyond the realm whose palette it echoes
  var REALMS = [
    // 2026-10-23 owner layout: the SKY CLUSTER off the east rim over the Suburb city - Sky City hangs off the edge above it, the single
    // floating island (Veil) beyond it, Ringworld Rise (the half-circle city) further out, Cloud Harbor floating underneath; sky bridges
    // join them (see bridges below). r = metres from the world centre (head of the realm's causeway), z = metres above the rim ground.
    // 2026-10-23 owner re-layout (TURTLE): ONE AXIS at compass 97 - Star City on the land, Cloud Harbor just past the island's edge (r 5060 m, deck +40 m - at 4830 m its hanging rocks sat in the rim terrain) bridged to
    // it, Aurelia Sky City behind the harbor (deck +100 m, ramp up from the harbor), Scripture Veil (north) and Ringworld Rise (south) flanking
    // the Sky City at the same deck height with 150 m gaps. All share yaw 97 so the cluster reads as one composition. y = absolute metres.
    { id: 'harbor', deg: 97, r: 5060, y: 40, yaw: 97, label: 'Cloud Harbor' },
    { id: 'skycity', deg: 97, r: 6400, y: 100, yaw: 97, label: 'Aurelia Sky City' },
    { id: 'veil', deg: 90.36, r: 6443, y: 100, yaw: 97, label: 'Scripture Veil' },
    { id: 'rise', deg: 108.02, r: 6520, y: 100, yaw: 97, label: 'Ringworld Rise' },
    { id: 'arch', deg: 335.6, r: 4040, y: 756, yaw: 330, label: 'Ascension Arch' }   // owner placed it in Blender 2026-10-23: floating over the north-west mountains
  ];
  // Centre-readable cloud crest plan (2026-11-30): 72 overlapping accent clusters around the full
  // horizon. The east sky-cluster sector stays lower and farther back so the ring reads behind the
  // harbor/city instead of leaving a gap; all other sectors crest higher over the rim sightline.
  function cloudPuffPlan() {
    var seed = 20261130; function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    var out = [];
    for (var p = 0; p < 72; p++) {
      var deg = p / 72 * 360 + rnd() * 3, east = deg > 80 && deg < 115;
      var lobes = [], n = 3 + (rnd() * 2 | 0);
      for (var l = 0; l < n; l++) lobes.push({
        sxM: east ? 260 + rnd() * 180 : 230 + rnd() * 190,
        syM: east ? 38 + rnd() * 24 : 58 + rnd() * 48,
        szM: east ? 190 + rnd() * 120 : 170 + rnd() * 130,
        oxM: (rnd() - 0.5) * 220, oyM: (rnd() - 0.5) * 24, ozM: (rnd() - 0.5) * 170,
        yaw: rnd() * Math.PI * 2, shade: 0.9 + rnd() * 0.22
      });
      out.push({ deg: deg, eastShelf: east, rM: east ? 5800 + rnd() * 600 : 5100 + rnd() * 900, cyM: east ? 55 + rnd() * 20 : 105 + rnd() * 45, lobes: lobes });
    }
    return out;
  }

  // ── SKY CITY GUARDIAN TOLL (Izzo 2026-12-16): stairs/lift access to Aurelia Sky City is gated by a
  // deity/entity guardian at the Star City sky-bridge head. PRICE IS UNSET until Izzo sets it:
  //   config knob: window.__SHADDAI_CONFIG.skyCityTollSparks   (number of Sparks; unset/null = free pass, labelled in-world)
  //   payment hook (backend-owned, stubbed at this realm boundary): window.__SHADDAI_SKY_TOLL_HOOK__(sparks)
  //     -> boolean | Promise<boolean>; it alone may debit Sparks. This module never mints, never touches balances.
  //   Toll set + hook missing/declining/invalid config = FAIL-CLOSED (guardian refuses, no ride, no charge here).
  var SKY_TOLL_KNOB = 'window.__SHADDAI_CONFIG.skyCityTollSparks';
  function skyTollConfig(r) {
    var cfg = (r || root).__SHADDAI_CONFIG, v = cfg ? cfg.skyCityTollSparks : undefined;
    if (v === undefined || v === null || v === '') return { mode: 'free-pass', sparks: null, knob: SKY_TOLL_KNOB };
    if (typeof v === 'number' && isFinite(v) && v > 0) return { mode: 'toll', sparks: v, knob: SKY_TOLL_KNOB };
    return { mode: 'invalid', sparks: null, knob: SKY_TOLL_KNOB };
  }
  function skyTollDecision(cfg, hookResult) {   // pure: may the guardian open the lift?
    if (!cfg || cfg.mode === 'free-pass') return { allow: true, freePass: true, msg: 'The Guardian bows: "No toll is set by Izzo yet — pass freely, and know it is a free pass, not a price."' };
    if (cfg.mode === 'toll' && hookResult === true) return { allow: true, freePass: false, msg: 'The Guardian accepts the toll of ' + cfg.sparks + ' Sparks. The lift to Aurelia Sky City opens.' };
    if (cfg.mode === 'toll') return { allow: false, freePass: false, msg: 'The Guardian bars the lift: "The toll is ' + cfg.sparks + ' Sparks, and it has not been paid." (payment hook unavailable or declined — fail-closed)' };
    return { allow: false, freePass: false, msg: 'The Guardian bars the lift: the toll config is invalid (' + SKY_TOLL_KNOB + '). Fail-closed until Izzo sets it.' };
  }
  // pure: walkable height (world units) on an arched sky-bridge segment, or null off-deck.
  function bridgeSurfaceY(seg, x, z) {
    if (!seg) return null;
    var dx = seg.x1 - seg.x0, dz = seg.z1 - seg.z0, l2 = dx * dx + dz * dz || 1;
    var t = ((x - seg.x0) * dx + (z - seg.z0) * dz) / l2;
    if (t < 0 || t > 1) return null;
    if (Math.hypot(x - seg.x0 - dx * t, z - seg.z0 - dz * t) > seg.halfW) return null;
    return seg.y0 + (seg.y1 - seg.y0) * t + Math.sin(Math.PI * t) * seg.arch;
  }
  function glyphTexture(THREE) {   // light-script for the Scripture Veil ribbons (procedural strokes; no font, no file)
    var c = document.createElement('canvas'); c.width = 256; c.height = 512; var g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, 256, 512); g.strokeStyle = '#ffd9a0'; g.lineCap = 'round';
    var seed = 7; function r() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
    for (var col = 0; col < 6; col++) for (var row = 0; row < 18; row++) {
      var x = 22 + col * 40, y = 14 + row * 28; g.lineWidth = 1.5 + r() * 1.5; g.globalAlpha = 0.55 + r() * 0.45;
      for (var s = 0, n = 2 + (r() * 4 | 0); s < n; s++) { g.beginPath(); g.moveTo(x + r() * 18 - 9, y + r() * 18 - 9); g.quadraticCurveTo(x + r() * 24 - 12, y + r() * 24 - 12, x + r() * 18 - 9, y + r() * 18 - 9); g.stroke(); }
    }
    var t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function build(o) {
    if (typeof location !== 'undefined' && /[?&]edgerealms=0/.test(location.search || '')) return Promise.resolve(null);
    var THREE = o.THREE, meta = o.meta || {}, rim = (+meta.rim_m || 4800) * U, seaY = (meta.cloud_sea_m != null ? +meta.cloud_sea_m : -160) * U;
    var loader = new o.GLTFLoader(), group = new THREE.Group(); group.name = 'edge-realms'; o.scene.add(group);
    // 2026-11-28 compression lane: kits are meshopt-compressed; decode via o.meshopt or a self-loaded decoder.
    if (o.meshopt) loader.setMeshoptDecoder(o.meshopt);
    else { var _mp = Promise.resolve().then(function () { return import('three/addons/libs/meshopt_decoder.module.js'); }).then(function (m) { return m.MeshoptDecoder; }).catch(function () { return null; }).then(function (d) { if (d && loader.setMeshoptDecoder) loader.setMeshoptDecoder(d); }); var _ol = loader.load.bind(loader); loader.load = function (u, ok, pr, er) { _mp.then(function () { _ol(u, ok, pr, er); }); }; }
    var heads = [], anim = [], distanceMats = [], detailMat = null, puffMat = null, bridgeLampMat = null, lastMsg = 0, stats = { loaded: 0, failed: 0 }, anchors = {}, bridgeSegs = [], skyGate = null;
    // SKY BRIDGES: arched glowing decks between realm anchor points (Blender-local metres of each GLB -> world). One mesh per material.
    function wp(id, bx, by, bz) { var A2 = anchors[id]; if (!A2) return null; var v = new THREE.Vector3(bx, bz, -by); A2.s.localToWorld(v); return v; }
    function bridges() {
      // [from, bx, by, bz, to, bx, by, bz, widthM] in each GLB's Blender-local metres (+x = south, +y = outward). TURTLE: axial 30 m, side 20 m.
      var L = [['star', 0, 340, 18, 'harbor', 0, 8, 0, 30], ['harbor', 0, 1110, 0, 'skycity', 0, 8, 0, 30],
               ['skycity', -322, 480, 0, 'veil', 255, 400, 0, 20], ['skycity', 322, 480, 0, 'rise', -755, 520, 0, 20]];
      var deck = [], rail = [], blamps = [], under = [];
      L.forEach(function (b) {
        var p0 = wp(b[0], b[1], b[2], b[3]), p1 = wp(b[4], b[5], b[6], b[7]); if (!p0 || !p1) return;
        var d = new THREE.Vector3().subVectors(p1, p0), len = d.length(), side = new THREE.Vector3(-d.z, 0, d.x).normalize(), N = 40, W = (b[8] || 10) / 2 * U, arch = Math.min(25 * U, len * 0.06);
        bridgeSegs.push({ from: b[0], to: b[4], x0: p0.x, y0: p0.y, z0: p0.z, x1: p1.x, y1: p1.y, z1: p1.z, halfW: W, arch: arch });
        for (var i = 0; i < N; i++) {
          var t0 = i / N, t1 = (i + 1) / N, a0 = p0.clone().lerp(p1, t0), a1 = p0.clone().lerp(p1, t1); a0.y += Math.sin(Math.PI * t0) * arch; a1.y += Math.sin(Math.PI * t1) * arch;
          var l0 = a0.clone().addScaledVector(side, -W), r0 = a0.clone().addScaledVector(side, W), l1 = a1.clone().addScaledVector(side, -W), r1 = a1.clone().addScaledVector(side, W);
          deck.push(l0, r0, r1, l0, r1, l1, l0, r1, r0, l0, l1, r1);
          if (i % 5 === 0) { blamps.push(l0.clone(), r0.clone()); }
          var u0 = a0.clone().setY(a0.y - 1.2 * U), u1 = a1.clone().setY(a1.y - 1.2 * U), uw = W * 0.35; under.push(u0.clone().addScaledVector(side, -uw), u1.clone().addScaledVector(side, -uw), u1.clone().addScaledVector(side, uw), u0.clone().addScaledVector(side, -uw), u1.clone().addScaledVector(side, uw), u0.clone().addScaledVector(side, uw));
          [[l0, l1], [r0, r1]].forEach(function (e) { var u0 = e[0].clone(), u1 = e[1].clone(), h = 2.4 * U; rail.push(u0, u1, u1.clone().setY(u1.y + h), u0, u1.clone().setY(u1.y + h), u0.clone().setY(u0.y + h)); rail.push(u0, u1.clone().setY(u1.y + h), u1, u0, u0.clone().setY(u0.y + h), u1.clone().setY(u1.y + h)); });
        }
      });
      function mesh(pts, mat) { var g = new THREE.BufferGeometry().setFromPoints(pts); g.computeVertexNormals(); var m2 = new THREE.Mesh(g, mat); m2.name = 'sky-bridges'; group.add(m2); return m2; }
      if (deck.length) mesh(deck, new THREE.MeshStandardMaterial({ color: 0xece6d8, emissive: 0x2a3440, emissiveIntensity: 0.35, roughness: 0.5, metalness: 0.2, side: THREE.DoubleSide }));
      if (rail.length) {   // TURTLE: edge light shifts from soft amber low to cool teal at altitude
        var rm = mesh(rail, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, side: THREE.DoubleSide, toneMapped: false })), pa = rm.geometry.attributes.position, ca = new Float32Array(pa.count * 3);
        var lo = new THREE.Color(0xffb347), hi = new THREE.Color(0x5fffe0), cc = new THREE.Color(), y0 = -40 * U, y1 = 120 * U;
        for (var i = 0; i < pa.count; i++) { cc.copy(lo).lerp(hi, Math.max(0, Math.min(1, (pa.getY(i) - y0) / (y1 - y0)))); ca[i * 3] = cc.r; ca[i * 3 + 1] = cc.g; ca[i * 3 + 2] = cc.b; }
        rm.geometry.setAttribute('color', new THREE.BufferAttribute(ca, 3));
      }
      if (under.length) mesh(under, new THREE.MeshBasicMaterial({ color: 0x5fffe0, transparent: true, opacity: 0.7, side: THREE.DoubleSide, toneMapped: false }));   /* underside glow strip */
      if (blamps.length) {   // bridge light posts (both rails): white post + warm cap
        var pg = new THREE.CylinderGeometry(0.16 * U, 0.24 * U, 7 * U, 6); pg.translate(0, 3.5 * U, 0); var cg = new THREE.SphereGeometry(1.3 * U, 10, 8); cg.translate(0, 7.2 * U, 0);
        bridgeLampMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false });   // finish loop 2: caps ride the lamp curve in tick() (dim by day, full at dusk/night)
        var pm = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0xece6d8, roughness: 0.4, metalness: 0.3 }), blamps.length), cm = new THREE.InstancedMesh(cg, bridgeLampMat, blamps.length), bm4 = new THREE.Matrix4();
        blamps.forEach(function (v, k) { bm4.makeTranslation(v.x, v.y, v.z); pm.setMatrixAt(k, bm4); cm.setMatrixAt(k, bm4); });
        [pm, cm].forEach(function (m) { m.name = 'sky-bridge-lamps'; m.computeBoundingSphere(); group.add(m); });
      }
      stats.bridges = L.length;
    }
    function load(file) { return new Promise(function (res) { loader.load(BASE + file + V, function (g) { stats.loaded++; res(g.scene); }, null, function (e) { stats.failed++; console.warn('[edge-realms]', file, e && e.message); res(null); }); }); }
    // OUTER-VISIBILITY LIFT (2026-11-30, owner: "you never added the clouds outside the realm and those cities"):
    // the edge kits render, but under the default Tron rig their bodies read near-black from inside the realm
    // (measured albedo medians: Rise 0.046, Sky City 0.307, Harbor 0.461, cloudsea 0.505) and the cloud-sea band
    // sits below the rim-crest sightline from ground level. Accent-only fix: lift the shipped vertex colours /
    // material response in place (no geometry moved, no placement changed) and add a faceted cloud-puff accent
    // ring just beyond the rim (cloudPuffs below) so the outer clouds read over the crest.
    function liftVertexColors(geo, exponent, gain) {
      if (!geo || geo.userData.__outerLift) return; geo.userData.__outerLift = true;
      var ca = geo.attributes && geo.attributes.color; if (!ca) return;
      exponent = exponent || 0.5; gain = gain || 1.08;
      for (var i = 0; i < ca.count; i++) {
        ca.setXYZ(i, Math.min(1, Math.pow(ca.getX(i), exponent) * gain), Math.min(1, Math.pow(ca.getY(i), exponent) * gain), Math.min(1, Math.pow(ca.getZ(i), exponent) * gain));
      }
      ca.needsUpdate = true;
    }
    function liftMaterial(mat, profile) {
      if (!mat || !mat.isMeshStandardMaterial) return mat;
      var n = mat.name || '', c = mat.clone();
      if (profile === 'sky') {
        if (n === 'shaddai_body') { c.metalness = 0.08; c.envMapIntensity = 1.9; c.emissive.setHex(0x24405f); c.emissiveIntensity = 0.75; }
        else if (n.indexOf('em_') === 0) { c.emissiveIntensity = (c.emissiveIntensity || 1) * 1.8; c.envMapIntensity = 1.45; }
      } else if (profile === 'cloudsea') {
        if (n === 'shaddai_body') { c.metalness = 0.02; c.envMapIntensity = 2.0; c.emissive.setHex(0x2a4566); c.emissiveIntensity = 0.85; }
      } else if (profile === 'arctic') {
        c.color.setRGB(Math.min(1, Math.pow(c.color.r, 0.62) * 1.08), Math.min(1, Math.pow(c.color.g, 0.62) * 1.08), Math.min(1, Math.pow(c.color.b, 0.62) * 1.08));
        c.envMapIntensity = 1.65;
        if (n === 'ar_edge') c.emissiveIntensity = 5.0;
        else if (n === 'ar_ice') c.emissiveIntensity = (c.emissiveIntensity || 1) * 2.0;
        else if (n === 'ar_gold') c.emissiveIntensity = (c.emissiveIntensity || 1) * 1.35;
      }
      return c;
    }
    function dress(obj, profile) {
      obj.traverse(function (m) {
        if (!m.isMesh || !m.material) return; var n = m.material.name || '';
        m.matrixAutoUpdate = false; m.updateMatrix();
        m.userData.noCull = true;   // landmarks: PerfGuard speck-cull must never layer-hide an edge mesh
        if (n === 'edge_veil') { m.material = new THREE.MeshBasicMaterial({ color: m.material.emissive || 0x9fe4ff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }); anim.push({ kind: 'veil', mat: m.material }); }
        else if (n === 'edge_water') { m.material = new THREE.MeshStandardMaterial({ color: 0x0aa585, emissive: 0x0a5a4a, emissiveIntensity: 0.6, metalness: 0.35, roughness: 0.08, transparent: true, opacity: 0.86, side: THREE.DoubleSide }); anim.push({ kind: 'water', mat: m.material }); }   // emerald, glinting (owner water ref)
        else if (n === 'edge_script') { var t = glyphTexture(THREE); t.repeat.set(1, 1); m.material = new THREE.MeshBasicMaterial({ map: t, color: 0xffb347, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }); anim.push({ kind: 'script', tex: t }); }
        else if (profile) {
          if (n === 'shaddai_body' && profile === 'sky') liftVertexColors(m.geometry, 0.5, 1.08);
          else if (n === 'shaddai_body' && profile === 'cloudsea') liftVertexColors(m.geometry, 0.42, 1.1);
          m.material = Array.isArray(m.material) ? m.material.map(function (mm) { return liftMaterial(mm, profile); }) : liftMaterial(m.material, profile);
        }
      });
    }
    // CLOUD-PUFF ACCENT RING (2026-11-30, centre-readable pass): 72 overlapping faceted clusters in
    // the cloudsea's own style. Non-east sectors crest at roughly 163-256 m; the east sector is a
    // lower, farther shelf (roughly 93-137 m) so the ring reads behind the harbor/sky-city cluster.
    // The shipped cloud sea itself stays at cloud_sea_m; no existing geometry or placement changes.
    function cloudPuffs() {
      var base = new THREE.IcosahedronGeometry(1, 1).toNonIndexed();
      var bp = base.attributes.position, bn = base.attributes.normal;
      var pos = [], nor = [], col = [];
      var cTop = new THREE.Color(0xf4f8ff), cMid = new THREE.Color(0xc7d6e6), cBot = new THREE.Color(0x8296ad), cc = new THREE.Color();
      var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), nv = new THREE.Vector3();
      var plan = cloudPuffPlan();
      plan.forEach(function (P) {
        var a = P.deg * Math.PI / 180, r = P.rM * U;
        var cx = Math.sin(a) * r, cz = -Math.cos(a) * r, cy = P.cyM * U;
        P.lobes.forEach(function (L) {
          e.set(0, L.yaw, 0); q.setFromEuler(e);
          m4.compose(new THREE.Vector3(cx + L.oxM * U, cy + L.oyM * U, cz + L.ozM * U), q, new THREE.Vector3(L.sxM * U, L.syM * U, L.szM * U));
          for (var i = 0; i < bp.count; i++) {
            v.fromBufferAttribute(bp, i); var ly = v.y;
            v.applyMatrix4(m4); pos.push(v.x, v.y, v.z);
            nv.fromBufferAttribute(bn, i).transformDirection(m4); nor.push(nv.x, nv.y, nv.z);
            cc.copy(ly > 0.25 ? cTop : (ly > -0.3 ? cMid : cBot)).multiplyScalar(L.shade);
            col.push(cc.r, cc.g, cc.b);
          }
        });
      });
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      var mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0, envMapIntensity: 1.35, emissive: 0x1b2c44, emissiveIntensity: 0.6 }));
      mesh.name = 'cloud-puff-accents'; mesh.userData.noCull = true; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; puffMat = mesh.material;
      group.add(mesh); stats.cloudPuffs = plan.length;
    }
    // DISTANCE BEACONS (2026-11-30): accent lights seated on the shipped emissive skyline geometry
    // and on the existing harbor/sky-city bridge endpoints. They make the real silhouettes legible
    // at 5-6.5 km without moving, scaling, or rebuilding any landmark.
    function materialPoints(id, matName, maxPoints, minSepM, lowFrac, highFrac) {
      var A = anchors[id]; if (!A || !A.s) return [];
      var pts = [], v = new THREE.Vector3();
      A.s.updateMatrixWorld(true);
      A.s.traverse(function (m) {
        if (!m.isMesh || !m.geometry || !m.geometry.attributes || !m.geometry.attributes.position) return;
        var mats = Array.isArray(m.material) ? m.material : [m.material], hit = false;
        mats.forEach(function (mm) { if (mm && mm.name === matName) hit = true; });
        if (!hit) return;
        var pa = m.geometry.attributes.position, step = Math.max(1, Math.floor(pa.count / 2500));
        for (var i = 0; i < pa.count; i += step) { v.fromBufferAttribute(pa, i); m.localToWorld(v); pts.push(v.clone()); }
      });
      if (!pts.length) return [];
      pts.sort(function (a, b) { return b.y - a.y; });
      var minY = pts[pts.length - 1].y, spanY = pts[0].y - minY;
      var low = minY + spanY * (lowFrac == null ? 0 : lowFrac), high = minY + spanY * (highFrac == null ? 1 : highFrac), out = [];
      for (var i = 0; i < pts.length && out.length < maxPoints; i++) {
        if (pts[i].y < low || pts[i].y > high) continue;
        var clear = true;
        for (var j = 0; j < out.length; j++) if (out[j].distanceTo(pts[i]) < minSepM * U) { clear = false; break; }
        if (clear) out.push(pts[i]);
      }
      return out;
    }
    function skylinePoints(id, matName, maxPoints, minSepM, floorFrac) {
      return materialPoints(id, matName, maxPoints, minSepM, floorFrac == null ? 0.45 : floorFrac, 1);
    }
    // CLOUD-CITY CLOSE DETAILS (2026-11-30 finalization): the shipped edge GLBs are merged exterior
    // kits with no separate enterable-interior nodes. Their emissive geometry carries the window /
    // interior-light read, so seat small warm/teal glow points on that real geometry through the
    // lower and middle bands as well as the skyline. This finishes the close view without inventing
    // rooms or moving/rebuilding any landmark geometry.
    function cloudCityDetails() {
      var pts = [];
      function addBand(id, matName, maxPoints, minSepM, lowFrac, highFrac, warmEvery) {
        materialPoints(id, matName, maxPoints, minSepM, lowFrac, highFrac).forEach(function (p, i) {
          pts.push({ p: p, color: warmEvery && i % warmEvery === 0 ? 0xffd9a0 : (id === 'harbor' ? 0x9fe4ff : 0x5fffd0) });
        });
      }
      addBand('skycity', 'em_edge_skycity', 90, 18, 0.08, 0.78, 3);
      addBand('harbor', 'em_edge_harbor', 55, 16, 0.05, 0.72, 4);
      addBand('rise', 'em_edge_rise', 40, 20, 0.08, 0.75, 3);
      // 2026-11-30 snow-stairs lane: window bands on veil/arch so the floating cities
      // read lit from the snow mountains and summit platforms, not only from centre.
      addBand('veil', 'em_edge_veil', 26, 22, 0.06, 0.7, 4);
      addBand('arch', 'em_edge_arch', 22, 24, 0.06, 0.7, 4);
      if (!pts.length) { stats.cloudCityDetails = 0; return; }
      var glow = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), pts.length);
      glow.name = 'cloud-city-interior-glow'; glow.userData.noCull = true; glow.frustumCulled = false; detailMat = glow.material;
      var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
      pts.forEach(function (b, i) {
        m4.compose(b.p, q, new THREE.Vector3(2.2 * U, 2.2 * U, 2.2 * U)); glow.setMatrixAt(i, m4);
        c.setHex(b.color); glow.setColorAt(i, c);
      });
      if (glow.instanceColor) glow.instanceColor.needsUpdate = true;
      glow.instanceMatrix.needsUpdate = true; group.add(glow); stats.cloudCityDetails = pts.length;
    }
    function distanceAccents() {
      var pts = [], traces = [];
      function add(p, rM, beamM, color) { if (p) pts.push({ p: p.clone(), rM: rM, beamM: beamM || 0, color: color }); }
      function trace(id, matName, color) { skylinePoints(id, matName, 36, 45, 0.3).forEach(function (p) { traces.push({ p: p.clone(), color: color }); }); }
      skylinePoints('skycity', 'em_edge_skycity', 8, 90).forEach(function (p) { add(p, 20, 0, 0x5fffd0); });
      skylinePoints('harbor', 'em_edge_harbor', 6, 80).forEach(function (p) { add(p, 18, 0, 0x9fe4ff); });
      skylinePoints('rise', 'em_edge_rise', 8, 100).forEach(function (p) { add(p, 19, 0, 0xff7a5c); });
      skylinePoints('veil', 'em_edge_veil', 4, 80).forEach(function (p) { add(p, 17, 0, 0xffb347); });
      skylinePoints('arch', 'em_edge_arch', 4, 100).forEach(function (p) { add(p, 18, 0, 0xbfeaff); });
      trace('skycity', 'em_edge_skycity', 0x5fffd0); trace('harbor', 'em_edge_harbor', 0x9fe4ff);
      trace('rise', 'em_edge_rise', 0xff7a5c); trace('veil', 'em_edge_veil', 0xffb347); trace('arch', 'em_edge_arch', 0xbfeaff);
      [['harbor', 0, 8, 24], ['harbor', -80, 8, 24], ['harbor', 80, 8, 24], ['harbor', 0, 1110, 24],
       ['skycity', 0, 8, 30], ['skycity', -322, 480, 30], ['skycity', 322, 480, 30]].forEach(function (b) {
        add(wp(b[0], b[1], b[2], b[3]), 16, 110, 0xffd9a0);
      });
      if (!pts.length && !traces.length) { stats.distanceBeacons = 0; return; }
      var m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
      if (traces.length) {
        var glow = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 7), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), traces.length);
        glow.name = 'landmark-skyline-glow'; glow.userData.noCull = true; glow.frustumCulled = false; distanceMats.push({ mat: glow.material, base: 0.3 });
        traces.forEach(function (b, i) { m4.compose(b.p, q, new THREE.Vector3(38 * U, 38 * U, 38 * U)); glow.setMatrixAt(i, m4); c.setHex(b.color); glow.setColorAt(i, c); });
        if (glow.instanceColor) glow.instanceColor.needsUpdate = true;
        glow.instanceMatrix.needsUpdate = true; group.add(glow);
      }
      if (!pts.length) { stats.distanceBeacons = traces.length; return; }
      var sphere = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }), pts.length);
      sphere.name = 'landmark-beacons'; sphere.userData.noCull = true; sphere.frustumCulled = false; distanceMats.push({ mat: sphere.material, base: 0.95 });
      var beamGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true); beamGeo.translate(0, 0.5, 0);
      var beams = new THREE.InstancedMesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }), pts.length);
      beams.name = 'landmark-beacon-beams'; beams.userData.noCull = true; beams.frustumCulled = false; distanceMats.push({ mat: beams.material, base: 0.42 });
      pts.forEach(function (b, i) {
        m4.compose(b.p, q, new THREE.Vector3(b.rM * U, b.rM * U, b.rM * U)); sphere.setMatrixAt(i, m4);
        c.setHex(b.color); sphere.setColorAt(i, c); beams.setColorAt(i, c);
        m4.compose(b.p, q, new THREE.Vector3(10 * U, Math.max(0.001, b.beamM * U), 10 * U)); beams.setMatrixAt(i, m4);
      });
      if (sphere.instanceColor) sphere.instanceColor.needsUpdate = true;
      if (beams.instanceColor) beams.instanceColor.needsUpdate = true;
      sphere.instanceMatrix.needsUpdate = true; beams.instanceMatrix.needsUpdate = true;
      group.add(sphere); group.add(beams); stats.distanceBeacons = pts.length + traces.length;
    }
    var jobs = REALMS.map(function (R) {
      return load('shaddai_edge_' + R.id + '_v01.glb').then(function (s) {
        if (!s) return; var a = R.deg * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a), r0 = R.r ? R.r * U : rim - 3 * U;
        var hx = dx * r0, hz = dz * r0, hy = R.y != null ? R.y * U : Math.max(0, o.heightAt ? o.heightAt(dx * (rim - 15 * U), dz * (rim - 15 * U)) : 0) + (R.z || 0) * U;   // y = absolute metres (owner-placed)
        s.scale.setScalar(U); s.position.set(hx, hy, hz); s.rotation.y = -(R.yaw != null ? R.yaw * Math.PI / 180 : a); dress(s, 'sky'); group.add(s); s.updateMatrixWorld(true);
        heads.push({ id: R.id, label: R.label, x: hx, z: hz, y: hy, cosmetic: (s.children[0] && s.children[0].userData && s.children[0].userData.cosmetic) || 'skyward-pilgrim-veil' });
        if (R.id === 'rise') ringCars(s, hx, hz);
        anchors[R.id] = { s: s };
      });
    });
    // THE SKYWARD PORTAL over the Grid (owner: "above the platform in the shaddai grid and floating with a big portal but it's closed"):
    // stair foot on the Sky Nexus deck (opposite SHADDAI's temple island, which floats off -Z), island + 22 m ring floating out past
    // the deck rail. Same sealed gate as the rim realms. o.portalAnchor() -> {x, y, z, yaw} overrides the default spot.
    // SUBURB STAR CITY (K35, owner 2026-10-23 + TURTLE direction): the hexagram terrace city on the Suburb rim directly under the sky city,
    // lift towers + braided ladders up to it. Compass 97, 4330 m out, sat on the highest ground of its footprint (terrace skirts reach 30 m down).
    jobs.push(load('shaddai_suburb_star_v01.glb').then(function (s) {
      if (!s) return; var a = 97 * Math.PI / 180, cx = Math.sin(a) * 4330 * U, cz = -Math.cos(a) * 4330 * U, g = -Infinity;
      for (var rr = 0; rr <= 480; rr += 160) for (var k = 0; k < 12; k++) { var t = k * Math.PI / 6; if (o.heightAt) g = Math.max(g, o.heightAt(cx + Math.cos(t) * rr * U, cz + Math.sin(t) * rr * U)); }
      if (!isFinite(g)) g = 0;
      s.scale.setScalar(U * 1.25); s.position.set(cx, g - 20 * U, cz); s.rotation.y = -a; dress(s, 'sky'); group.add(s); s.updateMatrixWorld(true); stats.starCity = true; anchors.star = { s: s };
    }));
    // ARCTIC PEAK CITY (K36, owner 2026-10-23): ice towers on four arctic summits joined by glass ice-bridges in a loop, a skyway from the summit
    // tower to the Ascension Arch and a walkway down to an ice dock on the arctic river. The GLB is in WORLD metres (placed at the origin).
    // Boats from the dock need thermal gear (same sealed-gate check as the sky realms; the real ownership check must move server-side).
    jobs.push(load('shaddai_arctic_peaks_v01.glb').then(function (s) {
      if (!s) return; s.scale.setScalar(U); dress(s, 'arctic'); group.add(s); s.updateMatrixWorld(true); stats.arcticPeaks = true;
      var DK = [-1572.2, 2912.3, 4.5]; heads.push({ id: 'icedock', label: 'Ice Dock - boats need thermal gear', x: DK[0] * U, z: -DK[1] * U, y: DK[2] * U, cosmetic: 'arctic-thermal-suit' });
      // WALKABLE (owner 2026-10-23: "make sure it's accessible"): bridge decks (with their sag), tower landing decks and the skyway balcony are ride
      // surfaces; E at a glass lift (tower base) rides up to its deck and back. Geometry from the kit's sidecar JSON.
      return fetch(BASE + 'shaddai_arctic_peaks_v01.json' + V).then(function (r) { return r.json(); }).then(function (J) {
        var T4 = root.__w3dDebug && root.__w3dDebug.terrainV4; if (!T4 || !T4.addRideExtra) return;
        // 2026-11-29 lane-13R2 fix: the dock walkway (span 5) profile runs under a terrain ridge (mesh up to
        // 92.9 m above the profile), so heightAt followed the ridge and the controller hit >0.45 m steps
        // (1.02 m per 0.25 m substep) and a blocked crest. Grade any span whose terrain rises above its
        // profile: sampled base = max(profile, mesh across the span width), then the slope-limited majorant
        // (S=1.7 => <=0.425 m per 0.25 m substep) keeps the ride surface on top with no step defects.
        var GRADE = [];
        if (T4.meshHeightAt) for (var gi = 0; gi < J.spans.length; gi++) { var GS = J.spans[gi], ga = GS[0], gb = GS[1], gdx = gb[0] - ga[0], gdy = gb[1] - ga[1], glen = Math.hypot(gdx, gdy), gux = gdx / glen, guy = gdy / glen, gpx = -guy, gpy = gux, gn = Math.max(2, Math.round(glen)), gh = [], gneed = false, gs, gl2;
          for (gs = 0; gs <= gn; gs++) { var gsm = gs / gn * glen, gu = glen > 44 ? Math.max(0, Math.min(1, (gsm - 22) / (glen - 44))) : gs / gn, gp = ga[2] + (gb[2] - ga[2]) * gu - Math.sin(Math.PI * gu) * GS[3], gm = -1e9;
            for (gl2 = -GS[2] / 2; gl2 <= GS[2] / 2; gl2 += 1) gm = Math.max(gm, T4.meshHeightAt((ga[0] + gux * gsm + gpx * gl2) * U, -(ga[1] + guy * gsm + gpy * gl2) * U) / U);
            if (gm > gp) gneed = true; gh.push(Math.max(gp, gm)); }
          if (!gneed) { GRADE.push(null); continue; }
          var gds = glen / gn, gS = 1.7;
          for (gs = 1; gs <= gn; gs++) gh[gs] = Math.max(gh[gs], gh[gs - 1] - gS * gds);
          for (gs = gn - 1; gs >= 0; gs--) gh[gs] = Math.max(gh[gs], gh[gs + 1] - gS * gds);
          // a mesh bump can leave a local rise against the net descent that blocks the slide down;
          // flatten those with a suffix/prefix max (keeps slope <= gS and stays above the base)
          var gdir = gb[2] >= ga[2] ? 1 : -1, gbump = 0;
          for (gs = 0; gs < gn; gs++) gbump = Math.max(gbump, (gdir < 0 ? gh[gs + 1] - gh[gs] : gh[gs] - gh[gs + 1]) / gds);
          if (gbump > 0.85) { if (gdir < 0) { for (gs = gn - 1; gs >= 0; gs--) gh[gs] = Math.max(gh[gs], gh[gs + 1]); } else { for (gs = 1; gs <= gn; gs++) gh[gs] = Math.max(gh[gs], gh[gs - 1]); } }
          GRADE.push({ h: gh, n: gn, len: glen }); }
        // GRADED WALKWAY RIBBON (2026-11-30): where the ride surface had to be graded over a terrain ridge
        // (dock walkway, span 5), the GLB deck still follows the buried profile, so the walkway vanished
        // into the ridge. Draw an ice ribbon on the graded ride height so the visible walkway matches the
        // walkable one. Accent only; spans without a grade keep their GLB decks untouched.
        for (var wi = 0; wi < J.spans.length; wi++) { var GR2 = GRADE[wi]; if (!GR2) continue; var WS = J.spans[wi], wa = WS[0], wb = WS[1], wdx = wb[0] - wa[0], wdy = wb[1] - wa[1], wl = Math.hypot(wdx, wdy) || 1, wpx = -wdy / wl * WS[2] / 2, wpy = wdx / wl * WS[2] / 2, wpos = [], widx = [];
          for (var ws2 = 0; ws2 <= GR2.n; ws2++) { var wt = ws2 / GR2.n, wcx = wa[0] + wdx * wt, wcy = wa[1] + wdy * wt, wy = (GR2.h[ws2] + 0.4) * U;
            wpos.push((wcx - wpx) * U, wy, -(wcy - wpy) * U, (wcx + wpx) * U, wy, -(wcy + wpy) * U);
            if (ws2 < GR2.n) { var wk = ws2 * 2; widx.push(wk, wk + 1, wk + 2, wk + 1, wk + 3, wk + 2); } }
          var wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3)); wg.setIndex(widx); wg.computeVertexNormals();
          var wm = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ color: 0xbfe3ff, emissive: 0x2a6a9a, emissiveIntensity: 0.6, roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide, envMapIntensity: 1.4 }));
          wm.name = 'arctic-graded-walkway'; wm.userData.noCull = true; wm.matrixAutoUpdate = false; group.add(wm); }
        T4.addRideExtra(function (x, z) { var bx = x / U, by = -z / U, best = null, i, q;
          for (i = 0; i < J.tops.length; i++) { q = J.tops[i]; if (Math.hypot(bx - q[0], by - q[1]) < 22) best = Math.max(best == null ? -1e9 : best, q[2]); }
          // 2026-11-29 lane-13 fix: balcony pad is r6 at the skyway root only — the old r20 disc buried the summit
          // deck (549.8 m) under a 40 m cliff ring and walled off spans 0/3. Span heights now start at the deck
          // edge (u remapped past the r22 discs) instead of the tower centre, removing 2-24 m steps at disc edges.
          q = J.balcony; if (Math.hypot(bx - q[0], by - q[1]) < 6) best = Math.max(best == null ? -1e9 : best, q[2]);
          for (i = 0; i < J.spans.length; i++) { var S = J.spans[i], a = S[0], b = S[1], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1, t = ((bx - a[0]) * dx + (by - a[1]) * dy) / l2;
            if (t < 0 || t > 1) continue; if (Math.hypot(bx - a[0] - dx * t, by - a[1] - dy * t) > S[2] / 2) continue;
            var len = Math.sqrt(l2), u = len > 44 ? Math.max(0, Math.min(1, (t * len - 22) / (len - 44))) : t;
            var zz = a[2] + (b[2] - a[2]) * u - Math.sin(Math.PI * u) * S[3], GR = GRADE[i];
            if (GR) { var gf = t * GR.n, gi2 = Math.min(GR.n - 1, Math.floor(gf)); zz = GR.h[gi2] + (GR.h[gi2 + 1] - GR.h[gi2]) * (gf - gi2); }
            best = Math.max(best == null ? -1e9 : best, zz); }
          return best == null ? null : best * U; });
        addEventListener('keydown', function (e) {
          if (e.code !== 'KeyE' || e.repeat) return; var P = root.__w3dDebug && root.__w3dDebug.playerPos; if (!P) return;
          for (var i = 0; i < J.lifts.length; i++) { var L = J.lifts[i], px = P.x / U, pz = -P.z / U, d = Math.hypot(px - L[0], pz - L[1]), py = P.y / U, summit = J.balcony && Math.abs(L[0] - 20 - J.balcony[0]) < 1 && Math.abs(L[1] - J.balcony[1]) < 1, ty, msg;
            // 2026-11-29 lane-13 fix: the skyway balcony sits 40 m above the summit deck, and the player controller's
            // 0.45 m step-up blocks walking up that step — the balcony + skyway span were unreachable. The summit lift
            // now runs a second stage: ground -> deck -> balcony pad (E at the pad rides back down to the deck).
            if (summit && py >= J.balcony[2] - 5 && Math.hypot(px - J.balcony[0], pz - J.balcony[1]) <= 6) { ty = L[3] + 0.5; P.x = (L[0] - 12) * U; msg = 'Ice lift ▼ tower deck'; }
            else if (d > 6) continue;
            else if (summit && py >= L[3] - 5 && py < J.balcony[2] - 5) { ty = J.balcony[2] + 0.5; P.x = J.balcony[0] * U; P.z = -J.balcony[1] * U; msg = 'Ice lift ▲ skyway balcony'; }
            else if (summit && py >= J.balcony[2] - 5) { ty = L[3] + 0.5; msg = 'Ice lift ▼ tower deck'; }
            else if (py < L[3] - 5) { ty = L[3] + 0.5; P.x = (L[0] - 12) * U; msg = 'Ice lift ▲ tower deck'; }
            // 2026-11-29 lane-13R2 fix: the down ride changed only P.y — the host resyncs the controller only
            // when x/z move, and the deck ride disc makes the ground at the lift xz the deck itself, so the
            // down ride was a no-op. Land just outside the r22 disc on the real terrain instead.
            else { P.x = (L[0] + 3) * U; ty = (T4.meshHeightAt ? T4.meshHeightAt(P.x, P.z) / U : L[2]) + 0.5; msg = 'Ice lift ▼ ground'; }
            e.stopImmediatePropagation(); e.preventDefault(); P.y = ty * U;
            if (root.__toast) root.__toast(msg); return; }
        }, true);
      }).catch(function (e) { console.warn('[edge-realms] arctic json', e && e.message); });
    }));
    // THE EVIL CITADEL (K38, owner 2026-10-23): a ~300 m indigo fortress with a brain dome behind the Void Castle (world metres, placed at the origin).
    jobs.push(load('shaddai_void_citadel_v01.glb').then(function (s) { if (!s) return; s.scale.setScalar(U); dress(s); group.add(s); s.updateMatrixWorld(true); stats.citadel = true;
      return fetch(BASE + 'shaddai_void_citadel_v01.json' + V).then(function (r) { return r.json(); }).then(function (J) {   // colliders + walk-in halls + the DUNGEON
        var LL = root.WORLD_LAYOUT; (J.colliders || []).forEach(function (c) { if (LL && LL.realmColliders) LL.realmColliders.push({ x: Math.round(c[0] * U), z: Math.round(-c[1] * U), r: Math.round(c[2] * U), label: 'void-citadel' }); });
        if (root.buildWorldCollision && LL) try { root.buildWorldCollision(LL); } catch (e) { }
        var I = root.__realmDressInteriors = root.__realmDressInteriors || [];
        I.push({ id: 'citadel-throne', recipe: 'castle-hall', x: J.keep_gate[0] * U, z: -J.keep_gate[1] * U, yaw: Math.PI, w: 23, d: 17, h: 8.5 });
        I.push({ id: 'citadel-dungeon', recipe: 'dungeon', x: J.dungeon[0] * U, z: -J.dungeon[1] * U, yaw: Math.PI, w: 30, d: 22, h: 7 });   // the underground castle below the stair
        (J.fort_gates || []).forEach(function (fg, k) { I.push({ id: 'citadel-fort-' + k, recipe: 'castle-hall', x: fg[0] * U, z: -fg[1] * U, yaw: Math.PI, w: 18, d: 14, h: 6 }); });
        if (root.WorldRealmInteriors) try { root.WorldRealmInteriors.sync(); } catch (e) { }
        root.__citadel = J;
        // SECRET LINE (owner 2026-10-24: "an empty dungeon underneath that has a secret train to the marketplace"): an underground stop under the dungeon.
        // It appears on the ring-train menu (and so on the Marketplace line) only once you have found the dungeon stair (kept per browser).
        if (J.secret_stop) {
          var SS = J.secret_stop, found = false; try { found = localStorage.getItem('w3d_citadel_secret') === '1'; } catch (e) { }
          var addStop = function () { var Tr = root.__worldTransitApi; if (Tr && Tr.addStation) Tr.addStation({ id: 'citadel-secret', name: 'Citadel Dungeon (secret line)', x: SS[0] * U, z: -SS[1] * U, y: SS[2] * U, underground: true }); };
          if (found) addStop(); else { var iv = setInterval(function () { var P = o.getPlayer && o.getPlayer(); if (!P) return; if (Math.hypot(P.x / U - J.dungeon[0], -P.z / U - J.dungeon[1]) < 30) { clearInterval(iv); try { localStorage.setItem('w3d_citadel_secret', '1'); } catch (e) { } addStop(); if (root.__toast) root.__toast('A hidden train line rumbles beneath the dungeon...'); } }, 1000); }
        }
      }).catch(function (e) { console.warn('[edge-realms] citadel json', e && e.message); }); }));
    // NEON SAKURA HOVER ARENA (K39, owner refs 2026-10-23): the walled hover-skate colosseum beside the Southern Colosseum. Rideable bowl:
    // flat floor r < 48 m, quarter-pipe 48-62 m up to 10 m (terrain ride-extra, so boards and walkers both use it); the 66 m wall is the wall-ride face.
    jobs.push(load('shaddai_hover_arena_v01.glb').then(function (s) {
      if (!s) return; var ax = 380 * U, az = 3050 * U, g = o.heightAt ? o.heightAt(ax, az) : 0; s.scale.setScalar(U); s.position.set(ax, g, az); dress(s); group.add(s); s.updateMatrixWorld(true); stats.hoverArena = true;
      root.__hoverArena = { x: ax, z: az, y: g, r: 62 * U };
      var T4 = root.__w3dDebug && root.__w3dDebug.terrainV4;
      if (T4 && T4.addRideExtra) T4.addRideExtra(function (x, z) { var r = Math.hypot(x - ax, z - az) / U; if (r > 62) return null; return g + (r < 48 ? 0.6 : 10 * Math.pow((r - 48) / 14, 2)) * U; });
    }));
    // CRYSTAL SEA PLATFORM (owner 2026-10-23: "make the platform a water platform same aesthetic and a bridge that connects to the other water buildings"):
    // reef-language deck (white clearcoat, wood, gold rail, glass band, rim pods, piers) + the glass bridge to Reef B. World metres at the origin.
    jobs.push(load('shaddai_ocean_platform_v01.glb').then(function (s) { if (!s) return; s.scale.setScalar(U); dress(s); group.add(s); s.updateMatrixWorld(true); stats.oceanPlatform = true; }));
    jobs.push(load('shaddai_edge_portal_v01.glb').then(function (s) {
      if (!s) return; var A = (o.portalAnchor && o.portalAnchor()) || { x: 0, y: 200, z: 118, yaw: Math.PI };
      s.scale.setScalar(U); s.position.set(A.x, A.y, A.z); s.rotation.y = A.yaw; dress(s); group.add(s); s.updateMatrixWorld(true);
      heads.push({ id: 'portal', label: 'The Skyward Portal', x: A.x, z: A.z, y: A.y, cosmetic: 'skyward-pilgrim-veil', minY: A.y - 20 });
    }));
    jobs.push(load('shaddai_edge_cloudsea_v01.glb').then(function (s) { if (!s) return; s.scale.setScalar(U); s.position.set(0, seaY, 0); dress(s, 'cloudsea'); group.add(s); s.updateMatrixWorld(true); }));
    // RING CARS (owner: "a road in the middle of the ring arch buildings that you can [ride] via ring car"): pods on the crest road of
    // the Ringworld Rise arch, two lanes in opposite directions. The road + arc come from K31 extras (ring_r/cy/cz/th, Blender metres);
    // Blender (x,y,z) -> glTF local (x, z, -y). Ambient for now — boarding opens with the sky-realm release (same gate as the rim).
    var cars = [], carNear = null;
    function ringCars(s, hx, hz) {
      var root_ = null, proto = null; s.traverse(function (n) { if (n.userData && n.userData.ring_r) root_ = n; if (/^ring_car/.test(n.name)) proto = n; });
      if (!root_ || !proto) return; proto.visible = false;
      var D = root_.userData, Rc = D.ring_r + D.ring_th + 0.6;
      for (var lane = 0; lane < 2; lane++) for (var k = 0; k < 9; k++) {
        var c = proto.clone(); c.visible = true; c.matrixAutoUpdate = true; c.rotation.order = 'ZYX'; root_.add(c);
        cars.push({ o: c, t: k / 9 * Math.PI, dir: lane ? -1 : 1, s: lane ? -8 : 8 });
      }
      carNear = { x: hx, z: hz, Rc: Rc, cy: D.ring_cy, cz: D.ring_cz };
    }
    function tickCars(dt) {
      if (!cars.length) return; var p = o.getPlayer && o.getPlayer(); if (p && Math.hypot(p.x - carNear.x, p.z - carNear.z) > 5200 * U / 1.0) return;
      for (var i = 0; i < cars.length; i++) {
        var C = cars[i]; C.t += C.dir * 0.032 * dt; if (C.t > Math.PI) C.t -= Math.PI; if (C.t < 0) C.t += Math.PI;
        var t = C.t; C.o.position.set(carNear.Rc * Math.cos(t), carNear.cz + carNear.Rc * Math.sin(t), -(carNear.cy + C.s));
        C.o.rotation.set(0, C.dir < 0 ? Math.PI : 0, t - Math.PI / 2);
      }
    }
    function owns(id) {   // client view only — the real check must be server-side when the cosmetic ships
      try { var G = root.WorldGear, st = G && G.state && G.state(); return !!(st && st.owned && st.owned[id]); } catch (e) { return false; }
    }
    function near() {
      var p = o.getPlayer && o.getPlayer(); if (!p) return null;
      for (var i = 0; i < heads.length; i++) { var h = heads[i]; if (h.minY != null && !(p.y > h.minY)) continue; if (Math.hypot(p.x - h.x, p.z - h.z) < (h.id === 'portal' ? 25 : GATE_M) * U) return h; }
      return null;
    }
    function check() {   // what the gate says right now (also used by tests)
      var h = near(); if (!h) return null;
      var foot = !o.isOnFoot || o.isOnFoot();
      if (!foot) return { realm: h.id, open: false, msg: h.label + ' — past the rim you go by foot only. Dismount to approach the veil.' };
      if (!owns(h.cosmetic)) return { realm: h.id, open: false, msg: h.label + ' — sealed. The veil opens for bearers of the Skyward Pilgrim Veil (not yet released).' };
      return { realm: h.id, open: true, msg: h.label + ' — the veil knows you. (Crossing opens with the sky-realm release.)' };
    }
    var lastT = 0;
    function tick(t) {
      var dt = lastT ? Math.min(0.1, t - lastT) : 0; lastT = t; tickCars(dt);
      // Distance accents are sized for a 5-6.5 km read. Fade them out as the player approaches so
      // the close cloud-city view shows the shipped buildings and small interior-glow details,
      // not 20-38 m beacon spheres.
      // Night-aware accents (2026-11-30 finish loop): beacons/traces and the cloud-city window
      // glow read strongest at night and sit quieter by day. FINISH LOOP 2: lamp-like accents
      // (window glow, beacons, bridge caps) ride the shared lampFactor curve so they warm
      // through dusk with the city lamps and interiors; the aurora crest tint below stays on
      // the night factor (it tracks the aurora, not the lamps). No clock keeps the prior look.
      var nf = 0.74, lf = null;
      try { if (root.WorldDayClock && root.WorldDayClock.night) nf = Math.max(0, Math.min(1, root.WorldDayClock.night())); } catch (e) {}
      try { if (root.WorldDayClock && root.WorldDayClock.lamp) lf = Math.max(0, Math.min(1, root.WorldDayClock.lamp())); } catch (e) {}
      if (lf == null) lf = nf;
      if (detailMat) detailMat.opacity = 0.35 + 0.5 * lf;
      if (bridgeLampMat) bridgeLampMat.color.setHex(0xffd9a0).multiplyScalar(0.3 + 0.7 * lf);
      // The cloud crest catches the realm's aurora glow at night (emissive tint only — the
      // puffs' baked top/mid/bottom tones stay, no new light, no new draw call).
      if (puffMat) {
        var mid = null;
        try { var ck = root.WorldDayClock && root.WorldDayClock.now && root.WorldDayClock.now(); if (ck && ck.auroraMid) mid = ck.auroraMid; } catch (e) {}
        if (mid) { var pk = nf * 0.55; puffMat.emissive.setRGB(0.011 + (mid[0] - 0.011) * pk, 0.027 + (mid[1] - 0.027) * pk, 0.063 + (mid[2] - 0.063) * pk); puffMat.emissiveIntensity = 0.6 * (0.7 + 0.6 * nf); }
      }
      if (distanceMats.length) {
        var p = o.getPlayer && o.getPlayer(), nearestM = Infinity;
        if (p) for (var hi = 0; hi < heads.length; hi++) nearestM = Math.min(nearestM, Math.hypot(p.x - heads[hi].x, p.z - heads[hi].z) / U);
        var fade = isFinite(nearestM) ? Math.max(0, Math.min(1, (nearestM - 700) / 1500)) : 1;
        fade = fade * fade * (3 - 2 * fade);
        for (var di = 0; di < distanceMats.length; di++) distanceMats[di].mat.opacity = distanceMats[di].base * fade * (0.7 + 0.3 * lf);
      }
      for (var i = 0; i < anim.length; i++) { var A = anim[i]; if (A.kind === 'veil') A.mat.opacity = 0.26 + 0.12 * Math.sin(t * 1.7 + i); else if (A.kind === 'water') A.mat.emissiveIntensity = 0.5 + 0.25 * Math.sin(t * 3.1 + i); else A.tex.offset.y = -t * 0.035; }
      var c = check(), now = Date.now();
      if (c && now - lastMsg > 9000 && root.__toast) { root.__toast(c.msg); lastMsg = now; }
    }
    // FAR EXEMPTION (2026-11-28, sweep lane C): the POTATO/LOW far cut (4/6 km) clipped the cloud ring + sky cluster from the centre.
    // world-main asks each frame how far the camera must see for the edge landmarks actually in view: realm heads (+2 km realm-extent
    // margin) and 12 sample points on the cloudsea outer band (8.6 km, +300 m margin). Returns units, capped at the full 48000u view.
    function farRequired(pos, dir, cosThresh, baseFarU) {
      var req = baseFarU;
      function consider(x, y, z, marginU) {
        var dx = x - pos.x, dy = y - pos.y, dz = z - pos.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz), need = d + marginU;
        if (need <= req || d === 0) return;
        if ((dx * dir.x + dy * dir.y + dz * dir.z) / d <= cosThresh) return;
        req = need;
      }
      for (var i = 0; i < heads.length; i++) consider(heads[i].x, heads[i].y, heads[i].z, 2000 * U);
      for (var k = 0; k < 12; k++) { var a = k * Math.PI / 6; consider(Math.sin(a) * 8600 * U, seaY, -Math.cos(a) * 8600 * U, 300 * U); }
      return Math.min(req, 48000);
    }

    // SKY GATE (2026-12-16): walkable sky-bridge decks (ride surfaces on the existing bridge geometry —
    // no remake) + the Guardian entity and glass lift at the Star City bridge head. E at the Guardian =
    // toll check, then lift to the Sky City bridge landing; E at the landing lift = free ride back down
    // (toll is for ascent only). A granted pass sets root.__skyCityPass, which world-main's rim clamp
    // honours for the sky-cluster sector only; returning clears it.
    function skyGateBuild() {
      if (!bridgeSegs.length) return;
      var T4 = root.__w3dDebug && root.__w3dDebug.terrainV4;
      if (T4 && T4.addRideExtra) T4.addRideExtra(function (x, z) {
        var best = null;
        for (var i = 0; i < bridgeSegs.length; i++) { var y = bridgeSurfaceY(bridgeSegs[i], x, z); if (y != null) best = best == null ? y : Math.max(best, y); }
        // deck aprons at the harbor + sky-city landings (rectangular, bridge-aligned) so arrival feet land on deck, not cloud sea
        for (var j = 0; j < bridgeSegs.length; j++) { var sg = bridgeSegs[j]; if (sg.to !== 'harbor' && sg.to !== 'skycity') continue;
          var dx = sg.x1 - sg.x0, dz = sg.z1 - sg.z0, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
          var along = (x - sg.x1) * ux + (z - sg.z1) * uz, side = Math.abs((x - sg.x1) * -uz + (z - sg.z1) * ux);
          if (along > -10 * U && along < 420 * U && side < 170 * U) best = best == null ? sg.y1 : Math.max(best, sg.y1); }
        return best;
      });
      var up = bridgeSegs.filter(function (sg) { return sg.from === 'star'; })[0] || bridgeSegs[0];
      var sky = bridgeSegs.filter(function (sg) { return sg.to === 'skycity'; })[0];
      if (!up || !sky) return;
      skyGate = { foot: { x: up.x0, y: up.y0, z: up.z0 }, top: { x: sky.x1, y: sky.y1, z: sky.z1 }, busy: false };
      var gold = new THREE.MeshStandardMaterial({ color: 0xd8b25a, emissive: 0x6a4a08, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.75 });
      var robe = new THREE.MeshStandardMaterial({ color: 0xf2ead2, emissive: 0x2a2416, emissiveIntensity: 0.4, roughness: 0.6, metalness: 0.15 });
      var glow = new THREE.MeshBasicMaterial({ color: 0x5fffe0, toneMapped: false });
      function guardianAt(pt, name, scale) {   // code-built deity/entity: robed figure, halo ring, wings, staff — no disc/pad
        var g = new THREE.Group(); g.name = name;
        var body = new THREE.Mesh(new THREE.CylinderGeometry(1.1 * U, 2.6 * U, 9 * U, 10), robe); body.position.y = 4.5 * U; g.add(body);
        var chest = new THREE.Mesh(new THREE.SphereGeometry(1.7 * U, 14, 10), gold); chest.position.y = 9.6 * U; chest.scale.y = 1.25; g.add(chest);
        var head = new THREE.Mesh(new THREE.SphereGeometry(1.15 * U, 16, 12), robe); head.position.y = 12.4 * U; g.add(head);
        var halo = new THREE.Mesh(new THREE.TorusGeometry(2.1 * U, 0.14 * U, 8, 40), glow); halo.position.y = 14.6 * U; halo.rotation.x = Math.PI / 2.6; g.add(halo);
        [-1, 1].forEach(function (sd) { var wing = new THREE.Mesh(new THREE.ConeGeometry(1.5 * U, 9 * U, 6), robe);
          wing.position.set(sd * 3.4 * U, 10.5 * U, -0.8 * U); wing.rotation.z = sd * 1.05; wing.scale.z = 0.28; g.add(wing); });
        var staff = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * U, 0.12 * U, 13 * U, 6), gold); staff.position.set(2.9 * U, 6.5 * U, 0.6 * U); g.add(staff);
        var orb = new THREE.Mesh(new THREE.SphereGeometry(0.75 * U, 14, 10), glow); orb.position.set(2.9 * U, 13.4 * U, 0.6 * U); g.add(orb);
        g.position.set(pt.x, pt.y, pt.z); g.scale.setScalar(scale || 1); g.traverse(function (m) { m.userData.noCull = true; });
        group.add(g); return g;
      }
      function liftFrame(pt, name) {   // glass lift frame beside the guardian: 4 gold posts + glass cab + crown ring
        var g = new THREE.Group(); g.name = name;
        var glass = new THREE.MeshStandardMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.28, roughness: 0.12, metalness: 0.1, side: THREE.DoubleSide });
        var cab = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * U, 3.2 * U, 7 * U, 18, 1, true), glass); cab.position.y = 3.5 * U; g.add(cab);
        var floor = new THREE.Mesh(new THREE.CylinderGeometry(3.4 * U, 3.4 * U, 0.35 * U, 18), gold); floor.position.y = 0.18 * U; g.add(floor);
        var crown = new THREE.Mesh(new THREE.TorusGeometry(3.4 * U, 0.22 * U, 8, 36), gold); crown.position.y = 7.2 * U; crown.rotation.x = Math.PI / 2; g.add(crown);
        for (var k = 0; k < 4; k++) { var a = k * Math.PI / 2 + Math.PI / 4;
          var post = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * U, 0.16 * U, 7.2 * U, 6), gold);
          post.position.set(Math.cos(a) * 3.4 * U, 3.6 * U, Math.sin(a) * 3.4 * U); g.add(post); }
        g.position.set(pt.x + 9 * U, pt.y, pt.z); g.traverse(function (m) { m.userData.noCull = true; });
        group.add(g); return g;
      }
      guardianAt(skyGate.foot, 'sky-city-guardian', 1);
      liftFrame(skyGate.foot, 'sky-city-lift-foot');
      guardianAt(skyGate.top, 'sky-city-guardian-top', 0.8);
      liftFrame(skyGate.top, 'sky-city-lift-top');
      stats.skyGate = true; stats.bridgeSegs = bridgeSegs.length;
      addEventListener('keydown', function (e) {
        if (e.code !== 'KeyE' || e.repeat || !skyGate || skyGate.busy) return;
        var P = root.__w3dDebug && root.__w3dDebug.playerPos; if (!P) return;
        var nearPt = function (pt) { return Math.hypot(P.x - pt.x, P.z - pt.z) < 16 * U && Math.abs(P.y - pt.y) < 18 * U; };
        var toast = function (m) { if (root.__toast) root.__toast(m); };
        if (nearPt(skyGate.top) && root.__skyCityPass) {   // descent is free; clears the rim-clamp pass
          e.stopImmediatePropagation(); e.preventDefault();
          P.x = skyGate.foot.x + 9 * U; P.z = skyGate.foot.z; P.y = skyGate.foot.y + 1 * U;
          root.__skyCityPass = false; toast('The Guardian inclines its head. The lift carries you down from Aurelia Sky City.'); return;
        }
        if (!nearPt(skyGate.foot)) return;
        e.stopImmediatePropagation(); e.preventDefault();
        if (o.isOnFoot && !o.isOnFoot()) { toast('The Guardian: "Approach on foot. No mounts, no craft past this gate."'); return; }
        var cfg = skyTollConfig(root);
        var grant = function (hookResult) {
          var d = skyTollDecision(cfg, hookResult); toast(d.msg); skyGate.busy = false;
          if (!d.allow) return;   // fail-closed: no pass, no move, no balance touched here
          root.__skyCityPass = true;
          P.x = skyGate.top.x + 9 * U; P.z = skyGate.top.z; P.y = skyGate.top.y + 1 * U;
        };
        if (cfg.mode !== 'toll') { grant(null); return; }
        var hook = root.__SHADDAI_SKY_TOLL_HOOK__;
        if (typeof hook !== 'function') { grant(false); return; }
        skyGate.busy = true;
        try { Promise.resolve(hook(cfg.sparks)).then(function (r) { grant(r === true); }, function () { grant(false); }); }
        catch (err) { grant(false); }
      }, true);
    }
    return Promise.all(jobs).then(function () {
      try { bridges(); } catch (e) { console.warn('[edge-realms] bridges', e && e.message); }
      try { skyGateBuild(); } catch (e) { console.warn('[edge-realms] sky gate', e && e.message); }
      try { cloudPuffs(); } catch (e) { console.warn('[edge-realms] cloud puffs', e && e.message); }
      try { distanceAccents(); } catch (e) { console.warn('[edge-realms] distance accents', e && e.message); }
      try { cloudCityDetails(); } catch (e) { console.warn('[edge-realms] cloud city details', e && e.message); }
      var api = { group: group, heads: heads, cars: cars, check: check, tick: tick, owns: owns, farRequired: farRequired, stats: function () { return { realms: heads.length, loaded: stats.loaded, failed: stats.failed, bridges: stats.bridges || 0, cloudPuffs: stats.cloudPuffs || 0, distanceBeacons: stats.distanceBeacons || 0, cloudCityDetails: stats.cloudCityDetails || 0, skyGate: !!stats.skyGate, bridgeSegs: stats.bridgeSegs || 0 }; }, skyGate: function () { return skyGate; }, skyToll: function () { return skyTollConfig(root); } };
      root.__edgeRealms = api; return api;
    });
  }
  root.WorldEdgeRealms = { build: build, REALMS: REALMS, cloudPuffPlan: cloudPuffPlan, skyTollConfig: skyTollConfig, skyTollDecision: skyTollDecision, bridgeSurfaceY: bridgeSurfaceY, SKY_TOLL_KNOB: SKY_TOLL_KNOB };
})(typeof window !== 'undefined' ? window : this);
