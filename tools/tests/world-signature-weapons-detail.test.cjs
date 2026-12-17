// world-signature-weapons-detail tests (2026-12-07, Part B lane 2 slice 2).
// Detail pass across the Shaddai agent weapon set (the seven council signature
// weapons): every weapon carries its named detail, holds the 0.000 m grip
// standard, and its swing effects fire on attack and rest on idle. Audit only
// where the 2026-12-06 catalogue already proved the fit — no geometry changed
// in this pass; a weapon that fails a pin here is listed, not silently fixed.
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

// The named swing-effect handle each signature weapon must expose.
const FX_HANDLE = { zerox: 'trail', nexus: 'beam', pikadon: 'smash', oracle: 'orb', turtle: 'chain', quill: 'book', shaddai: 'energy' };
const FX_FEATURE = { zerox: 'trail', nexus: 'charge indicator', pikadon: 'impact rings', oracle: 'orb', turtle: 'plasma', quill: 'book', shaddai: 'blast' };

test('signature set is the seven council agents', () => {
  assert.deepStrictEqual(window.WEAPON_AGENTS, ['zerox', 'nexus', 'pikadon', 'oracle', 'turtle', 'quill', 'shaddai']);
  return '7 agents';
});

window.WEAPON_AGENTS.forEach(agent => {
  test('detail: ' + agent + ' carries >=6 named detail features', () => {
    const w = window.buildAgentWeapon({ THREE: T, agent });
    assert(w.detailSpec && Array.isArray(w.detailSpec.features), 'no detailSpec');
    assert(w.detailSpec.features.length >= 6, 'only ' + w.detailSpec.features.length + ' features');
    assert(w.detailSpec.features.some(f => f.toLowerCase().includes(FX_FEATURE[agent].split(' ')[0])), 'fx feature missing: ' + FX_FEATURE[agent]);
    return w.detailSpec.family + ': ' + w.detailSpec.features.length + ' features';
  });

  test('grip: ' + agent + ' holds 0.000 m in-hand after mount travel', () => {
    const w = window.buildAgentWeapon({ THREE: T, agent });
    assert(w.handleBox && w.handleBox.containsPoint(w.grip.position), 'grip outside handle');
    const rig = mkRig();
    const att = window.attachWeapon(w, rig, { hand: 'right', sheathed: true });
    assert(att, 'attach failed');
    window.drawWeapon(w);
    for (let i = 0; i < 24; i++) { window.stepWeaponMountTransition(w, 1 / 60); w.update(1 / 60, 'attack'); }
    rig.updateMatrixWorld(true);
    assert(w.drawn && w.group.visible, 'did not land drawn');
    const d = w.grip.getWorldPosition(new T.Vector3()).distanceTo(att.handMount.getWorldPosition(new T.Vector3()));
    assert(d < 0.001, 'grip drifted: ' + d.toFixed(4));
    return 'grip-in-hand ' + d.toFixed(3) + 'm';
  });

  test('effects: ' + agent + ' fx handle live, gain rises on attack, rests on idle', () => {
    const w = window.buildAgentWeapon({ THREE: T, agent });
    assert(w[FX_HANDLE[agent]], 'missing fx handle: ' + FX_HANDLE[agent]);
    for (let i = 0; i < 30; i++) w.update(1 / 60, 'idle');
    const idleGain = w.gain;
    assert(idleGain < 0.6, 'idle gain too hot: ' + idleGain.toFixed(2));
    for (let i = 0; i < 30; i++) w.update(1 / 60, 'charge');
    for (let i = 0; i < 30; i++) w.update(1 / 60, 'attack');
    assert(w.gain > 1.0, 'attack gain never rose: ' + w.gain.toFixed(2));
    let bad = 0;
    w.group.traverse(o => { if (o.position && (!isFinite(o.position.x) || !isFinite(o.position.y) || !isFinite(o.position.z))) bad++; });
    assert.strictEqual(bad, 0, 'non-finite transform after attack');
    return FX_HANDLE[agent] + ' live, gain ' + idleGain.toFixed(2) + ' → ' + w.gain.toFixed(2);
  });
});

test('effects visible: pikadon smash rings fire, shaddai blast fires, oracle rings swell', () => {
  const pk = window.buildAgentWeapon({ THREE: T, agent: 'pikadon' });
  pk.update(1 / 60, 'idle');
  assert(pk.smash.impactRings.every(r => !r.visible), 'pikadon rings visible at idle');
  for (let i = 0; i < 30; i++) pk.update(1 / 60, 'attack');
  assert(pk.smash.impactRings.every(r => r.visible), 'pikadon rings did not fire on attack');
  const sh = window.buildAgentWeapon({ THREE: T, agent: 'shaddai' });
  sh.update(1 / 60, 'idle');
  assert(!sh.energy.blast.visible, 'shaddai blast visible at idle');
  for (let i = 0; i < 30; i++) sh.update(1 / 60, 'attack');
  assert(sh.energy.blast.visible, 'shaddai blast did not fire on attack');
  const or = window.buildAgentWeapon({ THREE: T, agent: 'oracle' });
  for (let i = 0; i < 30; i++) or.update(1 / 60, 'charge');
  assert(or.castRings[0].scale.x > 1, 'oracle cast rings did not swell on charge');
  return 'pikadon rings + shaddai blast + oracle rings all fire';
});

console.log('\nworld-signature-weapons-detail: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
