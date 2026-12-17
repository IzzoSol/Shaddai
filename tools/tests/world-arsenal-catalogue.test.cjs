// world-arsenal-catalogue tests (2026-12-06, Izzo weapons+accessories array; 2026-12-07: +1 paladin hammer).
// Every real weapon asset (7 agent signature + 8 proposal archetypes + 16 arsenal)
// builds, carries its grip inside its handle, attaches to a rig finitely, and lands
// drawn after mount travel. Every wearable accessory equips and seats visibly.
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
require(path.join(__dirname, '..', '..', 'public', 'world-wearables.js'));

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
function finiteGroup(g) {
  let ok = true;
  g.traverse(o => { if (o.position && (!isFinite(o.position.x) || !isFinite(o.position.y) || !isFinite(o.position.z))) ok = false; });
  return ok;
}
function auditWeapon(label, w) {
  assert(w && w.group && w.group.isGroup, label + ' no group');
  assert(w.handleBox && !w.handleBox.isEmpty(), label + ' empty handleBox');
  assert(w.handleBox.containsPoint(w.grip.position), label + ' grip outside handle');
  const bb = new T.Box3().setFromObject(w.group);
  assert(isFinite(bb.min.y) && isFinite(bb.max.y) && bb.max.y > bb.min.y, label + ' degenerate bounds');
  const rig = mkRig();
  const att = window.attachWeapon(w, rig, { hand: 'right', sheathed: true });
  assert(att, label + ' attach failed');
  window.drawWeapon(w);
  for (let i = 0; i < 24; i++) { window.stepWeaponMountTransition(w, 1 / 60); w.update(1 / 60, 'attack'); }
  rig.updateMatrixWorld(true);
  assert(w.drawn && w.group.visible, label + ' did not land drawn');
  assert(finiteGroup(w.group), label + ' non-finite transform after travel');
  const gripW = w.grip.getWorldPosition(new T.Vector3());
  const handW = att.handMount.getWorldPosition(new T.Vector3());
  assert(gripW.distanceTo(handW) < 0.35, label + ' grip drifted from hand mount: ' + gripW.distanceTo(handW).toFixed(3));
  return 'grip-in-hand ' + gripW.distanceTo(handW).toFixed(3) + 'm';
}

test('catalogue counts: 7 signature + 8 proposal + 16 arsenal = 31 weapons', () => {
  assert.strictEqual(window.WEAPON_AGENTS.length, 7);
  assert.strictEqual(window.PROPOSAL_ARCHETYPES.length, 8);
  assert.strictEqual(window.ARSENAL_IDS.length, 16);
  assert(window.ARSENAL_IDS.includes('shaddai-paladin-hammer'), 'paladin hammer missing from ARSENAL_IDS');
  return '31 weapons';
});
window.WEAPON_AGENTS.forEach(a => test('signature weapon rigging fit: ' + a, () => auditWeapon(a, window.buildAgentWeapon({ THREE: T, agent: a }))));
window.PROPOSAL_ARCHETYPES.forEach(a => test('proposal weapon rigging fit: ' + a, () => auditWeapon(a, window.buildProposalWeapon({ THREE: T, archetype: a }))));
window.ARSENAL_IDS.forEach(id => test('arsenal weapon rigging fit: ' + id, () => auditWeapon(id, window.buildArsenalWeapon({ THREE: T, id }))));

test('customization catalogue: styles/lengths/projectiles/colors complete', () => {
  const C = window.WorldWeaponCustomization;
  assert.deepStrictEqual(Object.keys(C.STYLES).sort(), ['base', 'fire', 'ice', 'plasma']);
  assert.strictEqual(Object.keys(C.LENGTHS).length, 3);
  assert.strictEqual(Object.keys(C.PROJECTILES).length, 3);
  assert.strictEqual(C.COLORS.length, 7);
  return '4 styles, 3 lengths, 3 projectiles, 7 colors';
});

test('accessories catalogue: 15 wearables equip and seat visibly', () => {
  const W = window.WorldWearables;
  assert.strictEqual(W.CATALOG.length, 15, 'catalogue size ' + W.CATALOG.length);
  const scene = new T.Scene();
  const rig = mkRig(); scene.add(rig);
  const built = W.build({ THREE: T, scene, height: 1.8, getAvatar: () => rig });
  assert(built && built.group, 'wearables build failed');
  W.CATALOG.forEach(c => W.grant(c.id));
  let visible = 0;
  W.CATALOG.forEach(c => {
    W.equip(c.id);
    built.update(0.016);
    assert.strictEqual(W.equipped()[c.slot], c.id, c.id + ' not equipped');
    let anyVisible = false;
    built.group.traverse(o => { if (o.isMesh && o.visible) { const p = o.getWorldPosition(new T.Vector3()); if (isFinite(p.x + p.y + p.z)) anyVisible = true; } });
    assert(anyVisible, c.id + ' equipped but nothing visible seated');
    visible++;
  });
  return visible + '/15 accessories seat visibly';
});

console.log('\nworld-arsenal-catalogue: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
