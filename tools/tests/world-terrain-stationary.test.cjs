'use strict';
/* world-terrain-stationary.test.cjs — terrain LOD selection is skipped while
 * the camera is stationary and the previous selection has settled
 * (2026-12-05 realm loop, terrain/water/FPS rotation).
 * update() re-ran refresh() + enforceLodCap() every frame even when the
 * finite camera sample was bit-identical and no builds were queued, so an
 * idle view paid full quadtree selection, stitch neighbour checks and
 * LOD-cap scans for a selection that could not change. The fast path must
 * keep the exact settled selection, still count the skipped updates, and
 * resume full selection the moment the camera moves. Bad camera samples
 * keep the last finite camera (the existing finite guard), so they read
 * as stationary and must not disturb the selection either.
 * Run: node tools/tests/world-terrain-stationary.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require('./_three.cjs');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

const ROOT = path.join(__dirname, '..', '..');
const ASSETS = path.join(ROOT, 'public', 'assets', 'terrain');
const meta = JSON.parse(fs.readFileSync(path.join(ASSETS, 'terrain.json'), 'utf8'));
const binBuf = fs.readFileSync(path.join(ASSETS, 'height16.bin'));
const HALF = +meta.half_units;

global.fetch = function (url) {
  const u = String(url);
  if (u.endsWith('terrain.json')) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(fs.readFileSync(path.join(ASSETS, 'terrain.json'), 'utf8'))) });
  if (u.endsWith('height16.bin')) return Promise.resolve({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(binBuf.buffer.slice(binBuf.byteOffset, binBuf.byteOffset + binBuf.byteLength)) });
  return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
};
global.window = globalThis;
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
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 200000);
  camera.position.set(0, 120, 0);
  scene.add(camera);
  const api = await window.buildWorldTerrainV4({ THREE, scene, camera, base: '/assets/terrain/' });
  const s0 = settle(api);
  const ref = snap(s0);

  t('settled selection exposes selection/skip counters', () => {
    assert.strictEqual(typeof s0.selectionRuns, 'number', 'selectionRuns missing');
    assert.strictEqual(typeof s0.stationarySkips, 'number', 'stationarySkips missing');
    assert.ok(s0.selectionRuns > 0, 'selectionRuns ' + s0.selectionRuns);
    assert.strictEqual(s0.queued, 0, 'queued ' + s0.queued);
  });

  const runs0 = s0.selectionRuns, skips0 = s0.stationarySkips, builds0 = s0.builds;
  for (let i = 0; i < 25; i++) api.update();
  const s1 = api.stats();
  t('stationary camera skips selection and keeps the exact LOD set', () => {
    assert.strictEqual(s1.selectionRuns, runs0, 'selectionRuns ' + s1.selectionRuns + ' != ' + runs0);
    assert.strictEqual(s1.stationarySkips, skips0 + 25, 'stationarySkips ' + s1.stationarySkips + ' != ' + (skips0 + 25));
    assert.strictEqual(s1.builds, builds0, 'builds changed');
    assert.deepStrictEqual(snap(s1), ref);
  });

  camera.position.set(NaN, NaN, NaN);
  api.update();
  const sBad = api.stats();
  t('bad camera sample reads stationary and keeps the exact LOD set', () => {
    assert.strictEqual(sBad.selectionRuns, runs0, 'selectionRuns changed on bad sample');
    assert.strictEqual(sBad.stationarySkips, skips0 + 26, 'stationarySkips ' + sBad.stationarySkips);
    assert.deepStrictEqual(snap(sBad), ref);
  });

  camera.position.set(0, HALF * 3, 0);
  const far = settle(api);
  t('moving the camera resumes full selection and coarsens LOD', () => {
    assert.ok(far.selectionRuns > runs0, 'selectionRuns did not resume');
    assert.ok(far.chunks >= 1 && far.chunks < ref.chunks, 'far chunks ' + far.chunks + ' vs near ' + ref.chunks);
  });

  camera.position.set(0, 120, 0);
  const back = settle(api);
  t('returning to the stationary camera reproduces its exact selection', () => {
    assert.strictEqual(back.chunks, ref.chunks, 'chunks');
    assert.strictEqual(back.tris, ref.tris, 'tris');
    assert.deepStrictEqual(back.lodCounts, ref.lodCounts, 'lodCounts');
  });
  api.dispose();

  console.log('\nworld-terrain-stationary: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.log('  FAIL harness: ' + (e && e.stack || e)); process.exit(1); });
