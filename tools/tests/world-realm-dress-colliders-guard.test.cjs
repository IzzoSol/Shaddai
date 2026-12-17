'use strict';
/**
 * tools/tests/world-realm-dress-colliders-guard.test.cjs — Pass 14 (2026-11-28).
 * Regression guard for the dress data path: realm-dress-v1.json landmark col values
 * (Pass 12: arctic 34, desert 30.2, ocean 31, void 32, volcano 39.3) must never regress
 * toward the stale Blender dress_col r12. Fails if shipped data drifts from the measured
 * doorway-safe radii, if a simulated r12 re-export is not detected/repaired, if the Python
 * export measurement (tools/dress_landmark_col.py) disagrees with the shipped data, or if
 * tools/blender_dress.py loses its measured override. Complements
 * world-realm-landmark-colliders.test.cjs (data pin) by guarding the generators.
 * Run: node tools/tests/world-realm-dress-colliders-guard.test.cjs
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const assert = require('assert');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const FIX = path.join(ROOT, 'tools', 'fix-dress-landmark-colliders.cjs');
const { measure, expectedCol, fixText } = require(FIX);
let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}
const md5 = t => crypto.createHash('md5').update(t).digest('hex');
const WANT = { arctic: 34, desert: 30.2, ocean: 31, void: 32, volcano: 39.3 };
const dressPath = path.join(ROOT, 'public', 'assets', 'world', 'realm-dress-v1.json');
const dressText = fs.readFileSync(dressPath, 'utf8');
const dress = JSON.parse(dressText);
const landmarks = [];
Object.entries(dress.realms).forEach(([realm, items]) => items.forEach(it => {
  if (/realm_landmarks/.test(it.file)) landmarks.push({ realm, ...it });
}));

test('shipped dress data: 5 landmarks at measured doorway-safe radii (margins >=2m)', () => {
  assert.strictEqual(landmarks.length, 5);
  landmarks.forEach(it => {
    const e = expectedCol(measure(it.realm), it.h);
    assert.strictEqual(it.col, e.col, it.realm + ' col ' + it.col + ' != measured ' + e.col);
    assert.strictEqual(it.col, WANT[it.realm], it.realm + ' col drifted from Pass 12 value');
    assert.ok(e.margin >= 2, it.realm + ' doorway margin ' + e.margin.toFixed(2));
  });
  const r = spawnSync(process.execPath, [FIX, '--check'], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, 'fix --check on shipped data: ' + (r.stderr || r.stdout));
});

test('simulated Blender re-export (r12) is detected and repaired to the shipped file', () => {
  let cur = '';
  const regressed = dressText.split('\n').map(l => {
    const f = l.match(/"file":\s*"([^"]+)"/); if (f) cur = f[1];
    if (/realm_landmarks/.test(cur)) l = l.replace(/("col":\s*)[0-9.]+/, '$112');
    return l;
  }).join('\n');
  assert.notStrictEqual(md5(regressed), md5(dressText));
  const { text: fixed, changes } = fixText(regressed);
  assert.strictEqual(changes.length, 5);
  changes.forEach(c => {
    assert.strictEqual(c.before, 12, c.realm + ' simulated before');
    assert.strictEqual(c.after, WANT[c.realm], c.realm + ' repaired value');
    assert.ok(c.margin >= 2, c.realm + ' repaired margin ' + c.margin.toFixed(2));
  });
  assert.strictEqual(md5(fixed), md5(dressText), 'repair must restore the shipped bytes exactly');
  assert.strictEqual(fixText(fixed).text, fixed, 'repair must be idempotent');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pass14-guard-'));
  const tmp = path.join(dir, 'realm-dress-v1.json');
  fs.writeFileSync(tmp, regressed);
  const chk = spawnSync(process.execPath, [FIX, '--file', tmp, '--check'], { encoding: 'utf8' });
  assert.strictEqual(chk.status, 1, 'CLI --check must fail on regressed data');
  const rep = spawnSync(process.execPath, [FIX, '--file', tmp], { encoding: 'utf8' });
  assert.strictEqual(rep.status, 0, 'CLI repair: ' + (rep.stderr || rep.stdout));
  assert.strictEqual(md5(fs.readFileSync(tmp, 'utf8')), md5(dressText));
});

test('Python export measurement agrees with shipped dress radii', () => {
  landmarks.forEach(it => {
    const glb = path.join(ROOT, 'public', 'assets', 'kits', 'shaddai_realm_landmarks_' + it.realm + '_v01.glb');
    const r = spawnSync('python3', [path.join(ROOT, 'tools', 'dress_landmark_col.py'), glb, String(it.h)], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, 'python3 dress_landmark_col ' + it.realm + ': ' + (r.stderr || 'spawn failed — python3 required'));
    assert.strictEqual(parseFloat(r.stdout.trim()), it.col, it.realm + ' python col ' + r.stdout.trim() + ' != shipped ' + it.col);
  });
});

test('Blender exporter measures landmark col (stale dress_col cannot revert Pass 12)', () => {
  const py = fs.readFileSync(path.join(ROOT, 'tools', 'blender_dress.py'), 'utf8');
  assert.ok(py.includes('from dress_landmark_col import landmark_col'), 'exporter must import the measured helper');
  assert.ok(py.includes('_measured_landmark_col(_file, _h) if "realm_landmarks" in _file'), 'dress_export must override landmark col');
  assert.ok(py.includes('refusing to export landmark col from stale dress_col props'), 'exporter must fail closed without the helper');
  assert.ok(!py.includes('"col": round(float(e.get("dress_col", 0)), 2)}'), 'unconditional dress_col export must be gone');
});

test('towns generator output agrees with the same measurement', () => {
  const towns = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'world', 'realm-towns-v2.json'), 'utf8'));
  let n = 0;
  towns.towns.forEach(tw => tw.items.forEach(it => {
    if (!/realm_landmarks/.test(it.file)) return; n++;
    const e = expectedCol(measure(tw.realm), it.h);
    assert.strictEqual(it.col, e.col, tw.realm + ' town col ' + it.col + ' != ' + e.col);
    assert.ok(e.margin >= 2, tw.realm + ' town margin ' + e.margin.toFixed(2));
  }));
  assert.strictEqual(n, 5);
});

console.log(pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
