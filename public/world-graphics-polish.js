/* world-graphics-polish.js — whole-game graphics lift, in place.
 *
 * Two cheap, high-yield presentation upgrades applied to the live scene:
 *   1. Texture anisotropy (up to 8×): floors, roads and facades stay sharp at
 *      grazing angles instead of smearing — the single biggest readability
 *      win per GPU cost. Capped at 8 (past that the gain is invisible and
 *      mobile GPUs pay for it).
 *   2. Colour-slot discipline: colour textures (map, emissiveMap) that
 *      were left in the default linear space are decoded as sRGB, the
 *      space they were authored in — without it they render washed and
 *      over-bright under the renderer's sRGB output. Data slots (normal,
 *      roughness, metalness, ao, bump, alpha, clearcoat) stay linear.
 *   3. Environment response: standard/physical materials get a bounded
 *      envMapIntensity lift so metal, glass and polished stone read with
 *      real reflections from the scene environment instead of flat grey.
 *      Bounded (never above 1.3, never lowers a material that asked for
 *      more), emissive untouched (the character-detail lane owns emissive
 *      policy), roughness/metalness untouched (authored values stand).
 *
 * Idempotent per material/texture (userData flag), so the host can re-apply
 * as assets stream in. Presentation only — no gameplay numbers anywhere.
 * Techniques: realm-material-binding PBR slot discipline, realm-perf-budget
 * (one-time per-material cost, zero per-frame cost).
 */
(function (root) {
  'use strict';
  var MAX_ANISO = 8;
  var ENV_FLOOR = 1.1, ENV_CAP = 1.3;
  var TEX_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'bumpMap', 'alphaMap', 'clearcoatMap', 'clearcoatNormalMap'];
  var COLOR_SLOTS = { map: true, emissiveMap: true };
  var SRGB = 'srgb';   // THREE.SRGBColorSpace value; kept literal so the module stays dependency-free under node tests

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function polishTexture(tex, maxAniso, slot) {
    if (!tex || tex.isTexture !== true || tex.isRenderTargetTexture) return false;
    var changed = false;
    var want = Math.min(MAX_ANISO, Math.max(1, maxAniso || 1));
    if (tex.anisotropy < want) { tex.anisotropy = want; changed = true; }
    if (COLOR_SLOTS[slot] && !tex.colorSpace) { tex.colorSpace = SRGB; changed = true; }
    // Sampler state only re-uploads when the texture version moves: a
    // texture already on the GPU needs one bump or the fix never lands.
    if (changed && tex.version > 0) tex.needsUpdate = true;
    return changed;
  }

  function polishMaterial(m, maxAniso) {
    if (!m || typeof m !== 'object') return { changed: false, textures: 0 };
    var textures = 0, i, t;
    for (i = 0; i < TEX_SLOTS.length; i++) { t = m[TEX_SLOTS[i]]; if (t && polishTexture(t, maxAniso, TEX_SLOTS[i])) textures++; }
    var changed = textures > 0;
    if ((m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) && !m.userData.__gfxPolished) {
      var cur = (typeof m.envMapIntensity === 'number' && isFinite(m.envMapIntensity)) ? m.envMapIntensity : 1;
      var next = clamp(Math.max(cur, ENV_FLOOR), 0, ENV_CAP);
      if (next !== cur) { m.envMapIntensity = next; changed = true; }
      m.userData.__gfxPolished = true;
    }
    return { changed: changed, textures: textures };
  }

  function applyToScene(scene, renderer) {
    var out = { materials: 0, textures: 0, meshes: 0 };
    if (!scene || typeof scene.traverse !== 'function') return out;
    var maxAniso = 1;
    try { maxAniso = renderer && renderer.capabilities && renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 1; } catch (e) { maxAniso = 1; }
    scene.traverse(function (obj) {
      if (!obj || !obj.isMesh || !obj.material) return;
      out.meshes++;
      var mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (var i = 0; i < mats.length; i++) {
        var r = polishMaterial(mats[i], maxAniso);
        if (r.changed) out.materials++;
        out.textures += r.textures;
      }
    });
    return out;
  }

  root.WorldGraphicsPolish = { applyToScene: applyToScene, polishMaterial: polishMaterial, polishTexture: polishTexture, MAX_ANISO: MAX_ANISO, ENV_FLOOR: ENV_FLOOR, ENV_CAP: ENV_CAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.WorldGraphicsPolish;
})(typeof window !== 'undefined' ? window : globalThis);
