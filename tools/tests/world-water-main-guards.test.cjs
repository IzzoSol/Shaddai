/* world-water-main-guards.test.cjs — water runtime API fails closed on main's older module
 * (2026-12-07 terrain/water/FPS rotation; hand-adapted minimal guards for the APIs main
 * actually has — update, setTimeOfDay, waterHeightAt, dispAt, bodyAt, sunDirectionForTime —
 * per the blocked water-PR lane's resume option 2. Main has no tide system, no setQuality,
 * no currentAt/waterSampleAt, so those slices do not apply here; the guards below mirror
 * the move-to-main api-finite semantics (finNum/finT/waveTh/setSunDir) on main's 910-line
 * module. Valid numeric paths are unchanged (bit-identical heights/sun).
 * Run: node tools/tests/world-water-main-guards.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require(path.join(__dirname, '../ual/node_modules/three/build/three.cjs'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); process.exitCode = 1; } }

global.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../../public/world-water.js'), 'utf8'), { filename: 'world-water.js' });
const PM = 7 / 1.8;
const goodHeight = (x, z) => (Math.hypot(x, z) < 80 * PM ? -4 * PM : 2 * PM);
const renderer = { capabilities: { getMaxAnisotropy: () => 4 } };

function buildLake() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  camera.position.set(0, 30 * PM, 120 * PM);
  return window.buildWorldWater({ THREE, scene, camera, renderer, heightAt: goodHeight,
    bodies: [{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32 }] });
}
function buildOcean(cam) {
  const scene = new THREE.Scene();
  const camera = cam || new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  if (!cam) camera.position.set(0, 30 * PM, 120 * PM);
  return { w: window.buildWorldWater({ THREE, scene, camera, renderer, heightAt: goodHeight,
    bodies: [{ type: 'ocean', center: [0, 0], radius: 1000, level: 0, depthRes: 32 }] }), scene, camera };
}

t('control: valid numeric paths drive finite heights and a unit sun (bit-identical)', () => {
  const w = buildLake();
  w.update(3.25, 0);
  assert.strictEqual(w.waterHeightAt(0, 0, 3.25), 0.006279710436195982, 'control height exact');
  assert.strictEqual(w.waterHeightAt(0, 0), 0.006279710436195982, 'default t uses curT');
  assert.strictEqual(w.waterHeightAt(5000, 5000, 3.25), null, 'off-water reads null');
  assert.strictEqual(w.isWater(0, 0), true);
  assert.strictEqual(w.isWater(5000, 5000), false);
  const d = window.buildWorldWater.sunDirectionForTime(0.5);
  assert.deepStrictEqual(d, [-0.2990667601082957, 0.9320390859672263, -0.20460257874157994], 'noon sun exact');
  assert.ok(Math.abs(Math.hypot(d[0], d[1], d[2]) - 1) < 1e-12, 'sun direction unit');
  w.setTimeOfDay(0.5);
  const s = w.uniforms.uSunDir.value;
  assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.z), 'set sun finite');
});

t('huge finite times keep heights finite (no Gerstner phase overflow)', () => {
  const w = buildLake();
  w.update(3.25, 0);
  for (const tHuge of [1e308, -1e308, Number.MAX_VALUE]) {
    const h = w.waterHeightAt(0, 0, tHuge);
    assert.ok(Number.isFinite(h), 'height finite at t=' + tHuge + ', got ' + h);
  }
  assert.ok(Number.isFinite(w.waterHeightAt(10 * PM, -5 * PM, 1e308)), 'off-centre huge-t finite');
});

t('bad clocks fall back to the last finite time, never coerce or poison state', () => {
  const w = buildLake();
  w.update(3.25, 0);
  const control = w.waterHeightAt(0, 0, 3.25);
  assert.strictEqual(w.waterHeightAt(0, 0, NaN), control, 'NaN t reads at curT');
  assert.strictEqual(w.waterHeightAt(0, 0, Infinity), control, 'Infinity t reads at curT');
  assert.strictEqual(w.waterHeightAt(0, 0, '999'), control, 'string t never coerces');
  assert.strictEqual(w.waterHeightAt(0, 0, true), control, 'boolean t never coerces');
  assert.strictEqual(w.waterHeightAt(0, 0, {}), control, 'object t never coerces');
  w.update(NaN, 0);
  assert.strictEqual(w.uniforms.uTime.value, 3.25, 'NaN update keeps last uTime');
  assert.strictEqual(w.waterHeightAt(0, 0), control, 'default t still finite after NaN update');
  w.update(1e308, 0);
  assert.strictEqual(w.uniforms.uTime.value, 1e308, 'huge finite update is a valid clock value, not a refusal');
  assert.ok(Number.isFinite(w.waterHeightAt(0, 0)), 'height stays finite on a huge finite clock (phase guard)');
  w.update('5', 0);
  assert.strictEqual(w.uniforms.uTime.value, 1e308, 'string update never coerces (last finite kept)');
  w.update(4.5, 0);
  assert.strictEqual(w.uniforms.uTime.value, 4.5, 'valid update still advances the clock');
});

t('bad positions read off-water, never coerce to the origin', () => {
  const w = buildLake();
  w.update(3.25, 0);
  assert.strictEqual(w.waterHeightAt('0', 0, 3.25), null, 'string x never coerces');
  assert.strictEqual(w.waterHeightAt(0, '0', 3.25), null, 'string z never coerces');
  assert.strictEqual(w.waterHeightAt(null, 0, 3.25), null, 'null x reads off-water');
  assert.strictEqual(w.waterHeightAt(0, undefined, 3.25), null, 'undefined z reads off-water');
  assert.strictEqual(w.waterHeightAt(NaN, 0, 3.25), null, 'NaN x reads off-water');
  assert.strictEqual(w.waterHeightAt(0, Infinity, 3.25), null, 'Infinity z reads off-water');
  assert.strictEqual(w.isWater('0', 0), false, 'isWater never coerces a string to the origin');
  assert.strictEqual(w.isWater(NaN, NaN), false, 'isWater NaN reads off-water');
});

t('bad time-of-day keeps the last sun and colours', () => {
  const w = buildLake();
  w.update(3.25, 0);
  w.setTimeOfDay(0.5);
  const before = w.uniforms.uSunDir.value.clone();
  const zenBefore = w.uniforms.uSkyZenith.value.clone();
  w.setTimeOfDay(NaN);
  assert.deepStrictEqual([w.uniforms.uSunDir.value.x, w.uniforms.uSunDir.value.y, w.uniforms.uSunDir.value.z], [before.x, before.y, before.z], 'NaN phase keeps sun');
  w.setTimeOfDay('0.5');
  assert.deepStrictEqual([w.uniforms.uSunDir.value.x, w.uniforms.uSunDir.value.y, w.uniforms.uSunDir.value.z], [before.x, before.y, before.z], 'string phase never coerces');
  w.setTimeOfDay(Infinity);
  assert.deepStrictEqual([w.uniforms.uSunDir.value.x, w.uniforms.uSunDir.value.y, w.uniforms.uSunDir.value.z], [before.x, before.y, before.z], 'Infinity phase keeps sun');
  assert.deepStrictEqual([w.uniforms.uSkyZenith.value.x, w.uniforms.uSkyZenith.value.y, w.uniforms.uSkyZenith.value.z], [zenBefore.x, zenBefore.y, zenBefore.z], 'bad phase keeps sky colours');
  w.setTimeOfDay(0.25);
  assert.ok(Number.isFinite(w.uniforms.uSunDir.value.x), 'valid phase still moves the sun');
});

t('sunDirectionForTime fails closed on bad phases and wraps huge finite ones', () => {
  const d042 = window.buildWorldWater.sunDirectionForTime(0.42);
  assert.deepStrictEqual(window.buildWorldWater.sunDirectionForTime(NaN), d042, 'NaN phase reads the 0.42 default');
  assert.deepStrictEqual(window.buildWorldWater.sunDirectionForTime('0.5'), d042, 'string phase never coerces');
  assert.deepStrictEqual(window.buildWorldWater.sunDirectionForTime(undefined), d042, 'undefined phase reads the default');
  const huge = window.buildWorldWater.sunDirectionForTime(1e308);
  assert.ok(huge.every(Number.isFinite), 'huge finite phase stays finite, got ' + huge);
  assert.ok(Math.abs(Math.hypot(huge[0], huge[1], huge[2]) - 1) < 1e-9, 'huge finite phase stays unit');
  assert.deepStrictEqual(window.buildWorldWater.sunDirectionForTime(2.5), window.buildWorldWater.sunDirectionForTime(0.5), 'phase wraps past 1');
  assert.deepStrictEqual(window.buildWorldWater.sunDirectionForTime(-0.5), window.buildWorldWater.sunDirectionForTime(0.5), 'phase wraps below 0');
});

t('bad sun and camera samples never NaN the shared uniforms or follow meshes', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  camera.position.set(0, 30 * PM, 120 * PM);
  const sun = { isDirectionalLight: true,
    getWorldPosition(v) { v.set(NaN, 1, 0); return v; },
    target: { getWorldPosition(v) { v.set(0, 0, 0); return v; } } };
  const w = window.buildWorldWater({ THREE, scene, camera, renderer, sun, heightAt: goodHeight,
    bodies: [{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32 }] });
  w.update(1, 0);
  const before = w.uniforms.uSunDir.value.clone();
  assert.ok(Number.isFinite(before.x) && Number.isFinite(before.y) && Number.isFinite(before.z), 'starting sun finite');
  w.update(2, 0);   // sun sample is NaN this whole time
  assert.deepStrictEqual([w.uniforms.uSunDir.value.x, w.uniforms.uSunDir.value.y, w.uniforms.uSunDir.value.z], [before.x, before.y, before.z], 'NaN sun keeps last direction');
  sun.getWorldPosition = function (v) { v.set(0, 0, 0); return v; };
  w.update(3, 0);   // zero sun direction carries no direction
  assert.deepStrictEqual([w.uniforms.uSunDir.value.x, w.uniforms.uSunDir.value.y, w.uniforms.uSunDir.value.z], [before.x, before.y, before.z], 'zero sun keeps last direction');

  const oc = buildOcean();
  oc.w.update(1, 0);
  const mesh = oc.w.group.children.find(m => m.name === 'water-ocean-transmit');
  assert.ok(mesh, 'ocean follow mesh exists');
  const mx = mesh.position.x, mz = mesh.position.z;
  oc.camera.position.set(NaN, 30 * PM, 120 * PM);
  oc.w.update(2, 0);
  assert.strictEqual(mesh.position.x, mx, 'NaN camera keeps last follow x');
  assert.strictEqual(mesh.position.z, mz, 'NaN camera keeps last follow z');
  oc.camera.position.set(5 * PM, 30 * PM, 120 * PM);
  oc.w.update(3, 0);
  assert.strictEqual(mesh.position.x, 5 * PM, 'valid camera still moves the follow mesh');
});

// The foam bake only proves itself once the deferred timers fire: in Node there is no
// Worker, so the sync fallback runs — before the fix it passed bakeFoam's bare Uint8Array
// to landed(), which reads r.data, and the timer threw (foam stayed flat grey). Kept alive
// on purpose: no dispose() here, so the bakes land on live textures.
const foamWorld = buildLake();
setTimeout(function () {
  t('foam + detail bakes land through the sync fallback (no Worker)', () => {
    const foam = foamWorld.uniforms.uFoamTex.value.image.data;
    let varied = false;
    for (let i = 0; i < foam.length; i++) if (foam[i] !== 128) { varied = true; break; }
    assert.ok(varied, 'foam texture is no longer the flat 128-grey placeholder');
    const sc = foamWorld.uniforms.uDetailScale.value;
    assert.ok(sc.z > 1e-6 && sc.w > 1e-6, 'detail scales landed, got z=' + sc.z + ' w=' + sc.w);
  });
  console.log(pass + ' passed, ' + fail + ' failed');
  if (fail) process.exitCode = 1;
}, 1500);
