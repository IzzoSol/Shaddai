// world-beauty-polish tests (2026-12-01, realm beauty polish lane).
// Planner runs against the REAL layout (vm-loaded world-layout.js) and a synthetic
// heightfield with known dips; asserts placements exist, clear colliders/roads, and
// bridges only span real dips. Builder wiring asserted from source.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
let passed = 0, failed = 0;
function test(name, fn) {
  try { const r = fn(); passed++; console.log('  ok  ' + name + (r ? '  — ' + r : '')); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

const sandbox = { window: {}, console };
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-layout.js'), 'utf8'), sandbox);
const L = sandbox.WORLD_LAYOUT || sandbox.window.WORLD_LAYOUT;
assert(L && L.biomes, 'layout did not load');

const CORE = require(path.join(ROOT, 'public/world-beauty-polish.js'));
// Heightfield: gentle hills + a carved gully band through the forest so bridges have real dips.
const F = L.biomes.find(b => b.id === 'forest');
function heightAt(x, z) {
  let h = 40 + Math.sin(x * 0.004) * 6 + Math.cos(z * 0.005) * 5;
  const d = Math.abs((x - F.center[0]) * 0.6 + (z - F.center[1]) * 0.8);
  if (d < 60) h -= (60 - d) * 0.22;
  return h;
}
const plan = CORE.planBeauty(L, heightAt);
const plan2 = CORE.planBeauty(L, heightAt);

test('planner is deterministic', () => {
  assert.deepStrictEqual(JSON.stringify(plan.counts), JSON.stringify(plan2.counts));
  return JSON.stringify(plan.counts);
});
test('Emberfall forge station planned with density', () => {
  assert(plan.emberfall, 'no emberfall plan');
  assert.strictEqual(plan.emberfall.stacks.length, 5);
  assert.strictEqual(plan.emberfall.sheds.length, 5);
  assert(plan.emberfall.crates.length >= 100, 'crates ' + plan.emberfall.crates.length);
  assert(plan.emberfall.ingots.length >= 60, 'ingots ' + plan.emberfall.ingots.length);
  assert(plan.emberfall.barrels.length >= 30, 'barrels ' + plan.emberfall.barrels.length);
  assert(plan.emberfall.rocks.length >= 50, 'rocks ' + plan.emberfall.rocks.length);
  assert(plan.emberfall.smoke.length >= 30, 'smoke ' + plan.emberfall.smoke.length);
  assert(plan.emberfall.lavaRuns.length === 4);
  assert(plan.emberfall.rails.length === 40);
  assert(plan.emberfall.ties.length === 110);
  return 'crates ' + plan.emberfall.crates.length + ', ingots ' + plan.emberfall.ingots.length + ', smoke ' + plan.emberfall.smoke.length;
});
test('ring rock formation anchored in meadow, clear of centre', () => {
  assert(plan.rings, 'no rings');
  assert(Math.hypot(plan.rings.anchor[0], plan.rings.anchor[1]) > 700);
  assert.strictEqual(plan.rings.rings.length, 3);
});
test('bridges span real dips only', () => {
  assert(plan.bridges.length >= 1, 'no bridges planned');
  plan.bridges.forEach(b => assert(b.dip >= 2.2, 'dip too shallow ' + b.dip));
  return plan.bridges.map(b => b.dip).join(', ');
});
test('cave pillars + mushrooms + torii planned', () => {
  assert(plan.cave, 'no cave plan');
  assert.strictEqual(plan.cave.pillars.length, 8);
  assert(plan.cave.mushrooms.length >= 150, 'mushrooms ' + plan.cave.mushrooms.length);
  assert(plan.cave.ferns.length >= 80, 'ferns ' + plan.cave.ferns.length);
  assert(plan.cave.crystals.length >= 20, 'crystals ' + plan.cave.crystals.length);
  return 'mushrooms ' + plan.cave.mushrooms.length;
});
test('station clusters cover non-grid stations, arctic gets pagoda', () => {
  assert(plan.stations.length >= 7, 'stations ' + plan.stations.length);
  assert(plan.stations.find(s => s.pagoda), 'no pagoda station');
  return plan.stations.length + ' clusters';
});
test('atmosphere zones rich and instanced', () => {
  assert(plan.atmosphere.length >= 10, 'zones ' + plan.atmosphere.length);
  assert(plan.counts.atmosphereInstances >= 9000, 'instances ' + plan.counts.atmosphereInstances);
  return plan.counts.atmosphereInstances + ' instances';
});
test('no placement inside a realm collider', () => {
  const cols = L.realmColliders || [];
  const pts = [];
  if (plan.emberfall) pts.push(...plan.emberfall.crates, ...plan.emberfall.ingots);
  if (plan.cave) pts.push(...plan.cave.mushrooms);
  pts.forEach(p => cols.forEach(c => assert(Math.hypot(p[0] - c.x, p[1] - c.z) >= c.r, 'inside collider')));
  return pts.length + ' points checked vs ' + cols.length + ' colliders';
});
test('host wiring present (script tag + boot + update)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public/SHADDAI-WORLD-3D.html'), 'utf8');
  const main = fs.readFileSync(path.join(ROOT, 'public/world-main.js'), 'utf8');
  assert(html.includes('world-beauty-polish.js'), 'script tag missing');
  assert(main.includes('buildWorldBeautyPolish'), 'boot missing');
  assert(main.includes('__worldBeautyPolish.update'), 'update missing');
});
test('builder budgets: at most 2 point lights, instancing used', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/world-beauty-polish.js'), 'utf8');
  assert.strictEqual((src.match(/PointLight/g) || []).length, 2);
  assert(src.includes('InstancedMesh'));
});

test('ground depth fields planned per realm, cleared and dense (2026-12-01)', () => {
  assert(plan.groundDepth.length >= 7, 'ground realms ' + plan.groundDepth.length);
  assert(plan.counts.groundInstances >= 6000, 'ground instances ' + plan.counts.groundInstances);
  const cols = L.realmColliders || [];
  plan.groundDepth.forEach(g => {
    assert(g.outcrops.length >= 15 && g.pebbles.length >= 300, g.realm + ' thin');
    [...g.outcrops, ...g.shards].forEach(p => cols.forEach(c => assert(Math.hypot(p[0] - c.x, p[1] - c.z) >= c.r, g.realm + ' inside collider')));
  });
  return plan.counts.groundInstances + ' ground instances across ' + plan.groundDepth.length + ' realms';
});

test('Emberfall yard stock organized in aligned grids with lanes (2026-12-01)', () => {
  const E = plan.emberfall;
  assert(E.yards.length >= 6, 'yards ' + E.yards.length);
  assert(E.crateStacks.length >= 30, 'crate stacks ' + E.crateStacks.length);
  assert(E.ingotPallets.length >= 12, 'ingot pallets ' + E.ingotPallets.length);
  assert.strictEqual(E.ingots.length, E.ingotPallets.length * 9, 'bars must be 9 per pallet');
  const yardAngles = new Set(E.yards.map(y => y.angle));
  E.crates.forEach(c => assert(yardAngles.has(c[2]), 'crate rotation off yard grid: ' + c[2]));
  E.barrels.forEach(c => assert(yardAngles.has(c[2]), 'barrel rotation off yard grid: ' + c[2]));
  // lanes: stack bases never crowd — every pair keeps a clear gap
  const bases = E.crateStacks;
  for (let i = 0; i < bases.length; i++) for (let j = i + 1; j < bases.length; j++)
    assert(Math.hypot(bases[i][0] - bases[j][0], bases[i][1] - bases[j][1]) >= 6, 'stacks too close: ' + i + '/' + j);
  // every crate belongs to a stack at its exact base, levels contiguous from 0
  bases.forEach(s => {
    const lv = E.crates.filter(c => c[0] === s[0] && c[1] === s[1]).map(c => c[4]).sort();
    assert.deepStrictEqual(lv, Array.from({ length: s[3] }, (_, k) => k), 'stack levels broken');
  });
  return E.crateStacks.length + ' stacks, ' + E.ingotPallets.length + ' pallets, ' + E.yards.length + ' yards';
});

test('forest edge feathering graded ecotone bands (2026-12-06)', () => {
  assert(plan.edgeFeather && plan.edgeFeather.length === 2, 'edgeFeather realms ' + (plan.edgeFeather || []).length);
  const BANDS = [[0.86, 0.97], [0.97, 1.06], [1.06, 1.18]];
  plan.edgeFeather.forEach(e => {
    const B = L.biomes.find(b => b.id === e.realm);
    const per = [0, 0, 0];
    e.items.forEach(c => {
      const frac = Math.hypot(c[0] - B.center[0], c[1] - B.center[1]) / B.radius;
      assert(frac >= BANDS[c[4]][0] - 1e-9 && frac <= BANDS[c[4]][1] + 1e-9, e.realm + ' band ' + c[4] + ' frac ' + frac.toFixed(3));
      assert(isFinite(heightAt(c[0], c[1])), 'non-finite seat');
      per[c[4]]++;
    });
    assert(per[0] > per[1] && per[1] > per[2], e.realm + ' bands not graded ' + per.join('/'));
    assert(per[2] >= 40, e.realm + ' outer band too thin ' + per[2]);
  });
  assert.strictEqual(plan.counts.edgeFeatherInstances, plan.edgeFeather.reduce((s, e) => s + e.items.length, 0));
  return plan.counts.edgeFeatherInstances + ' feather instances across ' + plan.edgeFeather.length + ' realms';
});

test('forest edge feathering perf: one InstancedMesh per material, 2-level LOD, culled (2026-12-06 ITEM 3)', () => {
  // Per-material split is planner-derived: mossBright = bands 0+1, moss = band 2.
  let moss = 0, mossBright = 0;
  plan.edgeFeather.forEach(e => e.items.forEach(c => { if (c[4] === 2) moss++; else mossBright++; }));
  assert.strictEqual(moss + mossBright, 1620, 'feather total ' + (moss + mossBright));
  assert(mossBright > moss, 'mossBright ' + mossBright + ' should exceed moss ' + moss);
  // Builder wiring asserted from source (same pattern as the budgets test).
  const src = fs.readFileSync(path.join(ROOT, 'public/world-beauty-polish.js'), 'utf8');
  assert(src.includes('var byMat = { mossBright: [], moss: [] };'), 'no per-material merge map');
  assert(!src.includes('band === 2 ? M.moss : M.mossBright'), 'old per-band mesh split still present');
  assert(src.includes("feat('edge-feather', cx, cz, maxR + 200)"), 'no single merged feather group with computed cull radius');
  assert(src.includes('var geoNear = track(new THREE.ConeGeometry(2.6, 4.6, 7));'), 'LOD near geometry missing');
  assert(src.includes('var geoFar = track(new THREE.ConeGeometry(2.6, 4.6, 4));'), 'LOD far geometry missing');
  assert(src.includes('if (fm.im.geometry !== want) fm.im.geometry = want;'), 'LOD geometry swap missing');
  assert(src.includes('var far = dMin > 500;'), 'LOD 500 m threshold missing');
  assert(src.includes('im.computeBoundingSphere();'), 'frustum culling (computeBoundingSphere) missing');
  assert(src.includes('f.grp.visible = Math.hypot(camPos.x - f.x, camPos.z - f.z) < (f.r || 1500);'), 'per-feature cull radius not honoured');
  assert(src.includes('feather: featherMeshes.map'), 'stats() feather reporting missing');
  return 'mossBright ' + mossBright + ' + moss ' + moss + ' = 1620 in 2 meshes, LOD 7-seg/4-seg @ 500 m';
});

console.log('\nworld-beauty-polish: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
