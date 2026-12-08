'use strict';
/**
 * tools/tests/world-building-foundations.test.cjs — seating logic for
 * public/world-building-foundations.js (real `three` from tools/ual, REAL
 * grid-fabric-districts-v1.json from disk, analytic sloped heightAt).
 * Run: node tools/tests/world-building-foundations.test.cjs (non-zero on failure)
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
const THREE = require(path.join(ROOT, 'tools', 'ual', 'node_modules', 'three', 'build', 'three.cjs'));
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public', 'world-building-foundations.js'), 'utf8'),
  { window, Math, console }, { filename: 'world-building-foundations.js' });
const F = window.WorldBuildingFoundations, U = 7 / 1.8;

const plan = JSON.parse(fs.readFileSync(
  path.join(ROOT, 'public', 'assets', 'world', 'grid-fabric-districts-v1.json'), 'utf8'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); }
}
const near = (a, b, eps) => Math.abs(a - b) < (eps || 1e-6);

test('district items: 239 rendered buildings (245 plan - 3 hero - 3 podium)', () => {
  assert.strictEqual(plan.items.length, 245);
  const items = F.districtItems(plan, U);
  assert.strictEqual(items.length, 239);
  assert.ok(items.every(i => i.w > 0 && i.d > 0 && i.w >= i.d - 1e-9 || i.key === 'sc-civic-tower'));
  assert.ok(items.every(i => near(i.x, plan.items.find(p => (p.key + '@' + p.x_m + ',' + p.y_m) === i.id).x_m * U)));
});

test('agent items: exactly the 6 socle towers, SHADDAI bazaar excluded', () => {
  const sectors = ['SHADDAI', 'NEXUS', 'QUILL', 'PIKADON', 'TURTLE', 'ZEROX', 'ORACLE']
    .map((code, i) => ({ code, pos: [i * 100, -i * 50] }));
  const items = F.agentItems(sectors);
  assert.strictEqual(items.length, 6);
  assert.deepStrictEqual([...items.map(i => i.key)].sort(),
    ['NEXUS', 'ORACLE', 'PIKADON', 'QUILL', 'TURTLE', 'ZEROX']);
  assert.strictEqual(items.find(i => i.key === 'QUILL').w, 258 * 0.94);
});

test('flat ground: plinth buried 1.4m, top lip 0.12m, margin 0.4m a side', () => {
  const p = F.seatPlan({ id: 't', kind: 'district', x: 0, z: 0, w: 30 * U, d: 20 * U, rotY: 0 },
    () => 10, { U });
  assert.ok(near(p.bottomY, 10 - 1.4 * U) && near(p.topY, 10 + 0.12 * U));
  assert.ok(near(p.w, 30 * U + 0.8 * U) && near(p.d, 20 * U + 0.8 * U));
  assert.strictEqual(p.samples, 9);
  assert.ok(near(p.span, 0));
});

test('slope: bottom below LOWEST corner, top above HIGHEST corner (no floating underside)', () => {
  // 10% grade falling toward +x: corner ground spans 0.1 * footprint width.
  const h = (x) => 100 - 0.1 * x;
  const item = { id: 't', kind: 'district', x: 0, z: 0, w: 30 * U, d: 20 * U, rotY: 0 };
  const p = F.seatPlan(item, h, { U });
  assert.ok(near(p.minGround, h(15 * U)) && near(p.maxGround, h(-15 * U)));
  assert.ok(p.bottomY < p.minGround - 1.39 * U, 'buried under lowest corner');
  assert.ok(p.topY > p.maxGround, 'top closes over highest corner');
  // The old centre-only seating would float: centre ground - 2.8u skirt > corner ground here.
  assert.ok(h(0) - 2.8 > p.minGround, 'centre-sample skirt would float on this slope (audit case)');
});

test('yaw rotates the sample footprint (corners follow the building)', () => {
  const h = (x, z) => x + 2 * z;
  const base = { id: 't', kind: 'district', x: 0, z: 0, w: 40, d: 10 };
  const p0 = F.seatPlan({ ...base, rotY: 0 }, h, { U });
  const p90 = F.seatPlan({ ...base, rotY: Math.PI / 2 }, h, { U });
  assert.ok(near(p0.span, 40 + 20), 'span0 ' + p0.span);          // dx 40*1 + dz 10*2
  assert.ok(near(p90.span, 10 + 80), 'span90 ' + p90.span);       // footprint axes swapped
});

test('agent top cap: plinth never buries the door landing on a slope', () => {
  const h = (x) => 50 - 0.05 * x;
  const item = F.agentItems([{ code: 'QUILL', pos: [0, 0] }])[0];
  const p = F.seatPlan(item, h, { U });
  assert.ok(p.topY <= 50 + 0.30 + 1e-9, 'top capped below landing 50.35');
  assert.ok(p.bottomY < p.minGround, 'still buried at the low corner');
});

test('audit over all 245 real buildings on sloped ground: counts + closure', () => {
  const items = F.districtItems(plan, U).concat(F.agentItems(
    ['NEXUS', 'QUILL', 'PIKADON', 'TURTLE', 'ZEROX', 'ORACLE']
      .map((code, i) => ({ code, pos: [Math.cos(i) * 300, Math.sin(i) * 300] }))));
  const h = (x, z) => 20 + 0.004 * x - 0.003 * z;   // gentle city grade, units
  const A = F.audit(items, h, { U });
  assert.strictEqual(A.checked, 245);
  assert.deepStrictEqual({ ...A.byKind }, { district: 239, agent: 6 });
  assert.ok(A.maxSpanU > 0 && A.sloped > 200, 'slope actually exercised: ' + A.sloped);
  for (const p of A.plans) {
    assert.ok(p.bottomY <= p.minGround - 1.4 * U + 1e-9, p.id + ' buried');
    assert.ok(p.height > 0 && p.topY > p.bottomY, p.id + ' positive height');
    if (p.kind === 'district') assert.ok(p.topY >= p.maxGround, p.id + ' top closes');
  }
});

test('build: 2 instanced meshes for 245 buildings (+2 draw calls), matrices seated', () => {
  const items = F.districtItems(plan, U);
  const scene = new THREE.Scene();
  const R = F.build({ THREE, scene, heightAt: () => 5, items, U });
  assert.strictEqual(R.stats.checked, 239);
  assert.strictEqual(R.stats.fixed, 239);
  assert.strictEqual(R.stats.drawCalls, 2);
  const ims = [];
  R.group.traverse(m => { if (m.isInstancedMesh) ims.push(m); });
  assert.strictEqual(ims.length, 2);
  assert.ok(ims.every(m => m.count === 239));
  const m4 = new THREE.Matrix4();
  ims[0].getMatrixAt(0, m4);
  assert.ok(near(m4.elements[13], 5 - 1.4 * U, 1e-4), 'instance base buried: ' + m4.elements[13]);
  R.dispose();
  assert.strictEqual(R.group.parent, null);
});

test('garbage input builds nothing and does not throw', () => {
  const scene = new THREE.Scene();
  const R = F.build({ THREE, scene, heightAt: null, items: [null, {}, { x: NaN, z: 0, w: 1, d: 1 }], U });
  assert.strictEqual(R.stats.checked, 0);
  assert.strictEqual(R.stats.drawCalls, 0);
  assert.strictEqual(F.districtItems(null, U).length, 0);
  assert.strictEqual(F.agentItems(null).length, 0);
});

console.log(`world-building-foundations: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
