'use strict';
/** tools/tests/harvest-world-authoring.test.cjs — Run: node tools/tests/harvest-world-authoring.test.cjs */
const path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const wa = require(path.join(ROOT, 'public/harvest/harvest-world-authoring.js'));
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }

test('scatter: deterministic per seed', () => {
  const a = wa.scatterPoints({ count: 20, minDist: 3, seed: 42 });
  const b = wa.scatterPoints({ count: 20, minDist: 3, seed: 42 });
  assert.deepStrictEqual(a.points, b.points);
  assert.strictEqual(a.complete, true);
});
test('scatter: min distance honored pairwise', () => {
  const r = wa.scatterPoints({ count: 40, minDist: 4, seed: 7 });
  for (let i = 0; i < r.points.length; i++) for (let j = i + 1; j < r.points.length; j++) {
    const d = Math.hypot(r.points[i].x - r.points[j].x, r.points[i].z - r.points[j].z);
    assert.ok(d >= 4 - 1e-9, 'pair too close: ' + d);
  }
});
test('scatter: avoid zones respected', () => {
  const r = wa.scatterPoints({ count: 30, minDist: 2, seed: 3, avoid: [{ x: 0, z: 0, r: 15 }] });
  r.points.forEach(p => assert.ok(Math.hypot(p.x, p.z) >= 15));
});
test('scatter: impossible density reports incomplete, not fake success', () => {
  const r = wa.scatterPoints({ count: 500, minDist: 20, seed: 1, maxAttempts: 200, rect: { minX: 0, maxX: 10, minZ: 0, maxZ: 10 } });
  assert.strictEqual(r.complete, false);
  assert.ok(r.placed < 500);
});
test('spline: passes through endpoints', () => {
  const pts = [[0, 0], [10, 5], [20, 0], [30, -5]];
  assert.deepStrictEqual(wa.sampleSpline(pts, 0), [0, 0]);
  const end = wa.sampleSpline(pts, 1);
  assert.ok(Math.abs(end[0] - 30) < 1e-9 && Math.abs(end[1] + 5) < 1e-9);
});
test('path: stations spaced ~step, length sane', () => {
  const p = wa.buildPath([[0, 0], [50, 0], [100, 0]], 10);
  assert.ok(Math.abs(p.lengthM - 100) < 2);
  assert.ok(p.stations.length >= 10);
  assert.strictEqual(p.stations[0].dist, 0);
});
test('zones: overlap detected with depth, touching is clean', () => {
  const r = wa.auditZones([{ id: 'a', x: 0, z: 0, r: 10 }, { id: 'b', x: 15, z: 0, r: 10 }, { id: 'c', x: 40, z: 0, r: 10 }]);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.overlaps.length, 1);
  assert.ok(Math.abs(r.overlaps[0].overlapM - 5) < 1e-9);
  const clean = wa.auditZones([{ id: 'a', x: 0, z: 0, r: 10 }, { id: 'b', x: 20, z: 0, r: 10 }]);
  assert.strictEqual(clean.ok, true);
});
test('heightfield: bilinear center of ramp', () => {
  const grid = { heights: [0, 1, 2, 3], cols: 2, rows: 2, originX: 0, originZ: 0, cellM: 1 };
  assert.ok(Math.abs(wa.sampleHeight(grid, 0.5, 0.5) - 1.5) < 1e-9);
  assert.ok(Math.abs(wa.sampleHeight(grid, 0, 0) - 0) < 1e-9);
});
test('heightfield: out-of-bounds clamps to edge', () => {
  const grid = { heights: [0, 1, 2, 3], cols: 2, rows: 2, originX: 0, originZ: 0, cellM: 1 };
  assert.ok(Math.abs(wa.sampleHeight(grid, 99, 99) - 3) < 1e-9);
});
test('slope: flat grid gives 0 deg and up normal', () => {
  const grid = { heights: new Array(25).fill(5), cols: 5, rows: 5, originX: 0, originZ: 0, cellM: 2 };
  const s = wa.sampleSlope(grid, 4, 4);
  assert.ok(Math.abs(s.slopeDeg) < 1e-9);
  assert.ok(Math.abs(s.normal[1] - 1) < 1e-9);
});
test('slope: 45-degree ramp reads ~45 deg', () => {
  const h = []; for (let z = 0; z < 5; z++) for (let x = 0; x < 5; x++) h.push(x);
  const grid = { heights: h, cols: 5, rows: 5, originX: 0, originZ: 0, cellM: 1 };
  assert.ok(Math.abs(wa.sampleSlope(grid, 2, 2).slopeDeg - 45) < 0.5);
});

console.log(`\nharvest-world-authoring: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
