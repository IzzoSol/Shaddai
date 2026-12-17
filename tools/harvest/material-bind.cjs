'use strict';
/** tools/harvest/material-bind.cjs — CLI over public/harvest/harvest-materials.js.
 * Usage: node tools/harvest/material-bind.cjs [slotmap.json | glb-materials.json]
 * Default: binds PBR recipes to the material slots of the composed civic hall
 * (family-05 cross-feed: slots read from the real composed parts, never
 * hand-listed). Validates every recipe, emits renderer params per slot.
 * Object input: slotmap { slot: recipeName } (building slots).
 * Array input: real GLB slots [{ slot, sources, material }] where material is
 * the glTF material definition; each slot binds to a recipe derived from its
 * own measured PBR factors (lane 07R7) — exporter names are never guessed
 * into the building recipe vocabulary.
 * Exit 1 if any slot is unbound or any recipe invalid. */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const mat = require(path.join(ROOT, 'public/harvest/harvest-materials.js'));
const M = require(path.join(ROOT, 'public/harvest/harvest-modular-buildings.js'));
const DEFAULT_MAP = { wall: 'stone-sand', glass: 'glass-clear', 'trim-metal': 'gold', roof: 'stone-granite', 'banner-cloth': 'cloth-linen' };
let input;
if (process.argv[2]) input = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
if (Array.isArray(input)) {
  const entries = input.map((e) => ({ slot: e.slot, material: e.material,
    source: Array.isArray(e.sources) ? e.sources.join(', ') : (e.source || null) }));
  const bound = mat.bindGltfMaterials(entries);
  const results = bound.results.map((r, i) => ({ ...r, sources: input[i].sources || (r.source ? [r.source] : []) }));
  const failed = results.filter((r) => !r.valid).length + (bound.ok ? 0 : 1);
  const namesBound = new Set(results.filter((r) => r.valid).map((r) => r.slot)).size;
  console.log(JSON.stringify({ tool: 'material-bind', mode: 'glb', slots: results.length,
    bound: bound.ok, namesBound, missing: bound.missing, failed, results }, null, 2));
  process.exit(failed ? 1 : 0);
}
let slotMap;
if (input) slotMap = input;
else {
  const b = M.composeBuilding({ w: 36, d: 18, floors: 5, style: 'civic', roof: 'gable', seed: 7, banner: true });
  slotMap = {};
  for (const s of new Set(b.parts.map((p) => p.mat))) slotMap[s] = DEFAULT_MAP[s] || null;
}
const bound = mat.bindSlots(slotMap);
const results = Object.keys(slotMap).map((slot) => {
  const recipe = mat.getRecipe(slotMap[slot]);
  const v = recipe ? mat.validateRecipe(recipe) : { ok: false, errors: ['unknown recipe'], warnings: [] };
  return { slot, recipe: slotMap[slot], valid: v.ok, errors: v.errors, warnings: v.warnings,
    params: recipe ? mat.toMaterialParams(recipe) : null };
});
const failed = results.filter((r) => !r.valid).length + (bound.ok ? 0 : 1);
console.log(JSON.stringify({ tool: 'material-bind', slots: results.length, bound: bound.ok, missing: bound.missing,
  failed, results }, null, 2));
process.exit(failed ? 1 : 0);
