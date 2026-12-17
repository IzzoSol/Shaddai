'use strict';
/** tools/tests/harvest-character-model.test.cjs — Run: node tools/tests/harvest-character-model.test.cjs */
const path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const cm = require(path.join(ROOT, 'public/harvest/harvest-character-model.js'));
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }

test('roster: valid 3-entry roster passes', () => {
  const r = cm.validateRoster([
    { id: 'a', name: 'A', glb: 'a.glb', heightM: 1.8, role: 'agent' },
    { id: 'b', name: 'B', glb: 'b.glb', heightM: 1.2, role: 'archetype' },
    { id: 'c', name: 'C', glb: 'c.glb', heightM: 1.9, role: 'villain' }
  ]);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.errors.length, 0);
});
test('roster: duplicate id and bad glb fail', () => {
  const r = cm.validateRoster([
    { id: 'a', name: 'A', glb: 'a.glb', heightM: 1.8 },
    { id: 'a', name: 'A2', glb: 'a.png', heightM: 9 }
  ]);
  assert.strictEqual(r.ok, false); assert.ok(r.errors.length >= 3);
});
test('roster: empty roster fails closed', () => {
  assert.strictEqual(cm.validateRoster([]).ok, false);
  assert.strictEqual(cm.validateRoster(null).ok, false);
});
test('proportions: grounded humanoid passes clean', () => {
  const r = cm.auditProportions({ min: [-0.3, 0, -0.15], max: [0.3, 1.8, 0.15] });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.warnings.length, 0);
  assert.ok(Math.abs(r.metrics.heightM - 1.8) < 1e-9);
});
test('proportions: floating bbox warns', () => {
  const r = cm.auditProportions({ min: [-0.3, 0.5, -0.15], max: [0.3, 2.3, 0.15] });
  assert.ok(r.warnings.some(w => w.includes('ground')));
});
test('proportions: non-finite bbox fails', () => {
  assert.strictEqual(cm.auditProportions({ min: [0, 0, NaN], max: [1, 1, 1] }).ok, false);
});
test('turnaround: 8 shots, even azimuths, distance fits frame', () => {
  const shots = cm.planTurnaround({ shots: 8, heightM: 1.8, fovDeg: 40, fill: 0.8 });
  assert.strictEqual(shots.length, 8);
  assert.strictEqual(shots[1].azimuthDeg, 45);
  const expect = 0.9 / (Math.tan(20 * Math.PI / 180) * 0.8);
  assert.ok(Math.abs(shots[0].distanceM - expect) < 1e-9);
  shots.forEach(s => assert.deepStrictEqual(s.target, [0, 0.9, 0]));
});
test('turnaround: camera orbits at constant radius', () => {
  const shots = cm.planTurnaround({ shots: 12, heightM: 1.2 });
  shots.forEach(s => {
    const r = Math.hypot(s.camera[0], s.camera[2]);
    assert.ok(Math.abs(r - s.distanceM * Math.cos(8 * Math.PI / 180)) < 1e-6);
  });
});
test('selector: wrap-around move and paging', () => {
  const sel = cm.createSelector(['a', 'b', 'c', 'd', 'e'], { pageSize: 2 });
  assert.strictEqual(sel.current(), 'a');
  assert.strictEqual(sel.move(-1), 'e');
  assert.strictEqual(sel.pageIndex(), 2);
  assert.deepStrictEqual(sel.pageItems(), ['e']);
  assert.strictEqual(sel.page(-1), 'c');
  assert.strictEqual(sel.select(), 'c');
  assert.strictEqual(sel.selected(), 'c');
});
test('selector: empty list is safe', () => {
  const sel = cm.createSelector([], {});
  assert.strictEqual(sel.current(), null);
  assert.strictEqual(sel.move(1), null);
  assert.strictEqual(sel.pageCount(), 1);
});
test('selector: setList drops stale selection', () => {
  const sel = cm.createSelector(['a', 'b'], {});
  sel.select();
  sel.setList(['x']);
  assert.strictEqual(sel.selected(), null);
  assert.strictEqual(sel.current(), 'x');
});

console.log(`\nharvest-character-model: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
