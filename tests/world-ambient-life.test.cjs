'use strict';
const assert = require('assert');
const A = require('../public/world-ambient-life.js');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('ok -', name); } catch (e) { fail++; console.log('FAIL -', name, e.message); } }

const layout = { sectors: [
  { code: 'SHADDAI', pos: [0, 0] }, { code: 'NEXUS', pos: [-170, 294] }, { code: 'QUILL', pos: [170, 294] },
  { code: 'ORACLE', pos: [340, 0] }, { code: 'TURTLE', pos: [170, -294] }, { code: 'PIKADON', pos: [-170, -294] }, { code: 'ZEROX', pos: [-340, 0] }
], roads: [['SHADDAI','NEXUS'],['SHADDAI','QUILL'],['SHADDAI','ORACLE'],['SHADDAI','TURTLE'],['SHADDAI','PIKADON'],['SHADDAI','ZEROX'],['QUILL','ORACLE']] };

t('network: spokes + ring edges built', () => {
  const net = A.buildNetwork(layout);
  assert.strictEqual(net.edges.filter(e => e.kind === 'spoke').length, 7);
  assert.strictEqual(net.edges.filter(e => e.kind === 'ring').length, 5); // 6 ring links minus QUILL-ORACLE already a spoke
  assert.ok(net.R > 330 && net.R < 350);
});

t('cars slow at junctions', () => {
  const net = A.buildNetwork(layout); const sim = A.createSim(net, { cars: 1, walkers: 0, birds: 0 });
  const c = sim.cars[0]; c.edge = net.edges[0]; c.t = 0.5;
  sim.step(0.01, 0.5); const mid = sim.junctionFactor(c);
  c.t = 0.001; sim.step(0.01, 0.5); const nearNode = sim.junctionFactor(c);
  assert.ok(mid > 0.95, 'mid-edge full speed');
  assert.ok(nearNode < 0.6, 'near node slowed: ' + nearNode);
});

t('cars keep moving and change edges at nodes', () => {
  const net = A.buildNetwork(layout); const sim = A.createSim(net, { cars: 3, walkers: 0, birds: 0 });
  const start = sim.cars.map(c => c.edge);
  for (let i = 0; i < 600; i++) sim.step(0.5, 0.5);
  assert.ok(sim.cars.some((c, i) => c.edge !== start[i]), 'at least one car changed edge');
  sim.cars.forEach(c => { assert.ok(isFinite(c.x) && isFinite(c.z)); assert.ok(c.t >= 0 && c.t <= 1); });
});

t('walkers pause at nodes with a pause kind', () => {
  const net = A.buildNetwork(layout); const sim = A.createSim(net, { cars: 0, walkers: 20, birds: 0, seed: 7 });
  let sawPause = false;
  for (let i = 0; i < 2000 && !sawPause; i++) { sim.step(0.5, 0.5); sawPause = sim.walkers.some(w => w.pause > 0 && w.pauseKind); }
  assert.ok(sawPause, 'a walker paused at a stall/bench/garden/chat');
});

t('day factors: lights at dusk/night, bustle by day', () => {
  const noon = A.dayFactors(0.5), night = A.dayFactors(0.0), dusk = A.dayFactors(0.75);
  assert.ok(night.carLights > 0.8 && noon.carLights < 0.2);
  assert.ok(dusk.lanternGlow > 0.5);
  assert.ok(noon.bustle > night.bustle);
  assert.ok(noon.walkerDensity > night.walkerDensity);
  assert.ok(noon.birds > night.birds);
});

t('night thins the walkers', () => {
  const net = A.buildNetwork(layout); const sim = A.createSim(net, { cars: 0, walkers: 30, birds: 0 });
  sim.step(0.1, 0.5); const dayMoving = sim.walkers.filter(w => w.moving).length;
  sim.walkers.forEach(w => { w.pause = 0; });
  sim.step(0.1, 0.0); const nightMoving = sim.walkers.filter(w => w.moving).length;
  assert.ok(nightMoving < dayMoving, dayMoving + ' -> ' + nightMoving);
});

t('sim is deterministic for a seed', () => {
  const net = A.buildNetwork(layout);
  const s1 = A.createSim(net, { seed: 42 }), s2 = A.createSim(net, { seed: 42 });
  for (let i = 0; i < 50; i++) { s1.step(0.5, 0.5); s2.step(0.5, 0.5); }
  assert.strictEqual(s1.cars[0].x, s2.cars[0].x);
  assert.strictEqual(s1.walkers[0].z, s2.walkers[0].z);
});

t('birds circle and boats pass', () => {
  const net = A.buildNetwork(layout); const sim = A.createSim(net, { cars: 0, walkers: 0, birds: 5 });
  const b0 = sim.birds[0].ang, boat0 = sim.boats[0].ang;
  sim.step(1, 0.5);
  assert.ok(sim.birds[0].ang > b0); assert.ok(sim.boats[0].ang > boat0);
  assert.ok(sim.birds[0].y > 50);
});

console.log('\nworld-ambient-life: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
