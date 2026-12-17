'use strict';
/* world-terrain-lod-camera-finite.test.cjs — terrain LOD selection fails closed
 * on a bad camera sample (2026-12-05 realm loop, terrain/water/FPS rotation).
 * distTo() fed a NaN camera straight into Math.max/Math.sqrt, so wantSplit()
 * read false at the root and one bad frame collapsed the whole world to the
 * single root patch (and left every finer patch evictable that frame). A bad
 * sample must keep the last finite camera — the same contract the water
 * follow meshes already hold — and a terrain built while the camera sample
 * is bad must still select from the default high view, never root-only.
 * Valid camera paths stay bit-identical: returning to a finite position
 * reproduces its exact earlier selection.
 * Run: node tools/tests/world-terrain-lod-camera-finite.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require('./_three.cjs');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

const ROOT = path.join(__dirname, '..', '..');
const ASSETS = path.join(ROOT, 'public', 'assets', 'terrain');
const meta = JSON.parse(fs.readFileSync(path.join(ASSETS, 'terrain.json'), 'utf8'));
const binBuf = fs.readFileSync(path.join(ASSETS, 'height16.bin'));
const HALF = +meta.half_units;

// fetch stub: serve the real terrain assets from disk; everything else 404s
// (colour map falls back to flat grey, river carve is skipped — build still runs).
global.fetch = function (url) {
  const u = String(url);
  if (u.endsWith('terrain.json')) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(fs.readFileSync(path.join(ASSETS, 'terrain.json'), 'utf8'))) });
  if (u.endsWith('height16.bin')) return Promise.resolve({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(binBuf.buffer.slice(binBuf.byteOffset, binBuf.byteOffset + binBuf.byteLength)) });
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};
global.window = globalThis;
// Node has no DOM image loader: stub TextureLoader to 404 every map (the
// terrain build treats missing maps as flat-grey/white fallbacks; LOD
// selection under test never reads texture pixels).
THREE.TextureLoader.prototype.load = function (url, onLoad, onProgress, onError) {
  if (onError) setTimeout(() => onError(new Error('stub 404 ' + url)), 0);
  return new THREE.Texture();
};
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'public/world-terrain-v4.js'), 'utf8'), { filename: 'world-terrain-v4.js' });

function settle(api, maxFrames) {
  let s = api.stats();
  for (let i = 0; i < (maxFrames || 300); i++) {
    api.update();
    const n = api.stats();
    if (n.queued === 0 && n.chunks === s.chunks && n.tris === s.tris && n.built === s.built) { s = n; break; }
    s = n;
  }
  return s;
}
function snap(s) { return { chunks: s.chunks, tris: s.tris, built: s.built, lodCounts: s.lodCounts }; }

async function main() {
  // ── build with a finite camera low over the centre ──
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 200000);
  camera.position.set(0, 120, 0);
  scene.add(camera);
  const api = await window.buildWorldTerrainV4({ THREE, scene, camera, base: '/assets/terrain/' });
  const s0 = settle(api);
  t('finite camera selects a multi-level LOD set (not root-only)', () => {
    assert.ok(s0.chunks > 1, 'chunks ' + s0.chunks);
    assert.ok(Object.keys(s0.lodCounts).some(k => +k > 0), 'no level > 0 in ' + JSON.stringify(s0.lodCounts));
    assert.ok(isFinite(s0.tris) && s0.tris > 0, 'tris finite');
  });
  const ref = snap(s0);

  // ── bad samples keep the last finite selection ──
  camera.position.set(NaN, NaN, NaN);
  api.update();
  t('NaN camera sample keeps the last finite LOD selection (no root collapse)', () => {
    assert.deepStrictEqual(snap(api.stats()), ref);
  });

  camera.position.set(Infinity, 0, -Infinity);
  api.update();
  t('Infinity camera sample keeps the last finite LOD selection', () => {
    assert.deepStrictEqual(snap(api.stats()), ref);
  });

  camera.position.set(4000, NaN, 4000);   // moved x/z but bad y: whole sample is bad
  api.update();
  t('partially bad camera sample (NaN y) keeps the last finite selection', () => {
    assert.deepStrictEqual(snap(api.stats()), ref);
  });

  // ── valid paths still drive selection, and returning is exact ──
  camera.position.set(0, HALF * 3, 0);
  const far = settle(api);
  t('valid far camera still coarsens the LOD selection', () => {
    assert.ok(far.chunks >= 1 && far.chunks < ref.chunks, 'far chunks ' + far.chunks + ' vs near ' + ref.chunks);
    assert.ok(isFinite(far.tris), 'far tris finite');
  });

  camera.position.set(0, 120, 0);
  const back = settle(api);
  t('returning to the finite camera reproduces its exact selection', () => {
    assert.strictEqual(back.chunks, ref.chunks, 'chunks');
    assert.strictEqual(back.tris, ref.tris, 'tris');
    assert.deepStrictEqual(back.lodCounts, ref.lodCounts, 'lodCounts');
  });
  api.dispose();

  // ── build while the camera sample is bad ──
  const scene2 = new THREE.Scene();
  const camera2 = new THREE.PerspectiveCamera(55, 1.6, 1, 200000);
  camera2.position.set(NaN, Infinity, NaN);
  scene2.add(camera2);
  const api2 = await window.buildWorldTerrainV4({ THREE, scene: scene2, camera: camera2, base: '/assets/terrain/' });
  const s2 = api2.stats();
  t('terrain built on a bad camera sample still selects beyond the root patch', () => {
    assert.ok(s2.chunks > 1, 'chunks ' + s2.chunks + ' (root-only collapse)');
    assert.ok(Object.keys(s2.lodCounts).some(k => +k > 0), 'no level > 0 in ' + JSON.stringify(s2.lodCounts));
  });
  camera2.position.set(0, 120, 0);
  const s2b = settle(api2);
  t('first finite camera after a bad build selects the normal LOD set', () => {
    assert.strictEqual(s2b.chunks, ref.chunks, 'chunks');
    assert.strictEqual(s2b.tris, ref.tris, 'tris');
    assert.deepStrictEqual(s2b.lodCounts, ref.lodCounts, 'lodCounts');
  });
  api2.dispose();

  console.log('\nworld-terrain-lod-camera-finite: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.log('  FAIL harness: ' + (e && e.stack || e)); process.exit(1); });
