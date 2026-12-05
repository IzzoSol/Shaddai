// Race HQ (owner 2026-10-16): showroom prices, ownership store, placement beside the Skyline pit straight.
const assert = require('assert'); const store = {}; globalThis.localStorage = { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = String(v); } };
globalThis.window = globalThis; require('../../public/world-race-hq.js'); globalThis.window = globalThis; require('../../public/world-race.js');
const Q = window.WorldRaceHQ; let pass = 0; const t = (n, f) => { f(); pass++; console.log('  ok ', n); };
t('prices: ships 1500, lightcycles 900, cars 600', () => { assert.strictEqual(Q.PRICE({ ship: true }), 1500); assert.strictEqual(Q.PRICE({ bike: true }), 900); assert.strictEqual(Q.PRICE({}), 600); });
t('ownership reads the shd.raceGarage store', () => { assert.strictEqual(Q._owns('arrow'), false); store['shd.raceGarage'] = JSON.stringify({ owned: ['arrow'] }); assert.strictEqual(Q._owns('arrow'), true); });
t('full-course start line is 60-250 m from the HQ', () => { const g = window.WorldRace.TRACKS['grand-course'](), d = Math.hypot(g[0][0] - Q.POS_M.e, g[0][1] - Q.POS_M.n); assert.ok(d > 60 && d < 250, d); });
t('lineup board reads real circuit data', () => { const lines = Q._lineupLines(); assert(lines.some((l) => /Dragon Gate Circuit · 3 laps · 1\.6 km/.test(l)), lines.join('|')); assert(lines.some((l) => /Skyline Circuit/.test(l))); });
t('furnished interior: benches with registered seats, screens, desk, clear entry', () => {
  const THREE = require('../ual/node_modules/three/build/three.cjs');
  globalThis.WorldSit = { registered: [], register(s) { this.registered.push(s); } };
  const grp = new THREE.Group();
  const interior = Q._furnish(THREE, grp, 7 / 1.8, { x: 100, y: 0, z: 200 });
  assert.strictEqual(interior.seats.length, 12); assert.strictEqual(globalThis.WorldSit.registered.length, 12);
  assert.strictEqual(interior.screens, 2); assert.strictEqual(interior.enterable, true);
  const names = []; grp.traverse((o) => { if (o.name) names.push(o.name); });
  for (const n of ['race-hq-desk', 'race-hq-screen', 'race-hq-lineup-board', 'race-hq-entry-mat']) assert(names.includes(n), n);
  interior.seats.forEach((s) => assert(Math.hypot(s.x - 100, s.z - 200) < 40 * (7 / 1.8), 'seat inside HQ footprint'));
});
t('lobby entry sequence: signed threshold, desk sign, wayfinding, centre aisle, raised rear row', () => {
  const THREE = require('../ual/node_modules/three/build/three.cjs');
  globalThis.WorldSit = { registered: [], register(s) { this.registered.push(s); } };
  const grp = new THREE.Group();
  const interior = Q._furnish(THREE, grp, 7 / 1.8, { x: 100, y: 0, z: 200 });
  const names = []; grp.traverse((o) => { if (o.name) names.push(o.name); });
  for (const n of ['race-hq-entry-sign', 'race-hq-entry-lintel', 'race-hq-desk-sign', 'race-hq-wayfinding-screen', 'race-hq-wayfinding-exit', 'race-hq-flow-guide', 'race-hq-seat-cushion', 'race-hq-bench-riser', 'race-hq-standing-rail']) assert(names.includes(n), n);
  assert.strictEqual(interior.signs, 4); assert.strictEqual(interior.aisle, true);
  // centre aisle: no seat sits on the door axis (local x near 0), checked via world offset from centre
  const U = 7 / 1.8, YAW = -0.182;
  interior.seats.forEach((s) => { const dx = (s.x - 100) / U, dz = (s.z - 200) / U; const lx = dx * Math.cos(YAW) - dz * Math.sin(YAW); assert(Math.abs(lx) > 0.8, 'seat in aisle ' + s.id); });
  const rear = interior.seats.filter((s) => s.id.startsWith('race-hq-bench-r1-')), front = interior.seats.filter((s) => s.id.startsWith('race-hq-bench-r0-'));
  assert(rear.every((s) => s.y > front[0].y), 'rear row raised over front row');
});
t('board layout fits a full live board (10 lines) inside the canvas', () => {
  const lines = ['DRAGON GATE CIRCUIT', 'LIVE', 'P1 A LAP 2', 'P2 B LAP 2', 'P3 C LAP 1', 'P4 D LAP 1', 'P5 E LAP 1', 'P6 F LAP 1', 'P7 G LAP 1', 'P8 H LAP 1'];
  const L = Q._boardLayout(lines);
  assert(L.y0 - L.headPx / 2 >= 0 && L.lastY + L.bodyPx / 2 <= 512, JSON.stringify(L));
  const idle = Q._boardLayout(['SHADDAI RACEWAY', 'STANDBY']);
  assert(idle.headPx >= 26 && idle.lastY <= 512, JSON.stringify(idle));
});
console.log(pass + ' passed, 0 failed');
