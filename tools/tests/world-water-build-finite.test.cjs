/* world-water-build-finite.test.cjs — water BUILD seams fail closed on bad numbers
 * (2026-12-07 terrain/water/FPS rotation; port of the realm-latest 2026-12-04
 * water-build-finite slice 26618b08, adapted to main's older 910-line module):
 * a NaN/Infinity body level, centre, radius, polygon point, depthRes, farRadius,
 * river path/width/flow, or NaN ground sample must never poison meshes, depth
 * texels, or CPU heights, and must never throw or allocate unbounded. Main has
 * no waterSampleAt/currentAt (those pins are dropped); depthAbsorption is ported
 * in the same slice and pinned against the live shader uniforms.
 * NOTE on depthAbsorption coefficients: realm-latest's mirror uses the OLD
 * absorption/scattering values (0.42, 0.075, 0.035 / 0.012, 0.018, 0.024) while
 * its own shader defaults have been (0.46, 0.05, 0.085 / 0.010, 0.030, 0.022)
 * since 2026-11-28 — the ported mirror uses MAIN's current shader defaults so
 * the CPU mirror matches the shader it mirrors.
 * Run: node tools/tests/world-water-build-finite.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require(path.join(__dirname, '../ual/node_modules/three/build/three.cjs'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); process.exitCode = 1; } }

global.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../../public/world-water.js'), 'utf8'), { filename: 'world-water.js' });
const PM = 7 / 1.8;
const goodHeight = (x, z) => (Math.hypot(x, z) < 80 * PM ? -4 * PM : 2 * PM);

function build(bodies, extra, heightAt) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  camera.position.set(0, 30 * PM, 120 * PM);
  const renderer = { capabilities: { getMaxAnisotropy: () => (extra && extra.aniso != null ? extra.aniso : 4) } };
  const opts = Object.assign({ THREE, scene, camera, renderer, heightAt: heightAt || goodHeight, bodies }, extra || {});
  delete opts.aniso;
  return window.buildWorldWater(opts);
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
const lake = (o) => [{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32, ...(o || {}) }];
const river = (o) => [{ type: 'river', path: [[-100 * PM, 0], [0, 20 * PM], [100 * PM, 0]], width: 20 * PM, level: 0, ...(o || {}) }];
function maxAbsZ(w) { let m = 0; for (const mesh of meshes(w)) { const p = mesh.geometry.attributes.position.array; for (let i = 2; i < p.length; i += 3) m = Math.max(m, Math.abs(p[i])); } return m; }

t('control: valid lake still builds and samples (exact height pin)', () => {
  const w = build(lake());
  assertFiniteScene(w, 'valid lake');
  assert.strictEqual(w.waterHeightAt(0, 0, 3.25), 0.006279710436195982, 'control height exact');
  assert.strictEqual(w.waterHeightAt(0, 0, 1.5), w.waterHeightAt(0, 0, 1.5), 'height deterministic');
  assert.ok(isFinite(w.waterHeightAt(0, 0, 1.5)), 'valid height finite');
  const tex = meshes(w)[0].material.uniforms.uDepthTex.value;
  assert.strictEqual(tex.image.width, 32, 'valid depthRes 32 honoured');
  w.dispose();
});

t('control: valid river still builds (sections + flow + width pins)', () => {
  const w = build(river());
  assertFiniteScene(w, 'valid river');
  const fl = meshes(w)[0].geometry.attributes.aFlow.array;
  for (let i = 0; i < fl.length; i++) assert.ok(isFinite(fl[i]), 'flow finite');
  // Chaikin rounds the 20*PM apex to 15*PM; half-channel 10*PM → max |z| ≈ 25*PM
  const mz = maxAbsZ(w);
  assert.ok(mz > 24 * PM && mz < 26 * PM, 'valid river z-extent ≈ 25*PM, got ' + mz);
  w.dispose();
});

t('lake level NaN/Infinity reads as level 0, never NaN height', () => {
  const ref = build(lake());
  const hRef = ref.waterHeightAt(0, 0, 1.5);
  ref.dispose();
  for (const lv of [NaN, Infinity, -Infinity]) {
    const w = build(lake({ level: lv }));
    assertFiniteScene(w, 'lake level ' + lv);
    assert.strictEqual(w.waterHeightAt(0, 0, 1.5), hRef, 'bad level ' + lv + ' samples exactly like level 0');
    w.dispose();
  }
});

t('NaN heightAt ground bakes dry (finite texels, no water claim)', () => {
  const w = build(lake(), null, () => NaN);
  assertFiniteScene(w, 'NaN ground');
  assert.strictEqual(w.waterHeightAt(0, 0, 1.5), null, 'unknown ground claims no water');
  w.dispose();
});

t('lake centre NaN builds at a finite centre', () => {
  const w = build(lake({ center: [NaN, Infinity] }));
  assertFiniteScene(w, 'NaN centre');
  assert.ok(isFinite(w.waterHeightAt(0, 0, 1.5)) || w.waterHeightAt(0, 0, 1.5) === null, 'NaN centre height null-or-finite');
  w.dispose();
});

t('lake radius Infinity/negative/NaN builds a finite lake', () => {
  for (const r of [Infinity, -50, NaN]) {
    const w = build(lake({ radius: r }));
    assertFiniteScene(w, 'lake radius ' + r);
    w.dispose();
  }
});

t('depthRes Infinity / huge / string does not throw or allocate unbounded', () => {
  const w = build(lake({ depthRes: Infinity }));
  assertFiniteScene(w, 'depthRes Infinity');
  const tex = meshes(w)[0].material.uniforms.uDepthTex.value;
  assert.ok(tex.image.width >= 32 && tex.image.width <= 2048, 'depthRes clamped to budget, got ' + tex.image.width);
  w.dispose();
  const w2 = build(lake({ depthRes: 3000 }));
  assert.strictEqual(meshes(w2)[0].material.uniforms.uDepthTex.value.image.width, 2048, 'depthRes 3000 clamps to 2048');
  w2.dispose();
  const w3 = build(lake({ depthRes: 'wide' }));
  assertFiniteScene(w3, 'depthRes string');
  w3.dispose();
});

t('ocean polygon with a NaN point builds finite (bad point dropped)', () => {
  const poly = [[-200 * PM, -200 * PM], [200 * PM, -200 * PM], [NaN, 0], [200 * PM, 200 * PM], [-200 * PM, 200 * PM]];
  const w = build([{ type: 'ocean', polygon: poly, level: 0 }], { depthRes: 32 });
  assertFiniteScene(w, 'ocean NaN polygon');
  w.dispose();
});

t('ocean polygon with <3 points / non-array builds no body, never throws', () => {
  const w = build([{ type: 'ocean', polygon: [[0, 0], [100 * PM, 100 * PM]], level: 0 }], { depthRes: 32 });
  assert.strictEqual(meshes(w).length, 0, '2-point polygon builds no body');
  w.dispose();
  const w2 = build([{ type: 'ocean', polygon: 'not-an-array', level: 0 }], { depthRes: 32 });
  assert.strictEqual(meshes(w2).length, 0, 'string polygon builds no body');
  w2.dispose();
});

t('ocean farRadius Infinity builds finite geometry at camera.far', () => {
  const w = build([{ type: 'ocean', center: [0, 0], radius: 300 * PM, level: 0 }], { depthRes: 32, farRadius: Infinity });
  assertFiniteScene(w, 'farRadius Infinity');
  let maxR = 0;
  for (const m of meshes(w)) { const p = m.geometry.attributes.position.array; for (let i = 0; i < p.length; i += 3) maxR = Math.max(maxR, Math.hypot(p[i], p[i + 2])); }
  assert.ok(maxR >= 19999 && maxR <= 20000 * 1.001, 'far radius capped at camera.far 20000, got ' + maxR);
  w.dispose();
});

t('river level NaN / NaN array entry builds finite geometry', () => {
  for (const lv of [NaN, [0, NaN, 0]]) {
    const w = build(river({ level: lv }));
    assertFiniteScene(w, 'river level ' + JSON.stringify(lv));
    w.dispose();
  }
});

t('river NaN path point / bad width / bad flow stay finite on the standard channel', () => {
  const w = build(river({ path: [[-100 * PM, 0], [NaN, 5], [100 * PM, 0]], width: Infinity, level: 0, flowSpeed: Infinity }));
  assertFiniteScene(w, 'river bad path/width/flow');
  const fl = meshes(w)[0].geometry.attributes.aFlow.array;
  for (let i = 0; i < fl.length; i++) assert.ok(isFinite(fl[i]), 'flow finite');
  const dep = meshes(w)[0].geometry.attributes.aDepth.array;
  for (let i = 0; i < dep.length; i++) assert.ok(isFinite(dep[i]), 'river depth finite');
  // the NaN apex point drops out, leaving a straight z=0 river; standard
  // channel half-width 5*PM → max |z| ≈ 5*PM
  const mz = maxAbsZ(w);
  assert.ok(mz > 4.9 * PM && mz < 5.1 * PM, 'bad-width river reads standard channel, max|z| ≈ 5*PM, got ' + mz);
  w.dispose();
  const w2 = build(river({ width: -20 * PM, flowSpeed: 'fast' }));
  assertFiniteScene(w2, 'river negative width / string flow');
  const mz2 = maxAbsZ(w2);
  assert.ok(mz2 > 19 * PM && mz2 < 21 * PM, 'negative width reads standard channel, max|z| ≈ 20*PM, got ' + mz2);
  const fl2 = meshes(w2)[0].geometry.attributes.aFlow.array;
  for (let i = 0; i < fl2.length; i++) assert.ok(isFinite(fl2[i]), 'string-flow flow finite');
  w2.dispose();
  const w3 = build(river({ width: 0 }));
  assertFiniteScene(w3, 'river width 0');
  const mz3 = maxAbsZ(w3);
  assert.ok(mz3 > 19 * PM && mz3 < 21 * PM, 'width 0 reads standard channel, max|z| ≈ 20*PM, got ' + mz3);
  w3.dispose();
});

t('river with <2 finite path points / null path builds no river, never throws', () => {
  const w = build(river({ path: [[0, 0]] }));
  assert.strictEqual(meshes(w).length, 0, '1-point path builds no river');
  w.dispose();
  const w2 = build(river({ path: null }));
  assert.strictEqual(meshes(w2).length, 0, 'null path builds no river');
  w2.dispose();
  const w3 = build(river({ path: [[NaN, NaN], [Infinity, 0]] }));
  assert.strictEqual(meshes(w3).length, 0, 'all-bad path builds no river');
  w3.dispose();
});

t('bodies non-array / null entry never throws, builds no water', () => {
  const w = build({});
  assert.strictEqual(meshes(w).length, 0, 'object bodies builds no water');
  assert.strictEqual(w.isWater(0, 0), false, 'object bodies claims no water');
  w.dispose();
  const w2 = build([null]);
  assert.strictEqual(meshes(w2).length, 0, 'null body entry builds no water');
  w2.dispose();
  const w3 = build('nope');
  assert.strictEqual(meshes(w3).length, 0, 'string bodies builds no water');
  w3.dispose();
});

t('build uniforms stay finite (wind/scatter/aniso bad values)', () => {
  const w = build(lake(), { aniso: NaN, windSpeed: Infinity, scatterGain: NaN });
  assert.ok(isFinite(w.uniforms.uWindSpeed.value), 'uWindSpeed finite');
  assert.strictEqual(w.uniforms.uWindSpeed.value, 7, 'uWindSpeed Infinity reads as 7');
  assert.strictEqual(w.uniforms.uScatterGain.value, 1.4, 'uScatterGain NaN reads as 1.4');
  assert.strictEqual(w.uniforms.uDetailA.value.anisotropy, 4, 'aniso NaN reads as 4');
  assertFiniteScene(w, 'bad uniforms');
  w.dispose();
  const w2 = build(lake(), { windSpeed: 'breeze' });
  assert.strictEqual(w2.uniforms.uWindSpeed.value, 7, 'uWindSpeed string reads as 7');
  w2.dispose();
});

t('depthAbsorption mirrors the live shader Beer-Lambert term', () => {
  assert.strictEqual(typeof window.buildWorldWater.depthAbsorption, 'function', 'depthAbsorption exported');
  const da = window.buildWorldWater.depthAbsorption;
  assert.deepStrictEqual(da(0), [1, 1, 1], 'zero depth absorbs nothing');
  assert.deepStrictEqual(da(-5), [1, 1, 1], 'negative depth clamps to surface');
  assert.deepStrictEqual(da(NaN), [1, 1, 1], 'NaN depth reads as surface');
  assert.deepStrictEqual(da('deep'), [1, 1, 1], 'string depth reads as surface');
  assert.deepStrictEqual(da(Infinity), [1, 1, 1], 'non-finite depth reads as surface (ported semantics: bad input → default, never a throw)');
  const w = build(lake());
  const a = w.uniforms.uAbsorption.value, s = w.uniforms.uScattering.value;
  for (const d of [1, 5, 50]) {
    const got = da(d);
    const want = [a.x + s.x, a.y + s.y, a.z + s.z].map(v => Math.exp(-v * d));
    assert.deepStrictEqual(got, want, 'depthAbsorption(' + d + ') matches live uniforms');
  }
  w.dispose();
});

console.log('\nworld-water-build-finite: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
