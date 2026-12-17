'use strict';
/** tools/tests/harvest-materials.test.cjs — Run: node tools/tests/harvest-materials.test.cjs */
const path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const mat = require(path.join(ROOT, 'public/harvest/harvest-materials.js'));
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }

test('all shipped recipes validate clean', () => {
  mat.listRecipes().forEach(name => {
    const v = mat.validateRecipe(mat.getRecipe(name));
    assert.strictEqual(v.ok, true, name + ': ' + v.errors.join('; '));
  });
});
test('metals are true conductors (metalness 1, F0 tint)', () => {
  ['steel-polished', 'gold', 'copper', 'iron-aged'].forEach(name => {
    const r = mat.getRecipe(name);
    assert.strictEqual(r.metalness, 1);
    assert.strictEqual(r.f0.length, 3);
  });
});
test('gold F0 is warm-tinted, steel neutral', () => {
  const g = mat.getRecipe('gold').f0, s = mat.getRecipe('steel-polished').f0;
  assert.ok(g[0] > g[2] + 0.3, 'gold red > blue');
  assert.ok(Math.abs(s[0] - s[2]) < 0.05, 'steel near neutral');
});
test('validator rejects out-of-range roughness and bad kind', () => {
  assert.strictEqual(mat.validateRecipe({ kind: 'metal', f0: [1, 1, 1], roughness: 2, metalness: 1 }).ok, false);
  assert.strictEqual(mat.validateRecipe({ kind: 'plastic', roughness: 0.5, metalness: 0 }).ok, false);
});
test('validator warns on metal with metalness != 1', () => {
  const v = mat.validateRecipe({ kind: 'metal', f0: [0.5, 0.5, 0.5], roughness: 0.4, metalness: 0.5 });
  assert.strictEqual(v.ok, true);
  assert.ok(v.warnings.length >= 1);
});
test('weathering raises roughness and metal patina, original untouched', () => {
  const base = mat.getRecipe('copper');
  const aged = mat.weather(base, 1);
  assert.ok(aged.roughness > base.roughness);
  assert.ok(aged.patina > 0);
  assert.strictEqual(base.patina, undefined);
  assert.ok(aged.roughness <= 1);
});
test('weathering desaturates dielectric albedo', () => {
  const base = mat.getRecipe('wood-oak');
  const aged = mat.weather(base, 1);
  const spread = a => Math.max(...a) - Math.min(...a);
  assert.ok(spread(aged.albedo) < spread(base.albedo));
});
test('bindSlots resolves known recipes, reports missing', () => {
  const r = mat.bindSlots({ wall: 'stone-granite', trim: 'gold', roof: 'no-such-recipe' });
  assert.strictEqual(r.ok, false);
  assert.ok(r.bindings.wall && r.bindings.trim);
  assert.strictEqual(r.missing.length, 1);
  assert.ok(r.missing[0].includes('roof'));
});
test('bindSlots all-known passes', () => {
  const r = mat.bindSlots({ wall: 'stone-sand', door: 'wood-dark', window: 'glass-clear' });
  assert.strictEqual(r.ok, true);
});
test('toMaterialParams: metal uses F0 as color', () => {
  const p = mat.toMaterialParams(mat.getRecipe('gold'));
  assert.deepStrictEqual(p.color, [1.0, 0.71, 0.29]);
  assert.strictEqual(p.metalness, 1);
});
test('toMaterialParams: glass carries transmission', () => {
  const p = mat.toMaterialParams(mat.getRecipe('glass-clear'));
  assert.strictEqual(p.transmission, 0.95);
  assert.strictEqual(p.transparent, true);
});
test('getRecipe returns a copy (mutation-safe)', () => {
  const a = mat.getRecipe('gold'); a.f0[0] = 0;
  assert.strictEqual(mat.getRecipe('gold').f0[0], 1.0);
  assert.strictEqual(mat.getRecipe('nope'), null);
});

test('recipeFromGltfMaterial: absent factors use glTF defaults (metal 1, rough 1)', () => {
  const r = mat.recipeFromGltfMaterial({ name: 'Material_1', doubleSided: true,
    pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
    emissiveFactor: [1, 1, 1], emissiveTexture: { index: 0 } });
  assert.strictEqual(r.kind, 'metal');
  assert.strictEqual(r.metalness, 1);
  assert.strictEqual(r.roughness, 1);
  assert.deepStrictEqual(r.f0, [1, 1, 1]);
  assert.strictEqual(r.textured, true);
  assert.strictEqual(r.emissiveTextured, true);
  assert.deepStrictEqual(r.emissive, [1, 1, 1]);
  assert.strictEqual(mat.validateRecipe(r).ok, true);
});
test('recipeFromGltfMaterial: preserves exact factors, BLEND alpha as opacity', () => {
  const r = mat.recipeFromGltfMaterial({ name: 'g', alphaMode: 'BLEND',
    pbrMetallicRoughness: { baseColorFactor: [0.6, 0.71, 0.79, 0.25], roughnessFactor: 0.69, metallicFactor: 0 } });
  assert.strictEqual(r.kind, 'dielectric');
  assert.deepStrictEqual(r.albedo, [0.6, 0.71, 0.79]);
  assert.strictEqual(r.roughness, 0.69);
  assert.strictEqual(r.transparent, true);
  assert.strictEqual(r.opacity, 0.25);
  const p = mat.toMaterialParams(r);
  assert.strictEqual(p.opacity, 0.25);
  assert.strictEqual(p.transparent, true);
});
test('recipeFromGltfMaterial: partial metal stays dielectric with warning, not rounded', () => {
  const r = mat.recipeFromGltfMaterial({ name: '1',
    pbrMetallicRoughness: { baseColorFactor: [0.93, 0.95, 0.97, 1], roughnessFactor: 0.22, metallicFactor: 0.25 } });
  assert.strictEqual(r.kind, 'dielectric');
  assert.strictEqual(r.metalness, 0.25);
  const v = mat.validateRecipe(r);
  assert.strictEqual(v.ok, true);
  assert.ok(v.warnings.length >= 1);
});
test('recipeFromGltfMaterial fails closed on invalid definitions', () => {
  assert.strictEqual(mat.recipeFromGltfMaterial(null), null);
  assert.strictEqual(mat.recipeFromGltfMaterial('Material_1'), null);
  assert.strictEqual(mat.recipeFromGltfMaterial({ pbrMetallicRoughness: { roughnessFactor: 2 } }), null);
  assert.strictEqual(mat.recipeFromGltfMaterial({ pbrMetallicRoughness: { baseColorFactor: [2, 0, 0, 1] } }), null);
});
test('bindGltfMaterials: duplicate slot names with different defs stay distinct', () => {
  const b = mat.bindGltfMaterials([
    { slot: 'Material_1', material: { name: 'Material_1', pbrMetallicRoughness: { baseColorTexture: { index: 0 } } } },
    { slot: 'Material_1', material: { name: 'Material_1', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.7, baseColorTexture: { index: 0 } } } },
    { slot: 'broken', material: { pbrMetallicRoughness: { metallicFactor: 9 } } }
  ]);
  assert.strictEqual(b.results.length, 3);
  assert.strictEqual(b.results[0].derived.kind, 'metal');
  assert.strictEqual(b.results[1].derived.kind, 'dielectric');
  assert.strictEqual(b.results[2].valid, false);
  assert.strictEqual(b.ok, false);
  assert.strictEqual(b.missing.length, 1);
});
test('toMaterialParams: shipped recipes gain no GLB provenance keys', () => {
  const p = mat.toMaterialParams(mat.getRecipe('gold'));
  assert.strictEqual(p.textured, undefined);
  assert.strictEqual(p.opacity, undefined);
  assert.strictEqual(p.doubleSided, undefined);
});

console.log(`\nharvest-materials: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
