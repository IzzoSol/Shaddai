/* world-realm-transitions.js — inner/outer threshold dressing per realm (2026-11-30).
 *
 * Each realm reads as: inner settlement core (station, homes, dragon gate) inside its
 * biome radius, outer wilderness beyond it. The roads (world-realm-roads.js) and the
 * transit ring already connect them, but nothing marked the threshold where the road
 * crosses the realm boundary — the inner/outer transition was invisible on foot.
 * This module dresses that crossing: paired accent pylons + a ground ring at the exact
 * boundary point on the station->centre line, so walking the road you pass a gate that
 * says "wilderness ends, realm begins" (and back). Pure geometry in boundaryPoints()
 * (unit-tested); build() only renders it. ?realmtransitions=0 = off.
 *
 *   window.WorldRealmTransitions.build({ THREE, scene, layout, heightAt, U? })
 *   window.WorldRealmTransitions.boundaryPoints(layout) -> [{ realm, x, z, yaw, stationId|null }]
 */
(function (root) {
  'use strict';
  var U = 7 / 1.8;

  function boundaryPoints(layout) {
    if (!layout || !layout.biomes) return [];
    var stations = layout.stations || [];
    var out = [];
    layout.biomes.forEach(function (b) {
      if (!b || b.id === 'grid' || !b.center || !(b.radius > 0)) return;   // the Grid is the core, not a realm
      var st = null;
      stations.forEach(function (s) { if (s.realm === b.id) st = s; });
      var cx = b.center[0], cz = b.center[1];
      var gx, gz, ux, uz;
      if (b.sector && b.sector.r0 > 0) {
        // v4 wedge realms: the inner boundary is the sector's r0 arc; the gate sits on it
        // at the station's compass bearing (sector mid for walk-in realms like the forest).
        var D2R = Math.PI / 180;
        var span = ((b.sector.c1 - b.sector.c0) % 360 + 360) % 360 || 360;
        var mid = ((b.sector.c0 + span / 2) % 360 + 360) % 360;
        var deg = st && st.compass != null ? st.compass : mid;
        var a = deg * D2R;
        gx = Math.sin(a) * b.sector.r0; gz = -Math.cos(a) * b.sector.r0;
        ux = Math.sin(a); uz = -Math.cos(a);   // outward = into the realm
      } else {
        var ax, az;   // v3 discs: anchor the boundary faces: the realm station, else the world centre
        if (st) { ax = st.pos[0]; az = st.pos[1]; } else { ax = 0; az = 0; }
        var dx = ax - cx, dz = az - cz, d = Math.hypot(dx, dz);
        if (d < 1) return;
        ux = dx / d; uz = dz / d;
        gx = cx + ux * b.radius; gz = cz + uz * b.radius;
      }
      out.push({
        realm: b.id, name: b.name || b.id, stationId: st ? st.id : null,
        x: Math.round(gx), z: Math.round(gz),
        yaw: Math.atan2(ux, uz), color: b.color != null ? b.color : 0xe8c45c
      });
    });
    return out;
  }

  function build(o) {
    if (!o || !o.THREE || !o.scene || !o.layout) return null;
    if (typeof location !== 'undefined' && /[?&]realmtransitions=0\b/.test(location.search)) return null;
    var THREE = o.THREE, H = o.heightAt || function () { return 0; }, u = o.U || U;
    var pts = boundaryPoints(o.layout);
    if (!pts.length) return null;
    var group = new THREE.Group(); group.name = 'realm-transitions'; o.scene.add(group);
    var pylonGeo = new THREE.CylinderGeometry(0.55 * u, 0.8 * u, 7 * u, 8);
    var barGeo = new THREE.BoxGeometry(15.6 * u, 0.5 * u, 0.5 * u);
    var ringGeo = new THREE.TorusGeometry(7.5 * u, 0.22 * u, 8, 40);
    var dark = new THREE.MeshStandardMaterial({ color: 0x0b0f16, metalness: 0.6, roughness: 0.35 });
    // Slice-stacked trim (sprite-stacking technique in 3D): finials and foliage are built
    // from stacked horizontal slices with baked three-tone shading (top tone lightest),
    // the same layered read as the SliceStack kit, expressed as shared geometry.
    var sliceGeos = [0.62, 0.52, 0.42, 0.32, 0.2].map(function (r) { return new THREE.CylinderGeometry(r * u, r * u, 0.22 * u, 10); });
    var tuftGeos = [0.85, 0.62, 0.38].map(function (r) { return new THREE.CylinderGeometry(r * u, r * 1.08 * u, 0.3 * u, 8); });
    var leafMats = [0x1d5c33, 0x2f9e44, 0x7be495].map(function (c) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }); });
    var stats = { gates: 0, colliders: 0 };
    var L = root.WORLD_LAYOUT;
    pts.forEach(function (p) {
      var y = H(p.x, p.z);
      var col = new THREE.Color(p.color);
      var glow = new THREE.MeshStandardMaterial({ color: 0x0b0f16, emissive: col, emissiveIntensity: 0.55, metalness: 0.4, roughness: 0.4 });
      var g = new THREE.Group(); g.name = 'transition-' + p.realm;
      g.position.set(p.x, y, p.z); g.rotation.y = p.yaw;
      var glowTones = [glow,
        new THREE.MeshStandardMaterial({ color: 0x0b0f16, emissive: col, emissiveIntensity: 0.8, metalness: 0.4, roughness: 0.35 }),
        new THREE.MeshStandardMaterial({ color: 0x0b0f16, emissive: col, emissiveIntensity: 1.15, metalness: 0.4, roughness: 0.3 })];
      [-7.5, 7.5].forEach(function (off) {
        var py = new THREE.Mesh(pylonGeo, dark); py.position.set(off * u, 3.5 * u, 0); py.castShadow = true; g.add(py);
        sliceGeos.forEach(function (geo, si) {   // stacked-slice finial, tones brighten upward
          var sl = new THREE.Mesh(geo, glowTones[Math.min(2, Math.floor(si / 2))]);
          sl.position.set(off * u, (7.1 + si * 0.22) * u, 0); g.add(sl);
        });
        tuftGeos.forEach(function (geo, ti) {   // stacked-slice foliage tuft at the pylon base
          var tf = new THREE.Mesh(geo, leafMats[ti]);
          tf.position.set(off * u + (off > 0 ? 1.4 : -1.4) * u, (0.15 + ti * 0.3) * u, 0.9 * u); g.add(tf);
        });
      });
      var bar = new THREE.Mesh(barGeo, glow); bar.position.set(0, 6.6 * u, 0); g.add(bar);
      var ring = new THREE.Mesh(ringGeo, glow); ring.rotation.x = Math.PI / 2; ring.position.set(0, 0.18 * u, 0); g.add(ring);
      group.add(g); stats.gates++;
      // pylons are solid: small OBB colliders in the shared realm collider list (interiors-v3 format)
      if (L && L.realmColliders) {
        [-7.5, 7.5].forEach(function (off) {
          var wx = p.x + Math.cos(p.yaw) * off * u, wz = p.z - Math.sin(p.yaw) * off * u;
          L.realmColliders.push({ x: Math.round(wx), z: Math.round(wz), hx: 0.85 * u, hz: 0.85 * u, rot: p.yaw, top: y + 7 * u, bottom: y, label: 'transition-pylon:' + p.realm });
          stats.colliders++;
        });
      }
    });
    if (stats.colliders && root.buildWorldCollision) { try { root.buildWorldCollision(L); } catch (e) { /* collision rebuild is best-effort */ } }
    return { group: group, points: pts, stats: stats };
  }

  var api = { boundaryPoints: boundaryPoints, build: build };
  root.WorldRealmTransitions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
