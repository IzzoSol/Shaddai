'use strict';
/**
 * tools/tests/world-clusters-landmark-marks.test.cjs — Pass 7 (2026-11-28).
 * The 2026-11-28 fabric declutter replaced plan.items with fabric pieces, which carry no
 * district-podium marks, so the 3 district landmarks (anvil/exchange/hearth) never spawned.
 * designedMarks() preserves the designed plan's podium/hero items across that replacement.
 * Run: node tools/tests/world-clusters-landmark-marks.test.cjs
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'public', 'world-clusters-v4.js'), 'utf8'), { window, Math, console }, { filename: 'world-clusters-v4.js' });
const I = window.__clustersV4Internals;

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

const plan = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'world', 'grid-fabric-districts-v1.json'), 'utf8'));
const fab = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'world', 'grid-fabric-v4.json'), 'utf8'));

test('designedMarks exposed and filters podium+hero only', () => {
  assert.strictEqual(typeof I.designedMarks, 'function');
  const items = [{ role: 'district-podium' }, { role: 'district-hero' }, { role: 'x' }, {}];
  assert.strictEqual(I.designedMarks(items).length, 2);
  assert.strictEqual(I.designedMarks(null).length, 0);
});

test('real data: districts plan carries exactly 3 podium marks (forge/trade/residential)', () => {
  const podiums = plan.items.filter((it) => it.role === 'district-podium');
  assert.strictEqual(podiums.length, 3);
  assert.deepStrictEqual(podiums.map((p) => p.cluster).sort(), ['forge', 'residential', 'trade']);
});

test('declutter replacement preserves the 3 landmark marks (the Pass 7 fix)', () => {
  const dc = I.fabricDeclutter(fab.items, plan);
  assert.strictEqual(dc.kept.filter((it) => it.role === 'district-podium').length, 0, 'fabric alone has no marks (the bug)');
  const items = dc.kept.concat(I.designedMarks(plan.items));
  const marks = items.filter((it) => it.role === 'district-podium');
  assert.strictEqual(marks.length, 3);
  assert.strictEqual(marks.map((m) => m.cluster).sort().join(','), 'forge,residential,trade');
  // heroes ride along too, so ?oldheroes=1 keeps its pre-declutter stacks
  const heroes = plan.items.filter((it) => it.role === 'district-hero').length;
  assert.strictEqual(items.filter((it) => it.role === 'district-hero').length, heroes);
});

console.log(pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
