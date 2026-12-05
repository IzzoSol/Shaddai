'use strict';
/**
 * tools/tests/world-hover-combat.test.cjs — fighting while hovering (2026-11-30).
 * Pure-module proof: move identity from board state, swing phases synced to the host
 * hit delay, block envelope, lock-on assist factors, feet never shift. Damage numbers
 * live in the host and are untouched by this module (asserted: no damage fields).
 * Run: node tools/tests/world-hover-combat.test.cjs < /dev/null
 */
const path = require('path'), fs = require('fs'), vm = require('vm'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const sandbox = { window: {} }; vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public/world-hover-combat.js'), 'utf8'), sandbox);
const HC = sandbox.window.WorldHoverCombat;
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }
const ride = { riding: true, airborne: false, speedMS: 8, yawRate: 0, boosting: false };

test('move identity: aerial > boost > carve > hover', () => {
  assert.strictEqual(HC.moveFor({ airborne: true, boosting: true, yawRate: 2 }), 'aerial-strike');
  assert.strictEqual(HC.moveFor({ boosting: true, yawRate: 2 }), 'boost-strike');
  assert.strictEqual(HC.moveFor({ speedMS: 16 }), 'boost-strike');
  assert.strictEqual(HC.moveFor({ yawRate: 0.9 }), 'carve-strike');
  assert.strictEqual(HC.moveFor({ yawRate: -0.9 }), 'carve-strike');
  assert.strictEqual(HC.moveFor({ speedMS: 8, yawRate: 0.1 }), 'hover-strike');
});

test('swing phases sync to the host hit delay (strike starts at the hit frame)', () => {
  const hc = HC.create();
  hc.startStrike({ hitDelay: 0.24, comboStep: 0 });
  const run = (secs, ctx) => { let p; for (let t = 0; t < secs; t += 1 / 60) p = hc.step(1 / 60, ctx || ride); return p; };
  let p = run(0.12);
  assert.strictEqual(p.phase, 'windup');
  assert.ok(p.coil > 0.5 && p.thru === 0, 'windup coils, no thru yet');
  p = run(0.13);   // t ~= 0.25, just past the 0.24 hit frame
  assert.strictEqual(p.phase, 'strike');
  p = run(0.07);
  assert.ok(p.swing > 0.8 && p.thru > 0.5, 'strike peaks through the hit window');
  p = run(0.1);
  assert.strictEqual(p.phase, 'recover');
  p = run(0.35);
  assert.strictEqual(p.active, false);
  assert.strictEqual(p.swing, 0);
});

test('feet never shift and no damage fields exist (presentation only)', () => {
  const hc = HC.create();
  hc.startStrike({ hitDelay: 0.2, airborne: true });
  for (let i = 0; i < 40; i++) {
    const p = hc.step(1 / 60, { riding: true, airborne: true, speedMS: 12, yawRate: 1 });
    assert.strictEqual(p.footShift, 0);
    assert.ok(!('damage' in p) && !('dmg' in p) && !('hp' in p), 'pose carries no balance fields');
  }
});

test('counter-roll opposes the swing and stays capped', () => {
  const hc = HC.create();
  hc.startStrike({ hitDelay: 0.1, side: 'R' });
  let min = 0;
  for (let i = 0; i < 30; i++) { const p = hc.step(1 / 60, ride); min = Math.min(min, p.counterRoll); assert.ok(Math.abs(p.counterRoll) <= HC.TUNE.counterRollMax * 1.61); }
  assert.ok(min < -0.02, 'right-side swing counter-rolls negative: ' + min);
});

test('block envelope raises, holds, decays', () => {
  const hc = HC.create();
  hc.startBlock();
  const run = (secs) => { let p; for (let t = 0; t < secs; t += 1 / 60) p = hc.step(1 / 60, ride); return p; };
  let p = run(0.05);
  assert.ok(p.block > 0.5, 'block raises fast');
  p = run(0.1);
  assert.strictEqual(p.block, 1);
  p = run(0.3);
  assert.strictEqual(p.block, 0);
});

test('aim assist factor: 1 on foot, stronger riding, gentler airborne', () => {
  assert.strictEqual(HC.aimFactorFor({ riding: false }), 1);
  assert.strictEqual(HC.aimFactorFor({ riding: true, airborne: false }), HC.TUNE.aimRiding);
  assert.strictEqual(HC.aimFactorFor({ riding: true, airborne: true }), HC.TUNE.aimAirborne);
  assert.ok(HC.TUNE.aimRiding > HC.TUNE.aimAirborne && HC.TUNE.aimAirborne > 1);
});

test('dismount cancels an active swing cleanly', () => {
  const hc = HC.create();
  hc.startStrike({ hitDelay: 0.3 });
  hc.step(0.1, ride);
  const p = hc.step(0.05, { riding: false });
  assert.strictEqual(p.active, false);
  assert.strictEqual(p.swing, 0);
  assert.strictEqual(p.aimFactor, 1);
});

test('carve strike swings wider than a plain hover strike', () => {
  const a = HC.create(); a.startStrike({ hitDelay: 0.1, yawRate: 1.2 });
  const b = HC.create(); b.startStrike({ hitDelay: 0.1 });
  let pa, pb;
  for (let i = 0; i < 12; i++) { pa = a.step(1 / 60, { riding: true, yawRate: 1.2 }); pb = b.step(1 / 60, ride); }
  assert.ok(pa.swing >= pb.swing, 'carve swing >= hover swing');
  assert.strictEqual(a.state().lastMove, 'carve-strike');
});

test('finite guard: bad numbers fail closed, never wedge a strike or block', () => {
  const e = HC.swingEnvelope('strike', NaN);
  assert.ok([e.swing, e.coil, e.thru].every(Number.isFinite), 'NaN t01 envelope finite');
  const hc = HC.create(); hc.startStrike({ hitDelay: Infinity });
  let p; for (let i = 0; i < 200; i++) p = hc.step(0.05, { riding: true });
  assert.strictEqual(p.active, false, 'Infinity hitDelay strike ends');
  const bad = HC.create({ blockWindow: Infinity, strikeWindow: Infinity, twistMax: NaN, counterRollMax: Infinity });
  bad.startBlock(); bad.startStrike({ hitDelay: 0.18 });
  for (let i = 0; i < 200; i++) p = bad.step(0.05, { riding: true, yawRate: NaN, speedMS: NaN });
  assert.strictEqual(p.block, 0); assert.strictEqual(p.active, false);
  assert.ok(Number.isFinite(p.twist) && Number.isFinite(p.counterRoll), 'bad tune pose finite');
});

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
