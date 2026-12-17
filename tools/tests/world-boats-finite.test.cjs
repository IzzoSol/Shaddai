'use strict';
/**
 * tools/tests/world-boats-finite.test.cjs — finite seams for the boats/water
 * chain (2026-12-04 stores+boats/water rotation): the naval sim clock, arena
 * config, and the buoyancy layer must fail closed on non-finite numbers
 * instead of poisoning boat state (NaN position/hp, NaN heave/pitch/roll in
 * the view) forever. Valid inputs keep the exact old behaviour.
 * Run: node tools/tests/world-boats-finite.test.cjs
 */
const assert = require('assert');
global.window = global;
require('../../public/world-naval.js');
require('../../public/world-boat-physics.js');
const N = global.WorldNaval, BP = global.WorldBoatPhysics;

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }
const mk = (o) => N.create(Object.assign({ mode: 'fleet', seed: 7, monsters: false, boats: [{ id: 'a', cls: 'galleon', team: 'A' }, { id: 'b', cls: 'skimmer', team: 'B' }] }, o || {}));
const finiteBoat = (b) => [b.x, b.z, b.psi, b.v, b.hp].every(Number.isFinite);

// ---------- naval sim ----------
test('valid step still sails: throttle accelerates, clock advances', () => {
  const g = mk(), b = g.boat('b');
  for (let i = 0; i < 60; i++) g.step(0.05, { b: { thr: 1 } });
  assert.ok(b.v > 5 && finiteBoat(b), 'speed ' + b.v);
  assert.ok(Math.abs(g.state().t - 3) < 1e-9, 't=' + g.state().t);
});

test('NaN dt freezes the frame: no clock, motion, or hp change; next valid step recovers', () => {
  const g = mk(), b = g.boat('b');
  for (let i = 0; i < 20; i++) g.step(0.05, { b: { thr: 1 } });
  const snap = { t: g.state().t, x: b.x, z: b.z, v: b.v, hp: b.hp, shots: g.state().shots.length };
  g.step(NaN, { b: { thr: 1, fire: true } });
  assert.strictEqual(g.state().t, snap.t, 'NaN dt must not move the clock');
  assert.ok(b.x === snap.x && b.z === snap.z && b.v === snap.v && b.hp === snap.hp, 'NaN dt must not move or hurt the boat');
  assert.strictEqual(g.state().shots.length, snap.shots, 'NaN dt must not fire');
  g.step(0.05, { b: { thr: 1 } });
  assert.ok(finiteBoat(b) && g.state().t > snap.t, 'valid step after NaN dt must recover');
});

test('Infinity and negative dt freeze the frame', () => {
  const g = mk(), b = g.boat('b');
  g.step(0.05, { b: { thr: 1 } });
  const t0 = g.state().t, x0 = b.x, v0 = b.v;
  g.step(Infinity, { b: { thr: 1 } });
  g.step(-1, { b: { thr: -1 } });
  assert.strictEqual(g.state().t, t0, 'bad dt must not move the clock');
  assert.ok(b.x === x0 && b.v === v0 && finiteBoat(b), 'bad dt must not move the boat');
});

test('non-finite arena/time config falls back to finite defaults; boats spawn finite', () => {
  const g = mk({ A: Infinity, B: NaN, timeLimitS: Infinity });
  const s = g.state();
  assert.ok(s.boats.every(finiteBoat), 'spawn must be finite: ' + JSON.stringify(s.boats.map((b) => [b.x, b.z])));
  assert.ok(Number.isFinite(s.timeLeft) && s.timeLeft > 0, 'timeLeft must be finite, got ' + s.timeLeft);
  g.step(0.05, { b: { thr: 1 } });
  assert.ok(s.boats.every(finiteBoat), 'boats stay finite after a step');
});

test('create() with no options does not throw', () => {
  const g = N.create();
  assert.ok(g && g.state().boats.length === 0 && Number.isFinite(g.state().timeLeft));
});

test('a corrupted heading recovers finite instead of hanging or NaNing the boat', () => {
  const g = mk(), b = g.boat('b');
  b.psi = Infinity;
  g.step(0.05, { b: { thr: 1, turn: 1 } });
  assert.ok(finiteBoat(b), 'boat must recover finite, got psi=' + b.psi + ' x=' + b.x);
});

// ---------- boat physics ----------
test('valid buoyancy unchanged: plane fit targets exact, drag quadratic', () => {
  const bp = BP.create({ len: 12, beam: 5 });
  const out = bp.step({ x: 0, z: 0, psi: 0, v: 0, turn: 0 }, (x, z) => 0.2 + z * 0.05 + x * 0.04, 0, 0.016);
  assert.ok(Math.abs(out.targetHeave - 0.2) < 1e-9 && Math.abs(out.targetPitch - Math.atan(-0.05)) < 1e-9, 'plane targets');
  const d1 = BP.create({}).step({ x: 0, z: 0, psi: 0, v: 5, turn: 0 }, () => 0, 0, 0.016).drag;
  const d2 = BP.create({}).step({ x: 0, z: 0, psi: 0, v: 10, turn: 0 }, () => 0, 0, 0.016).drag;
  assert.ok(Math.abs(d2 / d1 - 4) < 0.01, 'drag quadratic');
});

test('non-finite hull/response options fall back: outputs stay finite and recover', () => {
  const bp = BP.create({ len: Infinity, beam: NaN, response: NaN });
  let out = bp.step({ x: 0, z: 0, psi: 0, v: 3, turn: 0 }, () => 0.25, 0, 0.016);
  assert.ok([out.heave, out.pitch, out.roll, out.wakeOffset].every(Number.isFinite), 'finite outputs: ' + JSON.stringify(out));
  for (let i = 0; i < 120; i++) out = bp.step({ x: 0, z: 0, psi: 0, v: 0, turn: 0 }, () => 0.25, i * 0.016, 0.016);
  assert.ok(Math.abs(out.heaveErr) < 0.01, 'heave converges to the water: err ' + out.heaveErr);
});

test('Infinity speed / turn at rest cannot poison heel, drag, or wake', () => {
  const bp = BP.create({});
  let out = bp.step({ x: 0, z: 0, psi: 0, v: Infinity, turn: Infinity }, () => 0, 0, 0.016);
  assert.ok([out.heave, out.pitch, out.roll, out.heel, out.drag, out.wakeWidth, out.speedK].every(Number.isFinite), 'finite outputs: ' + JSON.stringify(out));
  out = bp.step({ x: 0, z: 0, psi: 0, v: 0, turn: Infinity }, () => 0, 0.016, 0.016);
  assert.ok(Number.isFinite(out.heel) && Number.isFinite(out.roll), 'heel must not NaN at rest: heel=' + out.heel);
  for (let i = 0; i < 60; i++) out = bp.step({ x: 0, z: 0, psi: 0, v: 10, turn: 1 }, () => 0, i * 0.016, 0.016);
  assert.ok(out.heel < -0.05, 'valid turn heel still works after bad inputs: ' + out.heel);
});

test('non-finite pose skips sampling instead of trusting bogus samples; state recovers', () => {
  const bp = BP.create({ len: 8, beam: 3 });
  for (let i = 0; i < 60; i++) bp.step({ x: 0, z: 0, psi: 0, v: 0, turn: 0 }, () => 0.3, i * 0.016, 0.016);
  // a sampler that answers a wild height for NaN coords must not be trusted
  const out = bp.step({ x: NaN, z: 0, psi: NaN, v: 0, turn: 0 }, () => 50, 1, 0.016);
  assert.strictEqual(out.samples, 0, 'non-finite pose must not sample');
  assert.ok([out.heave, out.pitch, out.roll].every(Number.isFinite) && Math.abs(out.heave) < 1, 'heave must not jump to the bogus sample: ' + out.heave);
  let o2; for (let i = 0; i < 120; i++) o2 = bp.step({ x: 0, z: 0, psi: 0, v: 0, turn: 0 }, () => 0.3, i * 0.016, 0.016);
  assert.ok(Math.abs(o2.heaveErr) < 0.01, 'recovers to the water: err ' + o2.heaveErr);
});

test('step with no boat object does not throw and stays finite', () => {
  const out = BP.create({}).step(null, () => 0, 0, 0.016);
  assert.ok([out.heave, out.pitch, out.roll, out.drag].every(Number.isFinite));
});

// ---------- boat physics: bounded huge-finite seams (2026-12-06) ----------
test('huge finite speed cannot overflow drag; valid speeds bit-identical', () => {
  const hi = BP.create({}).step({ x: 0, z: 0, psi: 0, v: 1e200, turn: 0 }, () => 0, 0, 0.016);
  const lo = BP.create({}).step({ x: 0, z: 0, psi: 0, v: -1e200, turn: 0 }, () => 0, 0, 0.016);
  assert.ok(Number.isFinite(hi.drag) && Number.isFinite(lo.drag), 'drag must stay finite: ' + hi.drag + ' / ' + lo.drag);
  assert.strictEqual(hi.drag, 0.012 * 48 * 48, 'drag caps at the 48 speed bound');
  assert.strictEqual(lo.drag, -(0.012 * 48 * 48), 'reverse drag caps symmetrically');
  assert.strictEqual(BP.create({}).step({ x: 0, z: 0, psi: 0, v: 34, turn: 0 }, () => 0, 0, 0.016).drag, 0.012 * 34 * 34, 'fastest legit hull drag unchanged');
});

test('huge finite response/hull config caps: springs stay finite and converge, wake offset sane', () => {
  const bp = BP.create({ len: 1e308, beam: 1e308, response: 1e308 });
  let out = bp.step({ x: 0, z: 0, psi: 0, v: 0, turn: 0 }, () => 0, 0, 0.016);
  assert.ok([out.heave, out.pitch, out.roll, out.wakeOffset].every(Number.isFinite), 'finite at rest: ' + JSON.stringify(out));
  assert.strictEqual(out.wakeOffset, 32, 'wake offset caps with the 64 hull bound');
  for (let i = 0; i < 240; i++) out = bp.step({ x: 0, z: 0, psi: 0, v: 0, turn: 0 }, () => 0.3, i * 0.016, 0.016);
  assert.ok(Math.abs(out.heaveErr) < 0.01, 'capped springs still converge: err ' + out.heaveErr);
});

test('string dt/pose/speed fail closed instead of coercing', () => {
  const bp = BP.create({});
  const out = bp.step({ x: 0, z: 0, psi: 0, v: 5, turn: 1 }, () => 0, 0, 'x');
  assert.ok([out.heave, out.pitch, out.roll, out.heel].every(Number.isFinite), 'string dt must not NaN the hull: ' + JSON.stringify(out));
  let sawString = false;
  const outS = BP.create({}).step({ x: '5', z: 0, psi: 0, v: 0, turn: 0 }, (x, z) => { if (typeof x !== 'number' || typeof z !== 'number') sawString = true; return 0; }, 0, 0.016);
  assert.ok(!sawString && outS.samples === 0, 'string pose must not sample');
  assert.strictEqual(BP.create({}).step({ x: 0, z: 0, psi: 0, v: '10', turn: 0 }, () => 0, 0, 0.016).drag, 0, 'string speed reads as rest');
});

console.log('world-boats-finite: ' + pass + ' passed, ' + fail + ' failed');
process.exitCode = fail ? 1 : 0;
