'use strict';
/** tools/tests/harvest-water-sky.test.cjs — Run: node tools/tests/harvest-water-sky.test.cjs */
const path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const ws = require(path.join(ROOT, 'public/harvest/harvest-water-sky.js'));
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + ((e && e.stack) || e)); } }

test('wave height bounded by summed amplitudes', () => {
  const bound = ws.DEFAULT_WAVES.reduce((s, w) => s + w.amplitudeM, 0);
  for (let i = 0; i < 200; i++) {
    const h = ws.waveHeight(i * 0.7, i * 1.3, i * 0.11);
    assert.ok(Math.abs(h) <= bound + 1e-9, 'height ' + h + ' exceeds bound');
  }
});
test('single wave matches analytic sine', () => {
  const waves = [{ dirX: 1, dirZ: 0, wavelengthM: 10, amplitudeM: 0.5, speed: 0 }];
  // speed 0 -> omega 0; height = 0.5*sin(2pi/10 * x); at x=2.5 -> 0.5
  assert.ok(Math.abs(ws.waveHeight(2.5, 99, 123, waves) - 0.5) < 1e-9);
  assert.ok(Math.abs(ws.waveHeight(0, 0, 0, waves)) < 1e-9);
});
test('wave normal is unit length with positive Y', () => {
  for (let i = 0; i < 50; i++) {
    const n = ws.waveNormal(i * 1.7, i * 0.9, i * 0.3);
    assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-9);
    assert.ok(n[1] > 0);
  }
});
test('wave normal agrees with numeric derivative', () => {
  const x = 3.2, z = -1.4, t = 0.7, e = 1e-3;
  const dhx = (ws.waveHeight(x + e, z, t) - ws.waveHeight(x - e, z, t)) / (2 * e);
  const n = ws.waveNormal(x, z, t);
  assert.ok(Math.abs((-n[0] / n[1]) - dhx) < 1e-3);
});
test('buoyancy: calm water (no waves) is flat', () => {
  const b = ws.buoyancy(5, 5, 2, { waves: [] });
  assert.strictEqual(b.height, 0);
  assert.strictEqual(b.pitchRad, 0);
  assert.strictEqual(b.rollRad, 0);
});
test('buoyancy: height equals mean of samples', () => {
  const b = ws.buoyancy(1, 2, 0.5);
  const mean = b.samples.reduce((s, v) => s + v, 0) / b.samples.length;
  assert.ok(Math.abs(b.height - mean) < 1e-12);
});
test('sky palette: noon brighter than midnight', () => {
  const noon = ws.skyPalette(12), night = ws.skyPalette(0);
  assert.ok(noon.sunIntensity > night.sunIntensity);
  assert.ok(noon.ambient > night.ambient);
});
test('sky palette: dawn horizon is warm', () => {
  const dawn = ws.skyPalette(6);
  assert.ok(dawn.horizon[0] > dawn.horizon[2], 'red channel dominates at dawn');
});
test('sky palette: wraps past 24h and interpolates', () => {
  assert.deepStrictEqual(ws.skyPalette(24), ws.skyPalette(0));
  const mid = ws.skyPalette(9);
  const a = ws.skyPalette(6), b = ws.skyPalette(12);
  assert.ok(Math.abs(mid.sunIntensity - (a.sunIntensity + b.sunIntensity) / 2) < 1e-9);
});
test('sun position: day flag and noon peak', () => {
  assert.strictEqual(ws.sunPosition(12).isDay, true);
  assert.strictEqual(ws.sunPosition(0).isDay, false);
  assert.ok(ws.sunPosition(12).elevationRad > ws.sunPosition(8).elevationRad);
  assert.strictEqual(ws.sunPosition(0).elevationRad, 0);
});
test('sky gradient: horizon at t=0, zenith at t=1', () => {
  const p = ws.skyPalette(12);
  assert.deepStrictEqual(ws.skyGradient(12, 0), p.horizon);
  const top = ws.skyGradient(12, 1);
  top.forEach((c, i) => assert.ok(Math.abs(c - p.zenith[i]) < 1e-9));
});

console.log(`\nharvest-water-sky: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
