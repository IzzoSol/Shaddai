/* world-lod-culling.js — distance LOD + far culling (2026-12-08, Izzo slice 2 of 4).
 *
 * drei-style THREE.LOD per eligible static mesh, 3 levels:
 *   level 0 @   0 m  the original mesh (unchanged geometry/material/raycast)
 *   level 1 @ 120 m  detail tier: small or transparent/additive meshes drop out;
 *                    large opaque meshes swap to a bounding-box proxy in the
 *                    material's base colour (12 triangles, raycast disabled)
 *   level 2 @ 320 m  empty — far-culled
 * Distances are metres; the world scale law is U = 7/1.8 units per metre, so
 * the LOD thresholds handed to three.js are 0 / 120*U / 320*U units.
 * THREE.LOD measures camera distance to the LOD origin, so the LOD node is
 * placed at the mesh's bounding-sphere centre (child offset by -centre,
 * world transform of the original preserved exactly).
 *
 * SPECK CULL (<2 px): update() hides any wrapped mesh whose bounding sphere
 * subtends under 2 px on screen (hidden layer, restored when it grows).
 * world-perf-guard.js already does this for plain meshes; this pass extends
 * it to InstancedMesh batches (which perf-guard skips) and re-evaluates
 * against the CURRENT camera, composing with perf-guard rather than
 * replacing it (different hide layer, only wrapped meshes are touched).
 *
 * SAFETY: visual only. Colliders are separate data and untouched; the
 * original mesh keeps its raycast (the LOD node delegates raycast to the
 * original at any distance, so picking behaviour is unchanged), proxies
 * never raycast.
 * Skinned meshes, Points/Lines/Sprites, frustumCulled=false opt-outs,
 * hidden subtrees, non-default layers, userData.noCull/noLod/interactive,
 * sky/water/terrain tops, and anything that MOVES during the settle window
 * are left alone. Garbage input builds nothing (create() returns null).
 * dispose() unwraps every LOD and restores original transforms/visibility.
 * ?lod=0 disables the boot wiring in world-main.js.
 *
 *   var lod = window.WorldLodCulling.create({ THREE, scene, camera, renderer });
 *   await lod.apply();          // settle-watch, then wrap static meshes
 *   lod.update();               // per frame (speck cull; LOD itself is renderer-driven)
 *   lod.stats(); lod.dispose();
 */
(function (root) {
  'use strict';
  var DISTANCES_M = [0, 120, 320];
  var MIN_PX = 2;
  var HIDE_LAYER = 30;               // perf-guard uses 31; compose, don't fight
  var U0 = 7 / 1.8;                  // units per metre (scale law)
  var PROXY_MIN_RADIUS_M = 2;        // below this a mesh is detail: gone at 120 m
  var DENY_TOP = /sky|star|moon|aurora|cloud|water|ocean|terrain|nightsky/i;
  var DENY_NAME = /collider|hitbox|trigger/i;

  // ── pure helpers (node-tested) ──────────────────────────────────────────
  function levelForDistance(distanceM) {
    if (!(distanceM >= 0) || !isFinite(distanceM)) return 0;   // fail closed: full detail
    if (distanceM < DISTANCES_M[1]) return 0;
    if (distanceM < DISTANCES_M[2]) return 1;
    return 2;
  }
  function screenRadiusPx(radiusU, distanceU, viewportH, fovDeg) {
    if (!(radiusU > 0) || !(distanceU > 0) || !(viewportH > 0) || !(fovDeg > 0 && fovDeg < 180)) return Infinity;
    var k = viewportH / 2 / Math.tan(fovDeg * Math.PI / 360);
    return radiusU * k / distanceU;
  }
  function isSpeck(radiusU, distanceU, viewportH, fovDeg) {
    if (!(distanceU > radiusU)) return false;                  // camera inside/near sphere: never hide
    return screenRadiusPx(radiusU, distanceU, viewportH, fovDeg) < MIN_PX;
  }
  function lodDistancesU(unitsPerMeter) {
    var U = unitsPerMeter > 0 && isFinite(unitsPerMeter) ? unitsPerMeter : U0;
    return DISTANCES_M.map(function (m) { return m * U; });
  }

  function create(opts) {
    if (!opts || typeof opts !== 'object') return null;
    var THREE = opts.THREE, scene = opts.scene, camera = opts.camera, renderer = opts.renderer;
    if (!THREE || typeof THREE.LOD !== 'function' || typeof THREE.Mesh !== 'function' ||
        typeof THREE.Object3D !== 'function' || typeof THREE.BoxGeometry !== 'function') return null;
    if (!scene || typeof scene.traverse !== 'function' || !camera || !camera.position) return null;
    var U = opts.unitsPerMeter > 0 && isFinite(opts.unitsPerMeter) ? opts.unitsPerMeter : U0;
    var distU = lodDistancesU(U);
    var wrapped = [];                // { mesh, lod, parent, pos, quat, scale, proxy, speckHidden }
    var proxyMats = new Map();
    var applied = false, disposed = false;
    var counts = { candidates: 0, wrapped: 0, proxies: 0, detailDropped: 0, skippedMoving: 0, speckHidden: 0 };

    function topOf(o) { var a = o; while (a.parent && a.parent !== scene) a = a.parent; return a; }
    function chainVisible(o) { for (var a = o; a; a = a.parent) if (!a.visible) return false; return true; }
    function eligible(o) {
      if (!o || !o.isMesh || o.isSkinnedMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return false;
      if (!o.parent) return false;
      if (o.frustumCulled === false) return false;
      if (!o.layers || o.layers.mask !== 1) return false;
      if (o.userData && (o.userData.noCull || o.userData.noLod || o.userData.interactive || o.userData.__lodWrapped)) return false;
      if (DENY_NAME.test(o.name || '')) return false;
      if (!chainVisible(o)) return false;
      var top = topOf(o);
      if (top !== o && DENY_TOP.test(top.name || '')) return false;
      if (top === o && DENY_TOP.test(o.name || '')) return false;
      return true;
    }
    function boundsOf(o) {
      // local-space bounding sphere + box (instanced: over all instances)
      if (o.isInstancedMesh) {
        if (!o.boundingSphere && o.computeBoundingSphere) o.computeBoundingSphere();
        if (!o.boundingBox && o.computeBoundingBox) o.computeBoundingBox();
        if (o.boundingSphere && isFinite(o.boundingSphere.radius)) return { sphere: o.boundingSphere, box: o.boundingBox };
        return null;
      }
      var g = o.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      if (!g.boundingBox) g.computeBoundingBox();
      if (!g.boundingSphere || !isFinite(g.boundingSphere.radius)) return null;
      return { sphere: g.boundingSphere, box: g.boundingBox };
    }
    function worldRadius(o, localRadius) {
      var e = o.matrixWorld.elements;
      var sx = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
      var sy = Math.sqrt(e[4] * e[4] + e[5] * e[5] + e[6] * e[6]);
      var sz = Math.sqrt(e[8] * e[8] + e[9] * e[9] + e[10] * e[10]);
      return localRadius * Math.max(sx, sy, sz);
    }
    function proxyMaterial(mesh) {
      var m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      var hex = m && m.color && typeof m.color.getHex === 'function' ? m.color.getHex() : 0x8a8f98;
      if (!proxyMats.has(hex)) {
        var Mat = THREE.MeshLambertMaterial || THREE.MeshBasicMaterial;
        proxyMats.set(hex, new Mat({ color: hex }));
      }
      return proxyMats.get(hex);
    }
    function isDetailTier(mesh, radiusM) {
      if (radiusM < PROXY_MIN_RADIUS_M) return true;
      var m = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!m) return true;
      if (m.transparent || (THREE.NormalBlending !== undefined && m.blending !== THREE.NormalBlending)) return true;
      return false;
    }

    function wrap(mesh) {
      var b = boundsOf(mesh);
      if (!b) return false;
      var parent = mesh.parent;
      var centre = b.sphere.center;
      var radiusM = worldRadius(mesh, b.sphere.radius) / U;
      var rec = {
        mesh: mesh, parent: parent,
        pos: mesh.position.clone(), quat: mesh.quaternion.clone(), scale: mesh.scale.clone(),
        speckHidden: false, proxy: null, lod: null,
      };
      var lod = new THREE.LOD();
      lod.name = 'lod:' + (mesh.name || mesh.type);
      // LOD origin at bounding-sphere centre: lod = T(p + R*S*c) R S, child = T(-c)
      var offset = centre.clone().multiply(mesh.scale).applyQuaternion(mesh.quaternion);
      lod.position.copy(mesh.position).add(offset);
      lod.quaternion.copy(mesh.quaternion);
      lod.scale.copy(mesh.scale);
      lod.userData.__lodFor = mesh.uuid;
      parent.remove(mesh);
      mesh.position.copy(centre).negate();
      mesh.quaternion.identity();
      mesh.scale.set(1, 1, 1);
      mesh.userData.__lodWrapped = true;
      lod.addLevel(mesh, distU[0]);
      if (isDetailTier(mesh, radiusM) || !b.box) {
        lod.addLevel(new THREE.Object3D(), distU[1]);
        counts.detailDropped++;
      } else {
        var size = new THREE.Vector3();
        b.box.getSize(size);
        if (!(size.x > 0) || !(size.y > 0) || !(size.z > 0)) {
          lod.addLevel(new THREE.Object3D(), distU[1]);
          counts.detailDropped++;
        } else {
          var proxy = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), proxyMaterial(mesh));
          proxy.name = 'lod-proxy:' + (mesh.name || mesh.type);
          var bc = new THREE.Vector3();
          b.box.getCenter(bc);
          proxy.position.copy(bc).sub(centre);
          proxy.castShadow = false;
          proxy.receiveShadow = false;
          proxy.raycast = function () {};        // visual only, never a click target
          proxy.userData.__lodProxy = true;
          lod.addLevel(proxy, distU[1]);
          rec.proxy = proxy;
          counts.proxies++;
        }
      }
      lod.addLevel(new THREE.Object3D(), distU[2]);
      // three's LOD.update only toggles levels it crosses: levels start
      // visible, so hide 1/2 up front or the proxy draws over the original.
      lod.raycast = function (raycaster, intersects) { mesh.raycast(raycaster, intersects); };
      lod.levels[1].object.visible = false;
      lod.levels[2].object.visible = false;
      parent.add(lod);
      rec.lod = lod;
      wrapped.push(rec);
      counts.wrapped++;
      return true;
    }

    function apply(applyOpts) {
      if (disposed) return Promise.resolve(stats());
      var settleMs = applyOpts && applyOpts.settleMs != null ? Math.max(0, +applyOpts.settleMs || 0) : 1500;
      var candidates = [];
      scene.updateMatrixWorld(true);
      scene.traverse(function (o) { if (eligible(o)) candidates.push(o); });
      counts.candidates = candidates.length;
      var snap = candidates.map(function (o) { return o.matrixWorld.elements.slice(); });
      function finish() {
        scene.updateMatrixWorld(true);
        candidates.forEach(function (o, i) {
          if (!o.parent || o.userData.__lodWrapped) return;
          var e = o.matrixWorld.elements, s = snap[i], moved = false;
          for (var k = 0; k < 16; k++) if (Math.abs(e[k] - s[k]) > 1e-4) { moved = true; break; }
          if (moved) { counts.skippedMoving++; return; }
          try { wrap(o); } catch (err) { /* one bad mesh never blocks the pass */ }
        });
        applied = true;
        return stats();
      }
      if (settleMs > 0 && typeof setTimeout === 'function') {
        return new Promise(function (res) { setTimeout(function () { res(finish()); }, settleMs); });
      }
      return Promise.resolve(finish());
    }

    var _v = null;
    function update() {
      if (!applied || disposed) return;
      if (!_v) _v = new THREE.Vector3();
      var H = renderer && renderer.domElement ? (renderer.domElement.clientHeight || 600) : 600;
      var fov = camera.fov || 72;
      var hid = 0;
      for (var i = 0; i < wrapped.length; i++) {
        var rec = wrapped[i], mesh = rec.mesh;
        if (!rec.lod.parent) continue;
        var e = rec.lod.matrixWorld.elements;
        _v.set(e[12], e[13], e[14]);
        var d = _v.distanceTo(camera.position);
        var b = boundsOf(mesh);
        var r = b ? worldRadius(rec.lod, b.sphere.radius) : 0;
        // Enforce exact level visibility (three's update is sticky when
        // returning from far to near and would leave the proxy visible).
        var lvl = levelForDistance(d / U);
        for (var j = 0; j < rec.lod.levels.length; j++) rec.lod.levels[j].object.visible = j === lvl;
        var speck = isSpeck(r, d, H, fov);
        if (speck && !rec.speckHidden) { rec.lod.layers.set(HIDE_LAYER); rec.speckHidden = true; }
        else if (!speck && rec.speckHidden) { rec.lod.layers.set(0); rec.speckHidden = false; }
        if (rec.speckHidden) hid++;
      }
      counts.speckHidden = hid;
    }

    function dispose() {
      disposed = true;
      wrapped.forEach(function (rec) {
        if (rec.lod.parent) rec.lod.parent.remove(rec.lod);
        rec.lod.remove(rec.mesh);
        rec.mesh.position.copy(rec.pos);
        rec.mesh.quaternion.copy(rec.quat);
        rec.mesh.scale.copy(rec.scale);
        rec.mesh.visible = true;
        delete rec.mesh.userData.__lodWrapped;
        if (rec.proxy && rec.proxy.geometry) rec.proxy.geometry.dispose();
        rec.parent.add(rec.mesh);
      });
      wrapped = [];
      proxyMats.forEach(function (m) { if (m.dispose) m.dispose(); });
      proxyMats.clear();
      applied = false;
      return stats();
    }

    function stats() {
      return {
        distancesM: DISTANCES_M.slice(), distancesU: distU.slice(), minPx: MIN_PX,
        candidates: counts.candidates, wrapped: counts.wrapped, proxies: counts.proxies,
        detailDroppedAt120m: counts.detailDropped, skippedMoving: counts.skippedMoving,
        speckHidden: counts.speckHidden, applied: applied,
      };
    }
    return { apply: apply, update: update, dispose: dispose, stats: stats };
  }

  var api = {
    create: create, DISTANCES_M: DISTANCES_M, MIN_PX: MIN_PX,
    levelForDistance: levelForDistance, screenRadiusPx: screenRadiusPx,
    isSpeck: isSpeck, lodDistancesU: lodDistancesU,
  };
  root.WorldLodCulling = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
