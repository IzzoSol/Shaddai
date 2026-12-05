'use strict';
/** tools/tests/harvest-optimization.test.cjs — Run: node tools/tests/harvest-optimization.test.cjs */
const path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const opt = require(path.join(ROOT, 'public/harvest/harvest-optimization.js'));
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }

test('LOD ladder: distances grow, triangles halve, last is Infinity', () => {
  const l = opt.buildLodLadder({ levels: 4, firstDistM: 25, growth: 2, baseTris: 8000 });
  assert.strictEqual(l.length, 4);
  assert.strictEqual(l[0].maxDistM, 25);
  assert.strictEqual(l[1].maxDistM, 50);
  assert.strictEqual(l[3].maxDistM, Infinity);
  assert.strictEqual(l[0].tris, 8000);
  assert.strictEqual(l[2].tris, 2000);
});
test('LOD ladder: triangle floor of 12', () => {
  const l = opt.buildLodLadder({ levels: 6, baseTris: 100 });
  assert.ok(l.every(x => x.tris >= 12));
});
test('pickLod: raw thresholds without previous level', () => {
  const l = opt.buildLodLadder({ levels: 4, firstDistM: 25, growth: 2 });
  assert.strictEqual(opt.pickLod(l, 10, null), 0);
  assert.strictEqual(opt.pickLod(l, 30, null), 1);
  assert.strictEqual(opt.pickLod(l, 500, null), 3);
});
test('pickLod: hysteresis holds level when approaching boundary', () => {
  const l = opt.buildLodLadder({ levels: 4, firstDistM: 25, growth: 2 });
  // at 24m raw level is 0, but from level 1 hysteresis (10%) requires <= 22.5m
  assert.strictEqual(opt.pickLod(l, 24, 1, 0.1), 1);
  assert.strictEqual(opt.pickLod(l, 22, 1, 0.1), 0);
  // moving away switches immediately
  assert.strictEqual(opt.pickLod(l, 30, 0, 0.1), 1);
});
test('texture memory: RGBA8 + mips math', () => {
  const bytes = opt.textureMemoryBytes([{ width: 1024, height: 1024 }]);
  assert.strictEqual(bytes, Math.ceil(1024 * 1024 * 4 * 4 / 3));
});
test('texture memory: compressed and no-mips are cheaper', () => {
  const full = opt.textureMemoryBytes([{ width: 512, height: 512 }]);
  const comp = opt.textureMemoryBytes([{ width: 512, height: 512, compressed: true, mips: false }]);
  assert.strictEqual(comp, 512 * 512);
  assert.ok(comp < full);
});
test('budget audit: under budget passes, over fails', () => {
  const okScene = { drawCalls: 100, triangles: 500000, textureBytes: 64 * 1024 * 1024, materials: 40 };
  assert.strictEqual(opt.auditBudget(okScene, opt.BUDGETS.mobile).ok, true);
  const over = { ...okScene, drawCalls: 999 };
  const r = opt.auditBudget(over, opt.BUDGETS.mobile);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.metrics.drawCalls.status, 'over');
});
test('budget audit: missing scene numbers fail closed as unknown', () => {
  const r = opt.auditBudget({}, opt.BUDGETS.mobile);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.metrics.triangles.status, 'unknown');
});
test('budget audit: near-cap flagged', () => {
  const r = opt.auditBudget({ drawCalls: 140, triangles: 1, textureBytes: 1, materials: 1 }, opt.BUDGETS.mobile);
  assert.strictEqual(r.metrics.drawCalls.status, 'near');
  assert.strictEqual(r.ok, true);
});
test('frame gate: slow frames step down, fast step up, mid holds', () => {
  assert.strictEqual(opt.frameGate(new Array(100).fill(25)).action, 'step-down');
  assert.strictEqual(opt.frameGate(new Array(100).fill(5)).action, 'step-up');
  assert.strictEqual(opt.frameGate(new Array(100).fill(14)).action, 'hold');
  assert.strictEqual(opt.frameGate([]).action, 'hold');
});
test('instancing plan: repeated groups collapse to one draw', () => {
  const items = [];
  for (let i = 0; i < 50; i++) items.push({ geometry: 'tree', material: 'leaf' });
  for (let i = 0; i < 3; i++) items.push({ geometry: 'rock', material: 'stone' });
  const p = opt.planInstancing(items, 4);
  assert.strictEqual(p.drawsBefore, 53);
  assert.strictEqual(p.drawsAfter, 4); // 1 instanced tree draw + 3 rocks
  assert.strictEqual(p.instancedItems, 50);
});

console.log(`\nharvest-optimization: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
