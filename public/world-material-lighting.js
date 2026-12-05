/* world-material-lighting.js — original PBR material + lighting recipes.
 * Techniques: resolution chosen from viewing distance, coherent PBR sets
 * (base/normal/roughness moving together), progressive detail promotion,
 * motivated lights with a source inventory, ACES-style filmic response.
 */
(function (root) {
  'use strict';
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  // Texture resolution from screen coverage: hero close-ups earn 2048, dressing 512.
  function textureSize(distanceM, surfaceM) {
    var cover = surfaceM / Math.max(1, distanceM);
    if (cover > 0.5) return 2048;
    if (cover > 0.18) return 1024;
    if (cover > 0.06) return 512;
    return 256;
  }
  var RECIPES = {
    cloth: { roughness: 0.92, metalness: 0, sheen: 0.5, normalScale: 0.6, maps: ['base', 'normal', 'roughness'] },
    metal: { roughness: 0.32, metalness: 0.9, clearcoat: 0.15, normalScale: 0.25, maps: ['base', 'normal', 'roughness', 'metalness'] },
    wood: { roughness: 0.68, metalness: 0, grain: 'long', normalScale: 0.4, maps: ['base', 'normal', 'roughness'] },
    paper: { roughness: 0.96, metalness: 0, fiber: 0.3, normalScale: 0.15, maps: ['base', 'normal'] },
    stone: { roughness: 0.85, metalness: 0, normalScale: 0.8, maps: ['base', 'normal', 'roughness'] },
    glass: { roughness: 0.08, metalness: 0, transmission: 0.9, ior: 1.5, maps: ['base'] },
    water: { roughness: 0.12, metalness: 0, normalScale: 0.5, animated: true, maps: ['normal'] }
  };
  function material(name, distanceM, surfaceM) {
    var r = RECIPES[name] || RECIPES.stone;
    var out = { name: name, size: textureSize(distanceM || 10, surfaceM || 2), maps: r.maps.slice() };
    for (var k in r) if (k !== 'maps') out[k] = r[k];
    out.coherent = out.maps.indexOf('base') >= 0 || name === 'water';
    return out;
  }
  // Motivated lighting: every local light must name its visible emitter.
  function lightInventory(lights) {
    var faults = [];
    (lights || []).forEach(function (l, i) {
      // Type-aware (lane 07R6): Ambient/Hemisphere are environment light (no
      // emitter mesh, no range in THREE); Directional has no range but still
      // needs a sky body. Point/Spot and legacy typeless entries keep both rules.
      var env = l.type === 'AmbientLight' || l.type === 'HemisphereLight';
      var ranged = !env && l.type !== 'DirectionalLight';
      if (!env && !l.emitterId) faults.push('light-' + i + '-no-emitter');
      if (l.moving && !l.attached) faults.push('light-' + i + '-moving-unattached');
      if (ranged && !(l.range > 0)) faults.push('light-' + i + '-no-range');
    });
    return { ok: faults.length === 0, faults: faults, count: (lights || []).length };
  }
  // Portrait rig: cool key, warm fill, two rims, filmic curve, soft shadows.
  function portraitRig() {
    return {
      key: { color: 0xdfeaff, intensity: 2.2, pos: [3, 4, 4] },
      fill: { color: 0xffe3c2, intensity: 0.7, pos: [-4, 2, 3] },
      rimL: { color: 0x9fd8ff, intensity: 1.4, pos: [-3, 3, -4] },
      rimR: { color: 0xffd9a0, intensity: 1.1, pos: [3, 3, -4] },
      toneMapping: 'ACESFilmic', exposure: 1.05, shadows: 'soft'
    };
  }
  // Progressive detail: promote maps as the camera closes in, never changing UV scale.
  function promote(currentSize, distanceM, surfaceM) {
    var want = textureSize(distanceM, surfaceM);
    return { size: Math.max(currentSize || 256, want), changed: want > (currentSize || 256), uvScaleKept: true };
  }
  root.WorldMaterialLighting = { textureSize: textureSize, material: material, lightInventory: lightInventory, portraitRig: portraitRig, promote: promote, RECIPES: RECIPES };
})(typeof window !== 'undefined' ? window : globalThis);
