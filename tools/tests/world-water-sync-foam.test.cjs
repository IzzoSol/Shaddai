/* world-water-sync-foam.test.cjs — the SYNCHRONOUS bake path must land the foam
 * texture (2026-12-07 water rotation): bakeFoam returns a bare Uint8Array, but
 * landed() reads r.data — the Worker path wraps it as { data: bakeFoam(...) }
 * while the sync fallback (no Worker, ?waterworker=0, Worker throw, worker
 * onerror fallback) passes the bare array, so landed() throws inside the
 * deferred setTimeout callback, the foam texture never lands (stays flat
 * zeroes), and bakesLeft never reaches 0. A throw in the worker-onerror
 * fallback also aborts the remaining pending jobs.
 * Run: node tools/tests/world-water-sync-foam.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require(path.join(__dirname, '../ual/node_modules/three/build/three.cjs'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

let uncaught = null;
process.on('uncaughtException', e => { if (!uncaught) uncaught = e; });

global.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '../../public/world-water.js'), 'utf8'), { filename: 'world-water.js' });
const PM = 7 / 1.8;
const goodHeight = (x, z) => (Math.hypot(x, z) < 80 * PM ? -4 * PM : 2 * PM);

function build() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  camera.position.set(0, 30 * PM, 120 * PM);
  const renderer = { capabilities: { getMaxAnisotropy: () => 4 } };
  // No Worker in this Node vm context (typeof Worker === 'undefined'), so the
  // deferred setTimeout(0) bake takes the synchronous fallback path.
  return window.buildWorldWater({ THREE, scene, camera, renderer, heightAt: goodHeight, bodies: [{ type: 'lake', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32 }] });
}
function foamTex(w) { let f = null; w.group.traverse(o => { if (o.isMesh && o.material && o.material.uniforms && o.material.uniforms.uFoamTex) f = o.material.uniforms.uFoamTex.value; }); return f; }
function nonZero(data) { let n = 0; for (let i = 0; i < data.length; i++) if (data[i] !== 0) n++; return n; }

(async () => {
  t('sync bake path taken (no Worker in this context)', () => {
    assert.strictEqual(typeof Worker, 'undefined', 'Worker must be undefined for the sync path, got ' + typeof Worker);
  });
  const w = build();
  // The three bakes are deferred one tick; the pixel loops take seconds, so
  // poll until all three land (timings.bakeAsyncMs is set only then).
  const t0 = Date.now();
  while (w.timings.bakeAsyncMs === undefined && Date.now() - t0 < 60000) await new Promise(r => setTimeout(r, 250));
  t('sync foam bake lands without throwing (no uncaught exception)', () => {
    assert.strictEqual(uncaught, null, 'uncaught in deferred bake: ' + (uncaught && uncaught.message));
  });
  t('all three bakes land (bakeAsyncMs set)', () => {
    assert.ok(typeof w.timings.bakeAsyncMs === 'number' && isFinite(w.timings.bakeAsyncMs), 'bakeAsyncMs not set after 60 s, got ' + w.timings.bakeAsyncMs);
  });
  t('foam texture carries baked data, not flat zeroes', () => {
    const f = foamTex(w);
    assert.ok(f, 'no uFoamTex uniform found on any water mesh');
    assert.strictEqual(f.image.width, 256, 'foam tex width ' + f.image.width);
    assert.ok(nonZero(f.image.data) > 1000, 'foam tex still flat zeroes, nonZero=' + nonZero(f.image.data));
  });
  t('detail scales land on the shared uniforms', () => {
    assert.ok(isFinite(w.uniforms.uDetailScale.value.z) && w.uniforms.uDetailScale.value.z > 0, 'detail scale A not landed: ' + w.uniforms.uDetailScale.value.z);
    assert.ok(isFinite(w.uniforms.uDetailScale.value.w) && w.uniforms.uDetailScale.value.w > 0, 'detail scale B not landed: ' + w.uniforms.uDetailScale.value.w);
  });
  t('valid paths unchanged: lake still samples after the bakes land', () => {
    const h = w.waterHeightAt(0, 0, 1.5);
    assert.ok(isFinite(h), 'height not finite after bakes: ' + h);
  });
  w.dispose();
  console.log('\nworld-water-sync-foam: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail || uncaught ? 1 : 0);
})().catch(e => { console.log('  FAIL harness: ' + e.message); process.exit(1); });
