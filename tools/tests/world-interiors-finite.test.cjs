'use strict';
/**
 * tools/tests/world-interiors-finite.test.cjs — finite frame-clock seams for
 * public/world-interiors-v3.js (2026-12-04 buildings slice): a bad frame
 * clock (Infinity/negative dt) must not poison the interior clock, door
 * leaves, NPC poses, or the activation scan, and a bad day-clock state must
 * not NaN window glow / lamp boost. Valid inputs keep the exact old
 * behaviour. Real three (tools/ual) + the real city JSON; no browser.
 * Run: node tools/tests/world-interiors-finite.test.cjs
 */
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..', '..');
const THREE = require(path.join(ROOT, 'tools/ual/node_modules/three/build/three.cjs'));
const IV3 = require(path.join(ROOT, 'public/world-interiors-v3.js'));
const U = IV3.U;
const data = {
  fabric: require(path.join(ROOT, 'public/assets/world/grid-fabric-v4.json')),
  canon: require(path.join(ROOT, 'public/assets/world/canon-colliders-v4.json')),
  markers: require(path.join(ROOT, 'public/assets/world/markers-v4.json'))
};
const B = IV3.indexBuildings(data);
const b = B.find(x => x.recipe === 'storefront-s');
assert.ok(b, 'storefront-s sample building');

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }

function makeWorld() {
  const scene = new THREE.Scene();
  const L = { realmColliders: [] };
  data.canon.obb.forEach(o => { if (!o.walkableTop) L.realmColliders.push({ x: o.x, z: o.z, hx: o.hx, hz: o.hz, rot: o.rot, label: 'canon:' + o.kind }); });
  const win = { WORLD_LAYOUT: L }; win.buildWorldCollision = () => {};
  const player = { pos: { x: 0, y: 6 * U, z: 0 } };
  const iv = IV3.build({ THREE, scene, win, city: { markers: [] }, data, getPlayer: () => player, heightAt: () => 6 * U });
  return { scene, player, iv };
}
function put(w, a, c) { const p = IV3.toWorld(b, a, c); w.player.pos.x = p[0]; w.player.pos.z = p[1]; }
function activateAtDoor(w) {
  put(w, 0, b.d / 2 + 3); w.iv.update(0.3); w.iv.update(0.3);
  const act = w.iv.active(); assert.ok(act, 'interior activates on approach');
  put(w, act.L.door.x, b.d / 2 + 1.0);
  for (let i = 0; i < 5; i++) w.iv.update(0.1);
  return act;
}
function assertFiniteScene(w, act) {
  assert.ok(isFinite(act.door) && act.door >= 0 && act.door <= 1, 'door in [0,1], got ' + act.door);
  act.leaves.forEach((lf, i) => assert.ok(isFinite(lf.position.x), 'leaf ' + i + ' x finite, got ' + lf.position.x));
  act.npcs.forEach((n, i) => {
    assert.ok(isFinite(n.obj.position.y), 'npc ' + i + ' y finite, got ' + n.obj.position.y);
    assert.ok(isFinite(n.obj.rotation.y), 'npc ' + i + ' rotY finite, got ' + n.obj.rotation.y);
    if (n.parts) ['armL', 'armR', 'head'].forEach(k => assert.ok(isFinite(n.parts[k].rotation.x) && isFinite(n.parts[k].rotation.y), 'npc ' + i + ' ' + k + ' rotation finite'));
  });
  w.scene.traverse(o => { if (o.isPointLight) assert.ok(isFinite(o.intensity), 'pooled light intensity finite, got ' + o.intensity); });
}

test('valid approach still opens the door (baseline behaviour)', () => {
  const w = makeWorld(); const act = activateAtDoor(w);
  assert.ok(act.door > 0.9, 'door slid open, got ' + act.door);
  assertFiniteScene(w, act);
  w.iv.dispose();
});

test('Infinity dt does not poison clock, door, or NPCs', () => {
  const w = makeWorld(); const act = activateAtDoor(w);
  w.iv.update(Infinity);
  assertFiniteScene(w, act);
  w.iv.update(0.1); w.iv.update(0.1);
  assertFiniteScene(w, act);
  assert.ok(act.door > 0.9, 'door still open at the door after bad frame, got ' + act.door);
  w.iv.dispose();
});

test('negative dt freezes the frame: open door does not close at the door', () => {
  const w = makeWorld(); const act = activateAtDoor(w);
  assert.ok(act.door > 0.9, 'door open before bad frames');
  act.door = 0.5;   // mid-travel: a rewound clock would drive it shut, a frozen frame holds it
  const y0 = act.npcs.length ? act.npcs[0].obj.position.y : null;
  w.iv.update(-0.1); w.iv.update(-0.1); w.iv.update(-0.1);
  assert.strictEqual(act.door, 0.5, 'mid-travel door must freeze on negative dt, got ' + act.door);
  if (y0 != null) assert.strictEqual(act.npcs[0].obj.position.y, y0, 'NPC bob must not rewind on negative dt');
  assertFiniteScene(w, act);
  w.iv.dispose();
});

test('negative dt does not delay the activation scan', () => {
  const w = makeWorld();
  put(w, 0, b.d / 2 + 300); w.iv.update(-5);
  put(w, 0, b.d / 2 + 3); w.iv.update(0.3); w.iv.update(0.3);
  assert.ok(w.iv.current() && w.iv.current().id === b.id, 'interior activates on schedule after a negative-dt frame');
  w.iv.dispose();
});

test('NaN dt stays a frozen frame', () => {
  const w = makeWorld(); const act = activateAtDoor(w);
  w.iv.update(NaN); w.iv.update(0.1);
  assertFiniteScene(w, act);
  assert.ok(act.door > 0.9, 'door still open after NaN frame, got ' + act.door);
  w.iv.dispose();
});

test('interiorCycleFor fails closed on a NaN day-clock state', () => {
  const c = IV3.interiorCycleFor({ night: NaN, golden: NaN, day: NaN, lamp: NaN });
  ['night', 'golden', 'day', 'windowGlow', 'lampBoost', 'floorSheen'].forEach(k => assert.ok(isFinite(c[k]), k + ' finite, got ' + c[k]));
  assert.ok(c.windowGlow >= 0 && c.windowGlow <= 1, 'windowGlow in [0,1]');
  const n = IV3.interiorCycleFor(NaN);
  assert.ok(isFinite(n.windowGlow) && isFinite(n.lampBoost), 'numeric NaN state finite');
  const wg = IV3.windowGlowFor('office', { night: NaN, lamp: NaN });
  assert.ok(isFinite(wg.intensity) && isFinite(wg.lampBoost) && isFinite(wg.floorSheen), 'windowGlowFor finite on NaN cycle');
});

test('interiorCycleFor valid states unchanged', () => {
  const fb = IV3.interiorCycleFor({ night: 0.35, golden: 0.9, day: 0.4, phase: 'dusk' });
  assert.ok(Math.abs(fb.windowGlow - 0.782) < 1e-9, 'no-lamp fallback blend unchanged, got ' + fb.windowGlow);
  const night = IV3.interiorCycleFor({ night: 1, golden: 0, day: 0, phase: 'night' });
  assert.strictEqual(night.windowGlow, 0.82, 'night glow unchanged');
});

test('motionFor fails closed on non-finite time/phase', () => {
  ['smith', 'host', 'teacher', 'student', 'crafter', 'farmer', 'bartender', 'shopkeeper'].forEach(role => {
    [Infinity, NaN, -Infinity].forEach(t => {
      const m = IV3.motionFor(role, t, NaN);
      Object.keys(m).forEach(k => assert.ok(isFinite(m[k]), role + ' ' + k + ' finite at t=' + t + ', got ' + m[k]));
      assert.ok(m.armL >= -1.45 && m.armL <= -0.05 && m.armR >= -1.45 && m.armR <= -0.05, role + ' arm bounds at t=' + t);
    });
  });
});

console.log('\nworld-interiors-finite: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
