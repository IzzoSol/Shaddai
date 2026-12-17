'use strict';
/* world-wildlife.test.cjs — lane05r5: wildlife beam hitscan (public/world-wildlife-v4.js) against the real
 * module with a stubbed THREE/loader (wolves spawn through the real update() pack path, then positions are
 * set deterministically via the module's own _wolves() seam). No browser.
 * Run: node tools/tests/world-wildlife.test.cjs
 */
const assert = require('assert'), vm = require('vm'), fs = require('fs'), path = require('path');
const U = 7 / 1.8;

function fakeRoot() {
  return {
    isMesh: false, visible: true,
    position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    rotation: { y: 0 },
    scale: { setScalar() {} },
    traverse(cb) { cb(this); },
  };
}
const action = () => ({ reset() { return this; }, fadeIn() { return this; }, fadeOut() { return this; }, play() {} });
const THREE = {
  Group: class { constructor() { this.children = []; } add() {} remove() {} },
  AnimationMixer: class { clipAction() { return action(); } update() {} stopAllAction() {} },
};
const ctx = { console };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-wildlife-v4.js'), 'utf8'), ctx);

let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };

const api = ctx.buildWorldWildlifeV4({
  THREE, scene: { add() {}, remove() {} },
  loader: { load(url, onLoad) { onLoad({ scene: fakeRoot(), animations: [] }); } },
  cloneSkinned: () => fakeRoot(),
  heightAt: () => 0,
  terrainMeta: { grid_r_m: 0, water_level_m: -10, realms: [], rim_m: 100000 },
  getPlayer: () => ({ pos: { x: 0, y: 0, z: 0 }, alive: true }),
  nightFactor: () => 0,
});
for (let i = 0; i < 20; i++) api.update(0.1);   // real pack spawn (dt clamps to 0.1 s; acc > 1.5 s gate)
const wolves = api._wolves();
assert(wolves.length >= 2, 'wolves spawned through update()');
assert.strictEqual(typeof api.beamHit, 'function', 'beamHit capability seam exists');

function place(i, x, z) { const w = wolves[i]; w.x = x; w.z = z; w.hp = 30; w.dead = 0; return w; }
function park() { wolves.forEach((w, i) => { w.x = -500 * U - i * 10 * U; w.z = -500 * U; w.hp = 30; w.dead = 0; }); }
const aimAt = (org, tx, ty, tz) => { const dx = tx - org.x, dy = ty - org.y, dz = tz - org.z, l = Math.hypot(dx, dy, dz); return { x: dx / l, y: dy / l, z: dz / l }; };

t('lane05r5: beamHit hits a wolf at 20 m (beyond melee reach), dmg 12 through damage()', () => {
  park(); const w = place(0, 20 * U, 0);
  const org = { x: 0, y: 1.6 * U, z: 0 };   // eye height (host _beamOrigin: 3.2*_PLAYER_EYE_K = 1.6 m)
  assert.strictEqual(api.meleeHit({ x: 0, y: 0, z: 0 }, { x: 1, z: 0 }, 3 * U, 12), 0, 'melee cone cannot reach 20 m');
  const o = {}; assert.strictEqual(api.beamHit(org, aimAt(org, 20 * U, 0, 0), 32 * U, 12, o), 1, 'beam hits at 20 m');
  assert(Math.abs(o.entry / U - (Math.hypot(20, 1.6) - 0.6)) < 1e-6, 'lane05r6: pitched-down entry = centre dist - 0.6 m radius: ' + o.entry / U);
  assert.strictEqual(w.hp, 18, 'hp 30 -> 18 (dmg 12 unchanged from cone value)');
});

t('lane05r5: beamHit misses off-axis, pitched-over, eye-level flat, behind, and beyond range', () => {
  park(); const w = place(0, 20 * U, 0);
  const org = { x: 0, y: 1.6 * U, z: 0 };
  assert.strictEqual(api.beamHit(org, aimAt(org, 20 * U, 0, 5 * U), 32 * U, 12), 0, 'ray 5 m beside the 0.6 m body sphere misses');
  assert.strictEqual(api.beamHit(org, aimAt(org, 20 * U, 2 * U, 0), 32 * U, 12), 0, 'ray pitched over the body misses (3D test)');
  assert.strictEqual(api.beamHit(org, { x: 1, y: 0, z: 0 }, 32 * U, 12), 0, 'eye-level flat ray passes 1.6 m over the ground-centred sphere: miss');
  const o = {}; assert.strictEqual(api.beamHit(org, { x: 1, y: 0, z: 0 }, 32 * U, 12, o), 0);
  assert.strictEqual(o.entry, undefined, 'lane05r6: flat-ray miss leaves entry unset (no impact glow over the wolf)');
  assert.strictEqual(api.beamHit(org, { x: -1, y: 0, z: 0 }, 32 * U, 12), 0, 'target behind the ray misses');
  place(0, 40 * U, 0);
  assert.strictEqual(api.beamHit(org, aimAt(org, 40 * U, 0, 0), 32 * U, 12), 0, 'beyond beam range misses');
  assert.strictEqual(w.hp, 30, 'no miss dealt damage');
});

t('lane05r5: nearest wolf wins; a dead wolf stops blocking the ray; kill path unchanged', () => {
  park(); const near = place(0, 10 * U, 0), far = place(1, 20 * U, 0);
  const org = { x: 0, y: 0, z: 0 };   // ground-level flat ray connects (2D fwd still works)
  assert.strictEqual(api.beamHit(org, { x: 1, z: 0 }, 32 * U, 12), 1);
  assert.strictEqual(near.hp, 18, 'nearest wolf takes the hit');
  assert.strictEqual(far.hp, 30, 'far wolf untouched (single target, unlike the cone)');
  assert.strictEqual(api.beamHit(org, { x: 1, z: 0 }, 32 * U, 12), 1);
  assert.strictEqual(api.beamHit(org, { x: 1, z: 0 }, 32 * U, 12), 1);
  assert(near.dead, 'third beam hit kills through damage() (30 -> 18 -> 6 -> dead)');
  assert(api.stats().kills >= 1, 'kill counted by the existing damage path');
  assert.strictEqual(api.beamHit(org, { x: 1, z: 0 }, 32 * U, 12), 1, 'ray now reaches the far wolf');
  assert.strictEqual(far.hp, 18, 'far wolf hit once the near one is dead');
});

t('lane05r5: meleeHit fallback unchanged (cone multi-hit at close range, dmg 12)', () => {
  park(); const a = place(0, 2 * U, 0.5 * U), b = place(1, 2 * U, -0.5 * U), c = place(2, -2 * U, 0);
  assert.strictEqual(api.meleeHit({ x: 0, y: 0, z: 0 }, { x: 1, z: 0 }, 3 * U, 12), 2, 'cone still multi-hits in front');
  assert.strictEqual(a.hp, 18); assert.strictEqual(b.hp, 18);
  assert.strictEqual(c.hp, 30, 'wolf behind the cone untouched');
});

t('attacks/movesets 2026-12-03: wildlife hit resolution fails closed on non-finite range/damage; valid hits unchanged', () => {
  park(); const w = place(0, 20 * U, 0);
  assert.strictEqual(api.meleeHit({ x: 0, y: 0, z: 0 }, { x: 1, z: 0 }, Infinity, 12), 0, 'Infinity melee range hits nothing'); assert.strictEqual(w.hp, 30);
  assert.strictEqual(api.damage(w.id, NaN), false, 'NaN damage refused'); assert.strictEqual(w.hp, 30, 'NaN damage does not poison hp');
  assert.strictEqual(api.damage(w.id, -10), false, 'negative damage refused (no heal)'); assert.strictEqual(w.hp, 30);
  assert.strictEqual(api.damage(w.id, Infinity), false, 'Infinity damage refused'); assert.strictEqual(w.hp, 30); assert(!w.dead);
  assert.strictEqual(api.meleeHit({ x: 19 * U, y: 0, z: 0 }, { x: 1, z: 0 }, 3 * U, 12), 1, 'valid melee still lands'); assert.strictEqual(w.hp, 18, 'valid dmg unchanged');
});

console.log(pass + ' passed, ' + (process.exitCode ? 'FAILURES' : '0 failed'));
