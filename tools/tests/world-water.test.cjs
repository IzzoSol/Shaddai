/* world-water.test.cjs — realm water realism: quality profiles scale presentation
 * gains only; surface heights and the CPU mirror are identical at every tier.
 * Run: node tools/tests/world-water.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require('./_three.cjs');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

global.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../../public/world-water.js'), 'utf8'), { filename: 'world-water.js' });
const PM = 7 / 1.8;

function buildLake() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  camera.position.set(0, 30 * PM, 120 * PM);
  const renderer = { capabilities: { getMaxAnisotropy: () => 4 } };
  const heightAt = (x, z) => (Math.hypot(x, z) < 80 * PM ? -4 * PM : 2 * PM);
  return window.buildWorldWater({
    THREE, scene, camera, renderer, heightAt,
    bodies: [{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32 }]
  });
}

t('quality profiles are monotonic and unknown tiers fall back to MEDIUM', () => {
  const qp = window.buildWorldWater.qualityProfile;
  assert.ok(qp, 'qualityProfile exported');
  const order = ['POTATO', 'LOW', 'MEDIUM', 'HIGH', 'ULTRA'].map(qp);
  for (let i = 1; i < order.length; i++) {
    assert.ok(order[i].caustic > order[i - 1].caustic, 'caustic rises with tier');
    assert.ok(order[i].detail > order[i - 1].detail, 'detail rises with tier');
    assert.ok(order[i].refraction > order[i - 1].refraction, 'refraction rises with tier');
  }
  assert.strictEqual(qp('bogus').name, 'MEDIUM');
  assert.strictEqual(qp('low').name, 'LOW', 'case-insensitive');
});

t('setQuality drives the presentation uniforms', () => {
  const w = buildLake();
  const p = w.setQuality('POTATO');
  assert.strictEqual(w.quality, 'POTATO');
  assert.strictEqual(w.uniforms.uCausticGain.value, p.caustic);
  assert.strictEqual(w.uniforms.uRefractionGain.value, p.refraction);
  assert.strictEqual(w.uniforms.uQualityDetail.value, p.detail);
  assert.strictEqual(w.uniforms.uGlitterGain.value, p.glitter);
  w.setQuality('ULTRA');
  assert.ok(w.uniforms.uCausticGain.value > p.caustic, 'ULTRA caustics stronger than POTATO');
  w.dispose();
});

t('surface heights and CPU mirror are identical at every quality tier', () => {
  const w = buildLake();
  w.update(3.25, 0);
  const samples = [[0, 0], [20 * PM, -10 * PM], [-35 * PM, 15 * PM]];
  const base = samples.map(([x, z]) => w.waterHeightAt(x, z, 3.25));
  assert.ok(base.every(h => h != null), 'samples sit on water');
  for (const q of ['POTATO', 'LOW', 'HIGH', 'ULTRA', 'MEDIUM']) {
    w.setQuality(q);
    samples.forEach(([x, z], i) => {
      assert.strictEqual(w.waterHeightAt(x, z, 3.25), base[i], q + ' height unchanged');
      assert.strictEqual(w.waterSampleAt(x, z, 3.25).height, base[i], q + ' sample height unchanged');
    });
  }
  w.dispose();
});

t('fragment shader carries caustics, refraction shimmer, glitter and shore-edge foam', () => {
  const w = buildLake();
  const mats = [];
  w.group.traverse(o => { if (o.isMesh) mats.push(o.material); });
  assert.ok(mats.length >= 2, 'two-pass materials built');
  const frag = mats[0].fragmentShader;
  for (const needle of ['w_caustic', 'uCausticGain', 'uRefractionGain', 'uGlitterGain', 'uQualityDetail', 'edgeFoam', 'laceFoam', 'dGrad']) {
    assert.ok(frag.includes(needle), 'shader contains ' + needle);
  }
  assert.ok(frag.includes('transmit = clamp(Tview * refr'), 'pass 1 refraction shimmer modulates transmittance');
  assert.ok(frag.includes('fishClarity'), 'shallow fish-clarity factor in shader');
  w.dispose();
});

t('shallowClarityK keeps shallows clear for fish visibility and saturates with depth', () => {
  const k = global.window.buildWorldWater.shallowClarityK;
  assert.ok(Math.abs(k(0) - 0.62) < 1e-9, 'surface shallows clearest');
  assert.ok(k(0.8) > 0.62 && k(0.8) < 1, 'mid-shallow partial');
  assert.strictEqual(k(2), 1); assert.strictEqual(k(50), 1);
  assert.ok(k(-5) === k(0), 'negative depth clamps');
});

t('currentAt: shared wave-field current is bounded, decays with depth, null off water', () => {
  const w = buildLake();
  let maxShallow = 0, maxDeep = 0, sawMotion = false;
  for (let tt = 0; tt < 20; tt += 0.7) {
    const c0 = w.currentAt(0, 0, tt, 0.3), c8 = w.currentAt(0, 0, tt, 8);
    assert.ok(c0 && c8, 'current exists on water');
    const m0 = Math.hypot(c0.vx, c0.vz), m8 = Math.hypot(c8.vx, c8.vz);
    assert.ok(isFinite(m0) && m0 < 40 * PM, 'bounded orbital current');
    if (m0 > 0.01) sawMotion = true;
    maxShallow = Math.max(maxShallow, m0); maxDeep = Math.max(maxDeep, m8);
  }
  assert.ok(sawMotion, 'current actually moves');
  assert.ok(maxDeep < maxShallow, 'current decays with depth');
  assert.strictEqual(w.currentAt(500 * PM, 500 * PM, 0, 1), null, 'null off water');
  w.dispose();
});

t('finite guard: NaN/Infinity time, tide and time-of-day never poison heights, meshes or sun', () => {
  const w = buildLake();
  w.update(3.25, 0);
  const hRef = w.waterHeightAt(0, 0, 3.25);
  assert.ok(isFinite(hRef), 'reference height finite');
  for (const badT of [NaN, Infinity, -Infinity]) {
    assert.strictEqual(w.waterHeightAt(0, 0, badT), hRef, 'height falls back to last finite time');
    const s = w.waterSampleAt(0, 0, badT);
    assert.ok(s && isFinite(s.height) && s.normal.every(isFinite), 'sample finite at bad t');
    const c = w.currentAt(0, 0, badT, 0.3);
    assert.ok(c && isFinite(c.vx) && isFinite(c.vy) && isFinite(c.vz), 'current finite at bad t');
    assert.ok(isFinite(w.tideAt(badT)), 'tideAt finite at bad t');
    const ts = w.tideStateAt(badT);
    assert.ok(isFinite(ts.levelM) && isFinite(ts.phase), 'tideStateAt finite at bad t');
  }
  const tideRef = w.tideAt(75);
  w.setTide(NaN, NaN); assert.strictEqual(w.tideAt(75), tideRef, 'NaN tide keeps prior tide');
  w.setTide(Infinity, -300); assert.strictEqual(w.tideAt(75), tideRef, 'infinite amp / negative period keeps prior tide');
  w.setTide(0.5, 240);
  const ts2 = w.tideStateAt(60);
  assert.strictEqual(ts2.ampM, 0.5, 'valid tide amp still applies');
  assert.strictEqual(ts2.periodS, 240, 'valid tide period still applies');
  w.setTide(0.3, 300);
  w.update(NaN, 0);
  const ys = []; w.group.traverse(o => { if (o.isMesh) ys.push(o.position.y); });
  assert.ok(ys.length > 0 && ys.every(isFinite), 'mesh Y finite after update(NaN)');
  assert.ok(isFinite(w.waterHeightAt(0, 0)), 'default-time height finite after update(NaN)');
  w.setTimeOfDay(0.42);
  const sunRef = w.uniforms.uSunDir.value.toArray();
  w.setTimeOfDay(NaN);
  assert.deepStrictEqual(w.uniforms.uSunDir.value.toArray(), sunRef, 'NaN time-of-day keeps last sun');
  assert.ok(window.buildWorldWater.sunDirectionForTime(NaN).every(isFinite), 'sunDirectionForTime(NaN) finite');
  assert.strictEqual(w.waterHeightAt(NaN, 0, 1), null, 'NaN position still null off water');
  w.dispose();
});

// water-fish pass (2026-12-05): shore waterline band fades to no-op at the discard edge
{ const srcW = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-water.js'), 'utf8');
  const okFade = (srcW.includes('smoothstep(-0.4, -0.05, depthM)') || (srcW.includes('edgeBand') && srcW.includes('smoothstep(-edgeBand * 2.2, edgeBand * 0.35, depthM)'))) && srcW.includes('mix(vec3(1.0), transmit, shoreFade)');
  if (okFade) { pass++; console.log('  ok  shore band fades to no-op at the waterline discard edge'); } else { fail++; console.log('  FAIL shore band fade missing'); } }

console.log(`\nworld-water: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
