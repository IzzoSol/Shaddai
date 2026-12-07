'use strict';
/**
 * tools/tests/world-buildings-update-clock.test.cjs — bad frame-clock seams
 * for public/world-buildings.js (2026-12-07 buildings slice): update(t) is
 * called every frame from world-main.js:7601 with the frame clock, but a
 * poisoned clock (NaN / ±Infinity / non-number t) flowed straight into the
 * per-frame animation — spinner rotation.y = t * ry went NaN, landmark and
 * trim-ring opacities went NaN through Math.sin(NaN), and the screen tick
 * read a NaN time. The same failure mode the 2026-12-04 elevators slice
 * fixed for pads/doors/rider. Bad t must reuse the last finite time (valid
 * t passes through bit-identical); a bad clock must never move the scene.
 * Run: node tools/tests/world-buildings-update-clock.test.cjs
 */
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..', '..');

global.window = global;
global.location = { search: '' };
const el = () => ({
  style: {}, width: 512, height: 320, appendChild() {}, addEventListener() {},
  setAttribute() {}, querySelectorAll: () => [],
  getContext: () => new Proxy({}, { get: (t, p) => (p === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true }),
});
global.document = { createElement: el, body: el(), addEventListener() {}, activeElement: null };
global.Image = class { constructor() { setTimeout(() => { if (this.onerror) this.onerror(); }, 0); } };
global.fetch = () => Promise.resolve({ ok: true, json: async () => ({}) });
const THREE = require(path.join(ROOT, 'tools/ual/node_modules/three/build/three.cjs'));
global.THREE = THREE;
require(path.join(ROOT, 'public/world-layout.js'));
require(path.join(ROOT, 'public/world-buildings.js'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

// Snapshot every object's rotation.y and every unique material's opacity.
function snapshot(scene) {
  const rots = [], mats = [], seen = new Set();
  scene.traverse((o) => {
    rots.push({ o, y: o.rotation.y });
    const list = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    for (const m of list) {
      if (m && typeof m.opacity === 'number' && !seen.has(m)) { seen.add(m); mats.push({ m, op: m.opacity }); }
    }
  });
  return { rots, mats };
}
function assertFiniteSnap(snap, what) {
  for (const r of snap.rots) assert.ok(Number.isFinite(r.y), what + ': non-finite rotation.y on ' + (r.o.name || r.o.type));
  for (const m of snap.mats) assert.ok(Number.isFinite(m.op), what + ': non-finite material opacity');
}

(async () => {
  const scene = new THREE.Scene();
  const B = global.buildWorldBuildings(THREE, scene, global.WORLD_LAYOUT, () => 23.34, null, null);
  await B.whenReady;

  // ── valid path: spinners scale exactly with t ──────────────────────────
  B.update(1.0);
  const s1 = snapshot(scene);
  B.update(2.0);
  const s2 = snapshot(scene);
  const spinners = s1.rots.filter((r, i) => r.y !== s2.rots[i].y);
  const animatedMats = s1.mats.filter((m, i) => m.op !== s2.mats[i].op);
  test('valid clock drives spinners (rotation.y scales exactly with t)', () => {
    assert.ok(spinners.length > 0, 'expected at least one spinner, found none');
    for (const r of spinners) {
      const i = s1.rots.indexOf(r);
      assert.strictEqual(s2.rots[i].y, 2 * r.y, 'spinner rotation must double from t=1 to t=2');
    }
  });
  test('valid clock drives landmark/trim opacities', () => {
    assert.ok(animatedMats.length > 0, 'expected at least one animated material, found none');
    for (const m of animatedMats) assert.ok(Number.isFinite(m.op) && m.op >= 0 && m.op <= 1, 'opacity out of range: ' + m.op);
  });

  // ── bad clocks must not move the scene ────────────────────────────────
  for (const bad of [NaN, Infinity, -Infinity]) {
    test(`update(${String(bad)}) does not poison rotations or opacities`, () => {
      for (let k = 0; k < 3; k++) B.update(bad);
      const s = snapshot(scene);
      assertFiniteSnap(s, 'bad clock ' + String(bad));
      for (const r of spinners) {
        const i = s1.rots.indexOf(r);
        assert.strictEqual(s.rots[i].y, s2.rots[i].y, 'spinner moved on bad clock ' + String(bad));
      }
      for (const m of animatedMats) {
        const i = s1.mats.indexOf(m);
        assert.strictEqual(s.mats[i].op, s2.mats[i].op, 'animated material moved on bad clock ' + String(bad));
      }
    });
  }
  test("update('x') / update(undefined) do not poison the scene", () => {
    B.update('x'); B.update(undefined); B.update(null); B.update({});
    const s = snapshot(scene);
    assertFiniteSnap(s, 'non-number clock');
    for (const r of spinners) {
      const i = s1.rots.indexOf(r);
      assert.strictEqual(s.rots[i].y, s2.rots[i].y, 'spinner moved on non-number clock');
    }
  });

  // ── recovery: a later valid clock resumes exactly ──────────────────────
  test('valid clock after bad clocks resumes exactly (t=3 is 3x t=1)', () => {
    B.update(3.0);
    const s = snapshot(scene);
    assertFiniteSnap(s, 'recovery clock');
    for (const r of spinners) {
      const i = s1.rots.indexOf(r);
      assert.strictEqual(s.rots[i].y, 3 * r.y, 'spinner did not resume exactly at t=3');
    }
    for (const m of s.mats) assert.ok(m.op >= 0 && m.op <= 1, 'recovery opacity out of range: ' + m.op);
  });
  test('bad clock does not advance the animation (t=2 replays exactly)', () => {
    B.update(2.0);
    const before = snapshot(scene);
    B.update(NaN);
    B.update(2.0);
    const after = snapshot(scene);
    for (let i = 0; i < before.rots.length; i++) assert.strictEqual(after.rots[i].y, before.rots[i].y, 'rotation advanced across a NaN frame');
    for (let i = 0; i < before.mats.length; i++) assert.strictEqual(after.mats[i].op, before.mats[i].op, 'opacity advanced across a NaN frame');
  });

  console.log(`\nbuildings-update-clock: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
