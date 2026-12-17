const vm = require('vm'), fs = require('fs'), assert = require('assert');
const THREE = require('./_three.cjs');
const ctx = { console, THREE }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync('public/world-rng.js', 'utf8'), ctx); vm.runInContext(fs.readFileSync('public/world-broadside.js', 'utf8'), ctx);
const WB = ctx.WorldBroadside, RNG = ctx.WorldRNG; let pass = 0, fail = 0;
const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const ship = { x: 0, z: 0, psi: 0, y: 0.7, v: 0 };
function mk(extra) { const scene = new THREE.Scene(); const B = WB.create(Object.assign({ THREE, scene, rng: RNG.create(7), waterHeightAt: () => -50 }, extra || {})); return { B, scene }; }
function posArr(B) { return B._pool.lines.geometry.attributes.position.array; }
function allFinite(a) { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return true; }

t('NaN dt frame is frozen: ages, positions and cooldowns untouched, next valid frame advances', () => {
  const { B } = mk(); B.fire('starboard', ship); B.update(0.05);
  const before = Float32Array.from(posArr(B)), s0 = B.stats();
  B.update(NaN); const s1 = B.stats();
  assert.strictEqual(s1.liveTracers, s0.liveTracers); assert.strictEqual(s1.oldestSmoke, s0.oldestSmoke);
  assert(allFinite(posArr(B)), 'positions finite after NaN frame');
  for (let i = 0; i < before.length; i++) assert.strictEqual(posArr(B)[i], before[i], 'pos ' + i + ' moved on NaN frame');
  B.update(0.05); assert(B.stats().oldestSmoke > s0.oldestSmoke, 'valid frame advances after NaN frame');
  for (let i = 0; i < 200; i++) B.update(0.016); assert.strictEqual(B.stats().draws, 0, 'everything still dies on schedule');
});
t('negative dt neither rewinds ages nor extends the cooldown', () => {
  const { B } = mk(); B.fire('starboard', ship); B.update(0.05); const age0 = B.stats().oldestSmoke;
  for (let i = 0; i < 5; i++) B.update(-1);
  assert.strictEqual(B.stats().oldestSmoke, age0, 'smoke rewound');
  for (let i = 0; i < 4; i++) B.update(0.1); assert(B.fire('starboard', ship), 'cooldown was extended by negative frames');
});
t('Infinity dt still clamps to one 0.1 s step (existing behaviour kept)', () => {
  const { B } = mk(); B.fire('starboard', ship); B.update(Infinity);
  assert(Math.abs(B.stats().oldestSmoke - 0.1) < 1e-6, 'age ' + B.stats().oldestSmoke); assert.strictEqual(B.stats().liveTracers, 12);
});
t('fire refuses a non-finite ship pose without consuming cooldown or shots', () => {
  const { B } = mk();
  assert.strictEqual(B.fire('starboard', { x: NaN, z: 0, psi: 0, y: 0.7 }), false);
  assert.strictEqual(B.fire('starboard', { x: 0, z: 0, psi: Infinity, y: 0.7 }), false);
  assert.strictEqual(B.fire('starboard', { x: 0, z: 0, psi: 0, y: NaN }), false);
  assert.strictEqual(B.fire('starboard', { x: 0, z: -Infinity, psi: 0 }), false);
  B.update(0.05); const s = B.stats(); assert.strictEqual(s.shots, 0); assert.strictEqual(s.liveTracers, 0); assert.strictEqual(s.liveSmoke, 0);
  assert(B.fire('starboard', ship), 'valid fire right after refusals (cooldown untouched)');
});
t('non-finite ship speed reads as rest: salvo still fires, tracer positions stay finite', () => {
  const { B } = mk(); assert(B.fire('starboard', { x: 0, z: 0, psi: 0, y: 0.7, v: Infinity }));
  B.update(0.05); assert.strictEqual(B.stats().liveTracers, 12); assert(allFinite(posArr(B)), 'tracer positions finite');
});
t('non-finite water height never impacts: no columns at Infinity, tracers live out their flight', () => {
  const inf = mk({ waterHeightAt: () => Infinity }); inf.B.fire('starboard', ship); inf.B.update(0.05);
  assert.strictEqual(inf.B.stats().impacts, 0); assert.strictEqual(inf.B.stats().liveColumns, 0); assert.strictEqual(inf.B.stats().liveTracers, 12);
  const nan = mk({ waterHeightAt: () => NaN }); nan.B.fire('starboard', ship); nan.B.update(0.05);
  assert.strictEqual(nan.B.stats().impacts, 0); assert.strictEqual(nan.B.stats().liveTracers, 12);
});
t('impact refuses non-finite coordinates, valid impact still counts', () => {
  const { B } = mk(); B.impact(NaN, 0, 0); B.impact(0, Infinity, 0); B.update(0.01);
  assert.strictEqual(B.stats().impacts, 0); assert.strictEqual(B.stats().liveColumns, 0);
  B.impact(1, 2, 3); B.update(0.01); assert.strictEqual(B.stats().impacts, 1); assert.strictEqual(B.stats().liveColumns, 1);
});
t('Infinity baseY falls back to 0: salvo spawns at finite heights', () => {
  const { B } = mk({ baseY: Infinity }); assert(B.fire('starboard', { x: 0, z: 0, psi: 0 }));
  B.update(0.05); assert.strictEqual(B.stats().liveTracers, 12); assert(allFinite(posArr(B)), 'positions finite');
  assert(Math.abs(posArr(B)[1] - (1.4 + Math.sin(-0.01 + 0) * 0)) < 5, 'spawn height near muzzle 1.4, got ' + posArr(B)[1]);
});
console.log(pass + ' passed, ' + fail + ' failed');
