// world-paladin-hammer tests (2026-12-07, Part B lane 2 slice 1).
// The paladin hammer did not exist in the catalogue (closest was the pikadon
// aegis maul); it is a Shaddai original built clean-room in world-weapons.js —
// bevelled twin-face head, haft, pommel, sacred Shaddai detailing, smash fx.
// Pins: builds, grip-in-hand 0.000 m (the catalogue standard), detail present,
// swing effects fire on attack and rest on idle, style changes fail closed.
'use strict';
const path = require('path'), assert = require('assert');
const T = require('./_three.cjs');
global.window = {};
const _inv = {};
window.localStorage = { getItem: () => null, setItem: () => {} };
window.ShdInv = { get: id => _inv[id] || 0, add: (id, n) => { _inv[id] = (_inv[id] || 0) + n; } };
require(path.join(__dirname, '..', '..', 'public', 'world-weapon-customization.js'));
require(path.join(__dirname, '..', '..', 'public', 'world-attack-fx.js'));
require(path.join(__dirname, '..', '..', 'public', 'world-weapons.js'));

let pass = 0, fail = 0;
const test = (n, f) => { try { const r = f(); pass++; console.log('  ok  ' + n + (r ? '  — ' + r : '')); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + (e && e.stack || e).toString().split('\n').slice(0, 3).join('\n       ')); } };

function mkRig() {
  const root = new T.Group();
  const mk = (name, x, y, z) => { const b = new T.Bone(); b.name = name; b.position.set(x, y, z); return b; };
  const hips = mk('Hips', 0, 1, 0), spine = mk('Spine', 0, 0.25, 0), chest = mk('Chest', 0, 0.25, 0), head = mk('Head', 0, 0.3, 0);
  const la = mk('LeftArm', -0.22, 0.2, 0), lfa = mk('LeftForeArm', -0.28, 0, 0), lh = mk('LeftHand', -0.26, 0, 0);
  const ra = mk('RightArm', 0.22, 0.2, 0), rfa = mk('RightForeArm', 0.28, 0, 0), rh = mk('RightHand', 0.26, 0, 0);
  const ll = mk('LeftLeg', -0.11, -0.05, 0), lf = mk('LeftFoot', 0, -0.45, 0.05), lt = mk('LeftToeBase', 0, -0.05, 0.12);
  const rl = mk('RightLeg', 0.11, -0.05, 0), rf = mk('RightFoot', 0, -0.45, 0.05), rt = mk('RightToeBase', 0, -0.05, 0.12);
  root.add(hips); hips.add(spine); spine.add(chest); chest.add(head);
  chest.add(la); la.add(lfa); lfa.add(lh); chest.add(ra); ra.add(rfa); rfa.add(rh);
  hips.add(ll); ll.add(lf); lf.add(lt); hips.add(rl); rl.add(rf); rf.add(rt);
  root.updateMatrixWorld(true);
  return root;
}
function build() { return window.buildArsenalWeapon({ THREE: T, id: 'shaddai-paladin-hammer' }); }

test('paladin hammer is a registered arsenal weapon (shaddai family, hammer kind)', () => {
  assert.strictEqual(window.arsenalNameFor('shaddai-paladin-hammer'), 'paladin hammer');
  assert(window.ARSENAL_IDS.includes('shaddai-paladin-hammer'));
  const w = build();
  assert.strictEqual(w.family, 'shaddai');
  assert.strictEqual(w.arsenalId, 'shaddai-paladin-hammer');
  assert.strictEqual(w.proposal, true);   // PROPOSAL until Israel rules, like the other 15 arsenal weapons
  return 'arsenal 16/16';
});

test('grip-in-hand 0.000 m on a rig, drawn after mount travel (catalogue standard)', () => {
  const w = build();
  assert(w.handleBox && w.handleBox.containsPoint(w.grip.position), 'grip outside handle');
  const rig = mkRig();
  const att = window.attachWeapon(w, rig, { hand: 'right', sheathed: true });
  assert(att, 'attach failed');
  window.drawWeapon(w);
  for (let i = 0; i < 24; i++) { window.stepWeaponMountTransition(w, 1 / 60); w.update(1 / 60, 'attack'); }
  rig.updateMatrixWorld(true);
  assert(w.drawn && w.group.visible, 'did not land drawn');
  const gripW = w.grip.getWorldPosition(new T.Vector3());
  const handW = att.handMount.getWorldPosition(new T.Vector3());
  const d = gripW.distanceTo(handW);
  assert(d < 0.001, 'grip drifted from hand mount: ' + d.toFixed(4));
  return 'grip-in-hand ' + d.toFixed(3) + 'm';
});

test('model detail: head, haft, pommel, sacred Shaddai detailing all present', () => {
  const w = build();
  assert.strictEqual(w.detailSpec.family, 'shaddai-paladin-hammer');
  const f = w.detailSpec.features;
  assert(f.length >= 12, 'only ' + f.length + ' detail features');
  for (const need of ['twin-face head', 'face rings', 'top spike', 'sacred-geometry inlays', 'dove-wing chevrons', 'haft collar bands', 'lantern gem', 'pommel collar']) {
    assert(f.some(x => x.toLowerCase().includes(need.split(' ')[0])), 'missing detail: ' + need);
  }
  const bb = new T.Box3().setFromObject(w.group);
  assert(bb.max.y > 0.5, 'head/spike top too low: ' + bb.max.y.toFixed(3));   // spike tip ~0.58
  assert(bb.min.y < -0.1, 'no butt below the grip: ' + bb.min.y.toFixed(3));   // pommel ~-0.14
  assert(bb.max.z - bb.min.z > 0.3, 'head too thin front-to-back: ' + (bb.max.z - bb.min.z).toFixed(3)); // twin faces span ~0.31
  let meshes = 0, bad = 0;
  w.group.traverse(o => { if (o.isMesh) { meshes++; const p = o.getWorldPosition(new T.Vector3()); if (!isFinite(p.x + p.y + p.z)) bad++; } });
  assert(meshes >= 10, 'only ' + meshes + ' meshes — head/haft/pommel cannot all be present');
  assert.strictEqual(bad, 0, 'non-finite mesh transform');
  return f.length + ' detail features, ' + meshes + ' meshes, head top ' + bb.max.y.toFixed(2) + 'm';
});

test('swing effects: smash rings/core/sparks rest on idle, fire on attack, gather on charge', () => {
  const w = build();
  assert(w.smash && w.smash.impactRings.length === 3 && w.smash.impactSparks.length === 6, 'smash group incomplete');
  assert.strictEqual(w.smashSpec().weapon, 'paladin hammer');
  assert.strictEqual(w.smashSpec().groundWaves, 3);
  w.update(1 / 60, 'idle');
  assert(!w.smash.impactCore.visible && w.smash.impactRings.every(r => !r.visible), 'smash fx visible at idle');
  for (let i = 0; i < 60; i++) w.update(1 / 60, 'charge');   // 1.0 s charge → core 0.75 + 1.0*0.45 = 1.20
  assert(w.smash.impactCore.visible, 'core not gathering on charge');
  assert(w.smash.impactCore.scale.x > 1, 'core not growing on charge: ' + w.smash.impactCore.scale.x.toFixed(2));
  for (let i = 0; i < 30; i++) w.update(1 / 60, 'attack');
  assert(w.smash.impactRings.every(r => r.visible), 'rings not firing on attack');
  assert(w.smash.impactRings[2].scale.x > 1.5, 'rings not expanding on attack: ' + w.smash.impactRings[2].scale.x.toFixed(2));
  assert(w.smash.impactSparks.every(s => s.visible), 'sparks not firing on attack');
  for (let i = 0; i < 30; i++) w.update(1 / 60, 'idle');
  assert(!w.smash.impactCore.visible && w.smash.impactRings.every(r => !r.visible), 'smash fx stuck visible after attack');
  return 'idle hidden → charge gather → attack burst → idle hidden';
});

test('smash styles fail closed: ice freezes 1s, unknown style keeps the current read', () => {
  const w = build();
  const ice = w.setSmashStyle('ice');
  assert.strictEqual(w.smashStyle, 'ice');
  assert.strictEqual(w.freezeSeconds, 1);
  assert.strictEqual(ice.freezeSeconds, 1);
  const fire = w.setSmashStyle('fire');
  assert.strictEqual(w.freezeSeconds, 0, 'fire must not freeze');
  const kept = w.setSmashStyle('banana');
  assert.strictEqual(w.smashStyle, 'fire', 'unknown style changed the read');
  assert.strictEqual(kept.style, 'fire');
  const hexed = w.setSmashStyle('plasma', 0x123456);
  assert.strictEqual(w.smashStyle, 'plasma');
  return 'ice 1s / fire 0s / unknown kept';
});

test('customization seam: ice style + bad colour do not break the hammer', () => {
  const w = build();
  const C = window.WorldWeaponCustomization;
  const stats = C.stats({ style: 'ice', projectile: 'standard', color: '#7de8ff', form: 'hammer' });
  const out = w.applyCustomizationVisual({ style: 'ice', color: '#7de8ff' }, stats);
  assert.strictEqual(w.customStyle, 'ice');
  assert.strictEqual(w.freezeSeconds, 1);
  assert(out && typeof out === 'object', 'no seam output');
  w.applyCustomizationVisual({ style: 'ice', color: 'not-a-colour' }, stats);
  assert.strictEqual(w.customStyle, 'ice', 'bad colour broke the style');
  return 'seam holds, freeze 1s';
});

test('unknown arsenal id still throws (no silent hammer)', () => {
  assert.throws(() => window.buildArsenalWeapon({ THREE: T, id: 'shaddai-paladin-sword' }), /unknown id/);
  return 'guard holds';
});

console.log('\nworld-paladin-hammer: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
