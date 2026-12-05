'use strict';
/**
 * tools/tests/harvest-combat-anim.test.cjs — Shaddai original combat-animation
 * timing + VFX recipe helpers in public/harvest/harvest-combat-anim.js.
 * Run: node tools/tests/harvest-combat-anim.test.cjs < /dev/null
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const MODULE_PATH = path.join(ROOT, 'public/harvest/harvest-combat-anim.js');
const api = require(MODULE_PATH);

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); }
}
function near(actual, expected, eps = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${actual} to be within ${eps} of ${expected}`);
}

test('browser build exposes the same API on window', () => {
  const sandbox = { window: {} };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(MODULE_PATH, 'utf8'), sandbox, { filename: 'harvest-combat-anim.js' });
  assert.strictEqual(typeof sandbox.window.SHarvestCombatAnim.makeMove, 'function');
  assert.strictEqual(typeof sandbox.window.SHarvestCombatAnim.vfxRecipe, 'function');
});

test('makeMove defaults stay finite when optional fields are omitted', () => {
  const move = api.makeMove({ id: 'jab', startup: 0.1, active: 0.12, recovery: 0.2 });
  assert.strictEqual(move.contactAt, 0.35);
  assert.strictEqual(move.cancelFrom, 1);
  assert.strictEqual(move.hitStop, 0.05);
  near(move.total, 0.42);
  near(move.contactTime, 0.142);
  near(move.hitTime, 0.142);
  assert.ok(Object.values(move).every((v) => typeof v !== 'number' || Number.isFinite(v)));
});

test('phase boundaries and progress follow startup, active, recovery', () => {
  const move = api.makeMove({ startup: 0.2, active: 0.1, recovery: 0.3 });
  assert.strictEqual(api.phaseAt(move, -0.01), 'idle');
  assert.strictEqual(api.phaseAt(move, 0), 'startup');
  assert.strictEqual(api.phaseAt(move, 0.2), 'active');
  assert.strictEqual(api.phaseAt(move, 0.3), 'recovery');
  assert.strictEqual(api.phaseAt(move, 0.6), 'done');
  near(api.phaseProgress(move, 0.1), 0.5);
  near(api.phaseProgress(move, 0.25), 0.5);
  near(api.phaseProgress(move, 0.45), 0.5);
});

test('travel time delays the landed hit until arrival', () => {
  const move = api.makeMove({ startup: 0.3, active: 0.1, recovery: 0.2, contactAt: 0.5, travel: 0.45 });
  near(move.contactTime, 0.35);
  near(move.hitTime, 0.8);
  assert.ok(move.hitTime > move.contactTime);
});

test('telegraph is clamped to anticipation and readable before active', () => {
  const move = api.makeMove({ startup: 0.4, active: 0.1, recovery: 0.2, telegraph: 0.9 });
  assert.strictEqual(move.telegraph, 0.4);
  assert.strictEqual(api.isTelegraphing(move, 0.05), true);
  assert.strictEqual(api.isTelegraphing(move, 0.45), true);
  assert.strictEqual(api.isTelegraphing(move, 0.5), false);
});

test('cancel opens only in late recovery, never during active', () => {
  const move = api.makeMove({ startup: 0.1, active: 0.1, recovery: 0.4, cancelFrom: 0.6 });
  assert.strictEqual(api.canCancel(move, 0.15), false);
  assert.strictEqual(api.canCancel(move, 0.4), false);
  assert.strictEqual(api.canCancel(move, 0.45), true);
});

test('swing pulls back in anticipation, strikes to extension, then settles', () => {
  const move = api.makeMove({ startup: 0.2, active: 0.1, recovery: 0.3 });
  near(api.swingAmount(move, 0.2), -0.25);
  near(api.swingAmount(move, 0.3), 1);
  assert.ok(api.swingAmount(move, 0.45) > 0.5);
  near(api.swingAmount(move, 0.6), 0);
});

test('kinetic chain orders hips, chest, arm, then weapon', () => {
  const chain = api.kineticChain(api.makeMove({ startup: 0.32, active: 0.16, recovery: 0.5 }));
  assert.strictEqual(chain.hips, 0);
  assert.ok(chain.chest > chain.hips);
  assert.ok(chain.arm > chain.chest);
  assert.ok(chain.weapon > chain.arm);
});

test('hit-stop freezes combat time, counts down in real time, then resumes', () => {
  const clock = api.makeClock();
  near(clock.tick(0.1), 0.1);
  clock.hitStop(0.05);
  assert.strictEqual(clock.frozen, true);
  near(clock.tick(0.02), 0);
  near(clock.now(), 0.1);
  near(clock.tick(0.04), 0.01);
  near(clock.now(), 0.11);
  assert.strictEqual(clock.frozen, false);
});

test('clock scale and ramp change combat dt deterministically', () => {
  const clock = api.makeClock();
  clock.setScale(0.5);
  near(clock.tick(0.1), 0.05);
  clock.rampScale(1, 0.2);
  near(clock.tick(0.1), 0.075);
  near(clock.scale, 0.75);
  near(clock.tick(0.1), 0.1);
  near(clock.scale, 1);
});

test('hits are staggered along the arc and consumed exactly once', () => {
  const move = api.makeMove({ id: 'sweep', startup: 0.2, active: 0.2, recovery: 0.2, contactAt: 0.5, travel: 0.1 });
  const schedule = api.scheduleHits(move, 10, [
    { id: 'far', arc: 1 },
    { id: 'near', arc: 0 },
    { id: 'mid', arc: 0.5, reaction: 'knockback' }
  ]);
  assert.deepStrictEqual(schedule.map((h) => h.id), ['near', 'mid', 'far']);
  near(schedule[0].at, 10.4);
  near(schedule[1].at, 10.48);
  near(schedule[2].at, 10.56);
  assert.strictEqual(schedule[0].contactId, 'sweep:near:10');
  const first = api.takeDueHits(schedule, 10.48);
  assert.deepStrictEqual(first.due.map((h) => h.id), ['near', 'mid']);
  assert.deepStrictEqual(first.pending.map((h) => h.id), ['far']);
  const second = api.takeDueHits(first.pending, 10.48);
  assert.deepStrictEqual(second.due, []);
});

test('VFX recipes layer telegraph, trail, core, debris, dust, mark, light, reaction', () => {
  const recipe = api.vfxRecipe('fire', 'projectile');
  assert.deepStrictEqual(recipe.layers.map((l) => l.name), [
    'telegraph', 'trail', 'core', 'debris', 'dust', 'mark', 'light', 'reaction'
  ]);
  assert.strictEqual(recipe.layers.find((l) => l.name === 'dust').blend, 'over');
  assert.strictEqual(recipe.layers.find((l) => l.name === 'mark').mark, 'scorch');
  assert.ok(recipe.totalBudget <= 160);
  assert.strictEqual(recipe.flashLimitPerSec, 3);
  assert.ok(Object.isFrozen(recipe.palette.core));
});

test('element recipes carry the harvested rendering rules as data', () => {
  assert.match(api.vfxRecipe('fire', 'impact').palette.note, /buoyancy/);
  assert.match(api.vfxRecipe('ice', 'impact').palette.note, /arrival time/);
  assert.match(api.vfxRecipe('bolt', 'impact').palette.note, /30-90ms/);
  assert.match(api.vfxRecipe('water', 'impact').palette.note, /path length/);
  assert.strictEqual(api.vfxRecipe('unknown', 'unknown').element, 'arcane');
  assert.strictEqual(api.vfxRecipe('unknown', 'unknown').kind, 'impact');
});

test('audit gives a complete readable skill a 10', () => {
  const audit = api.auditSkill({
    enemy: true,
    element: 'ice',
    kind: 'projectile',
    move: { startup: 0.4, active: 0.1, recovery: 0.3, travel: 0.25, telegraph: 0.3 }
  });
  assert.strictEqual(audit.score, 10);
  assert.deepStrictEqual(audit.fixes, []);
});

test('audit flags missing enemy telegraph and borrowed schedules', () => {
  const noTelegraph = api.auditSkill({
    enemy: true,
    move: { startup: 0.2, active: 0.1, recovery: 0.2, telegraph: 0.1 }
  });
  assert.strictEqual(noTelegraph.score, 8.5);
  assert.ok(noTelegraph.fixes.some((f) => /telegraph/.test(f)));

  const borrowed = api.auditSkill({
    borrowedFrom: 'other-skill',
    move: { startup: 0.2, active: 0.1, recovery: 0.2 }
  });
  assert.strictEqual(borrowed.score, 8);
  assert.ok(borrowed.fixes.some((f) => /own startup/.test(f)));
});

test('audit flags missing reaction, excess budget, and unsafe flashes', () => {
  const audit = api.auditSkill({
    move: { startup: 0.2, active: 0.1, recovery: 0.2 },
    recipe: { layers: [], totalBudget: 999, flashLimitPerSec: 9 }
  });
  assert.strictEqual(audit.score, 7);
  assert.strictEqual(audit.fixes.length, 3);
});

test('clampPose keeps strike poses inside rig-safety limits', () => {
  const result = api.clampPose({
    elbowFlexDeg: 15,
    striking: true,
    phaseProgress: 0.5,
    wristBendDeg: 80,
    wristRollDeg: -80,
    forearmRollDeg: 80,
    upperArmRollDeg: -80,
    raiseDeg: 140,
    bladeOffForearmDeg: 5,
    contactReach: 0.2
  });
  assert.strictEqual(result.pose.elbowFlexDeg, 20);
  assert.strictEqual(result.pose.wristBendDeg, 50);
  assert.strictEqual(result.pose.wristRollDeg, -45);
  assert.strictEqual(result.pose.forearmRollDeg, 52);
  assert.strictEqual(result.pose.upperArmRollDeg, -52);
  assert.strictEqual(result.pose.raiseDeg, 105);
  assert.strictEqual(result.pose.bladeOffForearmDeg, 25);
  assert.strictEqual(result.pose.contactReach, 0.6);
  assert.ok(result.flags.includes('striking-elbow'));
  assert.ok(result.flags.includes('contact-reach'));
});

console.log(`\nharvest-combat-anim: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
