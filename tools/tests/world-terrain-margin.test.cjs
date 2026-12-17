'use strict';
/* world-terrain-margin.test.cjs — terrain LOD selection is skipped while the
 * camera drifts less than the settled selection's decision margin
 * (2026-12-06 realm loop, terrain/water/FPS rotation).
 * Selection flips only when a patch's camera distance crosses its split
 * threshold (size * SPLIT_K). Distance to a fixed AABB changes by at most
 * the camera displacement, so while the camera stays within the smallest
 * |distance - threshold| over the settled selection's split decisions, no
 * decision can flip and the shown set, stitches and LOD-cap state are
 * provably unchanged — yet update() re-ran full selection on every
 * micro-move (slow pans, idle sway, sub-unit controller jitter). The fast
 * path must keep the exact settled selection, count the skipped updates,
 * match a fresh full selection at the drifted camera, and resume full
 * selection once cumulative drift from the selection sample crosses the
 * margin.
 * Run: node tools/tests/world-terrain-margin.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require('./_three.cjs');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

const ROOT = path.join(__dirname, '..', '..');
const ASSETS = path.join(ROOT, 'public', 'assets', 'terrain');
const binBuf = fs.readFileSync(path.join(ASSETS, 'height16.bin'));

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
function snap(s) { return { chunks: s.chunks, tris: s.tris, lodCounts: s.lodCounts }; }

async function main() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 200000);
  camera.position.set(0, 120, 0);
  scene.add(camera);
  const api = await window.buildWorldTerrainV4({ THREE, scene, camera, base: '/assets/terrain/' });
  const s0 = settle(api);
  const ref = snap(s0);

  t('settled selection exposes margin counters', () => {
    assert.strictEqual(typeof s0.marginSkips, 'number', 'marginSkips missing');
    assert.strictEqual(typeof s0.selMargin, 'number', 'selMargin missing');
    assert.ok(isFinite(s0.selMargin) && s0.selMargin > 0, 'selMargin ' + s0.selMargin);
    assert.strictEqual(s0.queued, 0, 'queued ' + s0.queued);
  });

  const margin = s0.selMargin, runs0 = s0.selectionRuns, skips0 = s0.marginSkips, builds0 = s0.builds;
  const step = margin / 100;
  for (let i = 1; i <= 25; i++) { camera.position.set(step * i, 120, 0); api.update(); }
  const driftX = step * 25;
  const s1 = api.stats();
  t('micro-drift within the margin skips selection and keeps the exact LOD set', () => {
    assert.ok(driftX < margin, 'test drift ' + driftX + ' not within margin ' + margin);
    assert.strictEqual(s1.selectionRuns, runs0, 'selectionRuns ' + s1.selectionRuns + ' != ' + runs0);
    assert.strictEqual(s1.marginSkips, skips0 + 25, 'marginSkips ' + s1.marginSkips + ' != ' + (skips0 + 25));
    assert.strictEqual(s1.builds, builds0, 'builds changed');
    assert.deepStrictEqual(snap(s1), ref);
  });

  const scene2 = new THREE.Scene();
  const camera2 = new THREE.PerspectiveCamera(55, 1.6, 1, 200000);
  camera2.position.set(driftX, 120, 0);
  scene2.add(camera2);
  const api2 = await window.buildWorldTerrainV4({ THREE, scene: scene2, camera: camera2, base: '/assets/terrain/' });
  const sRef = settle(api2);
  t('skipped selection equals a fresh full selection at the drifted camera', () => {
    assert.deepStrictEqual(snap(s1), snap(sRef));
  });
  api2.dispose();

  camera.position.set(margin * 1.5, 120, 0);
  api.update();
  const s2 = api.stats();
  t('crossing the margin resumes full selection', () => {
    assert.ok(s2.selectionRuns > runs0, 'selectionRuns did not resume: ' + s2.selectionRuns + ' vs ' + runs0);
  });
  const s3 = settle(api);
  t('selection settles again after crossing', () => {
    assert.strictEqual(s3.queued, 0, 'queued ' + s3.queued);
    assert.ok(s3.chunks >= 1, 'chunks ' + s3.chunks);
  });
  api.dispose();

  console.log('\nworld-terrain-margin: ' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.log('  FAIL harness: ' + (e && e.stack || e)); process.exit(1); });
