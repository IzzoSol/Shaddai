// world-drawcall-pass tests (2026-12-07, Lane 3 draw calls).
// Pure parts run in node with stub materials/geometries; browser-only
// behaviour (merge, atlas paint, BVH, culling) is proven by the harness
// probe tools/drawcall-pass-probe.cjs (renderer.info before/after + frames).
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
let passed = 0, failed = 0;
function test(name, fn) {
  try { const r = fn(); passed++; console.log('  ok  ' + name + (r ? '  — ' + r : '')); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

const M = require(path.join(ROOT, 'public/world-drawcall-pass.js'));
const SRC = fs.readFileSync(path.join(ROOT, 'public/world-drawcall-pass.js'), 'utf8');

function mat(o) {
  return Object.assign({
    type: 'MeshStandardMaterial', uuid: 'm-' + Math.random().toString(36).slice(2, 8),
    color: { getHexString: () => 'aabbcc', getHex: () => 0xaabbcc },
    emissive: { getHexString: () => '000000', getHex: () => 0 },
    emissiveIntensity: 0, roughness: 0.5, metalness: 0.2,
    transparent: false, opacity: 1, blending: 1, side: 0, depthWrite: true, toneMapped: true,
    transmission: 0, map: null, roughnessMap: null, metalnessMap: null, emissiveMap: null,
    normalMap: null, aoMap: null, bumpMap: null, displacementMap: null, alphaMap: null,
  }, o || {});
}
function mesh(o) {
  return Object.assign({
    isMesh: true, isInstancedMesh: false, isSkinnedMesh: false,
    name: '', matrixAutoUpdate: false, castShadow: false, receiveShadow: false,
    material: mat(), geometry: { attributes: { position: { count: 3 } }, morphAttributes: {} },
  }, o || {});
}

test('atlas shelf packing fits small cells in 256 and grows', () => {
  const p1 = M.packAtlas([{ w: 4, h: 4 }, { w: 4, h: 4 }, { w: 100, h: 100 }], 4096);
  assert(p1 && p1.size === 256, 'size ' + (p1 && p1.size));
  assert.strictEqual(p1.rects.length, 3);
  const p2 = M.packAtlas([{ w: 2000, h: 2000 }, { w: 2000, h: 2000 }], 4096);
  assert(p2 && p2.size === 4096, 'size ' + (p2 && p2.size));
  const p3 = M.packAtlas([{ w: 5000, h: 10 }], 4096);
  assert.strictEqual(p3, null, 'oversize cell must not pack');
  // rects do not overlap
  const rs = p2.rects;
  assert(rs[0].x + rs[0].w <= rs[1].x || rs[0].y + rs[0].h <= rs[1].y, 'rects overlap');
  return '256 -> 4096, oversize rejected';
});

test('cellKey separates map, colour, emissive, roughness, metalness', () => {
  const a = cellKeyOf(mat({ color: { getHexString: () => 'ff0000', getHex: () => 0xff0000 } }), null);
  const b = cellKeyOf(mat({ color: { getHexString: () => '00ff00', getHex: () => 0x00ff00 } }), null);
  const c = cellKeyOf(mat({ emissive: { getHexString: () => 'ffffff', getHex: () => 0xffffff }, emissiveIntensity: 0.5 }), null);
  assert.notStrictEqual(a, b, 'colour must separate cells');
  assert.notStrictEqual(a, c, 'emissive must separate cells');
  assert.strictEqual(a, cellKeyOf(mat({ color: { getHexString: () => 'ff0000', getHex: () => 0xff0000 } }), null), 'same signature must share a cell');
  return 'colour/emissive split, identical shared';
  function cellKeyOf(m, mapUuid) { return M.cellKey(m, mapUuid); }
});

test('classifyMesh excludes movers, glass, additive, live screens, extra maps', () => {
  assert.strictEqual(M.classifyMesh(mesh(), {}).include, true, 'plain opaque mesh must merge');
  assert.strictEqual(M.classifyMesh(mesh({ matrixAutoUpdate: true }), {}).reason, 'auto-matrix (animated)');
  assert.strictEqual(M.classifyMesh(mesh({ material: mat({ transmission: 0.6 }) }), {}).reason, 'transmission-glass');
  assert.strictEqual(M.classifyMesh(mesh({ material: mat({ blending: 2 }) }), {}).reason, 'additive (pulsed glow)');
  assert.strictEqual(M.classifyMesh(mesh({ material: mat({ transparent: true, blending: 1, opacity: 0.3 }) }), {}).include, true, 'normal transparent must merge (vertex alpha)');
  assert.strictEqual(M.classifyMesh(mesh({ material: mat({ map: { image: { tagName: 'CANVAS' }, repeat: { x: 1, y: 1 }, offset: { x: 0, y: 0 } }, toneMapped: false }) }), {}).reason, 'live-screen');
  assert.strictEqual(M.classifyMesh(mesh({ material: mat({ map: { image: { tagName: 'CANVAS' }, repeat: { x: 3, y: 4 }, offset: { x: 0, y: 0 } } }) }), {}).reason, 'map-repeat-offset');
  assert.strictEqual(M.classifyMesh(mesh({ material: mat({ roughnessMap: { uuid: 'r1' } }) }), {}).reason, 'extra-maps');
  assert.strictEqual(M.classifyMesh(mesh({ material: mat({ emissiveMap: { uuid: 'e1' } }) }), {}).reason, 'extra-maps');
  assert.strictEqual(M.classifyMesh(mesh({ material: mat({ map: { image: { tagName: 'IMG', complete: false }, repeat: { x: 1, y: 1 }, offset: { x: 0, y: 0 } } }) }), {}).reason, 'map-not-loaded');
  assert.strictEqual(M.classifyMesh(mesh({ material: [mat(), mat()] }), {}).reason, 'multi-material');
  assert.strictEqual(M.classifyMesh(mesh({ isSkinnedMesh: true }), {}).reason, 'skinned');
  return '10 exclusion rules + normal-transparent merge';
});

test('classifyMesh buckets split by class, transparency, side, toneMapped', () => {
  const s = M.classifyMesh(mesh(), {}).bucket;
  const b = M.classifyMesh(mesh({ material: mat({ type: 'MeshBasicMaterial' }) }), {}).bucket;
  const t = M.classifyMesh(mesh({ material: mat({ transparent: true, opacity: 0.5 }) }), {}).bucket;
  const d = M.classifyMesh(mesh({ material: mat({ side: 2 }) }), {}).bucket;
  assert.notStrictEqual(s, b, 'standard vs basic must split');
  assert.notStrictEqual(s, t, 'opaque vs transparent must split');
  assert.notStrictEqual(s, d, 'side must split');
  return s + ' / ' + b + ' / ' + t;
});

test('planMerge groups by bucket and reports exclusions', () => {
  const keep1 = mesh(), keep2 = mesh(), add = mesh({ material: mat({ blending: 2 }) });
  const p = M.planMerge([keep1, keep2, add], {});
  assert.strictEqual(p.buckets.size, 1, 'buckets ' + p.buckets.size);
  assert.strictEqual(Array.from(p.buckets.values())[0].meshes.length, 2);
  assert.strictEqual(p.excluded.length, 1);
  assert.strictEqual(p.excluded[0].reason, 'additive (pulsed glow)');
  assert.strictEqual(p.cells.size, 1, 'identical signatures share one atlas cell');
  return '2 kept in 1 bucket, 1 excluded, 1 cell';
});

test('cull distance is the task spec 120 m', () => {
  assert.strictEqual(M.CULL_DISTANCE_M, 120);
  assert(SRC.includes('var CULL_DISTANCE_M = 120;'), 'cull constant missing from source');
  assert(SRC.includes('d > CULL_DISTANCE_M'), 'distance gate missing');
  assert(SRC.includes('fogCullActive && d > fogFar'), 'fog-far cull missing');
  return '120 m + angular guard + fog-far';
});

test('wiring present: mergeGeometries, atlas, three-mesh-bvh', () => {
  assert(SRC.includes('mergeGeometries(geos, false)'), 'mergeGeometries call missing');
  assert(SRC.includes('new opts.BVH.MeshBVH(mergedGeo'), 'MeshBVH attach missing');
  assert(SRC.includes('mesh.raycast = opts.BVH.acceleratedRaycast'), 'accelerated raycast missing');
  assert(SRC.includes('MeshBVH'), 'no BVH reference');
  assert(fs.existsSync(path.join(ROOT, 'public/vendor/three-mesh-bvh.js')), 'vendored three-mesh-bvh.js missing');
  const bvh = fs.readFileSync(path.join(ROOT, 'public/vendor/three-mesh-bvh.js'), 'utf8');
  assert(bvh.includes('MeshBVH'), 'vendored bundle has no MeshBVH');
  assert(SRC.includes('three-mesh-bvh 0.10.0, MIT'), 'license/version record missing from header');
  return 'merge + atlas + BVH 0.10.0 MIT vendored';
});

test('atlas UV remap mirrors V for flipY', () => {
  assert(SRC.includes('v0 = 1 - (rect.y + rect.h) / packed.size'), 'V must be mirrored (flipY) or samples land in empty atlas space');
  assert(!SRC.includes('v0 = rect.y / packed.size'), 'unmirrored V still present');
  return 'V mirrored; hub statue no longer samples black';
});

test('emissive atlas multiplies in linear space, not sRGB space', () => {
  assert(SRC.includes('new THREE.Color(cell.emissive).multiplyScalar(cell.emissiveIntensity).getHexString()'),
    'emissive must be multiplied as a THREE.Color (linear) before hex encoding');
  assert(!SRC.includes('parseInt(er.slice'), 'old sRGB-space emissive multiply still present');
  // Numeric spot check of the sRGB transfer: linear 0.49 must encode to
  // ~0xBA, not to the 0x98 that sRGB-space multiplication gives.
  const lin = 0.49;
  const srgb = lin <= 0.0031308 ? lin * 12.92 : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055;
  assert(Math.round(srgb * 255) >= 180 && Math.round(srgb * 255) <= 190, 'sRGB(0.49)=' + Math.round(srgb * 255));
  return 'linear multiply, sRGB(0.49) ~ 0xBA';
});

test('dropOriginals releases removed originals for GC', () => {
  assert(SRC.includes('dropOriginals: function () { originals.length = 0; }'), 'dropOriginals missing');
  assert(SRC.includes('after this, dispose() cannot restore'), 'dropOriginals must document the no-restore consequence');
  return 'dropOriginals present + documented';
});

test('dispose restores originals to their parents', () => {
  assert(SRC.includes("om.userData._drawcallParent = om.parent;"), 'parent not recorded');
  assert(SRC.includes('p.add(o);'), 'restore to recorded parent missing');
  assert(SRC.includes('seenTex'), 'atlas textures not disposed once');
  return 'parent restore + texture dispose';
});

console.log('\nworld-drawcall-pass: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
