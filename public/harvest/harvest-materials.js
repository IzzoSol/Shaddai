/**
 * harvest-materials.js — PBR material recipes and slot binding.
 *
 * Shaddai original implementation. Clean-room: techniques re-derived from
 * general physically-based rendering practice (conductors at metalness 1 with
 * measured F0 reflectance tint, dielectric F0 near 0.04, roughness-driven
 * finishes, weathering variants) and written from scratch. No third-party
 * code, assets, or naming are reproduced here.
 *
 * Browser: exposes window.ShaddaiMaterials. Node: module.exports.
 */
(function (global) {
  'use strict';

  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function isFiniteNumber(x) { return typeof x === 'number' && isFinite(x); }

  /**
   * Base recipes. Metals are true conductors: metalness 1, albedo carries the
   * F0 tint (reflectance color), roughness sets the finish. Dielectrics use
   * metalness 0 with an albedo color and a fixed ~0.04 specular F0.
   */
  var RECIPES = {
    'steel-polished': { kind: 'metal', f0: [0.56, 0.57, 0.58], roughness: 0.15, metalness: 1 },
    'steel-brushed': { kind: 'metal', f0: [0.56, 0.57, 0.58], roughness: 0.38, metalness: 1, anisotropy: 0.6 },
    'gold': { kind: 'metal', f0: [1.0, 0.71, 0.29], roughness: 0.22, metalness: 1 },
    'copper': { kind: 'metal', f0: [0.95, 0.64, 0.54], roughness: 0.3, metalness: 1 },
    'iron-aged': { kind: 'metal', f0: [0.56, 0.57, 0.58], roughness: 0.62, metalness: 1, patina: 0.35 },
    'wood-oak': { kind: 'dielectric', albedo: [0.45, 0.32, 0.2], roughness: 0.72, metalness: 0 },
    'wood-dark': { kind: 'dielectric', albedo: [0.24, 0.16, 0.1], roughness: 0.66, metalness: 0 },
    'stone-granite': { kind: 'dielectric', albedo: [0.42, 0.42, 0.44], roughness: 0.85, metalness: 0 },
    'stone-sand': { kind: 'dielectric', albedo: [0.76, 0.68, 0.5], roughness: 0.92, metalness: 0 },
    'cloth-linen': { kind: 'dielectric', albedo: [0.78, 0.74, 0.66], roughness: 0.95, metalness: 0, sheen: 0.4 },
    'paper': { kind: 'dielectric', albedo: [0.9, 0.88, 0.82], roughness: 0.9, metalness: 0 },
    'glass-clear': { kind: 'dielectric', albedo: [0.9, 0.95, 0.97], roughness: 0.05, metalness: 0, transmission: 0.95 },
    'emerald-glass': { kind: 'dielectric', albedo: [0.05, 0.45, 0.3], roughness: 0.12, metalness: 0, transmission: 0.6, emissive: [0.0, 0.25, 0.12] }
  };

  function getRecipe(name) {
    var r = RECIPES[name];
    if (!r) return null;
    var out = {};
    Object.keys(r).forEach(function (k) { out[k] = Array.isArray(r[k]) ? r[k].slice() : r[k]; });
    out.name = name;
    return out;
  }

  function listRecipes() { return Object.keys(RECIPES).sort(); }

  /** Validate a recipe object against PBR sanity rules. */
  function validateRecipe(r) {
    var errors = [], warnings = [];
    if (!r || typeof r !== 'object') return { ok: false, errors: ['recipe is not an object'], warnings: [] };
    if (!isFiniteNumber(r.roughness) || r.roughness < 0 || r.roughness > 1) errors.push('roughness must be in [0,1]');
    if (!isFiniteNumber(r.metalness) || r.metalness < 0 || r.metalness > 1) errors.push('metalness must be in [0,1]');
    if (r.kind === 'metal') {
      if (r.metalness !== 1) warnings.push('metal kind with metalness != 1 reads as grey plastic');
      if (!Array.isArray(r.f0) || r.f0.length !== 3 || !r.f0.every(isFiniteNumber)) errors.push('metal needs f0 vec3');
      else if (r.f0.some(function (c) { return c < 0 || c > 1; })) errors.push('f0 channels must be in [0,1]');
    } else if (r.kind === 'dielectric') {
      if (!Array.isArray(r.albedo) || r.albedo.length !== 3 || !r.albedo.every(isFiniteNumber)) errors.push('dielectric needs albedo vec3');
      if (r.metalness > 0.1) warnings.push('dielectric with metalness > 0.1 darkens incorrectly');
    } else {
      errors.push('kind must be "metal" or "dielectric"');
    }
    if (isFiniteNumber(r.transmission) && (r.transmission < 0 || r.transmission > 1)) errors.push('transmission must be in [0,1]');
    return { ok: errors.length === 0, errors: errors, warnings: warnings };
  }

  /**
   * Weathering variant: age in [0,1] raises roughness, desaturates albedo
   * toward grey, and (for metals) grows patina. Returns a new recipe.
   */
  function weather(recipe, age) {
    var v = validateRecipe(recipe);
    if (!v.ok) throw new Error('cannot weather invalid recipe: ' + v.errors.join('; '));
    var a = clamp01(isFiniteNumber(age) ? age : 0);
    var out = {};
    Object.keys(recipe).forEach(function (k) { out[k] = Array.isArray(recipe[k]) ? recipe[k].slice() : recipe[k]; });
    out.roughness = clamp01(recipe.roughness + a * 0.35 * (1 - recipe.roughness));
    if (Array.isArray(out.albedo)) {
      var grey = (out.albedo[0] + out.albedo[1] + out.albedo[2]) / 3;
      out.albedo = out.albedo.map(function (c) { return c + (grey - c) * a * 0.5; });
    }
    if (recipe.kind === 'metal') out.patina = clamp01((recipe.patina || 0) + a * 0.5);
    out.weatherAge = a;
    return out;
  }

  /**
   * Bind recipes to named material slots (e.g. building part slots).
   * slotMap: { slotName: recipeName }. Returns { bindings, missing } where
   * bindings[slot] is a validated recipe copy; unknown recipes land in missing.
   */
  function bindSlots(slotMap) {
    var bindings = {}, missing = [];
    Object.keys(slotMap || {}).forEach(function (slot) {
      var r = getRecipe(slotMap[slot]);
      if (!r) { missing.push(slot + ' -> ' + slotMap[slot]); return; }
      var v = validateRecipe(r);
      if (!v.ok) { missing.push(slot + ' -> ' + slotMap[slot] + ' (invalid: ' + v.errors.join('; ') + ')'); return; }
      bindings[slot] = r;
    });
    return { bindings: bindings, missing: missing, ok: missing.length === 0 };
  }

  /**
   * Derive a validated recipe from a glTF material definition (the material
   * object inside a .glb). Real GLB slots carry exporter names with no recipe
   * vocabulary, so binding by name would be a guess; instead the recipe is
   * built from the material's own measured PBR factors, preserved verbatim:
   * metallicFactor/roughnessFactor (glTF defaults 1/1 when absent),
   * baseColorFactor as the color multiplier (default white), texture
   * presence recorded as provenance flags (color/roughness/metalness are
   * multipliers over those textures, never a flat substitute), BLEND alpha
   * as transparent+opacity, MASK as alphaTest, emissiveFactor as emissive.
   * Kind: metallic >= 0.5 reads as metal, below as dielectric; the exact
   * metalness is kept, so partial metals surface validator warnings rather
   * than being rounded. Returns null when the definition is not an object
   * or any present factor is non-finite / outside its glTF range — invalid
   * input fails closed, never clamped into a plausible recipe.
   */
  function recipeFromGltfMaterial(def) {
    if (!def || typeof def !== 'object' || Array.isArray(def)) return null;
    var pbr = (def.pbrMetallicRoughness && typeof def.pbrMetallicRoughness === 'object') ? def.pbrMetallicRoughness : {};
    function factor01(x, dflt) {
      if (x === undefined) return dflt;
      return (isFiniteNumber(x) && x >= 0 && x <= 1) ? x : null;
    }
    var metallic = factor01(pbr.metallicFactor, 1);
    var roughness = factor01(pbr.roughnessFactor, 1);
    if (metallic === null || roughness === null) return null;
    var base = [1, 1, 1, 1];
    if (pbr.baseColorFactor !== undefined) {
      if (!Array.isArray(pbr.baseColorFactor) || pbr.baseColorFactor.length < 3) return null;
      for (var i = 0; i < 4; i++) {
        var c = factor01(pbr.baseColorFactor[i], 1);
        if (c === null) return null;
        base[i] = c;
      }
    }
    var recipe = {
      name: 'gltf:' + (typeof def.name === 'string' && def.name ? def.name : '(unnamed)'),
      kind: metallic >= 0.5 ? 'metal' : 'dielectric',
      roughness: roughness,
      metalness: metallic
    };
    if (recipe.kind === 'metal') recipe.f0 = base.slice(0, 3); else recipe.albedo = base.slice(0, 3);
    if (pbr.baseColorTexture) recipe.textured = true;
    if (pbr.metallicRoughnessTexture) recipe.metallicRoughnessTextured = true;
    if (def.normalTexture) recipe.normalTextured = true;
    if (def.emissiveTexture) recipe.emissiveTextured = true;
    if (def.emissiveFactor !== undefined) {
      if (!Array.isArray(def.emissiveFactor) || def.emissiveFactor.length < 3 ||
          !def.emissiveFactor.slice(0, 3).every(function (c) { return isFiniteNumber(c) && c >= 0; })) return null;
      recipe.emissive = def.emissiveFactor.slice(0, 3);
    }
    if (def.alphaMode === 'BLEND') { recipe.transparent = true; recipe.opacity = base[3]; }
    else if (def.alphaMode === 'MASK') {
      var cut = factor01(def.alphaCutoff, 0.5);
      if (cut === null) return null;
      recipe.alphaTest = cut;
    }
    if (def.doubleSided === true) recipe.doubleSided = true;
    return recipe;
  }

  /**
   * Bind real GLB material slots from their glTF definitions.
   * entries: [{ slot, material, source? }] where material is the glTF
   * material object. Returns { results, missing, ok }: one result per entry
   * (duplicate slot names with different definitions stay distinct), each
   * with the derived recipe, validity, warnings, and renderer params.
   * Unbindable entries land in missing with the reason — fail closed.
   */
  function bindGltfMaterials(entries) {
    var results = [], missing = [];
    (Array.isArray(entries) ? entries : []).forEach(function (e) {
      var slot = e && typeof e.slot === 'string' ? e.slot : '(unnamed)';
      var recipe = e ? recipeFromGltfMaterial(e.material) : null;
      if (!recipe) {
        missing.push(slot + ' -> invalid gltf material definition');
        results.push({ slot: slot, source: (e && e.source) || null, recipe: null, valid: false,
          errors: ['invalid gltf material definition'], warnings: [], params: null });
        return;
      }
      var v = validateRecipe(recipe);
      if (!v.ok) {
        missing.push(slot + ' -> ' + recipe.name + ' (invalid: ' + v.errors.join('; ') + ')');
        results.push({ slot: slot, source: (e && e.source) || null, recipe: recipe.name, valid: false,
          errors: v.errors, warnings: v.warnings, params: null });
        return;
      }
      results.push({ slot: slot, source: (e && e.source) || null, recipe: recipe.name, valid: true,
        errors: [], warnings: v.warnings, params: toMaterialParams(recipe),
        derived: { kind: recipe.kind, metalness: recipe.metalness, roughness: recipe.roughness,
          textured: !!recipe.textured, emissiveTextured: !!recipe.emissiveTextured,
          metallicRoughnessTextured: !!recipe.metallicRoughnessTextured,
          normalTextured: !!recipe.normalTextured } });
    });
    return { results: results, missing: missing, ok: missing.length === 0 };
  }

  /** Convert a recipe to a plain Three.js-style material parameter object. */
  function toMaterialParams(recipe) {
    var v = validateRecipe(recipe);
    if (!v.ok) throw new Error('invalid recipe: ' + v.errors.join('; '));
    var color = recipe.kind === 'metal' ? recipe.f0 : recipe.albedo;
    var p = {
      color: color.slice(),
      roughness: recipe.roughness,
      metalness: recipe.metalness
    };
    if (recipe.emissive) p.emissive = recipe.emissive.slice();
    if (isFiniteNumber(recipe.transmission)) { p.transmission = recipe.transmission; p.transparent = recipe.transmission > 0; }
    if (isFiniteNumber(recipe.anisotropy)) p.anisotropy = recipe.anisotropy;
    if (isFiniteNumber(recipe.sheen)) p.sheen = recipe.sheen;
    // GLB-derived provenance: present only on recipes that carry it, so
    // shipped-recipe params are unchanged. Flags tell the renderer the
    // flat factors multiply real textures instead of replacing them.
    if (recipe.textured) p.textured = true;
    if (recipe.metallicRoughnessTextured) p.metallicRoughnessTextured = true;
    if (recipe.normalTextured) p.normalTextured = true;
    if (recipe.emissiveTextured) p.emissiveTextured = true;
    if (recipe.transparent && !isFiniteNumber(recipe.transmission)) p.transparent = true;
    if (isFiniteNumber(recipe.opacity)) p.opacity = recipe.opacity;
    if (isFiniteNumber(recipe.alphaTest)) p.alphaTest = recipe.alphaTest;
    if (recipe.doubleSided) p.doubleSided = true;
    return p;
  }

  var api = {
    getRecipe: getRecipe, listRecipes: listRecipes, validateRecipe: validateRecipe,
    weather: weather, bindSlots: bindSlots, toMaterialParams: toMaterialParams,
    recipeFromGltfMaterial: recipeFromGltfMaterial, bindGltfMaterials: bindGltfMaterials
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ShaddaiMaterials = api;
})(typeof window !== 'undefined' ? window : globalThis);
