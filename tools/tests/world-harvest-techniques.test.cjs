'use strict';
const fs = require('fs'); const path = require('path'); const vm = require('vm'); const assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const sandbox = { window: {} }; vm.createContext(sandbox);
['world-rigkit.js', 'world-procedural-vehicle.js', 'world-modular-building.js', 'world-material-lighting.js', 'world-level-authoring.js']
  .forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), sandbox, { filename: f }));
const W = sandbox.window;
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }

test('rigkit: contract names missing actions and undeclared slots', () => {
  const c = W.WorldRigKit.actorContract({ actions: { idle: 1 }, slots: { headgear: 'unsupported' } });
  assert.strictEqual(c.ok, false); assert.ok(c.missingActions.includes('primary-attack')); assert.ok(c.undeclaredSlots.includes('boots')); assert.strictEqual(JSON.stringify(c.unsupportedSlots), JSON.stringify(['headgear']));
});
test('rigkit: full contract passes', () => {
  const actions = {}; W.WorldRigKit.ACTION_ROLES.forEach((r) => { actions[r] = 1; });
  const slots = {}; W.WorldRigKit.EQUIP_SLOTS.forEach((s) => { slots[s] = 'socket'; });
  assert.strictEqual(W.WorldRigKit.actorContract({ actions, slots }).ok, true);
});
test('rigkit: arm key flags elbow crush and computes hand', () => {
  const good = W.WorldRigKit.armKey({ x: 0, y: 1.4, z: 0 }, 0.3, 0.28, { x: 1, y: -0.2, z: 0 }, { x: 0.8, y: -0.4, z: 0.2 });
  assert.strictEqual(good.elbowCrush, false); assert.ok(good.hand.x > 0.4);
  const bad = W.WorldRigKit.armKey({ x: 0, y: 1.4, z: 0 }, 0.3, 0.28, { x: 1, y: 0, z: 0 }, { x: -1, y: 0.1, z: 0 });
  assert.strictEqual(bad.elbowCrush, true);
});
test('rigkit: hand arc lifts mid-path; kinetic chain orders hips<chest<arm', () => {
  const mid = W.WorldRigKit.handArc({ x: 0, y: 1, z: 0 }, { x: 1, y: 1, z: 0 }, 0.5, 0.1);
  assert.ok(mid.y > 1.05);
  const k = W.WorldRigKit.kineticChain(0.07); assert.ok(k.hips < k.chest && k.chest < k.arm && k.arm < k.weapon);
});
test('rigkit: rig QA fails closed on off-floor foot and passes clean landmarks', () => {
  const clean = { hip: { x: 0, y: 0.95, z: 0 }, chest: { x: 0, y: 1.3, z: 0 }, head: { x: 0, y: 1.65, z: 0 }, handL: { x: -0.5, y: 0.9, z: 0 }, handR: { x: 0.5, y: 0.9, z: 0 }, footL: { x: -0.15, y: 0, z: 0 }, footR: { x: 0.15, y: 0, z: 0 } };
  assert.strictEqual(W.WorldRigKit.rigQA(clean).ok, true);
  const bad = JSON.parse(JSON.stringify(clean)); bad.footL.y = 0.2;
  assert.ok(W.WorldRigKit.rigQA(bad).faults.includes('footL-off-floor'));
});
test('rigkit: attack windows end strike at contact', () => {
  const w = W.WorldRigKit.attackWindows(1.2, [0.4, 0.8]);
  assert.strictEqual(w.windows.length, 2); assert.strictEqual(w.windows[0].contact, 0.4); assert.ok(w.windows[0].strikeStart < 0.4);
});
test('vehicle: stations interpolate monotonically and envelope holds', () => {
  const v = W.WorldProceduralVehicle.buildVehicle({ kind: 'hover-car' });
  assert.strictEqual(v.rings.length, 25); assert.strictEqual(v.envelopeOk, true);
  assert.strictEqual(v.wheels.filter((w) => w.steer).length, 2);
  assert.ok(v.lamps.every((l) => l.layers.includes('lens')));
  const k = W.WorldProceduralVehicle.buildVehicle({ kind: 'kart' });
  assert.strictEqual(k.thrusters.length, 1); assert.ok(k.length < v.length);
});
test('building: structured parts, windows counted, fits plot', () => {
  const b = W.WorldModularBuilding.buildBuilding({ plotW: 24, plotD: 24, floors: 4 });
  assert.strictEqual(b.structured, true); assert.ok(b.windows >= 24);
  assert.ok(b.parts.some((p) => p.kind === 'door') && b.parts.some((p) => p.kind === 'cornice') && b.parts.some((p) => p.kind === 'sign'));
  const placed = W.WorldModularBuilding.placeOnPlot(b, { x: 100, z: 50, w: 30, d: 30, yaw: 0 });
  assert.strictEqual(placed.fits, true); assert.ok(placed.setback > 0);
  const nofit = W.WorldModularBuilding.placeOnPlot(b, { x: 0, z: 0, w: 10, d: 10 });
  assert.strictEqual(nofit.fits, false);
});
test('materials: resolution follows view, recipes coherent, lights motivated', () => {
  assert.strictEqual(W.WorldMaterialLighting.textureSize(2, 2), 2048);
  assert.strictEqual(W.WorldMaterialLighting.textureSize(80, 2), 256);
  assert.strictEqual(W.WorldMaterialLighting.material('metal', 3, 1).metalness, 0.9);
  assert.strictEqual(W.WorldMaterialLighting.lightInventory([{ emitterId: 'lamp-1', range: 8 }]).ok, true);
  assert.strictEqual(W.WorldMaterialLighting.lightInventory([{ range: 8 }]).ok, false);
  assert.strictEqual(W.WorldMaterialLighting.promote(256, 2, 2).size, 2048);
});
test('levels: valid doc passes, unreachable zone and hazard spawn fail', () => {
  const doc = { zones: [{ id: 'a', x: 0, z: 0, w: 40, d: 40 }, { id: 'b', x: 60, z: 0, w: 40, d: 40 }], anchors: [{ id: 's', kind: 'spawn', zone: 'a', x: 0, z: 0 }, { id: 'e', kind: 'exit', zone: 'b', x: 60, z: 0 }], gates: [{ id: 'g', from: 'a', to: 'b' }], hazards: [{ id: 'h', x: 30, z: 30, r: 3 }], landmarks: [{ id: 'lm', x: 55, z: 5 }] };
  assert.strictEqual(W.WorldLevelAuthoring.validateLevel(doc).ok, true);
  assert.strictEqual(W.WorldLevelAuthoring.guidance(doc).ok, true);
  const bad = JSON.parse(JSON.stringify(doc)); bad.gates = [];
  assert.ok(W.WorldLevelAuthoring.validateLevel(bad).faults.some((f) => f.includes('unreachable')));
  const perf = W.WorldLevelAuthoring.diagnosePerf({ simMs: 9, allocMs: 3, drawMs: 2 });
  assert.strictEqual(perf.side, 'cpu');
});

console.log('\nworld-harvest-techniques: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
