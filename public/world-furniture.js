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
  var URL = '/assets/kits/shaddai_furniture_kit_v01.glb?v=20261128a';
  // CC0 gap-filler set (Poly Haven, tools/realm-assets/build-furniture-kit.mjs): same furn_<kind> contract, loaded
  // second; it only adds kinds the realm's own kit does not have (e.g. 'crate'). ?furniture=kit = the original kit only.
  var URL_CC0 = '/assets/kits/shaddai_furniture_cc0_v01.glb';
  var useCc0 = !(typeof location !== 'undefined' && /[?&]furniture=kit\b/.test(location.search));
  var src = Object.create(null), info = Object.create(null);   // null-prototype tables: 'constructor'/'__proto__' kinds read as absent, never Object.prototype members (2026-12-06)
  function dimOk(v, cap) { return typeof v === 'number' && isFinite(v) && v > 0 && v <= cap; }
  var lib = {
    kinds: [],
    meta: function (kind) { return Object.prototype.hasOwnProperty.call(info, kind) ? info[kind] : null; },
    build: function (kind) { var s = Object.prototype.hasOwnProperty.call(src, kind) ? src[kind] : null; return s ? s.clone(true) : null; },
    load: function (THREE, GLTFLoader) {
      if (lib._p) return lib._p;
      function parseKit(gltf, real) {
          var box = new THREE.Box3(), size = new THREE.Vector3();
          gltf.scene.traverse(function (o) {
            if (!o.name || o.name.indexOf('furn_') !== 0 || (o.parent && o.parent.name.indexOf('furn_') === 0)) return;
            var kind = o.name.slice(5).replace(/_/g, '-');
            o.position.set(0, 0, 0); o.updateMatrixWorld(true);
            box.setFromObject(o); box.getSize(size);
            // bounded seam (2026-12-06): a node whose measured size is non-finite, empty, or absurd
            // (caps sit far above the kit contract — largest fallback piece is 4.2 m, tallest 3.0 m)
            // is not registered, so interiors keep the fallback build instead of an invisible or
            // room-swallowing kit piece.
            if (!dimOk(size.x, 12) || !dimOk(size.z, 12) || !dimOk(size.y, 8)) return;
            o.traverse(function (m) { if (m.isMesh) { m.castShadow = false; m.receiveShadow = true; if (real && m.material) { m.material.envMapIntensity = 0.9; } } });
            if (real && src[kind]) return;   // CC0 set only FILLS GAPS: the realm's own kit always wins
            src[kind] = o;
            info[kind] = { footprint_m: [+size.x.toFixed(3), +size.z.toFixed(3)], height_m: +size.y.toFixed(3) };
          });
          lib.kinds = Object.keys(src);
      }
      function loadKit(url, real) {
        return new Promise(function (resolve) {
          var _fnLoader = new GLTFLoader();
          // 2026-11-28 compression lane: kits are meshopt-compressed; self-load the decoder (no host pass-through here).
          var _mp = Promise.resolve().then(function () { return import('three/addons/libs/meshopt_decoder.module.js'); }).then(function (m) { return m.MeshoptDecoder; }).catch(function () { return null; }).then(function (d) { if (d && _fnLoader.setMeshoptDecoder) _fnLoader.setMeshoptDecoder(d); }); var _ol = _fnLoader.load.bind(_fnLoader); _fnLoader.load = function (u, ok, pr, er) { _mp.then(function () { _ol(u, ok, pr, er); }); };
          _fnLoader.load(url, function (gltf) { parseKit(gltf, real); resolve(true); },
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
