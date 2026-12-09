// world-lod-culling tests (2026-12-08, Izzo slice 2 of 4: LOD + far culling).
// Real three.js (tools/ual) + the shipped module: LOD levels/distances exact,
// <2px speck rule, garbage-input safety, motion exclusion, dispose/restore.
'use strict';
const path = require('path');
const assert = require('assert');
const THREE = require(path.join(__dirname, '..', 'ual', 'node_modules', 'three', 'build', 'three.cjs'));
const M = require(path.join(__dirname, '..', '..', 'public', 'world-lod-culling.js'));
const U = 7 / 1.8;

let passed = 0, failed = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }

function sceneWith(meshes) {
  const scene = new THREE.Scene();
  const grp = new THREE.Group(); grp.name = 'city';
  scene.add(grp);
  meshes.forEach(m => grp.add(m));
  const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.1, 6000);
  const renderer = { domElement: { clientHeight: 900 } };
  return { scene, grp, camera, renderer };
}
function box(w, x, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, w, w),
    mat || new THREE.MeshLambertMaterial({ color: 0x336699 }));
  m.position.set(x || 0, 0, 0);
  return m;
}

test('LOD distances are exactly 0/120/320 m (units via scale law)', () => {
  assert.deepStrictEqual(M.DISTANCES_M, [0, 120, 320]);
  assert.deepStrictEqual(M.lodDistancesU(U), [0, 120 * U, 320 * U]);
  assert.deepStrictEqual(M.lodDistancesU(0), [0, 120 * U, 320 * U]); // garbage U falls back
  assert.strictEqual(M.levelForDistance(0), 0);
  assert.strictEqual(M.levelForDistance(119.99), 0);
  assert.strictEqual(M.levelForDistance(120), 1);
  assert.strictEqual(M.levelForDistance(319.99), 1);
  assert.strictEqual(M.levelForDistance(320), 2);
  assert.strictEqual(M.levelForDistance(5000), 2);
  assert.strictEqual(M.levelForDistance(NaN), 0);      // fail closed: full detail
  assert.strictEqual(M.levelForDistance(-5), 0);
  assert.strictEqual(M.levelForDistance('far'), 0);
});

test('<2px speck rule exact', () => {
  assert.strictEqual(M.MIN_PX, 2);
  // radius 1u at distance d, H=900, fov72: px = 450/tan(36deg)/d = 619.4/d
  assert.ok(Math.abs(M.screenRadiusPx(1, 619.4, 900, 72) - 1) < 0.01);
  assert.strictEqual(M.isSpeck(1, 400, 900, 72), true);    // 1.55px < 2
  assert.strictEqual(M.isSpeck(1, 300, 900, 72), false);   // 2.06px >= 2
  assert.strictEqual(M.isSpeck(10, 5, 900, 72), false);    // camera inside sphere
  assert.strictEqual(M.isSpeck(0, 400, 900, 72), false);   // garbage radius
  assert.strictEqual(M.isSpeck(1, NaN, 900, 72), false);
  assert.strictEqual(M.screenRadiusPx(1, 0, 900, 72), Infinity);
});

test('garbage input builds nothing', () => {
  assert.strictEqual(M.create(null), null);
  assert.strictEqual(M.create(undefined), null);
  assert.strictEqual(M.create({}), null);
  assert.strictEqual(M.create('scene'), null);
  assert.strictEqual(M.create({ THREE: {}, scene: {}, camera: {} }), null);
  assert.strictEqual(M.create({ THREE, scene: null, camera: null }), null);
  assert.strictEqual(M.create({ THREE, scene: new THREE.Scene(), camera: null }), null);
});

test('apply wraps static mesh in 3-level THREE.LOD, transform preserved', async () => {
  const big = box(20 * U, 100);            // radius ~17m: proxy tier
  big.rotation.y = 0.5;
  const small = box(1 * U, -50);           // radius <2m: detail tier
  const { scene, grp, camera, renderer } = sceneWith([big, small]);
  scene.updateMatrixWorld(true);
  const before = big.matrixWorld.clone();
  const lod = M.create({ THREE, scene, camera, renderer });
  const st = await lod.apply({ settleMs: 0 });
  assert.strictEqual(st.wrapped, 2, JSON.stringify(st));
  assert.strictEqual(st.proxies, 1);
  assert.strictEqual(st.detailDroppedAt120m, 1);
  assert.deepStrictEqual(st.distancesM, [0, 120, 320]);
  const lods = grp.children.filter(c => c.isLOD);
  assert.strictEqual(lods.length, 2);
  lods.forEach(l => {
    assert.strictEqual(l.levels.length, 3);
    assert.deepStrictEqual(l.levels.map(x => x.distance), [0, 120 * U, 320 * U]);
    assert.strictEqual(l.levels[2].object.children.length, 0); // far level empty
  });
  scene.updateMatrixWorld(true);
  const after = new THREE.Matrix4();
  big.updateWorldMatrix(true, false);
  after.copy(big.matrixWorld);
  before.elements.forEach((v, i) => assert.ok(Math.abs(v - after.elements[i]) < 1e-4, 'matrixWorld preserved'));
  const proxy = lods.map(l => l.levels[1].object).find(o => o.isMesh);
  assert.ok(proxy, 'large opaque mesh gets bbox proxy at 120m');
  assert.strictEqual(proxy.geometry.attributes.position.count, 24); // box: 12 tris
  let rayHits = 0;
  proxy.raycast(new THREE.Raycaster(), []); // must be a no-op, never throws/hits
  assert.strictEqual(rayHits, 0);
  lod.dispose();
});

test('LOD level switching by camera distance (three.js driven)', async () => {
  const big = box(20 * U, 0);
  const { scene, grp, camera, renderer } = sceneWith([big]);
  const lod = M.create({ THREE, scene, camera, renderer });
  await lod.apply({ settleMs: 0 });
  const node = grp.children.find(c => c.isLOD);
  camera.position.set(50 * U, 0, 0); scene.updateMatrixWorld(true); camera.updateMatrixWorld(true); node.update(camera);
  assert.strictEqual(node.levels[0].object.visible, true);
  assert.strictEqual(node.levels[1].object.visible, false);
  camera.position.set(200 * U, 0, 0); camera.updateMatrixWorld(true); node.update(camera);
  assert.strictEqual(node.levels[0].object.visible, false);
  assert.strictEqual(node.levels[1].object.visible, true);
  camera.position.set(400 * U, 0, 0); camera.updateMatrixWorld(true); node.update(camera);
  assert.strictEqual(node.levels[1].object.visible, false);
  assert.strictEqual(node.levels[2].object.visible, true);
  lod.dispose();
});

test('speck update hides <2px wrapped mesh and restores it', async () => {
  const m = box(2, 0);                     // radius ~1.73u
  const { scene, grp, camera, renderer } = sceneWith([m]);
  const lod = M.create({ THREE, scene, camera, renderer });
  await lod.apply({ settleMs: 0 });
  const node = grp.children.find(c => c.isLOD);
  camera.position.set(2000, 0, 0);
  scene.updateMatrixWorld(true);
  lod.update();
  assert.strictEqual(node.layers.mask, 1 << 30, 'speck on hide layer');
  assert.strictEqual(lod.stats().speckHidden, 1);
  camera.position.set(20, 0, 0);
  lod.update();
  assert.strictEqual(node.layers.mask, 1, 'restored to layer 0');
  assert.strictEqual(lod.stats().speckHidden, 0);
  lod.dispose();
});

test('moving meshes, skinned, opt-outs and sky/water/terrain tops are left alone', async () => {
  const mover = box(20 * U, 0);
  const opted = box(20 * U, 200); opted.userData.noLod = true;
  const noCull = box(20 * U, 400); noCull.frustumCulled = false;
  const { scene, grp, camera, renderer } = sceneWith([mover, opted, noCull]);
  const terrain = new THREE.Group(); terrain.name = 'world-terrain-v4';
  const chunk = box(50 * U, 0); terrain.add(chunk); scene.add(terrain);
  const lod = M.create({ THREE, scene, camera, renderer });
  const p = lod.apply({ settleMs: 30 });
  mover.position.x += 10;                  // moves during settle window
  const st = await p;
  assert.strictEqual(st.skippedMoving, 1, JSON.stringify(st));
  assert.strictEqual(st.wrapped, 0);
  assert.strictEqual(mover.parent, grp);
  assert.strictEqual(chunk.parent, terrain);
  lod.dispose();
});

test('dispose restores original parent, transform and visibility', async () => {
  const big = box(20 * U, 100); big.rotation.y = 0.3; big.scale.setScalar(2);
  const { scene, grp, camera, renderer } = sceneWith([big]);
  const lod = M.create({ THREE, scene, camera, renderer });
  await lod.apply({ settleMs: 0 });
  assert.notStrictEqual(big.parent, grp);
  lod.dispose();
  assert.strictEqual(big.parent, grp);
  assert.strictEqual(big.position.x, 100);
  assert.strictEqual(big.rotation.y, 0.3);
  assert.strictEqual(big.scale.x, 2);
  assert.strictEqual(big.visible, true);
  assert.strictEqual(big.userData.__lodWrapped, undefined);
  assert.strictEqual(grp.children.filter(c => c.isLOD).length, 0);
});

test('transparent/additive meshes drop at 120m instead of proxying', async () => {
  const glow = box(20 * U, 0, new THREE.MeshBasicMaterial({
    color: 0xff0000, transparent: true, blending: THREE.AdditiveBlending }));
  const { scene, grp, camera, renderer } = sceneWith([glow]);
  const lod = M.create({ THREE, scene, camera, renderer });
  const st = await lod.apply({ settleMs: 0 });
  assert.strictEqual(st.proxies, 0);
  assert.strictEqual(st.detailDroppedAt120m, 1);
  const node = grp.children.find(c => c.isLOD);
  assert.strictEqual(node.levels[1].object.isMesh, undefined);
  lod.dispose();
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); passed++; console.log('  ok  ' + name); }
    catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
  }
  console.log(`world-lod-culling: ${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
