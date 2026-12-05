// node tools/ual/weapons-hammer-guard.test.mjs — PIKADON double-hammer guard (world-weapons.js):
// the shipped PIKADON body carries a baked LeftHand hammer on a 'hammer-socket' node, so
// attachWeapon must skip the procedural RightHand hammer on that body (and only there).
import * as THREE from 'three';
import assert from 'node:assert';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require('../../public/world-weapons.js');

let pass = 0; const t = (n, fn) => { fn(); pass++; console.log('  ok ', n); };

// minimal rig: Hips > Spine > RightArm > RightForeArm > RightHand (+ LeftHand), feet for forward
function rig(withSocket) {
  const root = new THREE.Group(); root.name = 'Armature';
  const hips = new THREE.Bone(); hips.name = 'Hips'; hips.position.set(0, 1, 0); root.add(hips);
  const spine = new THREE.Bone(); spine.name = 'Spine'; spine.position.set(0, 0.2, 0); hips.add(spine);
  const mkArm = (side, x) => {
    const arm = new THREE.Bone(); arm.name = side + 'Arm'; arm.position.set(x, 0.15, 0); spine.add(arm);
    const fore = new THREE.Bone(); fore.name = side + 'ForeArm'; fore.position.set(x * 0.4, -0.25, 0); arm.add(fore);
    const hand = new THREE.Bone(); hand.name = side + 'Hand'; hand.position.set(0, -0.25, 0); fore.add(hand);
    return hand;
  };
  mkArm('Right', -0.25);
  const lh = mkArm('Left', 0.25);
  if (withSocket) { const s = new THREE.Object3D(); s.name = 'hammer-socket'; lh.add(s); }
  const foot = (side, x) => { const f = new THREE.Bone(); f.name = side + 'Foot'; f.position.set(x, -0.9, 0); hips.add(f); const toe = new THREE.Bone(); toe.name = side + 'ToeBase'; toe.position.set(0, 0, 0.15); f.add(toe); };
  foot('Left', 0.1); foot('Right', -0.1);
  root.updateMatrixWorld(true);
  return root;
}

t('hasBakedHammerSocket detects the baked socket', () => {
  assert.strictEqual(globalThis.hasBakedHammerSocket(rig(true)), true);
  assert.strictEqual(globalThis.hasBakedHammerSocket(rig(false)), false);
});

t('pikadon + baked socket: procedural hammer skipped', () => {
  const w = globalThis.buildAgentWeapon({ THREE, agent: 'pikadon' });
  const att = globalThis.attachWeapon(w, rig(true), {});
  assert.strictEqual(att, null);
  assert.strictEqual(w._skippedBakedHammer, true);
  assert.strictEqual(w.group.parent, null);
});

t('pikadon without baked socket: procedural hammer attaches', () => {
  const w = globalThis.buildAgentWeapon({ THREE, agent: 'pikadon' });
  const att = globalThis.attachWeapon(w, rig(false), {});
  assert(att && att.handMount, 'attachment returned');
  assert(!w._skippedBakedHammer);
  assert.strictEqual(w.group.parent, att.handMount);
});

t('other agents unaffected by a hammer-socket node', () => {
  const w = globalThis.buildAgentWeapon({ THREE, agent: 'zerox' });
  const att = globalThis.attachWeapon(w, rig(true), {});
  assert(att && att.handMount, 'zerox still attaches');
  assert(!w._skippedBakedHammer);
});

console.log(`${pass} passed, 0 failed`);
