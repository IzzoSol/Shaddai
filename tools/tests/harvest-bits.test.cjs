'use strict';
/** tools/tests/harvest-bits.test.cjs — deep unit coverage for the two wired
 * harvest uniques (lane 07R3): light inventory + portrait rig
 * (world-material-lighting.js) and level gate-reachability + guidance
 * (world-level-authoring.js). Run: node tools/tests/harvest-bits.test.cjs */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const sandbox = { window: {} }; vm.createContext(sandbox);
for (const f of ['world-material-lighting.js', 'world-level-authoring.js'])
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), sandbox, { filename: f });
const ML = sandbox.window.WorldMaterialLighting, LA = sandbox.window.WorldLevelAuthoring;
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }

test('light: empty list passes with count 0', () => {
  const r = ML.lightInventory([]);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.count, 0); assert.strictEqual(r.faults.length, 0);
});
test('light: missing emitter faults', () => {
  const r = ML.lightInventory([{ range: 8 }]);
  assert.strictEqual(r.ok, false); assert.ok(r.faults.includes('light-0-no-emitter'));
});
test('light: moving unattached faults, attached passes', () => {
  assert.ok(ML.lightInventory([{ emitterId: 'e', range: 5, moving: true }]).faults.includes('light-0-moving-unattached'));
  assert.strictEqual(ML.lightInventory([{ emitterId: 'e', range: 5, moving: true, attached: true }]).ok, true);
});
test('light: missing or zero range faults', () => {
  assert.ok(ML.lightInventory([{ emitterId: 'e' }]).faults.includes('light-0-no-range'));
  assert.ok(ML.lightInventory([{ emitterId: 'e', range: 0 }]).faults.includes('light-0-no-range'));
});
test('light: faults accumulate per light with indices', () => {
  const r = ML.lightInventory([{ emitterId: 'a', range: 5 }, {}, { emitterId: 'c', range: -1 }]);
  assert.strictEqual(r.count, 3); assert.strictEqual(r.ok, false);
  assert.ok(r.faults.includes('light-1-no-emitter') && r.faults.includes('light-1-no-range') && r.faults.includes('light-2-no-range'));
});
test('light: portrait rig shape holds', () => {
  const rig = ML.portraitRig();
  for (const k of ['key', 'fill', 'rimL', 'rimR']) { assert.ok(rig[k].intensity > 0); assert.strictEqual(rig[k].pos.length, 3); }
  assert.strictEqual(rig.toneMapping, 'ACESFilmic'); assert.strictEqual(rig.shadows, 'soft');
  assert.ok(rig.key.intensity > rig.fill.intensity);
});

function baseDoc() {
  return {
    zones: [{ id: 'a', x: 0, z: 0, w: 40, d: 40 }, { id: 'b', x: 60, z: 0, w: 40, d: 40 }, { id: 'c', x: 120, z: 0, w: 40, d: 40 }],
    anchors: [{ id: 's', kind: 'spawn', zone: 'a', x: 0, z: 0 }, { id: 'e', kind: 'exit', zone: 'c', x: 120, z: 0 }],
    gates: [{ id: 'g1', from: 'a', to: 'b' }, { id: 'g2', from: 'b', to: 'c' }],
    hazards: [{ id: 'h', x: 30, z: 30, r: 3 }],
    landmarks: [{ id: 'lm', x: 115, z: 5 }]
  };
}
test('level: chain a-b-c reachable passes', () => {
  assert.strictEqual(LA.validateLevel(baseDoc()).ok, true);
  assert.strictEqual(LA.guidance(baseDoc()).ok, true);
});
test('level: cut middle gate strands zone c', () => {
  const d = baseDoc(); d.gates = d.gates.filter((g) => g.id !== 'g2');
  assert.ok(LA.validateLevel(d).faults.includes('zone-c-unreachable'));
});
test('level: duplicate id faults', () => {
  const d = baseDoc(); d.gates.push({ id: 'g1', from: 'a', to: 'c' });
  assert.ok(LA.validateLevel(d).faults.includes('duplicate-id:g1'));
});
test('level: anchor outside zone and unknown zone fault', () => {
  const d = baseDoc(); d.anchors[1].x = 500;
  assert.ok(LA.validateLevel(d).faults.includes('anchor-e-outside-zone'));
  const d2 = baseDoc(); d2.anchors[1].zone = 'nope';
  assert.ok(LA.validateLevel(d2).faults.includes('anchor-e-unknown-zone'));
});
test('level: dangling and self-loop gates fault', () => {
  const d = baseDoc(); d.gates.push({ id: 'gx', from: 'a', to: 'ghost' });
  assert.ok(LA.validateLevel(d).faults.includes('gate-gx-dangling'));
  const d2 = baseDoc(); d2.gates.push({ id: 'gy', from: 'a', to: 'a' });
  assert.ok(LA.validateLevel(d2).faults.includes('gate-gy-self-loop'));
});
test('level: spawn inside hazard faults; missing spawn faults', () => {
  const d = baseDoc(); d.hazards = [{ id: 'h', x: 1, z: 1, r: 3 }];
  assert.ok(LA.validateLevel(d).faults.includes('spawn-s-inside-hazard-h'));
  const d2 = baseDoc(); d2.anchors = d2.anchors.filter((a) => a.kind !== 'spawn');
  assert.ok(LA.validateLevel(d2).faults.includes('no-spawn-anchor'));
});
test('level: guidance fails when landmark too far', () => {
  const d = baseDoc(); d.landmarks = [{ id: 'lm', x: 0, z: 0 }];
  const g = LA.guidance(d);
  assert.strictEqual(g.targets, 1); assert.strictEqual(g.guided, 0); assert.strictEqual(g.ok, false);
});

console.log('\nharvest-bits: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
