/* world-dragon-rig.test.cjs — creature-profile rig gate for dragon-rigged.glb.
 * The humanoid rig-audit gate (24 joints, leg chains) does not apply to a dragon;
 * this gate checks what must hold for the creature: skin + joints, the four clips,
 * skinned attributes on every primitive, BONE_RX resolution, and ride seating math.
 * Run: node tools/tests/world-dragon-rig.test.cjs
 */
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const DR = require(path.join(__dirname, '..', '..', 'public', 'world-dragons.js'));
const RIDE = require(path.join(__dirname, '..', '..', 'public', 'world-dragon-ride.js'));
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ' — ' + e.message); } }

const buf = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'assets', 'creatures', 'dragon-rigged.glb'));
assert.strictEqual(buf.toString('ascii', 0, 4), 'glTF', 'not a GLB');
const jsonLen = buf.readUInt32LE(12);
const gltf = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
const nodeNames = (gltf.nodes || []).map(n => n.name || '');

t('skin present with a full creature joint set (not the 24-joint humanoid gate)', () => {
  assert.strictEqual((gltf.skins || []).length, 1);
  assert(gltf.skins[0].joints.length >= 100, 'joints=' + gltf.skins[0].joints.length);
});
t('clips fly/idle/walk/run present with channels', () => {
  const names = (gltf.animations || []).map(a => (a.name || '').toLowerCase());
  ['fly', 'idle', 'walk', 'run'].forEach(c => assert(names.includes(c), 'missing clip ' + c));
  gltf.animations.forEach(a => assert(a.channels.length > 0 && a.samplers.length > 0, a.name + ' empty'));
});
t('every mesh primitive is skinned (JOINTS_0 + WEIGHTS_0)', () => {
  (gltf.meshes || []).forEach(m => m.primitives.forEach(p => {
    assert(p.attributes.JOINTS_0 != null && p.attributes.WEIGHTS_0 != null, 'unskinned primitive');
  }));
});
t('BONE_RX resolves wing/jaw/head/neck/tail against the real bone names', () => {
  const rx = DR.BONE_RX;
  assert(nodeNames.some(n => rx.wingL.test(n)) && nodeNames.some(n => rx.wingR.test(n)));
  assert(nodeNames.some(n => rx.jaw.test(n)) && nodeNames.some(n => rx.head.test(n)));
  assert(nodeNames.filter(n => rx.tail.test(n)).length >= 3);
});
t('neck chain is the 4 ACT_neck joints (ACT_neck_skin excluded)', () => {
  const neck = nodeNames.filter(n => DR.BONE_RX.neck.test(n));
  assert.strictEqual(neck.length, 4, 'neck=' + neck.join(','));
  assert(!neck.includes('ACT_neck_skin'));
});
t('ride seating: saddle sits the measured 0.20 span above the lifted body centre', () => {
  const T = RIDE.RIDE_TUNE;
  assert(Math.abs((T.saddleUp - T.bodyLift) - 0.20) < 1e-9, 'saddleUp-bodyLift=' + (T.saddleUp - T.bodyLift));
  assert(T.bodyLift > 0.09 && T.bodyLift < 0.11, 'bodyLift=' + T.bodyLift);
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
