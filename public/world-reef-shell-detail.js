/* world-reef-shell-detail.js — reef home/shop/dome exterior finish (2026-12-05
 * building-detail pass). Code-side detail on the seated GLB shells, measured
 * from each shell's real bounding box: base collar/skirt with gold trim,
 * teal wall band + instanced wall ribs (door sector kept clear) on round
 * shells, skirt frame + corner posts on shops, and threshold pads with side
 * cheeks at the hub-facing door. Shared materials; instanced where repeated.
 * Loaded by world-main bootReef for both reef cities. */
(function (root) {
  'use strict';
  var _mats = null, _box = null;
  function ensure(THREE) {
    if (_mats) return;
    _mats = {
      white: new THREE.MeshStandardMaterial({ color: 0xe9f2f7, roughness: 0.42, metalness: 0.08 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xe8c45c, roughness: 0.35, metalness: 0.55, emissive: 0x3a2a08, emissiveIntensity: 0.5 }),
      teal: new THREE.MeshStandardMaterial({ color: 0x9fd8e8, roughness: 0.5, metalness: 0.1, emissive: 0x0a3542, emissiveIntensity: 0.55 }),
      shadow: new THREE.MeshStandardMaterial({ color: 0x5f7684, roughness: 0.72, metalness: 0.05 })
    };
    _box = new THREE.BoxGeometry(1, 1, 1);
  }
  // parent: pivot group; m: seated shell (scale/rotation/position set);
  // file: shell GLB name; ox/oz: building centre in parent space; a: set
  // bearing (door faces the hub along (-sin a, cos a)); U: units per metre.
  function build(THREE, parent, m, file, ox, oz, a, U) {
    if (!THREE || !parent || !m) return null;
    ensure(THREE);
    m.updateMatrixWorld(true);
    var bb = new THREE.Box3().setFromObject(m), size = bb.getSize(new THREE.Vector3());
    if (!isFinite(size.x) || !isFinite(size.y) || !isFinite(size.z) || size.x <= 0 || size.z <= 0) return null;
    var cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2, baseY = bb.min.y;
    var tx = -Math.sin(a), tz = Math.cos(a);
    var ca = Math.cos(a), sa = Math.sin(a);
    var dlx = tx * ca - tz * sa, dlz = tx * sa + tz * ca;   // door dir, building-local
    var lcx = (cx - ox) * ca - (cz - oz) * sa, lcz = (cx - ox) * sa + (cz - oz) * ca;   // shell centre, local
    var g = new THREE.Group(); g.name = 'reef-shell-detail-' + file;
    g.position.set(ox, baseY, oz); g.rotation.y = a; parent.add(g);
    var edge = (file === 'reef-shop.glb' ? 2.6 : 11.5) * U;
    var doorAng = Math.atan2(dlx, dlz);
    var d4 = new THREE.Object3D();
    var thr = new THREE.InstancedMesh(_box, _mats.white, 4); thr.name = 'reef-threshold';
    var ti = 0;
    function pad(dist, w, h, dep, off) {
      d4.rotation.set(0, doorAng, 0); d4.scale.set(w, h, dep);
      d4.position.set(dlx * dist + dlz * (off || 0), h / 2, dlz * dist - dlx * (off || 0));
      d4.updateMatrix(); thr.setMatrixAt(ti++, d4.matrix);
    }
    pad(edge + 0.35 * U, 2.3 * U, 0.16 * U, 0.95 * U, 0);
    pad(edge + 1.0 * U, 2.7 * U, 0.08 * U, 0.7 * U, 0);
    pad(edge + 0.35 * U, 0.22 * U, 0.34 * U, 0.95 * U, 1.26 * U);
    pad(edge + 0.35 * U, 0.22 * U, 0.34 * U, 0.95 * U, -1.26 * U);
    thr.instanceMatrix.needsUpdate = true; g.add(thr);
    // Grounded apron under the threshold so the steps meet the deck as a
    // finished landing instead of white pads on a white ground.
    var apron = new THREE.Mesh(new THREE.BoxGeometry(3.3 * U, 0.07 * U, 1.7 * U), _mats.shadow);
    apron.name = 'reef-threshold-apron'; apron.rotation.y = doorAng;
    apron.position.set(dlx * (edge + 0.75 * U), 0.035 * U, dlz * (edge + 0.75 * U)); g.add(apron);
    if (file === 'reef-shop.glb') {
      var lx2 = (Math.abs(ca) > 0.5 ? size.x : size.z) / 2, lz2 = (Math.abs(ca) > 0.5 ? size.z : size.x) / 2;
      var skirt = new THREE.InstancedMesh(_box, _mats.white, 8); skirt.name = 'reef-shop-skirt';
      var si2 = 0, sh = 0.42 * U, st = 0.14 * U;
      [[0, lz2, lx2 * 2 + st * 2, st], [0, -lz2, lx2 * 2 + st * 2, st], [lx2, 0, st, lz2 * 2], [-lx2, 0, st, lz2 * 2]].forEach(function (s) {
        d4.rotation.set(0, 0, 0); d4.scale.set(s[2], sh, s[3]); d4.position.set(lcx + s[0], sh / 2, lcz + s[1]); d4.updateMatrix(); skirt.setMatrixAt(si2++, d4.matrix);
      });
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
        var ph = Math.min(size.y * 0.5, 1.7 * U);
        d4.rotation.set(0, 0, 0); d4.scale.set(0.2 * U, ph, 0.2 * U);
        d4.position.set(lcx + c[0] * lx2, ph / 2, lcz + c[1] * lz2); d4.updateMatrix(); skirt.setMatrixAt(si2++, d4.matrix);
      });
      skirt.instanceMatrix.needsUpdate = true; g.add(skirt);
      var trim = new THREE.Mesh(new THREE.BoxGeometry(lx2 * 2 + 0.3 * U, 0.09 * U, lz2 * 2 + 0.3 * U), _mats.gold);
      trim.name = 'reef-shop-trim'; trim.position.set(lcx, sh + 0.045 * U, lcz); g.add(trim);
      var toe = new THREE.Mesh(new THREE.BoxGeometry(lx2 * 2 + 0.55 * U, 0.07 * U, lz2 * 2 + 0.55 * U), _mats.shadow);
      toe.name = 'reef-shop-toe'; toe.position.set(lcx, 0.035 * U, lcz); g.add(toe);
    } else {
      var r = Math.max(size.x, size.z) / 2;
      var collarH = 0.55 * U;
      var collar = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.008, r * 1.02, collarH, 28, 1, true), _mats.white);
      collar.name = 'reef-base-collar'; collar.position.set(lcx, collarH / 2, lcz); g.add(collar);
      var baseRing = new THREE.Mesh(new THREE.TorusGeometry(r * 1.018, 0.07 * U, 6, 36), _mats.shadow);
      baseRing.name = 'reef-base-shadow-ring'; baseRing.rotation.x = Math.PI / 2; baseRing.position.set(lcx, 0.07 * U, lcz); g.add(baseRing);
      var ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.012, 0.06 * U, 6, 36), _mats.gold);
      ring.name = 'reef-collar-trim'; ring.rotation.x = Math.PI / 2; ring.position.set(lcx, collarH, lcz); g.add(ring);
      var band = new THREE.Mesh(new THREE.TorusGeometry(r * 0.995, 0.05 * U, 6, 36), _mats.teal);
      band.name = 'reef-wall-band'; band.rotation.x = Math.PI / 2; band.position.set(lcx, Math.min(size.y * 0.34, 1.8 * U), lcz); g.add(band);
      var ribs = [];
      for (var k = 0; k < 14; k++) {
        var th = k / 14 * Math.PI * 2, da = Math.abs(th - doorAng) % (Math.PI * 2);
        if (da > Math.PI) da = Math.PI * 2 - da;
        if (da < 0.42) continue;
        ribs.push(th);
      }
      var ribH = Math.min(size.y * 0.42, 2.5 * U);
      var ribIM = new THREE.InstancedMesh(_box, _mats.teal, ribs.length); ribIM.name = 'reef-wall-ribs';
      ribs.forEach(function (th, i) {
        d4.rotation.set(0, th, 0); d4.scale.set(0.18 * U, ribH, 0.14 * U);
        d4.position.set(lcx + Math.sin(th) * r * 0.99, ribH / 2 + 0.1 * U, lcz + Math.cos(th) * r * 0.99);
        d4.updateMatrix(); ribIM.setMatrixAt(i, d4.matrix);
      });
      ribIM.instanceMatrix.needsUpdate = true; g.add(ribIM);
    }
    return g;
  }
  var api = { build: build };
  if (root) root.WorldReefShellDetail = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : null);
