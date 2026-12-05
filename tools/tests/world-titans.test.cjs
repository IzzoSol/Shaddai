'use strict';
/* world-titans.test.cjs — lane05r4: titan beam hitscan (public/world-titans.js) against the real module
 * with a stubbed THREE/GLTFLoader (the module builds inside the GLB load promise). No browser.
 * Run: node tools/tests/world-titans.test.cjs
 */
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const U = 0.4; // moderate giant scale (2026-12-01), mirrors world-titans.js

function fakeScene() {
  return {
    isMesh: false, visible: true,
    position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    rotation: { x: 0, y: 0 },
    scale: { setScalar() {} },
    traverse(cb) { cb(this); },
    clone() { return fakeScene(); },
  };
}
const action = () => ({ setLoop() {}, reset() { return this; }, fadeIn() { return this; }, fadeOut() { return this; }, play() {}, clampWhenFinished: false });
const THREE = {
  Group: class { constructor() { this.children = []; } add() {} },
  Color: class { lerp() {} },
  AnimationMixer: class { clipAction() { return action(); } update() {} stopAllAction() {} },
  Frustum: class { setFromProjectionMatrix() {} intersectsSphere() { return true; } },
  Matrix4: class { multiplyMatrices() {} },
  Sphere: class { constructor() { this.center = { set() {} }; this.radius = 0; } },
  LoopOnce: 2200,
};
const ctx = { console, performance, location: { search: '' }, requestAnimationFrame: () => {} };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-titans.js'), 'utf8'), ctx);

let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };

(async () => {
  const api = await ctx.WorldTitans.build({
    THREE, scene: { add() {} },
    GLTFLoader: class { load(url, onLoad) { onLoad({ scene: fakeScene(), animations: [{ name: 'idle' }, { name: 'walk' }, { name: 'slam' }] }); } },
    cloneSkinned: () => fakeScene(),
    heightAt: () => 1000, getPlayer: () => ({ x: 1e9, z: 1e9 }),
  });
  assert(api && api.titans.length > 0, 'titans built');
  const tn = api.titans[0], P = tn.o.position;

  t('lane05r4: beamHit hits the body cylinder at 28 m (beyond melee reach), dmg 12', () => {
    const org = { x: P.x - 28 * U, y: P.y + 20 * U, z: P.z };
    assert.strictEqual(api.meleeHit(org, { x: 1, z: 0 }, 6 * U, 12), false, 'melee cone cannot reach 28 m');
    const o = {}; assert.strictEqual(api.beamHit(org, { x: 1, y: 0, z: 0 }, 32 * U, 12, o), true, 'beam hits at 28 m');
    assert(Math.abs(o.entry - 19 * U) < 1e-6, 'lane05r6: cylinder entry = 28 m - 9 m radius: ' + o.entry / U);
    assert.strictEqual(tn.hp, 888, 'hp 900 -> 888 (dmg 12 unchanged)');
  });
  t('lane05r4: beamHit misses beside, over the cap, below the span, behind, and beyond range', () => {
    const org = { x: P.x - 28 * U, y: P.y + 20 * U, z: P.z };
    assert.strictEqual(api.beamHit({ x: org.x, y: org.y, z: P.z + 15 * U }, { x: 1, y: 0, z: 0 }, 32 * U, 12), false, 'ray 15 m beside the 9 m cylinder misses');
    assert.strictEqual(api.beamHit(org, { x: 1, y: 1.2, z: 0 }, 32 * U, 12), false, 'ray crossing above the 42 m cap misses (flat cap, 3D test)');
    assert.strictEqual(api.beamHit({ x: org.x, y: P.y - 10 * U, z: P.z }, { x: 1, y: 0, z: 0 }, 32 * U, 12), false, 'ray below the -2 m span misses');
    assert.strictEqual(api.beamHit(org, { x: -1, y: 0, z: 0 }, 32 * U, 12), false, 'target behind the ray misses');
    assert.strictEqual(api.beamHit({ x: P.x - 50 * U, y: org.y, z: P.z }, { x: 1, y: 0, z: 0 }, 32 * U, 12), false, 'beyond beam range misses');
    const o = {}; assert.strictEqual(api.beamHit(org, { x: -1, y: 0, z: 0 }, 32 * U, 12, o), false);
    assert.strictEqual(o.entry, undefined, 'lane05r6: miss leaves entry unset');
    assert.strictEqual(tn.hp, 888, 'no miss dealt damage');
  });
  t('attacks/movesets 2026-12-03: titan hit resolution fails closed on non-finite range/damage; valid hits unchanged', () => {
    const t2 = api.titans[1]; assert(t2, 'second titan exists'); const P2 = t2.o.position, hp0 = t2.hp;
    assert.strictEqual(api.meleeHit({ x: P2.x - 500 * U, z: P2.z }, { x: 1, z: 0 }, Infinity, 12), false, 'Infinity melee range hits nothing'); assert.strictEqual(t2.hp, hp0);
    assert.strictEqual(api.damage(t2.id, NaN), false, 'NaN damage refused'); assert.strictEqual(t2.hp, hp0, 'NaN damage does not poison hp');
    assert.strictEqual(api.damage(t2.id, -50), false, 'negative damage refused (no heal)'); assert.strictEqual(t2.hp, hp0);
    assert.strictEqual(api.damage(t2.id, Infinity), false, 'Infinity damage refused'); assert.strictEqual(t2.hp, hp0); assert(!t2.dead);
    assert.strictEqual(api.meleeHit({ x: P2.x - 5 * U, z: P2.z }, { x: 1, z: 0 }, 6 * U, 12), true, 'valid melee still lands'); assert.strictEqual(t2.hp, hp0 - 12, 'valid dmg unchanged');
  });
  t('lane05r4: beamHit enters through the top cap and stops hitting a dead titan', () => {
    const o = {}; assert.strictEqual(api.beamHit({ x: P.x, y: P.y + 60 * U, z: P.z }, { x: 0, y: -1, z: 0 }, 32 * U, 12, o), true, 'vertical beam down the axis hits through the cap');
    assert(Math.abs(o.entry - 18 * U) < 1e-6, 'lane05r6: cap entry = 60 m - 42 m cap height: ' + o.entry / U);
    assert.strictEqual(tn.hp, 876, 'hp 888 -> 876');
    assert.strictEqual(api.damage(tn.id, 9999), true); assert(tn.dead, 'titan dead');
    assert.strictEqual(api.beamHit({ x: P.x - 28 * U, y: P.y + 20 * U, z: P.z }, { x: 1, y: 0, z: 0 }, 32 * U, 12), false, 'dead titan not beam-hittable');
  });
  console.log(pass + ' passed, ' + (process.exitCode ? 'FAILURES' : '0 failed'));
})();
