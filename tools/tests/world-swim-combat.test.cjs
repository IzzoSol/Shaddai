'use strict';
const assert = require('node:assert');
const path = require('node:path');
global.window = global;
require(path.join(__dirname, '../../public/world-swim-combat.js'));
const SC = global.WorldSwimCombat;
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok', name); };

t('moves by swim state', () => {
  assert.equal(SC.moveFor({ state: 'dive' }), 'dive-strike');
  assert.equal(SC.moveFor({ state: 'tread' }), 'tread-strike');
  assert.equal(SC.moveFor({ state: 'surface' }), 'surface-strike');
  assert.equal(SC.moveFor({}), 'surface-strike');
});
t('aim factor: dry=1, water assist by state', () => {
  assert.equal(SC.aimFactorFor({ swimming: false }), 1);
  assert.equal(SC.aimFactorFor({ swimming: true, state: 'tread' }), SC.TUNE.aimTread);
  assert.equal(SC.aimFactorFor({ swimming: true, state: 'dive' }), SC.TUNE.aimDive);
  assert.ok(SC.TUNE.aimTread > SC.TUNE.aimSurface && SC.TUNE.aimSurface > SC.TUNE.aimDive);
});
t('strike phases sync to hitDelay: strike begins at the hit frame', () => {
  const sc = SC.create();
  sc.startStrike({ hitDelay: 0.2, state: 'surface' });
  let p = sc.step(0.05, { swimming: true, state: 'surface' });
  assert.equal(p.phase, 'windup'); assert.ok(p.coil > 0);
  for (let i = 0; i < 3; i++) p = sc.step(0.05, { swimming: true, state: 'surface' }); // t=0.20
  p = sc.step(0.01, { swimming: true, state: 'surface' });
  assert.equal(p.phase, 'strike'); assert.ok(p.thru > 0);
});
t('kick never stops; off-arm stroke dips only at strike peak', () => {
  const sc = SC.create();
  sc.startStrike({ hitDelay: 0.1, state: 'surface' });
  let minStroke = 1;
  for (let i = 0; i < 20; i++) { const p = sc.step(0.05, { swimming: true, state: 'surface' }); assert.equal(p.kickK, 1); minStroke = Math.min(minStroke, p.strokeK); }
  assert.ok(minStroke >= 0.65 && minStroke < 1);
});
t('leaving water ends the strike', () => {
  const sc = SC.create();
  sc.startStrike({ hitDelay: 0.2, state: 'tread' });
  const p = sc.step(0.05, { swimming: false });
  assert.equal(p.active, false); assert.equal(sc.state().active, false);
});
t('armDelta: inactive zero; strike whips forward; side sign flips', () => {
  assert.deepEqual(SC.armDelta({ active: false }), [0, 0, 0]);
  const r = SC.armDelta({ active: true, side: 'R', move: 'surface-strike', thru: 1, coil: 0, swing: 1 });
  const l = SC.armDelta({ active: true, side: 'L', move: 'surface-strike', thru: 1, coil: 0, swing: 1 });
  assert.ok(r[0] < -1); assert.equal(Math.sign(r[1]), -Math.sign(l[1]));
  const d = SC.armDelta({ active: true, side: 'R', move: 'dive-strike', thru: 1, coil: 0, swing: 1 });
  assert.ok(d[0] > r[0]); // dive drives more downward (less negative pitch)
});
t('block envelope raises and decays', () => {
  const sc = SC.create(); sc.startBlock();
  let p = sc.step(0.05, { swimming: true, state: 'tread' }); assert.ok(p.block > 0);
  for (let i = 0; i < 10; i++) p = sc.step(0.05, { swimming: true, state: 'tread' });
  assert.equal(p.block, 0);
});
t('no balance fields in pose', () => {
  const sc = SC.create(); sc.startStrike({ hitDelay: 0.1, state: 'surface' });
  const p = sc.step(0.05, { swimming: true, state: 'surface' });
  for (const k of ['damage', 'hp', 'dmg', 'speed', 'timing']) assert.equal(p[k], undefined);
});
t('blockDelta: zero at rest, guard folds up at peak, side flips', () => {
  assert.deepEqual(SC.blockDelta({ block: 0, side: 'R' }), { arm: [0, 0, 0], fore: [0, 0, 0] });
  const r = SC.blockDelta({ block: 1, side: 'R' });
  const l = SC.blockDelta({ block: 1, side: 'L' });
  assert.ok(r.fore[0] < -1); assert.equal(Math.sign(r.fore[1]), -Math.sign(l.fore[1]));
});
t('strikeDeltas: idle zero; strike folds forearm and twists spine; block folds in', () => {
  assert.deepEqual(SC.strikeDeltas({ active: false, block: 0 }), { arm: [0, 0, 0], fore: [0, 0, 0], spine: [0, 0, 0], counter: [0, 0, 0], counterFore: [0, 0, 0], head: [0, 0, 0] });
  const d = SC.strikeDeltas({ active: true, side: 'R', move: 'surface-strike', thru: 1, coil: 0, swing: 1, twist: 0.8, block: 0 });
  assert.ok(d.arm[0] < -1 && d.fore[0] < 0 && Math.abs(d.spine[1] - 0.32) < 1e-9);
  const g = SC.strikeDeltas({ active: false, side: 'R', block: 1 });
  assert.ok(g.fore[0] < -1 && g.arm[0] > 0);
});
t('strikeDeltas caps every component (no limb launch from extreme poses)', () => {
  const d = SC.strikeDeltas({ active: true, side: 'R', move: 'surface-strike', thru: 9, coil: -9, swing: 9, twist: 99, block: 1 });
  assert.ok(d.arm.every(v => Math.abs(v) <= 1.6));
  assert.ok(d.fore.every(v => Math.abs(v) <= 1.4));
  assert.ok(Math.abs(d.spine[1]) <= 0.5);
  assert.ok(Math.abs(d.spine[0]) <= 0.35 && Math.abs(d.spine[2]) <= 0.35);
  assert.ok(d.counter.every(v => Math.abs(v) <= 1.2) && d.counterFore.every(v => Math.abs(v) <= 1.2));
  assert.ok(Math.abs(d.head[0]) <= 0.35 && Math.abs(d.head[1]) <= 0.3);
});
t('companion pose: windup raises the weapon arm clear, strike spends the raise', () => {
  const w = SC.swingEnvelope('windup', 1), s = SC.swingEnvelope('strike', 1);
  const dw = SC.poseDrives(w), ds = SC.poseDrives(s);
  assert.ok(dw.raise > 0.9 && ds.raise < 0.05);
  const wind = SC.strikeDeltas({ active: true, side: 'R', move: 'surface-strike', swing: w.swing, coil: w.coil, thru: w.thru, twist: -0.56, block: 0 });
  const hit = SC.strikeDeltas({ active: true, side: 'R', move: 'surface-strike', swing: s.swing, coil: s.coil, thru: s.thru, twist: 0.8, block: 0 });
  assert.ok(Math.abs(wind.arm[2]) > Math.abs(hit.arm[2]) + 0.3, 'windup silhouette lifts higher than strike');
  assert.ok(wind.arm[0] > 1.2 && hit.arm[0] < -1, 'arm cocks up-back overhead then whips forward');
});
t('companion pose: spine leans back coiled, drives forward through, rolls to weapon side', () => {
  const wind = SC.strikeDeltas({ active: true, side: 'R', move: 'surface-strike', swing: 0.55, coil: 1, thru: 0, twist: -0.56, block: 0 });
  const hit = SC.strikeDeltas({ active: true, side: 'R', move: 'surface-strike', swing: 1, coil: 0, thru: 1, twist: 0.8, block: 0 });
  assert.ok(wind.spine[0] < 0 && hit.spine[0] > 0.2);
  assert.ok(hit.spine[2] < 0 && hit.spine[1] > 0);
  const hitL = SC.strikeDeltas({ active: true, side: 'L', move: 'surface-strike', swing: 1, coil: 0, thru: 1, twist: -0.8, block: 0 });
  assert.ok(hitL.spine[2] > 0 && hitL.spine[1] < 0, 'left-side strike mirrors roll and twist');
});
t('companion pose: forearm cocks in windup, snaps across in strike', () => {
  const wind = SC.strikeDeltas({ active: true, side: 'R', move: 'surface-strike', swing: 0.55, coil: 1, thru: 0, twist: -0.56, block: 0 });
  const hit = SC.strikeDeltas({ active: true, side: 'R', move: 'surface-strike', swing: 1, coil: 0, thru: 1, twist: 0.8, block: 0 });
  assert.ok(wind.fore[1] > 0.3 && hit.fore[1] < 0, 'cock outward, snap across');
  assert.ok(wind.fore[2] < 0 && hit.fore[2] === 0);
});
t('companion pose: counter arm sculls against the twist, head holds the target', () => {
  const hit = SC.strikeDeltas({ active: true, side: 'R', move: 'surface-strike', swing: 1, coil: 0, thru: 1, twist: 0.8, block: 0 });
  assert.ok(hit.counter[0] > 0.3, 'off arm sweeps back as the weapon arm drives forward');
  assert.ok(Math.sign(hit.head[1]) === -Math.sign(hit.spine[1]), 'head counter-rotates against spine twist');
  const idle = SC.strikeDeltas({ active: false, side: 'R', block: 1 });
  assert.deepEqual(idle.counter, [0, 0, 0]); assert.deepEqual(idle.head, [0, 0, 0]);
});
t('companion pose: recover settles instead of holding the strike', () => {
  const r0 = SC.swingEnvelope('recover', 0), r1 = SC.swingEnvelope('recover', 1);
  assert.equal(r0.thru, 1); assert.ok(r1.thru <= 0.25 && r1.swing === 0);
  const late = SC.strikeDeltas({ active: true, side: 'R', move: 'surface-strike', swing: r1.swing, coil: 0, thru: r1.thru, twist: 0.2, block: 0 });
  assert.ok(Math.abs(late.arm[0]) < 0.5, 'late recover arm nearly home');
});
t('companion pose: botStrike pose carries drives, zeroed when dry', () => {
  const bot = SC.botStrike();
  bot.startStrike({ hitDelay: 0.1, state: 'surface', side: 'R' });
  let p = bot.step(0.05, { swimming: true, state: 'surface' });
  p = bot.step(0.05, { swimming: true, state: 'surface' }); // end of windup
  assert.ok(p.raise > 0.9 && p.lean < 0 && p.counterK > 0);
  for (let i = 0; i < 3; i++) p = bot.step(0.05, { swimming: true, state: 'surface' });
  assert.ok(p.lean > 0, 'lean drives forward after the hit frame');
  p = bot.step(0.05, { swimming: false });
  assert.equal(p.raise, 0); assert.equal(p.lean, 0); assert.equal(p.counterK, 0);
});
t('botStrike: per-bot water strike lifecycle with kick invariant and deltas', () => {
  const bot = SC.botStrike();
  assert.deepEqual(bot.deltas(), { arm: [0, 0, 0], fore: [0, 0, 0], spine: [0, 0, 0], counter: [0, 0, 0], counterFore: [0, 0, 0], head: [0, 0, 0] });
  assert.equal(bot.startStrike({ hitDelay: 0.1, state: 'tread', side: 'L' }), 'tread-strike');
  let p = bot.step(0.05, { swimming: true, state: 'tread' });
  assert.equal(p.phase, 'windup'); assert.equal(p.kickK, 1);
  for (let i = 0; i < 4; i++) p = bot.step(0.05, { swimming: true, state: 'tread' });
  assert.equal(p.kickK, 1);
  const d = bot.deltas(); assert.ok(d.arm.some(v => v !== 0));
  p = bot.step(0.05, { swimming: false });
  assert.equal(p.active, false);
  assert.deepEqual(bot.deltas().arm, [0, 0, 0]);
});
t('finite guard: bad numbers fail closed, never NaN the rig or wedge a strike', () => {
  const e = SC.swingEnvelope('windup', NaN);
  assert.ok([e.swing, e.coil, e.thru].every(Number.isFinite), 'NaN t01 envelope finite');
  const d = SC.strikeDeltas({ active: true, side: 'R', move: 'surface-strike', thru: NaN, coil: NaN, swing: NaN, raise: NaN, lean: NaN, counterK: NaN, twist: NaN, block: NaN });
  assert.ok([...d.arm, ...d.fore, ...d.spine, ...d.counter, ...d.counterFore, ...d.head].every(Number.isFinite), 'NaN pose deltas finite');
  const sc = SC.create(); sc.startStrike({ hitDelay: Infinity, state: 'surface' });
  let p; for (let i = 0; i < 200; i++) p = sc.step(0.05, { swimming: true, state: 'surface' });
  assert.equal(p.active, false, 'Infinity hitDelay strike ends');
  const bad = SC.create({ blockWindow: Infinity, strikeWindow: NaN, recoverWindow: Infinity, twistMax: NaN, kickHold: NaN });
  bad.startBlock(); bad.startStrike({ hitDelay: 0.18, state: 'surface' });
  for (let i = 0; i < 200; i++) p = bad.step(0.05, { swimming: true, state: 'surface' });
  assert.equal(p.block, 0); assert.equal(p.active, false);
  assert.ok(Number.isFinite(p.twist) && Number.isFinite(p.kickK), 'bad tune pose finite');
});
console.log(`world-swim-combat: ${n} passed`);
