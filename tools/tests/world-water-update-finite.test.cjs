/* world-water-update-finite.test.cjs — water update() sun seams fail closed
 * (2026-12-04 stores+boats/water rotation): a NaN/Infinity/zero sun sample —
 * Vector3 sun or DirectionalLight position/target — must never poison the
 * shared uSunDir uniform (the shader normalizes it every pixel, so one bad
 * sample blacks/NaNs the whole water surface). The last finite direction is
 * kept; valid sun paths are bit-identical.
 * Run: node tools/tests/world-water-update-finite.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require('./_three.cjs');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

global.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../../public/world-water.js'), 'utf8'), { filename: 'world-water.js' });
const PM = 7 / 1.8;
const goodHeight = (x, z) => (Math.hypot(x, z) < 80 * PM ? -4 * PM : 2 * PM);

function build(extra) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  camera.position.set(0, 30 * PM, 120 * PM);
  const renderer = { capabilities: { getMaxAnisotropy: () => 4 } };
  const w = window.buildWorldWater(Object.assign({ THREE, scene, camera, renderer, heightAt: goodHeight, bodies: [{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32 }] }, extra || {}));
  return { w, scene };
}
const sunDir = (w) => w.uniforms.uSunDir.value;
const dirEq = (v, e, label) => assert.ok(v.x === e.x && v.y === e.y && v.z === e.z, label + ': got (' + v.x + ',' + v.y + ',' + v.z + ') want (' + e.x + ',' + e.y + ',' + e.z + ')');
const finiteDir = (v, label) => assert.ok([v.x, v.y, v.z].every(Number.isFinite) && Math.abs(v.length() - 1) < 1e-9, label + ': direction must stay finite unit, got (' + v.x + ',' + v.y + ',' + v.z + ') len=' + v.length());

t('valid Vector3 sun still drives uSunDir exactly (control)', () => {
  const { w } = build({ sun: new THREE.Vector3(3, 4, 0) });
  dirEq(sunDir(w), new THREE.Vector3(3, 4, 0).normalize(), 'valid vector sun');
  assert.ok(Number.isFinite(w.waterHeightAt(0, 0, 1.5)), 'valid height finite');
  w.dispose();
});

t('NaN/Infinity Vector3 sun at build keeps the finite default direction', () => {
  const ref = build({}); const refDir = sunDir(ref.w).clone(); ref.w.dispose();
  for (const bad of [new THREE.Vector3(NaN, 1, 0), new THREE.Vector3(1, Infinity, 0), new THREE.Vector3(0, 0, -Infinity)]) {
    const { w } = build({ sun: bad });
    finiteDir(sunDir(w), 'bad sun at build');
    dirEq(sunDir(w), refDir, 'bad sun at build keeps default');
    w.dispose();
  }
});

t('bad Vector3 sun after a valid one keeps the last finite direction; valid recovers', () => {
  const sun = new THREE.Vector3(3, 4, 0);
  const { w } = build({ sun });
  const good = sunDir(w).clone();
  sun.set(NaN, 0, 0); w.update(1, 0.016);
  dirEq(sunDir(w), good, 'NaN sun update keeps last finite');
  sun.set(0, 0, 0); w.update(2, 0.016);
  dirEq(sunDir(w), good, 'zero sun update keeps last finite (no direction to copy)');
  sun.set(Infinity, Infinity, 0); w.update(3, 0.016);
  dirEq(sunDir(w), good, 'Infinity sun update keeps last finite');
  sun.set(0, 5, 0); w.update(4, 0.016);
  dirEq(sunDir(w), new THREE.Vector3(0, 1, 0), 'valid sun after bad ones drives again');
  assert.ok(Number.isFinite(w.waterHeightAt(0, 0, 1.5)), 'height stays finite after bad sun updates');
  w.dispose();
});

t('huge finite Vector3 sun normalizes to a finite unit direction (no overflow zero)', () => {
  const sun = new THREE.Vector3(1e308, 1e308, 0);
  const { w } = build({ sun });
  finiteDir(sunDir(w), 'huge sun');
  assert.ok(Math.abs(sunDir(w).x - Math.SQRT1_2) < 1e-12 && Math.abs(sunDir(w).y - Math.SQRT1_2) < 1e-12, 'huge sun direction preserved');
  w.dispose();
});

t('valid DirectionalLight sun still drives uSunDir exactly (control)', () => {
  const light = new THREE.DirectionalLight(0xffffff, 1);
  light.position.set(10, 20, 0); light.target.position.set(0, 0, 0);
  const { w, scene } = build({ sun: light });
  scene.add(light); scene.add(light.target);
  w.update(1, 0.016);
  dirEq(sunDir(w), new THREE.Vector3(10, 20, 0).normalize(), 'valid light sun');
  w.dispose();
});

t('bad DirectionalLight sample keeps the last finite direction; valid recovers', () => {
  const light = new THREE.DirectionalLight(0xffffff, 1);
  light.position.set(10, 20, 0); light.target.position.set(0, 0, 0);
  const { w, scene } = build({ sun: light });
  scene.add(light); scene.add(light.target);
  w.update(1, 0.016);
  const good = sunDir(w).clone();
  light.position.set(NaN, 20, 0); w.update(2, 0.016);
  dirEq(sunDir(w), good, 'NaN light position keeps last finite');
  light.position.set(10, 20, 0); light.target.position.set(Infinity, 0, 0); w.update(3, 0.016);
  dirEq(sunDir(w), good, 'Infinity light target keeps last finite');
  light.position.set(5, 5, 5); light.target.position.set(5, 5, 5); w.update(4, 0.016);
  dirEq(sunDir(w), good, 'coincident light/target keeps last finite (zero delta has no direction)');
  light.position.set(0, 30, 0); light.target.position.set(0, 0, 0); w.update(5, 0.016);
  dirEq(sunDir(w), new THREE.Vector3(0, 1, 0), 'valid light after bad ones drives again');
  w.dispose();
});

t('setTimeOfDay(NaN) still keeps sun and colours (control)', () => {
  const { w } = build({});
  const d0 = sunDir(w).clone(), c0 = w.uniforms.uSunColor.value.clone();
  w.setTimeOfDay(NaN);
  dirEq(sunDir(w), d0, 'NaN phase keeps direction');
  const c = w.uniforms.uSunColor.value;
  assert.ok(c.x === c0.x && c.y === c0.y && c.z === c0.z, 'NaN phase keeps sun colour');
  w.dispose();
});

console.log('\nworld-water-update-finite: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
