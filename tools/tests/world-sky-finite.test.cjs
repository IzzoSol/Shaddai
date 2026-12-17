'use strict';
/* world-sky-finite.test.cjs — sky clock/shadow/ramp seams fail closed on bad
 * numbers (2026-12-05 realm loop, terrain/water/FPS rotation). The sky drives
 * water time-of-day, fog, exposure and the follow-the-player shadow frustum,
 * so one bad sample must never freeze the day, NaN the sun position, break
 * the shadow map size, or write NaN into a lamp ramp target. Valid paths
 * stay bit-identical.
 * Run: node tools/tests/world-sky-finite.test.cjs */
const assert = require('assert'), path = require('path');
const THREE = require('./_three.cjs');
const S = require(path.join(__dirname, '..', '..', 'public', 'world-sky-v4.js'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 200000);
camera.position.set(10, 50, 20);
const api = S.build({ THREE, scene, camera, renderer: null, dayLengthMin: 24, startTime: 0.5 });
const PP = new THREE.Vector3(10, 5, 20);
api.update(1 / 60, PP);
const sunRef = api.sunLight.position.clone();
const tgtRef = api.sunLight.target.position.clone();

t('finite baseline: sun + target positions finite', () => {
  assert.ok([sunRef.x, sunRef.y, sunRef.z, tgtRef.x, tgtRef.y, tgtRef.z].every(isFinite));
});

// sun direction eases with time each frame, so compare the shadow centre
// (target) within a texel-scale tolerance instead of exact equality.
function centreKept() {
  const d = api.sunLight.target.position.distanceTo(tgtRef);
  return d < 5 && api.sunLight.position.toArray().every(isFinite);
}
api.update(1 / 60, new THREE.Vector3(NaN, NaN, NaN));
t('NaN playerPos keeps last finite shadow centre', () => {
  assert.ok(centreKept(), 'target ' + api.sunLight.target.position.toArray());
});

api.update(1 / 60, new THREE.Vector3(Infinity, 5, -Infinity));
t('Infinity playerPos keeps last finite shadow centre', () => {
  assert.ok(centreKept(), 'target ' + api.sunLight.target.position.toArray());
});

api.setDayLength(Infinity);
t('setDayLength(Infinity) refused — day length stays finite', () => {
  assert.ok(isFinite(api.dayLengthMin) && api.dayLengthMin > 0, 'dayLengthMin ' + api.dayLengthMin);
});
const t0 = api.getTime();
api.update(1, PP);
t('day still advances after refused Infinity day length', () => {
  assert.ok(api.getTime() > t0, 'time ' + t0 + ' -> ' + api.getTime());
});
api.setDayLength(NaN); api.setDayLength(-5); api.setDayLength(0);
t('setDayLength(NaN/negative/zero) refused', () => {
  assert.strictEqual(api.dayLengthMin, 24);
});

api.setShadowMapSize(NaN);
t('setShadowMapSize(NaN) refused — map size stays finite', () => {
  assert.ok(isFinite(api.shadowMapSize) && api.shadowMapSize > 0, 'mapSize ' + api.shadowMapSize);
});
api.setShadowMapSize(Infinity); api.setShadowMapSize(-512); api.setShadowMapSize(0);
t('setShadowMapSize(Infinity/negative/zero) refused', () => {
  assert.ok(isFinite(api.shadowMapSize) && api.shadowMapSize > 0, 'mapSize ' + api.shadowMapSize);
});
api.update(1 / 60, PP);
t('sun position still finite after bad map sizes', () => {
  assert.ok(api.sunLight.position.toArray().every(isFinite));
});

const lamp = { intensity: 1 };
api.addNightRamp(lamp, 'intensity', NaN, Infinity);
t('addNightRamp bad values never write NaN/Infinity', () => {
  assert.ok(isFinite(lamp.intensity), 'intensity ' + lamp.intensity);
});
api.update(1 / 60, PP);
t('ramp target stays finite across updates', () => {
  assert.ok(isFinite(lamp.intensity), 'intensity ' + lamp.intensity);
});

api.update('abc', PP);
t('non-numeric dt reads as frozen frame (clock finite, time finite)', () => {
  assert.ok(isFinite(api.getTime()), 'time ' + api.getTime());
  assert.ok(api.sunLight.position.toArray().every(isFinite));
});
api.update(1 / 60, PP);
t('valid update after bad dt still finite everywhere', () => {
  assert.ok(isFinite(api.getTime()));
  assert.ok(api.sunLight.position.toArray().every(isFinite));
  const u = api.uniforms;
  assert.ok(isFinite(u.uTime.value) && isFinite(u.uSunVis.value), 'uniforms finite');
});

console.log('\nworld-sky-finite: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
