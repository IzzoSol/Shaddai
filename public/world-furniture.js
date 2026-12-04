/* world-furniture.js — SHADDAI furniture library for world-interiors-v3 (Blender kit K12, owner refs: chunky sci-fi set).
 *
 *   window.SHADDAI_FURNITURE = { kinds, meta(kind), build(kind) → THREE.Object3D, load(THREE, GLTFLoader) → Promise }
 *
 * The object exists as soon as this script runs; kinds stay empty (interiors fall back to their built-in boxes) until
 * load() has parsed /assets/kits/shaddai_furniture_kit_v01.glb. Interiors resolve kinds when a room is laid out (on
 * approach), so rooms entered after the load get the real models. Nodes are furn_<kind>, metres, origin at the floor
 * centre of the footprint, front = +z — the same contract as the FALLBACK table in world-interiors-v3.js.
 */
(function (root) {
  'use strict';
  var URL = '/assets/kits/shaddai_furniture_kit_v01.glb';
  // CC0 gap-filler set (Poly Haven, tools/realm-assets/build-furniture-kit.mjs): same furn_<kind> contract, loaded
  // second; it only adds kinds the realm's own kit does not have (e.g. 'crate'). ?furniture=kit = the original kit only.
  var URL_CC0 = '/assets/kits/shaddai_furniture_cc0_v01.glb';
  var useCc0 = !(typeof location !== 'undefined' && /[?&]furniture=kit\b/.test(location.search));
  var src = {}, info = {};
  var lib = {
    kinds: [],
    meta: function (kind) { return info[kind] || null; },
    build: function (kind) { var s = src[kind]; return s ? s.clone(true) : null; },
    load: function (THREE, GLTFLoader) {
      if (lib._p) return lib._p;
      function parseKit(gltf, real) {
          var box = new THREE.Box3(), size = new THREE.Vector3();
          gltf.scene.traverse(function (o) {
            if (!o.name || o.name.indexOf('furn_') !== 0 || (o.parent && o.parent.name.indexOf('furn_') === 0)) return;
            var kind = o.name.slice(5).replace(/_/g, '-');
            o.position.set(0, 0, 0); o.updateMatrixWorld(true);
            box.setFromObject(o); box.getSize(size);
            o.traverse(function (m) { if (m.isMesh) { m.castShadow = false; m.receiveShadow = true; if (real && m.material) { m.material.envMapIntensity = 0.9; } } });
            if (real && src[kind]) return;   // CC0 set only FILLS GAPS: the realm's own kit always wins
            src[kind] = o;
            info[kind] = { footprint_m: [+size.x.toFixed(3), +size.z.toFixed(3)], height_m: +size.y.toFixed(3) };
          });
          lib.kinds = Object.keys(src);
      }
      function loadKit(url, real) {
        return new Promise(function (resolve) {
          new GLTFLoader().load(url, function (gltf) { parseKit(gltf, real); resolve(true); },
            undefined, function (err) { console.warn('[furniture] ' + url + ' failed to load:', err && err.message); resolve(false); });
        });
      }
      // Base kit first (interiors keep the box fallback if both fail), then the CC0 set on top.
      lib._p = loadKit(URL, false).then(function () { return useCc0 ? loadKit(URL_CC0, true) : null; }).then(function () { return lib.kinds.length; });
      return lib._p;
    }
  };
  root.SHADDAI_FURNITURE = lib;
})(typeof window !== 'undefined' ? window : globalThis);
