'use strict';
/* world-city-builder.test.cjs — inner-realm completeness: the Grid plan's plazas/parks/trees must be
 * planned and built alongside buildings/lamps (they were silently dropped before 2026-11-28). */
const fs = require('fs'), path = require('path');
const assert = require('assert');
const REPO = path.resolve(__dirname, '..', '..');
const plan = JSON.parse(fs.readFileSync(path.join(REPO, 'public/assets/world/grid-city-v4.json'), 'utf8'));
const { planDistrict } = require(path.join(REPO, 'public/world-city-builder.js'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } }

const D = planDistrict(plan, { radiusM: 700 });
const within = (a) => a.filter((v) => Math.hypot(v.x_m, v.y_m) <= 700);

t('buildings within 700m match plan', () => assert.strictEqual(D.stats.buildings, within(plan.buildings).length));
t('lamps within 700m match plan', () => assert.strictEqual(D.stats.lamps, within(plan.lamps).length));
t('plazas within 700m match plan (31)', () => { assert.strictEqual(D.plazas.length, within(plan.plazas).length); assert.strictEqual(D.plazas.length, 31); });
t('parks within 700m match plan (51)', () => { assert.strictEqual(D.parks.length, within(plan.parks).length); assert.strictEqual(D.parks.length, 51); });
t('trees within 700m match plan parks (563)', () => {
  assert.strictEqual(D.trees.length, within(plan.parks).reduce((n, p) => n + p.trees.length, 0));
  assert.strictEqual(D.trees.length, 563);
});
t('every plaza carries a fountain pond radius', () => assert.ok(D.plazas.every((p) => p.fountainR > 0)));
t('plaza/park/tree coords are finite world units', () => {
  for (const a of [D.plazas, D.parks, D.trees]) for (const v of a) assert.ok(isFinite(v.x) && isFinite(v.z));
});
t('stats totals cover the whole plan', () => {
  assert.strictEqual(D.stats.plazasTotal, plan.plazas.length);
  assert.strictEqual(D.stats.parksTotal, plan.parks.length);
});
t('radius filter respected at 300m', () => {
  const d300 = planDistrict(plan, { radiusM: 300 });
  assert.strictEqual(d300.plazas.length, plan.plazas.filter((v) => Math.hypot(v.x_m, v.y_m) <= 300).length);
  assert.ok(d300.plazas.length < D.plazas.length);
});
t('build() instantiates plaza/park/tree meshes', () => {
  const src = fs.readFileSync(path.join(REPO, 'public/world-city-builder.js'), 'utf8');
  for (const name of ['city-plaza-pads', 'city-park-pads', 'city-fountain-ponds', 'city-fountain-rims', 'city-tree-trunks', 'city-tree-canopies'])
    assert.ok(src.includes(name), 'missing mesh ' + name);
});

t('CITY DECLUTTER: with clearance, lamps render only at road kerbs outside the centre apron', () => {
  const lay = JSON.parse(fs.readFileSync(path.join(REPO, 'public/assets/world/grid-fabric-districts-v1.json'), 'utf8'));
  const cl = { roads: lay.roads, plots: lay.plots, obstacles: lay.items.map((it) => ({ x_m: it.x_m, y_m: it.y_m, hd: (it.len_m || 20) / 2 })) };
  const DC = planDistrict(plan, { radiusM: 700, clearance: cl });
  assert.ok(DC.stats.lamps < D.stats.lamps, 'decluttered lamps fewer than raw (' + DC.stats.lamps + ' < ' + D.stats.lamps + ')');
  assert.strictEqual(DC.stats.buildings, D.stats.buildings, 'buildings unchanged');
  const U = plan.units_per_m;
  const segDist = (px, py, s) => { const dx = s.x1 - s.x0, dy = s.y1 - s.y0, l2 = dx * dx + dy * dy || 1; let t = ((px - s.x0) * dx + (py - s.y0) * dy) / l2; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - (s.x0 + t * dx), py - (s.y0 + t * dy)); };
  for (const lp of DC.lamps) {
    const x = lp.x / U, y = -lp.z / U;
    assert.ok(Math.hypot(x, y) >= 260, 'lamp outside centre apron');
    assert.ok(lay.roads.some((s) => segDist(x, y, s) - s.w / 2 <= 15), 'lamp at a road kerb');
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
