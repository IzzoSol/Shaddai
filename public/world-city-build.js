/* world-city-build.js - NEW consumer for grid-city-v4.json (the designed Grid).
 * Builds the plan as InstancedMesh unit boxes (one draw call per tier type) + plaza discs,
 * park pads, instanced trees and lamps, and registers building colliders.
 * NOT world-grid-city-v4.js (SUPERSEDED - wiring it would double-build over canon/clusters).
 * Tier transform math mirrors world-city-heights.js exactly:
 *   rho = rot_deg in rad; tier centre e = x_m + ox*cos - oy*sin, nth = y_m + ox*sin + oy*cos;
 *   world x = e*U, world z = -nth*U, rotation.y = rho.
 * API: window.buildWorldCityFromPlan({ THREE, scene, heightAt, plan, layout }) -> { group, stats, dispose }
 */
(function (root) {
  'use strict';
  function build(o) {
    var THREE = o.THREE, scene = o.scene, heightAt = o.heightAt, plan = o.plan, layout = o.layout || root.WORLD_LAYOUT;
    var U = plan.units_per_m || (7 / 1.8);
    var group = new THREE.Group(); group.name = 'grid-city-plan';
    var per = { 0: [], 1: [], 2: [], 3: [], 4: [] }, plazas = [], parks = [], trees = [], lamps = [], i, k;
    var B = plan.buildings || [];
    for (i = 0; i < B.length; i++) {
      var b = B[i], rho = (b.rot_deg || 0) * Math.PI / 180, c = Math.cos(rho), s = Math.sin(rho);
      var tiers = (b.tiers && b.tiers.length) ? b.tiers : [[b.w_m, b.d_m, 0, b.h_m || 0, 0, 0, 0]];
      for (k = 0; k < tiers.length; k++) {
        var t = tiers[k], ox = t[4] || 0, oy = t[5] || 0;
        var e = b.x_m + ox * c - oy * s, nth = b.y_m + ox * s + oy * c;
        var wx = e * U, wz = -nth * U, gy = heightAt ? heightAt(wx, wz) : 0;
        per[t[6] || 0].push({ x: wx, y: gy + (t[2] + t[3] / 2) * U, z: wz, rot: rho, sx: t[0] * U, sy: Math.max(t[3] * U, 0.1), sz: t[1] * U, gold: b.accent === 'gold' });
      }
      if (layout && layout.realmColliders) {   // AABB of the rotated ground-tier footprint, rot:0 - the proven canon path; conservative (never smaller than the building)
        var t0 = tiers[0], hw = t0[0] * 0.5 * U, hd = t0[1] * 0.5 * U;
        var ex = Math.abs(c) * hw + Math.abs(s) * hd, ez = Math.abs(s) * hw + Math.abs(c) * hd;
        var bx = b.x_m * U, bz = -b.y_m * U;
        layout.realmColliders.push({ x: bx, z: bz, hx: ex, hz: ez, rot: 0, top: (heightAt ? heightAt(bx, bz) : 0) + (t0[2] + t0[3]) * U, label: 'cityplan-' + b.id });
      }
    }
    (plan.plazas || []).forEach(function (p) { plazas.push(p); });
    (plan.parks || []).forEach(function (p) {
      parks.push(p);
      var rho = (p.rot_deg || 0) * Math.PI / 180, c = Math.cos(rho), s = Math.sin(rho);
      (p.trees || []).forEach(function (tr) {   // tree coords are park-local metres [VERIFY against tools/grid-city/grid-city-plan.cjs if trees land wrong]
        var e = p.x_m + tr[0] * c - tr[1] * s, nth = p.y_m + tr[0] * s + tr[1] * c;
        trees.push({ x: e * U, z: -nth * U, r: (tr[2] || 1) * U });
      });
    });
    (plan.lamps || []).forEach(function (l) { lamps.push(l); });
    var M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(), COL = new THREE.Color();
    function fill(mesh, list, place) {
      for (var j = 0; j < list.length; j++) { place(list[j], j); mesh.setMatrixAt(j, M); }
      mesh.instanceMatrix.needsUpdate = true; mesh.frustumCulled = false; group.add(mesh); return mesh;
    }
    var stats = { tiers: 0, buildings: B.length, plazas: plazas.length, parks: parks.length, trees: trees.length, lamps: lamps.length, meshes: 0 };
    [0, 1, 2, 3, 4].forEach(function (type) {
      var list = per[type]; if (!list.length) return;
      var mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.1 });
      var mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, list.length);
      fill(mesh, list, function (it, j) {
        E.set(0, it.rot, 0); Q.setFromEuler(E); V.set(it.x, it.y, it.z); S.set(it.sx, it.sy, it.sz); M.compose(V, Q, S);
        mesh.setColorAt(j, COL.set(it.gold ? 0x8a6d2f : 0x5a6472)); stats.tiers++;
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; stats.meshes++;
    });
    if (plazas.length) {
      var pm = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 20), new THREE.MeshStandardMaterial({ roughness: 0.95, color: 0x3d4450 }), plazas.length);
      fill(pm, plazas, function (p) { var x = p.x_m * U, z = -p.y_m * U, r = Math.min(p.w_m, p.d_m) * 0.5 * U; E.set(0, 0, 0); Q.setFromEuler(E); V.set(x, (heightAt ? heightAt(x, z) : 0) + 0.15, z); S.set(r, 0.3, r); M.compose(V, Q, S); }); stats.meshes++;
    }
    if (parks.length) {
      var km = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 1, color: 0x2e4a2a }), parks.length);
      fill(km, parks, function (p) { var x = p.x_m * U, z = -p.y_m * U; E.set(0, (p.rot_deg || 0) * Math.PI / 180, 0); Q.setFromEuler(E); V.set(x, (heightAt ? heightAt(x, z) : 0) + 0.1, z); S.set(p.w_m * U, 0.2, p.d_m * U); M.compose(V, Q, S); }); stats.meshes++;
    }
    if (trees.length) {
      var tm = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 2.4, 6), new THREE.MeshStandardMaterial({ roughness: 1, color: 0x2f6b33 }), trees.length);
      fill(tm, trees, function (tr) { E.set(0, 0, 0); Q.setFromEuler(E); V.set(tr.x, (heightAt ? heightAt(tr.x, tr.z) : 0) + tr.r * 1.2, tr.z); S.set(tr.r, tr.r, tr.r); M.compose(V, Q, S); }); stats.meshes++;
    }
    if (lamps.length) {
      var lm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.6, color: 0x222222, emissive: 0xffb84d, emissiveIntensity: 0.7 }), lamps.length);
      fill(lm, lamps, function (l) { var x = l.x_m * U, z = -l.y_m * U; E.set(0, 0, 0); Q.setFromEuler(E); V.set(x, (heightAt ? heightAt(x, z) : 0) + 3 * U * 0.5, z); S.set(0.35, 3 * U, 0.35); M.compose(V, Q, S); }); stats.meshes++;
    }
    scene.add(group);
    return { group: group, stats: stats, dispose: function () { scene.remove(group); } };
  }
  root.buildWorldCityFromPlan = build;
})(typeof window !== 'undefined' ? window : this);
