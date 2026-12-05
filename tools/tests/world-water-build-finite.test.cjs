/* world-water-build-finite.test.cjs — water BUILD seams fail closed on bad numbers
 * (2026-12-04 terrain/water rotation): a NaN/Infinity body level, centre, radius,
 * polygon point, depthRes, farRadius, river path/width/flow, or NaN ground sample
 * must never poison meshes, depth texels, or CPU heights, and must never throw or
 * allocate unbounded. Valid builds are unchanged.
 * Run: node tools/tests/world-water-build-finite.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require(path.join(__dirname, '../ual/node_modules/three/build/three.cjs'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

global.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../../public/world-water.js'), 'utf8'), { filename: 'world-water.js' });
const PM = 7 / 1.8;
const goodHeight = (x, z) => (Math.hypot(x, z) < 80 * PM ? -4 * PM : 2 * PM);

function build(bodies, extra, heightAt) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  camera.position.set(0, 30 * PM, 120 * PM);
  const renderer = { capabilities: { getMaxAnisotropy: () => 4 } };
  return window.buildWorldWater(Object.assign({ THREE, scene, camera, renderer, heightAt: heightAt || goodHeight, bodies }, extra || {}));
}
function meshes(w) { const ms = []; w.group.traverse(o => { if (o.isMesh) ms.push(o); }); return ms; }
function assertFiniteScene(w, label) {
  const ms = meshes(w);
  assert.ok(ms.length > 0, label + ': meshes built');
  for (const m of ms) {
    assert.ok([m.position.x, m.position.y, m.position.z].every(isFinite), label + ': mesh position finite');
    const pos = m.geometry.attributes.position.array;
    assert.ok(pos.length > 3, label + ': geometry has vertices');
    for (let i = 0; i < pos.length; i++) assert.ok(isFinite(pos[i]), label + ': geometry position[' + i + '] finite');
    const uni = m.material && m.material.uniforms;
    if (uni && uni.uDepthTex && uni.uDepthTex.value && uni.uDepthTex.value.image) {
      const data = uni.uDepthTex.value.image.data;
      for (let i = 0; i < data.length; i++) assert.ok(isFinite(THREE.DataUtils.fromHalfFloat(data[i])), label + ': depth texel ' + i + ' finite');
    }
    if (uni && uni.uDepthBounds) {
      const v = uni.uDepthBounds.value;
      assert.ok([v.x, v.y, v.z, v.w].every(isFinite), label + ': depth bounds finite');
    }
  }
}
function assertHeightSane(w, x, z, label) {
  const h = w.waterHeightAt(x, z, 1.5);
  assert.ok(h === null || isFinite(h), label + ': height null-or-finite, got ' + h);
  const s = w.waterSampleAt(x, z, 1.5);
  assert.ok(s === null || (isFinite(s.height) && s.normal.every(isFinite)), label + ': sample null-or-finite');
  const c = w.currentAt(x, z, 1.5, 0.5);
  assert.ok(c === null || (isFinite(c.vx) && isFinite(c.vy) && isFinite(c.vz)), label + ': current null-or-finite');
}

t('valid lake still builds and samples (control)', () => {
  const w = build([{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32 }]);
  assertFiniteScene(w, 'valid lake');
  assert.ok(isFinite(w.waterHeightAt(0, 0, 1.5)), 'valid height finite');
  const tex = meshes(w)[0].material.uniforms.uDepthTex.value;
  assert.strictEqual(tex.image.width, 32, 'valid depthRes 32 honoured');
  w.dispose();
});
t('lake level NaN/Infinity reads as level 0, never NaN height', () => {
  const ref = build([{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32 }]);
  const hRef = ref.waterHeightAt(0, 0, 1.5);
  ref.dispose();
  for (const lv of [NaN, Infinity, -Infinity]) {
    const w = build([{ type: 'lake', center: [0, 0], radius: 100 * PM, level: lv, depthRes: 32 }]);
    assertFiniteScene(w, 'lake level ' + lv);
    assertHeightSane(w, 0, 0, 'lake level ' + lv);
    assert.strictEqual(w.waterHeightAt(0, 0, 1.5), hRef, 'bad level ' + lv + ' samples exactly like level 0');
    w.dispose();
  }
});
t('NaN heightAt ground bakes dry (finite texels, no water claim)', () => {
  const w = build([{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32 }], null, () => NaN);
  assertFiniteScene(w, 'NaN ground');
  assert.strictEqual(w.waterHeightAt(0, 0, 1.5), null, 'unknown ground claims no water');
  w.dispose();
});
t('lake centre NaN builds at a finite centre', () => {
  const w = build([{ type: 'lake', center: [NaN, Infinity], radius: 100 * PM, level: 0, depthRes: 32 }]);
  assertFiniteScene(w, 'NaN centre');
  assertHeightSane(w, 0, 0, 'NaN centre');
  w.dispose();
});
t('lake radius Infinity/negative/NaN builds a finite lake', () => {
  for (const r of [Infinity, -50, NaN]) {
    const w = build([{ type: 'lake', center: [0, 0], radius: r, level: 0, depthRes: 32 }]);
    assertFiniteScene(w, 'lake radius ' + r);
    assertHeightSane(w, 0, 0, 'lake radius ' + r);
    w.dispose();
  }
});
t('depthRes Infinity does not throw or allocate unbounded', () => {
  const w = build([{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: Infinity }]);
  assertFiniteScene(w, 'depthRes Infinity');
  const tex = meshes(w)[0].material.uniforms.uDepthTex.value;
  assert.ok(tex.image.width >= 32 && tex.image.width <= 2048, 'depthRes clamped to budget, got ' + tex.image.width);
  w.dispose();
});
t('ocean polygon with a NaN point builds finite (bad point dropped)', () => {
  const poly = [[-200 * PM, -200 * PM], [200 * PM, -200 * PM], [NaN, 0], [200 * PM, 200 * PM], [-200 * PM, 200 * PM]];
  const w = build([{ type: 'ocean', polygon: poly, level: 0 }], { depthRes: 32 });
  assertFiniteScene(w, 'ocean NaN polygon');
  assertHeightSane(w, 0, 0, 'ocean NaN polygon');
  w.dispose();
});
t('ocean farRadius Infinity builds finite geometry', () => {
  const w = build([{ type: 'ocean', center: [0, 0], radius: 300 * PM, level: 0 }], { depthRes: 32, farRadius: Infinity });
  assertFiniteScene(w, 'farRadius Infinity');
  w.dispose();
});
t('river level NaN builds finite geometry', () => {
  const w = build([{ type: 'river', path: [[-100 * PM, 0], [0, 20 * PM], [100 * PM, 0]], width: 20 * PM, level: NaN }]);
  assertFiniteScene(w, 'river level NaN');
  assertHeightSane(w, 0, 10 * PM, 'river level NaN');
  w.dispose();
});
t('river NaN path point / Infinity width / Infinity flow stay finite', () => {
  const w = build([{ type: 'river', path: [[-100 * PM, 0], [NaN, 5], [100 * PM, 0]], width: Infinity, level: 0, flowSpeed: Infinity }]);
  assertFiniteScene(w, 'river bad path/width/flow');
  const ms = meshes(w);
  const flow = ms[0].geometry.attributes.aFlow.array;
  for (let i = 0; i < flow.length; i++) assert.ok(isFinite(flow[i]), 'flow finite');
  const dep = ms[0].geometry.attributes.aDepth.array;
  for (let i = 0; i < dep.length; i++) assert.ok(isFinite(dep[i]), 'river depth finite');
  w.dispose();
});
t('build uniforms stay finite (wind/scatter/aniso bad values)', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  const renderer = { capabilities: { getMaxAnisotropy: () => NaN } };
  const w = window.buildWorldWater({ THREE, scene, camera, renderer, heightAt: goodHeight, windSpeed: Infinity, scatterGain: NaN, bodies: [{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32 }] });
  assert.ok(isFinite(w.uniforms.uWindSpeed.value), 'uWindSpeed finite');
  assert.ok(isFinite(w.uniforms.uScatterGain.value), 'uScatterGain finite');
  assertFiniteScene(w, 'bad uniforms');
  assertHeightSane(w, 0, 0, 'bad uniforms');
  w.dispose();
});

console.log('\nworld-water-build-finite: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
