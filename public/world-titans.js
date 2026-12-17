/* world-titans.js — REALM TITANS (owner 2026-10-23 refs: ornate armoured samurai-aztec giants "to fight in the terrains"). One titan per land
 * realm (K41 rigged GLB: 12 bones, clips idle / walk / slam), tinted to its realm. Moderate giant scale ~16 m (Israel 2026-12-01: "not crazy
 * crazy giant"), ornate layered-armor detail pass (lamellar shoulder stacks, horned crest, chest medallion, cloud ring at the feet) built as
 * our own geometry on the rig root. AI: idles at its post; walks at you inside 160 units; ground-slams inside 26 units (telegraphed by the
 * wind-up, 26 dmg if you are still within 22 units at the impact frame). Hit it with melee or projectiles; at 0 HP it falls and stays down
 * (story kill, no loot yet - any reward must be server-owned). HP/damage numbers unchanged by the scale/detail pass.
 *   window.WorldTitans.build({ THREE, GLTFLoader, scene, cloneSkinned, heightAt, getPlayer, onHitPlayer, meta }) -> Promise<api>
 *   api.meleeHit(pos, fwd, range, dmg) · api.beamHit(pos, fwd, range, dmg) (NEXUS laser 3D hitscan vs body cylinder)
 *   api.hitTest(pos, r) -> id · api.damage(id, amt) · api.titans · api.update(dt)
 * ?titans=0 = off.
 */
(function (root) {
  'use strict';
  var U = 0.4, PLACE = 7 / 1.8, URL = '/assets/creatures/titan-rigged.glb?v=20261024a'; // native GLB is 41.75 m tall; U 0.4 -> ~16.7 m moderate giant; PLACE keeps the original home search radii
  var REALMS = { arctic: [330, 0x9fd8ff], darkforest: [285, 0x3f6a50], desert: [24, 0xc9933f], volcano: [66, 0xb3361a], meadow: [152, 0x6da14a], suburb: [112, 0xd8d0b8], void: [8, 0x5a2fd0], forest: [100, 0x2f8a4a] };
  function build(o) {
    if (typeof location !== 'undefined' && /[?&]titans=0\b/.test(location.search)) return Promise.resolve(null);
    var THREE = o.THREE, H = o.heightAt, api = { titans: [] };
    return new Promise(function (res) { new o.GLTFLoader().load(URL, res, undefined, function () { res(null); }); }).then(function (g) {
      if (!g) { console.warn('[titans] model missing'); return null; }
      var group = new THREE.Group(); group.name = 'world-titans'; o.scene.add(group);
      var wl = ((o.meta && +o.meta.water_level_m) || 2) + 6;
      Object.keys(REALMS).forEach(function (rid, i) {
        var R = REALMS[rid], best = null;
        for (var r = 3500; r <= 4300; r += 100) { var a = R[0] * Math.PI / 180, x = Math.sin(a) * r * PLACE, z = -Math.cos(a) * r * PLACE, h = H(x, z); if (h > wl * PLACE && (!best || Math.abs(r - 3800) < Math.abs(best.r - 3800))) best = { x: x, z: z, h: h, r: r }; }
        if (!best) return;
        var s = i === 0 ? g.scene : (o.cloneSkinned ? o.cloneSkinned(g.scene) : g.scene.clone(true));
        var tint = new THREE.Color(R[1]);
        s.traverse(function (m) { if (m.isMesh && m.material) { m.material = m.material.clone(); if (/armour/.test(m.material.name) && m.material.color) { m.material.color.lerp(tint, 0.55); m.material.color.lerp(new THREE.Color(0x4a3016), 0.45); } if (/suit/.test(m.material.name) && m.material.color) m.material.color.lerp(new THREE.Color(0x33220f), 0.65); if (m.material.envMapIntensity !== undefined) m.material.envMapIntensity = 1.1; m.castShadow = true; m.frustumCulled = false; } });
        // Ornate detail r2+r3 (2026-12-01, refs CNCJACK3/CNCJACK4/CNCRONIN2): dense bone-attached lamellar
        // armor — cuirass + skirt rows, sode shoulder stacks, limb guards, ornate horned helm with face
        // mask, studded war club, back banner, cloud ring; r3 adds full-circumference coverage shells
        // sized to measured per-bone slab extents so no plain body slab reads from any angle.
        // Our own geometry, native model units (41.75 tall).
        // Bone local axes (measured): head/spine/hips identity; arm/leg bones local +Y runs down the limb,
        // local -Z faces front. Plates are instanced per bone so the armor moves with idle/walk/slam.
        (function ornate(root3, tintC) {
          if (!THREE.MeshStandardMaterial || !THREE.InstancedMesh || !THREE.BoxGeometry) return; // headless fakes: detail is visual only
          var bronze = new THREE.MeshStandardMaterial({ color: 0xa8743a, metalness: 1, roughness: 0.32, flatShading: true, envMapIntensity: 1.3 });
          var gold = new THREE.MeshStandardMaterial({ color: 0xe0aa45, metalness: 1, roughness: 0.22, flatShading: true, envMapIntensity: 1.4 });
          var iron = new THREE.MeshStandardMaterial({ color: 0x434a54, metalness: 1, roughness: 0.46, flatShading: true, envMapIntensity: 1.15 });
          var plateMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.34, flatShading: true, envMapIntensity: 1.25 });
          var shellMat = new THREE.MeshStandardMaterial({ color: 0x8a5f30, metalness: 1, roughness: 0.38, flatShading: true, envMapIntensity: 1.25 });
          var lacquer = new THREE.MeshStandardMaterial({ color: tintC.clone().lerp(new THREE.Color(0x14141c), 0.72), metalness: 0.35, roughness: 0.3, flatShading: true, envMapIntensity: 1.1 });
          var cloth = new THREE.MeshStandardMaterial({ color: tintC.clone().lerp(new THREE.Color(0x14100c), 0.6), metalness: 0, roughness: 0.92 });
          var gem = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: tintC, emissiveIntensity: 1.6, roughness: 0.3 });
          var cloud = new THREE.MeshStandardMaterial({ color: 0xf2ead8, roughness: 0.95, metalness: 0 });
          var cBronze = new THREE.Color(0xa8743a), cGold = new THREE.Color(0xd9a441), cRealm = tintC.clone().lerp(new THREE.Color(0x8a5a2a), 0.4);
          var bones = {}; root3.traverse(function (o) { if (o.isBone) bones[o.name] = o; });
          function grp(boneName) { var b = bones[boneName]; if (!b) return null; var g = new THREE.Group(); g.name = 'titan-armor-' + boneName; b.add(g); return g; }
          function add(parent, geo, mat, x, y, z, rx, ry, rz) { if (!parent) return null; var m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx || 0, ry || 0, rz || 0); m.castShadow = true; parent.add(m); return m; }
          var plateGeo = new THREE.BoxGeometry(1, 1, 1);
          function plates(parent) { // instanced lamellar plates with per-plate colour
            var items = [];
            return {
              add: function (x, y, z, rx, ry, rz, sx, sy, sz, col) { items.push({ x: x, y: y, z: z, rx: rx || 0, ry: ry || 0, rz: rz || 0, sx: sx, sy: sy, sz: sz, col: col }); },
              build: function () {
                if (!parent || !items.length) return;
                var im = new THREE.InstancedMesh(plateGeo, plateMat, items.length);
                var M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3();
                items.forEach(function (it, i) { E.set(it.rx, it.ry, it.rz); Q.setFromEuler(E); V.set(it.x, it.y, it.z); S.set(it.sx, it.sy, it.sz); M.compose(V, Q, S); im.setMatrixAt(i, M); if (im.setColorAt) im.setColorAt(i, it.col); });
                im.castShadow = true; im.frustumCulled = false; parent.add(im);
              }
            };
          }
          function arcRow(ps, cy, rx, rz, n, pw, ph, tilt, cols, a0, a1) { // plates along an ellipse arc (front = +Z)
            for (var i = 0; i < n; i++) { var a = a0 + (a1 - a0) * (n === 1 ? 0.5 : i / (n - 1)); var x = Math.sin(a) * rx, z = Math.cos(a) * rz;
              ps.add(x, cy, z, tilt, a, 0, pw, ph, 0.42, cols[i % cols.length]); }
          }
          // ── HEAD: ornate horned helm + face mask ──
          var hg = grp('head');
          if (hg) {
            add(hg, new THREE.SphereGeometry(3.55, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), bronze, 0, 4.4, 0); // helm dome
            add(hg, new THREE.TorusGeometry(3.55, 0.34, 8, 22).rotateX(Math.PI / 2), gold, 0, 4.35, 0); // brim ring
            add(hg, new THREE.CylinderGeometry(3.7, 3.9, 0.55, 18), iron, 0, 3.85, 0); // helm band
            for (var hi = 0; hi < 10; hi++) { var ha = hi / 10 * Math.PI * 2; add(hg, new THREE.SphereGeometry(0.3, 6, 5), gold, Math.sin(ha) * 3.85, 3.85, Math.cos(ha) * 3.85); } // band rivets
            [-1, 1].forEach(function (sd) {
              var curve = new THREE.CatmullRomCurve3([new THREE.Vector3(sd * 2.4, 5.4, 0), new THREE.Vector3(sd * 4.6, 6.4, -0.4), new THREE.Vector3(sd * 5.4, 8.6, -0.6), new THREE.Vector3(sd * 4.9, 10.6, -0.4)]);
              add(hg, new THREE.TubeGeometry(curve, 10, 0.55, 7), gold, 0, 0, 0); // curved horn
              add(hg, new THREE.ConeGeometry(0.55, 1.8, 7), gold, sd * 4.85, 11.2, -0.4, 0, 0, sd * 0.18); // horn tip
              for (var si = 0; si < 3; si++) add(hg, new THREE.CylinderGeometry(3.9 + si * 0.35, 4.1 + si * 0.35, 1.05, 10, 1, true, sd > 0 ? -0.4 : Math.PI - 1.15, 1.55), si % 2 ? lacquer : bronze, 0, 3.1 - si * 1.0, 0); // shikoro side flaps
              add(hg, new THREE.BoxGeometry(0.5, 2.6, 1.7), gold, sd * 3.3, 5.6, 1.6, 0, sd * 0.5, sd * 0.15); // wing fins
            });
            add(hg, new THREE.ConeGeometry(0.8, 3.4, 8), gold, 0, 8.6, 0); // centre crest spike
            add(hg, new THREE.OctahedronGeometry(0.95), gem, 0, 6.4, 3.3); // forehead gem
            add(hg, new THREE.BoxGeometry(4.6, 0.7, 0.8), iron, 0, 3.6, 3.0); // brow ridge (above the eyes)
            add(hg, new THREE.CylinderGeometry(3.15, 3.4, 2.5, 12, 1, true, -0.85, 1.7), iron, 0, 1.1, 0.25); // face mask shell
            for (var ti = 0; ti < 5; ti++) add(hg, new THREE.BoxGeometry(0.42, 0.85, 0.3), gold, -1.05 + ti * 0.52, 0.55, 3.6); // teeth grille
            add(hg, new THREE.BoxGeometry(2.9, 0.45, 0.5), bronze, 0, 1.35, 3.55); // moustache ridge
            add(hg, new THREE.ConeGeometry(0.5, 1.6, 6), bronze, 0, 1.9, 3.7, Math.PI * 0.55); // nose guard
          }
          // ── SPINE: cuirass rows, gorget, medallion, back banner ──
          var sg = grp('spine');
          if (sg) {
            var sp = plates(sg);
            for (var r = 0; r < 6; r++) { var cy = 8.6 - r * 1.55, rr = 6.7 - r * 0.12;
              arcRow(sp, cy, rr, rr * 0.76, 17, 2.05, 1.35, 0.16, [cRealm, cBronze, cRealm, cGold], -1.45, 1.45); // chest front
              arcRow(sp, cy, rr, rr * 0.76, 15, 2.05, 1.35, -0.16, [cBronze, cRealm], Math.PI - 1.35, Math.PI + 1.35); // back
            }
            sp.build();
            add(sg, new THREE.TorusGeometry(3.4, 0.5, 8, 20).rotateX(Math.PI / 2), gold, 0, 10.3, 0); // gorget
            add(sg, new THREE.TorusGeometry(2.5, 0.42, 8, 22), gold, 0, 7.6, 5.75); // medallion ring
            add(sg, new THREE.OctahedronGeometry(1.35), gem, 0, 7.6, 6.1); // medallion gem
            add(sg, new THREE.CylinderGeometry(0.34, 0.34, 17, 7), iron, 0, 12.5, -4.6); // banner pole
            add(sg, new THREE.SphereGeometry(0.85, 8, 6), gold, 0, 21.4, -4.6); // pole finial
            add(sg, new THREE.BoxGeometry(4.6, 7.6, 0.28), cloth, 0, 16.6, -4.6); // back banner cloth
            add(sg, new THREE.BoxGeometry(4.6, 0.7, 0.34), gold, 0, 20.2, -4.6); // banner top bar
            add(sg, new THREE.OctahedronGeometry(1.0), gem, 0, 16.6, -4.85); // banner emblem
          }
          // ── HIPS: sash + flaring skirt (kusazuri) ──
          var pg = grp('hips');
          if (pg) {
            var pp = plates(pg);
            for (var r2 = 0; r2 < 4; r2++) arcRow(pp, 0.6 - r2 * 1.6, 6.1 + r2 * 0.55, 5.0 + r2 * 0.45, 16, 1.95, 1.45, 0.3 + r2 * 0.08, [cBronze, cRealm, cGold, cRealm], -Math.PI, Math.PI);
            pp.build();
            add(pg, new THREE.TorusGeometry(5.6, 0.75, 8, 22).rotateX(Math.PI / 2), cloth, 0, 1.9, 0); // waist sash
            add(pg, new THREE.BoxGeometry(1.7, 1.7, 0.9), gold, 0, 1.9, 5.35); // sash knot plate
            add(pg, new THREE.OctahedronGeometry(0.8), gem, 0, 0.2, 6.1); // apron gem
          }
          // ── ARMS: sode stacks, bands, forearm guards, war club ──
          [-1, 1].forEach(function (sd) {
            var ug = grp(sd > 0 ? 'uarmL' : 'uarmR');
            if (ug) {
              var up = plates(ug);
              for (var s2 = 0; s2 < 5; s2++) for (var k = 0; k < 4; k++)
                up.add(sd * (3.6 + s2 * 0.3), 1.2 + s2 * 1.5, -1.9 + k * 1.25, 0, 0, sd * (0.1 + s2 * 0.04), 0.55, 1.3, 2.5, [cRealm, cBronze, cGold, cBronze][(s2 + k) % 4]);
              up.build();
              add(ug, new THREE.TorusGeometry(2.05, 0.4, 7, 14).rotateX(Math.PI / 2), gold, 0, 4.4, 0); // upper-arm band (local Y down the arm)
              add(ug, new THREE.TorusGeometry(1.95, 0.36, 7, 14).rotateX(Math.PI / 2), bronze, 0, 6.6, 0);
            }
            var fg = grp(sd > 0 ? 'farmL' : 'farmR');
            if (fg) {
              var fp = plates(fg);
              for (var r3 = 0; r3 < 4; r3++) for (var k2 = 0; k2 < 3; k2++)
                fp.add(-1.15 + k2 * 1.15, 1.2 + r3 * 1.45, -1.75, 0.1, 0, 0, 1.05, 1.3, 0.5, [cBronze, cRealm, cGold][(r3 + k2) % 3]);
              fp.build();
              add(fg, new THREE.TorusGeometry(1.7, 0.38, 7, 14).rotateX(Math.PI / 2), gold, 0, 7.4, 0); // wrist band
              if (sd < 0) { // right hand: studded war club (local +Y down the forearm, hand ~y8)
                add(fg, new THREE.CylinderGeometry(0.55, 0.7, 9.5, 8), iron, 0, 11.5, -0.4);
                add(fg, new THREE.CylinderGeometry(1.5, 1.05, 4.6, 9), bronze, 0, 16.8, -0.4);
                for (var wi = 0; wi < 8; wi++) { var wa = wi / 8 * Math.PI * 2; add(fg, new THREE.ConeGeometry(0.42, 1.3, 6), gold, Math.cos(wa) * 1.55, 16.8, -0.4 + Math.sin(wa) * 1.55, Math.sin(wa) * 1.2, 0, -Math.cos(wa) * 1.2); }
                add(fg, new THREE.OctahedronGeometry(0.7), gem, 0, 19.4, -0.4);
              } else { // left hand: claw blades
                for (var ci2 = 0; ci2 < 3; ci2++) add(fg, new THREE.ConeGeometry(0.4, 3.6, 6), gold, -0.9 + ci2 * 0.9, 9.8, -0.4, Math.PI, 0, 0);
              }
            }
          });
          // ── LEGS: thigh guards, greaves, knee cops ──
          [-1, 1].forEach(function (sd) {
            var tg = grp(sd > 0 ? 'thighL' : 'thighR');
            if (tg) { var tp = plates(tg);
              for (var r4 = 0; r4 < 4; r4++) for (var k3 = 0; k3 < 3; k3++)
                tp.add(-1.3 + k3 * 1.3, 1.6 + r4 * 1.6, -2.0, 0.08, 0, 0, 1.2, 1.45, 0.5, [cRealm, cBronze, cGold][(r4 + k3) % 3]);
              tp.build(); }
            var ng = grp(sd > 0 ? 'shinL' : 'shinR');
            if (ng) { var np = plates(ng);
              for (var r5 = 0; r5 < 5; r5++) for (var k4 = 0; k4 < 3; k4++)
                np.add(-1.2 + k4 * 1.2, 1.4 + r5 * 1.5, -1.8, 0.08, 0, 0, 1.1, 1.35, 0.5, [cBronze, cGold, cRealm][(r5 + k4) % 3]);
              np.build();
              add(ng, new THREE.SphereGeometry(1.65, 10, 7), gold, 0, 0.3, -1.9); // knee cop
              add(ng, new THREE.BoxGeometry(2.9, 0.7, 3.6), bronze, 0, 8.9, -0.9); // foot guard
            }
          });
          // ── R3 coverage shells (2026-12-01, Israel: "Not bad but can be better") ──
          // Slab extents measured per bone at idle (bone-local): spine x±6 z-3.75..5.19 y0.5..11.2;
          // uarm x-2.64..5.71(out) z±4.5 y-2.33..9.16; farm ±1.75 y0..11.4; thigh ±2.2/±2.3 y0..9;
          // shin ±2 z-3.7..2.1 y0..9; head ±3.25 y0.3..9.75; hips ±5.8/±4.53 y-5.79..3.65.
          // Shells wrap those extents full-circumference so no plain slab reads from any angle.
          var cDark = new THREE.Color(0x7a5526), cPatina = tintC.clone().lerp(new THREE.Color(0x2a4a3a), 0.4), cIron = new THREE.Color(0x5a636e);
          function shell(parent, rTop, rBot, h, cy, cx, cz, mat, seg) {
            var m = add(parent, new THREE.CylinderGeometry(rTop, rBot, h, seg || 14, 1, true), mat, cx || 0, cy, cz || 0);
            if (m) m.material = mat; return m;
          }
          function ringPlates(ps, cy, rx, rz, n, pw, ph, cols, tilt) {
            for (var i = 0; i < n; i++) { var a = i / n * Math.PI * 2;
              ps.add(Math.sin(a) * rx, cy, Math.cos(a) * rz, tilt || 0, a, 0, pw, ph, 0.5, cols[i % cols.length]); }
          }
          function rivets(parent, cy, rx, rz, n, r) {
            for (var i = 0; i < n; i++) { var a = i / n * Math.PI * 2;
              add(parent, new THREE.SphereGeometry(r || 0.24, 6, 5), gold, Math.sin(a) * rx, cy, Math.cos(a) * rz); }
          }
          // SPINE: full-circumference cuirass shell + shoulder mantle over the bar line
          if (sg) {
            var sp3 = plates(sg);
            for (var r6 = 0; r6 < 7; r6++) ringPlates(sp3, 1.6 + r6 * 1.45, 6.75 - r6 * 0.05, 4.85 - r6 * 0.03, 22, 2.15, 1.4, [cRealm, cBronze, cDark, cGold, cPatina], 0.1);
            for (var r7 = 0; r7 < 3; r7++) ringPlates(sp3, 10.1 + r7 * 0.85, 7.3 - r7 * 0.35, 5.25 - r7 * 0.2, 20, 2.3, 0.95, [cGold, cRealm, cBronze], 0.22);
            sp3.build();
            shell(sg, 6.55, 6.7, 10.6, 6.0, 0, 0, shellMat, 18).scale.set(1, 1, 0.72);
            add(sg, new THREE.TorusGeometry(6.6, 0.42, 8, 26).rotateX(Math.PI / 2), gold, 0, 1.35, 0).scale.set(1, 1, 0.74);
            add(sg, new THREE.TorusGeometry(6.45, 0.36, 8, 26).rotateX(Math.PI / 2), bronze, 0, 10.85, 0).scale.set(1, 1, 0.74);
            rivets(sg, 10.85, 6.55, 4.85, 16, 0.26);
            for (var bi = 0; bi < 5; bi++) add(sg, new THREE.BoxGeometry(1.5, 1.1, 0.55), bi % 2 ? gold : bronze, 0, 2.6 + bi * 1.7, -5.05); // spine ridge plates
            add(sg, new THREE.TorusGeometry(1.5, 0.3, 8, 18), gold, 0, 16.6, -5.0); // banner emblem ring
            for (var tsi = 0; tsi < 5; tsi++) add(sg, new THREE.ConeGeometry(0.32, 1.5, 6), tsi % 2 ? gold : cloth, -1.8 + tsi * 0.9, 12.1, -4.6, Math.PI, 0, 0); // banner tassels
            add(sg, new THREE.BoxGeometry(4.7, 0.5, 0.36), gold, 0, 12.85, -4.6); // banner bottom bar
          }
          // HEAD: full helm shell, cheek guards, back neck guard
          if (hg) {
            shell(hg, 3.62, 3.78, 4.4, 2.1, 0, 0, bronze, 16);
            add(hg, new THREE.SphereGeometry(3.85, 16, 9, 0, Math.PI * 2, 0, Math.PI * 0.52), bronze, 0, 5.0, 0);
            add(hg, new THREE.TorusGeometry(3.8, 0.3, 8, 24).rotateX(Math.PI / 2), gold, 0, 5.05, 0);
            var hp3 = plates(hg);
            for (var r8 = 0; r8 < 3; r8++) ringPlates(hp3, 0.5 - r8 * 0.95, 3.95 + r8 * 0.3, 3.95 + r8 * 0.3, 14, 1.8, 0.95, [cBronze, cRealm, cGold], 0.3);
            hp3.build();
            [-1, 1].forEach(function (sd) {
              add(hg, new THREE.BoxGeometry(0.55, 3.4, 2.6), lacquer, sd * 3.45, 1.6, 0.9, 0, sd * 0.25, 0); // cheek guards
              add(hg, new THREE.SphereGeometry(0.42, 7, 6), gold, sd * 3.8, 2.6, 1.9);
              add(hg, new THREE.ConeGeometry(0.5, 2.6, 7), gold, sd * 3.2, 7.6, -1.4, -0.5, 0, sd * 0.35); // rear crest fins
            });
            add(hg, new THREE.OctahedronGeometry(0.7), gem, 0, 8.9, 1.4); // crest gem
            rivets(hg, 4.35, 3.85, 3.85, 12, 0.22);
          }
          // HIPS: inner skirt shell under the kusazuri plates
          if (pg) {
            shell(pg, 6.35, 7.3, 7.6, -1.6, 0, 0, shellMat, 18).scale.set(1, 1, 0.82);
            var pp3 = plates(pg);
            for (var r9 = 0; r9 < 3; r9++) ringPlates(pp3, -4.4 - r9 * 0.4, 7.5 + r9 * 0.3, 6.2 + r9 * 0.25, 18, 2.2, 1.1, [cDark, cBronze, cRealm], 0.42);
            pp3.build();
            add(pg, new THREE.TorusGeometry(6.35, 0.5, 8, 24).rotateX(Math.PI / 2), gold, 0, 2.6, 0).scale.set(1, 1, 0.8);
          }
          // ARMS + LEGS: full-circumference shells and plate rings
          [-1, 1].forEach(function (sd) {
            var ug3 = grp(sd > 0 ? 'uarmL' : 'uarmR');
            if (ug3) {
              var pauldron = add(ug3, new THREE.SphereGeometry(4.7, 16, 10), shellMat, sd * 0.9, 0.2, 0);
              if (pauldron) pauldron.scale.set(1.08, 0.62, 1.04);
              add(ug3, new THREE.TorusGeometry(4.85, 0.34, 8, 22).rotateX(Math.PI / 2), gold, sd * 0.9, 1.15, 0).scale.set(1.06, 1, 1.02);
              add(ug3, new THREE.OctahedronGeometry(0.65), gem, sd * 0.9, -2.2, 0);
              for (var cri = 0; cri < 3; cri++) add(ug3, new THREE.BoxGeometry(0.5, 0.7, 3.6 - cri * 0.7), gold, sd * 0.9, -2.35 + cri * 0.28, 0); // pauldron crest ridge
              shell(ug3, 4.6, 3.05, 10.4, 4.2, sd * 0.55, 0, shellMat, 16);
              var up3 = plates(ug3);
              for (var r10 = 0; r10 < 6; r10++) ringPlates(up3, 0.8 + r10 * 1.5, 4.85 - r10 * 0.28, 4.7 - r10 * 0.26, 12, 2.3, 1.62, [cRealm, cBronze, cGold, cDark], 0.06);
              ringPlates(up3, 2.0, 5.15, 5.0, 12, 2.4, 1.2, [cGold, cRealm, cBronze], 0.35);
              ringPlates(up3, 3.1, 4.95, 4.8, 12, 2.4, 1.2, [cBronze, cGold, cRealm], 0.3);
              up3.build();
              add(ug3, new THREE.TorusGeometry(3.15, 0.4, 8, 18).rotateX(Math.PI / 2), gold, sd * 0.3, 8.9, 0);
              rivets(ug3, 0.4, 5.35, 5.2, 10, 0.26);
            }
            var fg3 = grp(sd > 0 ? 'farmL' : 'farmR');
            if (fg3) {
              shell(fg3, 2.3, 2.45, 10.8, 5.2, 0, 0, shellMat, 14);
              var fp3 = plates(fg3);
              for (var r11 = 0; r11 < 7; r11++) ringPlates(fp3, 0.9 + r11 * 1.45, 2.5, 2.5, 8, 1.85, 1.58, [cBronze, cRealm, cIron, cGold], 0.05);
              fp3.build();
              add(fg3, new THREE.TorusGeometry(2.45, 0.34, 8, 16).rotateX(Math.PI / 2), gold, 0, 1.1, 0);
              if (sd < 0) { // richer club: iron bands + second spike row + gem cage
                [13.2, 15.4, 18.2].forEach(function (by) { add(fg3, new THREE.TorusGeometry(1.35, 0.3, 7, 14).rotateX(Math.PI / 2), iron, 0, by, -0.4); });
                for (var w2 = 0; w2 < 6; w2++) { var wa2 = w2 / 6 * Math.PI * 2 + 0.3; add(fg3, new THREE.ConeGeometry(0.36, 1.1, 6), iron, Math.cos(wa2) * 1.5, 15.2, -0.4 + Math.sin(wa2) * 1.5, Math.sin(wa2) * 1.2, 0, -Math.cos(wa2) * 1.2); }
                add(fg3, new THREE.TorusGeometry(0.95, 0.22, 7, 14), gold, 0, 19.4, -0.4);
              } else {
                add(fg3, new THREE.BoxGeometry(2.6, 1.1, 0.6), gold, 0, 8.6, -0.4); // claw knuckle plate
              }
            }
            var tg3 = grp(sd > 0 ? 'thighL' : 'thighR');
            if (tg3) {
              shell(tg3, 2.8, 2.95, 9.2, 4.5, 0, 0, shellMat, 14);
              var tp3 = plates(tg3);
              for (var r12 = 0; r12 < 6; r12++) ringPlates(tp3, 0.8 + r12 * 1.5, 3.0, 3.05, 9, 2.0, 1.62, [cRealm, cDark, cBronze, cGold], 0.05);
              tp3.build();
            }
            var ng3 = grp(sd > 0 ? 'shinL' : 'shinR');
            if (ng3) {
              shell(ng3, 2.55, 2.7, 8.8, 4.3, 0, 0, shellMat, 14);
              var np3 = plates(ng3);
              for (var r13 = 0; r13 < 6; r13++) ringPlates(np3, 0.7 + r13 * 1.45, 2.75, 2.75, 9, 1.85, 1.58, [cBronze, cGold, cPatina, cRealm], 0.05);
              np3.build();
              add(ng3, new THREE.BoxGeometry(4.5, 1.15, 6.0), bronze, 0, 8.95, -1.3); // full foot guard over the toe slab
              add(ng3, new THREE.ConeGeometry(0.7, 1.8, 7), gold, 0, 8.7, -4.6, -Math.PI / 2.3, 0, 0); // toe spike
              add(ng3, new THREE.TorusGeometry(2.7, 0.32, 8, 16).rotateX(Math.PI / 2), gold, 0, 7.9, 0); // ankle band
            }
          });
          // ── Cloud atmosphere at the feet: two layers + outer wisps ──
          for (var ci3 = 0; ci3 < 16; ci3++) { var ca = ci3 / 16 * Math.PI * 2; var cl = add(root3, new THREE.SphereGeometry(3.4 + (ci3 % 3), 9, 7), cloud, Math.cos(ca) * 10.5, 1.0 + (ci3 % 2) * 0.7, Math.sin(ca) * 10.5); if (cl) { cl.scale.set(1.35, 0.42, 1); cl.castShadow = false; } }
          for (var ci4 = 0; ci4 < 12; ci4++) { var ca2 = ci4 / 12 * Math.PI * 2 + 0.26; var cl2 = add(root3, new THREE.SphereGeometry(4.6 + (ci4 % 4), 9, 7), cloud, Math.cos(ca2) * 16.5, 2.6 + (ci4 % 3) * 0.9, Math.sin(ca2) * 16.5); if (cl2) { cl2.scale.set(1.5, 0.38, 1.1); cl2.castShadow = false; } }
          root3.userData.armorR2 = true;
          root3.userData.armorR3 = true;
        })(s, tint);
        s.scale.setScalar(U); s.position.set(best.x, best.h, best.z); group.add(s);
        var mixer = new THREE.AnimationMixer(s), A = {}; g.animations.forEach(function (c) { A[c.name] = mixer.clipAction(c); });
        if (A.slam) { A.slam.setLoop(THREE.LoopOnce, 1); A.slam.clampWhenFinished = true; }
        var t = { id: 'titan-' + rid, realm: rid, o: s, mixer: mixer, A: A, home: { x: best.x, z: best.z }, hp: 900, hpMax: 900, state: 'idle', cur: null, slamT: 0, dead: false };
        play(t, 'idle'); api.titans.push(t);
      });
      function play(t, n) { if (t.cur === n || !t.A[n]) return; var nx = t.A[n]; nx.reset().fadeIn(0.3).play(); if (t.cur && t.A[t.cur]) t.A[t.cur].fadeOut(0.3); t.cur = n; }
      // PERF 2026-10-24: skinned titans are frustumCulled=false, so all of them drew (and cast into the shadow map) every frame. Cull by a
      // 40 m-tall sphere against the camera instead, and cast shadows only near the player (the sun's shadow box is 60 m). No distance
      // hiding: there is no fog, so titans stay visible on the horizon. ?titancull=0 = old behaviour.
      var cull = !/[?&]titancull=0\b/.test(location.search), frus = new THREE.Frustum(), pv = new THREE.Matrix4(), sph = new THREE.Sphere();
      function setCast(t, on) { if (t.cast === on) return; t.cast = on; t.o.traverse(function (m) { if (m.isMesh) m.castShadow = on; }); }
      api.update = function (dt) {
        var P = o.getPlayer && o.getPlayer(); if (!P) return;
        var cam = cull && root.__w3dDebug && root.__w3dDebug.camera;
        if (cam) { cam.updateMatrixWorld(); pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frus.setFromProjectionMatrix(pv); }
        api.titans.forEach(function (t) {
          var dx = P.x - t.o.position.x, dz = P.z - t.o.position.z, d = Math.hypot(dx, dz) / U;
          if (cam) { sph.center.set(t.o.position.x, t.o.position.y + 20 * U, t.o.position.z); sph.radius = 46 * U;   /* 46 m also covers a fallen (lying) titan */ t.o.visible = frus.intersectsSphere(sph); setCast(t, d < 200); }
          if (d > 2500) return;   // far: frozen (perf)
          t.mixer.update(dt);
          if (t.dead) return;
          if (t.state === 'slam') { t.slamT += dt; if (t.slamT > 0.95 && !t.hit) { t.hit = true; if (d < 22 && o.onHitPlayer) o.onHitPlayer(26, 'titan-slam', { id: t.id }); } if (t.slamT > 1.8) { t.state = 'idle'; } return; }
          if (d < 26) { t.state = 'slam'; t.slamT = 0; t.hit = false; t.o.rotation.y = Math.atan2(dx, dz) + Math.PI; play(t, 'slam'); t.A.slam && t.A.slam.reset().play(); return; }
          if (d < 160) { t.state = 'walk'; play(t, 'walk'); var sp = 5 * U * dt; t.o.position.x += dx / (d * U) * sp; t.o.position.z += dz / (d * U) * sp; t.o.position.y = H(t.o.position.x, t.o.position.z); t.o.rotation.y = Math.atan2(dx, dz) + Math.PI; return; }
          var hx = t.home.x - t.o.position.x, hz = t.home.z - t.o.position.z, hd = Math.hypot(hx, hz) / U;
          if (hd > 8) { play(t, 'walk'); var s2 = 4 * U * dt; t.o.position.x += hx / (hd * U) * s2; t.o.position.z += hz / (hd * U) * s2; t.o.position.y = H(t.o.position.x, t.o.position.z); t.o.rotation.y = Math.atan2(hx, hz) + Math.PI; }
          else { t.state = 'idle'; play(t, 'idle'); }
        });
      };
      function body(t, p) { var dx = p.x - t.o.position.x, dz = p.z - t.o.position.z, dy = p.y - t.o.position.y; return Math.hypot(dx, dz) / U < 9 && dy > -2 * U && dy < 42 * U; }
      api.hitTest = function (p, r) { for (var i = 0; i < api.titans.length; i++) { var t = api.titans[i]; if (!t.dead && body(t, p)) return t.id; } return null; };
      api.damage = function (id, amt) { var t = api.titans.find(function (x) { return x.id === id; }); if (!t || t.dead || !isFinite(amt) || !(amt > 0)) return false; t.hp = Math.max(0, t.hp - amt);   // attacks/movesets 2026-12-03: NaN damage poisoned hp, negative damage healed
        if (t.hp <= 0) { t.dead = true; t.o.rotation.x = -Math.PI / 2; t.o.position.y += 3 * U; t.mixer.stopAllAction(); if (root.__toast) root.__toast('⚔ The Titan of ' + t.realm + ' falls!'); }
        return true; };
      api.meleeHit = function (pos, fwd, range, dmg) { if (!pos || !fwd || !isFinite(range) || !(range > 0)) return false; var hit = false; api.titans.forEach(function (t) { if (t.dead) return; var dx = t.o.position.x - pos.x, dz = t.o.position.z - pos.z, d = Math.hypot(dx, dz); if (d < range + 9 * U && (dx * fwd.x + dz * fwd.z) > 0) { if (api.damage(t.id, dmg)) hit = true; } }); return hit; };   // attacks/movesets 2026-12-03: Infinity range hit at any distance; a refused damage no longer reports a hit
      /* lane05r4: NEXUS laser beam vs titans — its own 3D hitscan test (was resolving through the melee cone).
         Segment vs the body() cylinder (radius 9 m, y span -2..42 m around the titan origin, flat caps):
         the ray's inside-the-cylinder s-interval intersected with its inside-the-y-span s-interval; nearest
         entry wins, single target; damage through api.damage (death toast unchanged). fwd may carry y. */
      api.beamHit = function (pos, fwd, range, dmg, out) {
        var fy0 = fwd.y || 0, fl = Math.sqrt(fwd.x * fwd.x + fy0 * fy0 + fwd.z * fwd.z) || 1, fx = fwd.x / fl, fy = fy0 / fl, fz = fwd.z / fl;
        range = isFinite(range) && range > 0 ? range : 32 * U;   // attacks/movesets 2026-12-03: Infinity beam range keeps the default
        var oy = pos.y || 0, best = null, bd = Infinity;
        for (var i = 0; i < api.titans.length; i++) {
          var t = api.titans[i]; if (t.dead) continue;
          var cx = t.o.position.x, cz = t.o.position.z, y0 = t.o.position.y - 2 * U, y1 = t.o.position.y + 42 * U, R = 9 * U;
          var mx = pos.x - cx, mz = pos.z - cz, A = fx * fx + fz * fz, sLo, sHi;
          if (A < 1e-12) { if (mx * mx + mz * mz >= R * R) continue; sLo = 0; sHi = range; }   // vertical ray inside the footprint
          else {
            var B = 2 * (mx * fx + mz * fz), C = mx * mx + mz * mz - R * R, disc = B * B - 4 * A * C;
            if (disc < 0) continue;
            var sq = Math.sqrt(disc); sLo = (-B - sq) / (2 * A); sHi = (-B + sq) / (2 * A);
          }
          if (Math.abs(fy) < 1e-12) { if (oy < y0 || oy > y1) continue; }
          else {
            var sa = (y0 - oy) / fy, sb = (y1 - oy) / fy;
            sLo = Math.max(sLo, Math.min(sa, sb)); sHi = Math.min(sHi, Math.max(sa, sb));
          }
          sLo = Math.max(sLo, 0); sHi = Math.min(sHi, range);
          if (sLo <= sHi && sLo < bd) { bd = sLo; best = t; }
        }
        if (best && out) out.entry = bd;   // lane05r6: sLo is already the cylinder entry distance (visual endpoint)
        return best ? api.damage(best.id, dmg) : false;
      };
      var last = performance.now(); (function tick(now) { var dt = Math.min(0.1, ((now || performance.now()) - last) / 1000); last = now || performance.now(); try { api.update(dt); } catch (e) { } requestAnimationFrame(tick); })();
      api.group = group; root.__titans = api; console.info('[titans]', api.titans.length, 'titans placed');
      return api;
    });
  }
  root.WorldTitans = { build: build };
})(typeof window !== 'undefined' ? window : globalThis);
