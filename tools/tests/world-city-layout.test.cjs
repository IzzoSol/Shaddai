'use strict';
/**
 * tools/tests/world-city-layout.test.cjs — plot data + placement rules for world-city-layout.js.
 * Loads the module into a vm context (no DOM/THREE needed for the pure helpers) and audits the
 * shipped layout JSON: plots sit in the outer ring bands behind the district building field,
 * occupied parcels are built/not claimable, clear plots are open.
 * Run: node tools/tests/world-city-layout.test.cjs
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'public', 'world-city-layout.js'), 'utf8');
const ctx = vm.createContext({ console });
vm.runInContext(src, ctx, { filename: 'world-city-layout' });
const L = ctx.WorldCityLayout;
const layout = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'world', 'grid-fabric-districts-v1.json'), 'utf8'));

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

test('module exposes build + plot data helpers', () => {
  assert.strictEqual(typeof L.build, 'function');
  assert.strictEqual(typeof L.occupantFor, 'function');
  assert.strictEqual(typeof L.normalizePlotRecord, 'function');
  assert.strictEqual(typeof L.mergePlotData, 'function');
  assert.strictEqual(L.stateStyle('claimed').edge, 0x00ff9c);
  assert.strictEqual(L.stateStyle('open').edge, 0xe8c45c);
  assert.strictEqual(L.stateStyle('nope').edge, 0xe8c45c);
});

test('placement: 159 plots in the outer ring bands behind the building field; 4 road-crossing plots flagged', () => {
  assert.strictEqual(layout.plots.length, 159);
  const radii = layout.plots.map(p => Math.hypot(p.x_m, p.y_m));
  assert.ok(Math.min(...radii) > 1150, 'plots sit outside the 1150 m ring road, behind the inner building field');
  assert.ok(Math.max(...radii) < 1350, 'plots sit inside the 1350 m outer ring road');
  const itemRadii = layout.items.map(i => Math.hypot(i.x_m, i.y_m));
  assert.ok(Math.min(...itemRadii) < 600, 'district buildings occupy the inner field the plots sit behind');
  const rb = layout.plots.filter(p => L.roadBlockedFor(p, layout.roads)).map(p => p.id).sort();
  assert.deepStrictEqual(rb, ['PLOT-R1-052', 'PLOT-R1-055', 'PLOT-R1-073', 'PLOT-R1-076']);
});

test('occupied parcels: 79 plots overlap a placed building (built), 80 clear plots are open', () => {
  let built = 0, open = 0;
  for (const p of layout.plots) {
    const occ = L.occupantFor(p, layout.items);
    if (occ) { built++; assert.ok(occ.key || occ.id); } else open++;
  }
  assert.strictEqual(built, 79);
  assert.strictEqual(open, 80);
});

test('occupantFor: coincident building found, distant plot clear', () => {
  const occ = L.occupantFor({ x_m: 0, y_m: 0, size_m: 70 }, [{ x_m: 0, y_m: 0, len_m: 40, key: 'sc-garden' }]);
  assert.strictEqual(occ.key, 'sc-garden');
  assert.strictEqual(L.occupantFor({ x_m: 500, y_m: 0, size_m: 70 }, [{ x_m: 0, y_m: 0, len_m: 40 }]), null);
});

test('mergePlotData: catalog records land on plots with owner/record data, unknown ids ignored', () => {
  const plots = [
    { id: 'PLOT-R1-002', state: 'open', claimable: true, owner_ref: null, record_ref: null },
    { id: 'PLOT-R1-003', state: 'built', claimable: false, occupant: 'sc-garden' },
  ];
  const n = L.mergePlotData(plots, [
    { plotId: 'PLOT-R1-002', state: 'claimed', claimable: false, owner_ref: 'owner:abc', deed_kind: 'deed', record_ref: 'rec:xyz', price_sparks: 4900, zone: 'ring', area_m2: 4900 },
    { plotId: 'PLOT-NOPE', state: 'claimed' },
  ]);
  assert.strictEqual(n, 1);
  assert.strictEqual(plots[0].state, 'claimed');
  assert.strictEqual(plots[0].owner_ref, 'owner:abc');
  assert.strictEqual(plots[0].record_ref, 'rec:xyz');
  assert.strictEqual(plots[0].price_sparks, 4900);
  assert.strictEqual(plots[1].state, 'built');
  assert.strictEqual(plots[1].occupant, 'sc-garden');
});

test('plot signs stand on seated posts (one instanced draw, terrain-seated)', () => {
  assert(/city-plot-sign-posts/.test(src), 'sign post mesh missing');
  assert(/s\.y \+ 0\.775 \* U/.test(src), 'post centre must seat the 1.55U post on the sign terrain height');
  assert(/signPosts: signs\.length/.test(src), 'api must report the sign post count');
});

test('normalizePlotRecord: unpriced records keep price null (no invented price)', () => {
  const p = { id: 'PLOT-R1-002', state: 'open' };
  L.normalizePlotRecord(p, { plotId: 'PLOT-R1-002', state: 'open', claimable: true, price_sparks: null });
  assert.strictEqual(p.price_sparks, null);
  assert.strictEqual(p.claimable, true);
});

(async () => {
  let pass = 0, fail = 0;
  for (const t of tests) {
    try { await t.fn(); pass++; console.log('  ok  ', t.name); }
    catch (e) { fail++; console.log('  FAIL', t.name, '\n   ', String(e && e.message || e).slice(0, 300)); }
  }
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
