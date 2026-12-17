'use strict';
/** tools/tests/harvest-integration.test.cjs — proves each harvest family is
 * wired into a runnable tool/skill/workflow surface (lane-07 integration).
 * Run: node tools/tests/harvest-integration.test.cjs */
const { spawnSync } = require('child_process'), path = require('path'), fs = require('fs'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
let pass = 0, fail = 0;
const HAS_MESHOPT = (() => { try { require.resolve('meshoptimizer', { paths: [ROOT, path.join(ROOT, 'tools', 'ual')] }); return true; } catch { return false; } })();
const HAS_SKILLS = fs.existsSync(path.join(ROOT, '..', 'custom-skills', 'realm-rig-audit'));
function test(name, fn) {
  if (!HAS_MESHOPT && /rig-audit|character-roster|harvest-workflow/.test(name)) { console.log('  SKIP ' + name + ' (meshoptimizer missing; npm ci in tools/ual)'); return; }
  if (!HAS_SKILLS && /skill-package/.test(name)) { console.log('  SKIP ' + name + ' (custom-skills sibling absent in this checkout)'); return; }
  try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }
function run(args) {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.strictEqual(r.status, 0, args.join(' ') + ' exit ' + r.status + ' ' + (r.stderr || '').slice(0, 300));
  return JSON.parse(r.stdout);
}
test('family-02 rig-audit tool gates all 15 shipped characters', () => {
  const r = run(['tools/harvest/rig-audit.cjs']);
  assert.strictEqual(r.audited, 15); assert.strictEqual(r.failed, 0);
  assert.ok(r.results.every((x) => x.joints === 24 && x.vertices > 1000));
});
test('family-03 combat-audit tool scores the council move set', () => {
  const r = run(['tools/harvest/combat-audit.cjs']);
  assert.strictEqual(r.audited, 3); assert.strictEqual(r.failed, 0);
  assert.ok(r.results.every((x) => x.score >= 8.5 && x.hitTime >= x.contactTime));
});
test('family-04 vehicle-forge tool generates 7 valid class variants', () => {
  const r = run(['tools/harvest/vehicle-forge.cjs', '42', '7']);
  assert.strictEqual(r.generated, 7); assert.strictEqual(r.failed, 0);
  assert.ok(r.results.every((x) => x.valid && x.tris > 0));
});
test('family-05 building-compose tool composes the civic hall', () => {
  const r = run(['tools/harvest/building-compose.cjs']);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.parts, 354); assert.strictEqual(r.windows, 149);
  assert.ok(r.tiers > 0 && r.boxes > 0 && r.drawGroups <= 16);
});
test('family-01 character-roster tool validates all 15 shipped bodies', () => {
  const r = run(['tools/harvest/character-roster.cjs']);
  assert.strictEqual(r.roster, 15); assert.strictEqual(r.ok, true);
  assert.ok(r.results.every((x) => x.heightM > 1 && x.heightM < 2.5 && x.turnaroundShots === 8));
});
test('family-06 world-author tool proves spacing, path and zones', () => {
  const r = run(['tools/harvest/world-author.cjs']);
  assert.strictEqual(r.placed, 40); assert.strictEqual(r.complete, true);
  assert.ok(r.minPairDist >= 4 && r.avoidOk && r.zones.ok && r.path.stations >= 10);
});
test('family-07 material-bind tool binds all civic-hall slots', () => {
  const r = run(['tools/harvest/material-bind.cjs']);
  assert.strictEqual(r.slots, 5); assert.strictEqual(r.bound, true); assert.strictEqual(r.failed, 0);
  assert.ok(r.results.every((x) => x.valid && x.params));
});
test('family-08 water-sky tool samples noon state with invariants', () => {
  const r = run(['tools/harvest/water-sky.cjs']);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.boundOk, true); assert.strictEqual(r.normalOk, true);
  assert.strictEqual(r.sun.isDay, true); assert.ok(Number.isFinite(r.buoyancy.height));
});
test('family-09 perf-budget tool audits the harvest sample under mobile caps', () => {
  const r = run(['tools/harvest/perf-budget.cjs']);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.profile, 'mobile');
  assert.ok(Object.values(r.metrics).every((m) => m.status === 'ok' || m.status === 'near'));
  assert.strictEqual(r.lodLadder.length, 4);
});
test('bit light-inventory tool audits motivated lights and portrait rig', () => {
  const r = run(['tools/harvest/light-inventory.cjs']);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.failed, 0); assert.strictEqual(r.count, 6);
  assert.strictEqual(r.portrait.ok, true); assert.strictEqual(r.portrait.lights, 4);
});
test('bit level-reachability tool proves all sample zones reachable', () => {
  const r = run(['tools/harvest/level-reachability.cjs']);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.failed, 0);
  assert.strictEqual(r.zones, 6); assert.strictEqual(r.reachable.length, 6); assert.strictEqual(r.unreachable.length, 0);
  assert.strictEqual(r.guidance.ok, true);
});
test('family-10 skill-package-check gates all 13 harvest skills', () => {
  const dirs = ['realm-rig-audit', 'realm-combat-timing', 'realm-vehicle-forge', 'realm-modular-buildings', 'realm-skill-packaging', 'realm-asset-harvest',
    'realm-character-roster', 'realm-world-authoring', 'realm-material-binding', 'realm-water-sky', 'realm-perf-budget',
    'realm-light-inventory', 'realm-level-reachability']
    .map((n) => path.join(ROOT, '..', 'custom-skills', n));
  const r = run(['tools/harvest/skill-package-check.cjs', ...dirs]);
  assert.strictEqual(r.skills, 13); assert.strictEqual(r.failed, 0);
  assert.ok(r.results.every((x) => x.passed === x.total));
});
test('harvest-workflow runs all 12 wired steps green', () => {
  const r = run(['tools/harvest/harvest-workflow.cjs']);
  assert.strictEqual(r.steps, 12); assert.strictEqual(r.failed, 0);
  assert.ok(r.results.every((x) => x.ok && x.report));
});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
