/* world-water-api-finite.test.cjs — water runtime API seams fail closed
 * (2026-12-05 terrain/water/FPS rotation). Build, position, sun-vector and
 * NaN/Infinity-time guards already landed; the remaining seams must hold the
 * same contract: huge-but-finite times must not overflow wave/tide phases to
 * NaN heights, normals or currents; string/boolean/object numbers must not
 * coerce through global isFinite into time, tide, position or depth state;
 * prototype-named tide presets and non-string quality names must fall back
 * instead of poisoning state or throwing. Valid numeric paths are unchanged.
 * Run: node tools/tests/world-water-api-finite.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require('./_three.cjs');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

global.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../../public/world-water.js'), 'utf8'), { filename: 'world-water.js' });
const PM = 7 / 1.8;
const goodHeight = (x, z) => (Math.hypot(x, z) < 80 * PM ? -4 * PM : 2 * PM);

function buildLake() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  camera.position.set(0, 30 * PM, 120 * PM);
  const renderer = { capabilities: { getMaxAnisotropy: () => 4 } };
  return window.buildWorldWater({
    THREE, scene, camera, renderer, heightAt: goodHeight,
    bodies: [{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32 }]
  });
}
const finiteSample = (s) => s && Number.isFinite(s.height) && s.normal.every(Number.isFinite) && Number.isFinite(s.depth);
const finiteCurrent = (c) => c && [c.vx, c.vy, c.vz].every(Number.isFinite);
const finiteTide = (ts) => ts && Number.isFinite(ts.levelM) && Number.isFinite(ts.phase) && Number.isFinite(ts.ampM) && Number.isFinite(ts.periodS);

t('valid numeric paths still drive heights, tide, presets, quality and sun (control)', () => {
  const w = buildLake();
  w.update(3.25, 0);
  assert.ok(Number.isFinite(w.waterHeightAt(0, 0, 3.25)), 'valid height finite');
  assert.ok(finiteSample(w.waterSampleAt(0, 0, 3.25)), 'valid sample finite');
  assert.ok(finiteCurrent(w.currentAt(0, 0, 3.25, 0.3)), 'valid current finite');
  const ts = w.tideStateAt(75);
  assert.strictEqual(ts.ampM, 0.3); assert.strictEqual(ts.periodS, 300); assert.strictEqual(ts.phase, 0.25);
  assert.ok(Math.abs(w.tideAt(75) - 0.3 * PM) < 1e-12, 'valid tide height exact');
  assert.strictEqual(w.setTidePreset('calm'), true, 'valid preset applies');
  assert.strictEqual(w.tideStateAt(0).ampM, 0.15); assert.strictEqual(w.tideStateAt(0).periodS, 420);
  assert.strictEqual(w.setTidePreset('normal'), true, 'normal preset restores');
  assert.strictEqual(w.setQuality('low').name, 'LOW', 'valid quality applies');
  assert.strictEqual(w.setQuality('MEDIUM').name, 'MEDIUM', 'quality restores');
  const d = window.buildWorldWater.sunDirectionForTime(0.5);
  assert.ok(d.every(Number.isFinite) && Math.abs(Math.hypot(d[0], d[1], d[2]) - 1) < 1e-12, 'valid sun direction unit');
  w.dispose();
});

t('huge finite times keep heights, samples, currents and tide finite (no phase overflow)', () => {
  const w = buildLake();
  w.update(3.25, 0);
  for (const tHuge of [1e308, -1e308, Number.MAX_VALUE]) {
    assert.ok(Number.isFinite(w.waterHeightAt(0, 0, tHuge)), 'height finite at t=' + tHuge + ', got ' + w.waterHeightAt(0, 0, tHuge));
    assert.ok(finiteSample(w.waterSampleAt(0, 0, tHuge)), 'sample finite at t=' + tHuge);
    assert.ok(finiteCurrent(w.currentAt(0, 0, tHuge, 0.3)), 'current finite at t=' + tHuge);
    assert.ok(Number.isFinite(w.tideAt(tHuge)), 'tideAt finite at t=' + tHuge + ', got ' + w.tideAt(tHuge));
    assert.ok(finiteTide(w.tideStateAt(tHuge)), 'tideStateAt finite at t=' + tHuge);
  }
  w.dispose();
});

t('update(huge finite t) keeps mesh Y and default-time heights finite', () => {
  const w = buildLake();
  w.update(3.25, 0);
  const hRef = w.waterHeightAt(0, 0, 3.25);
  w.update(1e308, 0);
  const ys = []; w.group.traverse(o => { if (o.isMesh) ys.push(o.position.y); });
  assert.ok(ys.length > 0 && ys.every(Number.isFinite), 'mesh Y finite after update(1e308), got ' + ys[0]);
  assert.ok(Number.isFinite(w.waterHeightAt(0, 0)), 'default-time height finite after update(1e308)');
  w.update(3.25, 0);
  assert.strictEqual(w.waterHeightAt(0, 0), hRef, 'valid update restores the reference height exactly');
  w.dispose();
});

t('string/boolean/object times fail closed to the last finite time (no coercion)', () => {
  const w = buildLake();
  w.update(3.25, 0);
  const hRef = w.waterHeightAt(0, 0, 3.25), tideRef = w.tideAt(3.25);
  for (const bad of ['9', true, [9], { valueOf: () => 9 }]) {
    assert.strictEqual(w.waterHeightAt(0, 0, bad), hRef, 'height falls back for t=' + String(bad));
    assert.strictEqual(w.tideAt(bad), tideRef, 'tide falls back for t=' + String(bad));
  }
  w.update('9', 0);
  assert.strictEqual(w.uniforms.uTime.value, 3.25, 'string update keeps the numeric clock, got ' + JSON.stringify(w.uniforms.uTime.value));
  assert.strictEqual(w.waterHeightAt(0, 0), hRef, 'string update keeps the reference height');
  w.dispose();
});

t('time-of-day and sunDirectionForTime reject coerced phases and survive huge phases', () => {
  const w = buildLake();
  w.setTimeOfDay(0.42);
  const sunRef = w.uniforms.uSunDir.value.toArray();
  w.setTimeOfDay('0.5');
  assert.deepStrictEqual(w.uniforms.uSunDir.value.toArray(), sunRef, 'string phase keeps the last sun');
  assert.deepStrictEqual(window.buildWorldWater.sunDirectionForTime('0.5'), window.buildWorldWater.sunDirectionForTime(0.42), 'string phase reads as the guarded default phase');
  for (const f of [1e308, -1e308]) {
    const d = window.buildWorldWater.sunDirectionForTime(f);
    assert.ok(d.every(Number.isFinite) && Math.abs(Math.hypot(d[0], d[1], d[2]) - 1) < 1e-12, 'huge phase finite unit, got ' + d);
  }
  w.dispose();
});

t('non-numeric and huge positions read as off-water, never coerced to the origin', () => {
  const w = buildLake();
  w.update(3.25, 0);
  const hRef = w.waterHeightAt(0, 0, 3.25);
  for (const [x, z] of [['0', 0], [null, 0], [true, 0], [0, '0'], [1e308, 0], [Number.MAX_VALUE, Number.MAX_VALUE]]) {
    assert.strictEqual(w.waterHeightAt(x, z, 3.25), null, 'height null at ' + String(x) + ',' + String(z));
    assert.strictEqual(w.waterSampleAt(x, z, 3.25), null, 'sample null at ' + String(x) + ',' + String(z));
    assert.strictEqual(w.currentAt(x, z, 3.25, 0.3), null, 'current null at ' + String(x) + ',' + String(z));
    assert.strictEqual(w.isWater(x, z), false, 'isWater false at ' + String(x) + ',' + String(z));
  }
  assert.strictEqual(w.waterHeightAt(0, 0, 3.25), hRef, 'valid height unchanged');
  w.dispose();
});

t('setTide rejects string numbers instead of storing them as tide state', () => {
  const w = buildLake();
  w.setTide('0.5', '240');
  const ts = w.tideStateAt(75);
  assert.strictEqual(ts.ampM, 0.3, 'string amp keeps prior amp, got ' + JSON.stringify(ts.ampM));
  assert.strictEqual(ts.periodS, 300, 'string period keeps prior period, got ' + JSON.stringify(ts.periodS));
  w.setTide(0.5, 240);
  assert.strictEqual(w.tideStateAt(60).ampM, 0.5, 'valid amp still applies');
  assert.strictEqual(w.tideStateAt(60).periodS, 240, 'valid period still applies');
  w.setTide(0.3, 300);
  w.dispose();
});

t('setTide rejects amplitudes whose game-unit tide overflows (prior tide kept)', () => {
  const w = buildLake();
  for (const amp of [1e308, -1e308]) {
    w.setTide(amp, 300);
    assert.strictEqual(w.tideStateAt(75).ampM, 0.3, 'overflowing amp ' + amp + ' keeps prior amp');
    assert.ok(Number.isFinite(w.tideAt(75)), 'tideAt finite after amp ' + amp + ', got ' + w.tideAt(75));
    assert.ok(Number.isFinite(w.waterHeightAt(0, 0, 75)), 'height finite after amp ' + amp);
  }
  w.dispose();
});

t('extreme tide periods keep phase and heights finite', () => {
  const w = buildLake();
  w.setTide(0.3, 5e-324);
  assert.ok(finiteTide(w.tideStateAt(1)), 'subnormal period state finite, got ' + JSON.stringify(w.tideStateAt(1)));
  assert.ok(Number.isFinite(w.tideAt(1)), 'subnormal period tideAt finite, got ' + w.tideAt(1));
  assert.ok(Number.isFinite(w.waterHeightAt(0, 0, 1)), 'subnormal period height finite');
  w.setTide(0.3, 1e-300);
  assert.ok(Number.isFinite(w.tideAt(1e9)), 'tiny period tideAt finite at t=1e9, got ' + w.tideAt(1e9));
  assert.ok(finiteTide(w.tideStateAt(1e9)), 'tiny period state finite at t=1e9');
  w.setTide(0.3, 300);
  assert.ok(Math.abs(w.tideAt(75) - 0.3 * PM) < 1e-12, 'standard tide restored exactly');
  w.dispose();
});

t('prototype-named tide presets fail closed instead of poisoning the tide', () => {
  const w = buildLake();
  for (const name of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    assert.strictEqual(w.setTidePreset(name), false, 'preset ' + name + ' refused');
    const ts = w.tideStateAt(75);
    assert.strictEqual(ts.ampM, 0.3, 'preset ' + name + ' keeps amp');
    assert.strictEqual(ts.periodS, 300, 'preset ' + name + ' keeps period');
    assert.ok(Number.isFinite(w.tideAt(75)), 'preset ' + name + ' keeps tide finite');
    assert.ok(Number.isFinite(w.waterHeightAt(0, 0, 75)), 'preset ' + name + ' keeps height finite');
  }
  assert.strictEqual(w.setTidePreset('calm'), true, 'valid preset still applies');
  w.setTidePreset('normal');
  w.dispose();
});

t('setQuality falls back to MEDIUM for non-string names instead of throwing or coercing', () => {
  const w = buildLake();
  assert.strictEqual(w.setQuality(Object.create(null)).name, 'MEDIUM', 'null-prototype name falls back');
  assert.strictEqual(w.setQuality({ toString: () => 'LOW' }).name, 'MEDIUM', 'object name does not coerce to LOW');
  assert.strictEqual(window.buildWorldWater.qualityProfile(123).name, 'MEDIUM', 'numeric name falls back');
  assert.strictEqual(w.setQuality('low').name, 'LOW', 'valid string tier still applies');
  w.setQuality('MEDIUM');
  w.dispose();
});

t('currentAt depth accepts numbers only; bad depth reads as the surface', () => {
  const w = buildLake();
  w.update(3.25, 0);
  const surf = w.currentAt(0, 0, 3.25, 0);
  assert.ok(finiteCurrent(surf), 'surface current finite');
  assert.deepStrictEqual(w.currentAt(0, 0, 3.25, '8'), surf, 'string depth reads as surface, not coerced deep');
  assert.deepStrictEqual(w.currentAt(0, 0, 3.25, null), surf, 'null depth reads as surface');
  const deep = w.currentAt(0, 0, 3.25, 8);
  assert.ok(Math.hypot(deep.vx, deep.vz) < Math.hypot(surf.vx, surf.vz), 'numeric depth still decays the current');
  assert.deepStrictEqual(w.currentAt(0, 0, 3.25, Infinity), { vx: 0, vy: 0, vz: 0 }, 'infinite numeric depth stays the finite zero limit');
  w.dispose();
});

t('river sampling rejects coerced positions; valid river height unchanged', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  camera.position.set(0, 30 * PM, 120 * PM);
  const renderer = { capabilities: { getMaxAnisotropy: () => 4 } };
  const w = window.buildWorldWater({
    THREE, scene, camera, renderer, heightAt: () => -4 * PM,
    bodies: [{ type: 'river', path: [[-50 * PM, 0], [50 * PM, 0]], width: 20 * PM, level: 0 }]
  });
  assert.strictEqual(w.waterHeightAt(0, 0, 1.5), 0, 'valid river height is the level');
  assert.strictEqual(w.isWater(0, 0), true, 'valid river position is water');
  for (const [x, z] of [['0', 0], [null, 0]]) {
    assert.strictEqual(w.waterHeightAt(x, z, 1.5), null, 'river height null at ' + String(x) + ',' + String(z));
    assert.strictEqual(w.isWater(x, z), false, 'river isWater false at ' + String(x) + ',' + String(z));
  }
  assert.strictEqual(w.waterHeightAt(0, 0, 1e308), 0, 'river height finite at huge t');
  w.dispose();
});

console.log('\nworld-water-api-finite: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
