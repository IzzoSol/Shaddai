'use strict';
/* world-perf-guard.test.cjs — speck cull decisions stay identical while the
 * sweep is amortized across frames (2026-12-05 perf pass). The old step()
 * walked the whole mesh list every 0.25 s in one frame; tick() now spreads
 * the same per-mesh decisions over the same 0.25 s window. Contract:
 * a speck (< MIN_PX on screen) is hidden, a resolvable mesh is shown,
 * enable(false) restores everything at once, and the hidden count in
 * stats() always matches the meshes actually on the hide layer.
 * Run: node tools/tests/world-perf-guard.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require('./_three.cjs');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

global.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-perf-guard.js'), 'utf8'), { filename: 'world-perf-guard.js' });
const PG = globalThis.WorldPerfGuard;

function buildScene() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 5000);
  camera.position.set(0, 2, 0);
  const renderer = { domElement: { clientHeight: 800 } };
  const meshes = [];
  for (let i = 0; i < 40; i++) {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    // even indices: far specks; odd indices: near, clearly resolvable
    m.position.set(i % 2 === 0 ? 900 : 5, 2, i % 2 === 0 ? 900 : 5);
    scene.add(m); meshes.push(m);
  }
  scene.updateMatrixWorld(true);
  return { scene, camera, renderer, meshes };
}
function hiddenCount(meshes) { return meshes.filter(m => m.userData.__pgMask != null).length; }

const { scene, camera, renderer, meshes } = buildScene();
PG.attach({ THREE, scene, camera, renderer });

t('amortized ticks cover the whole list within one sweep window', () => {
  for (let i = 0; i < 30; i++) PG.tick(1 / 60);   // 0.5 s of frames > 0.25 s window
  assert.strictEqual(PG.stats().checked, meshes.length);
});

t('far specks hidden, near meshes shown', () => {
  meshes.forEach((m, i) => {
    if (i % 2 === 0) assert.ok(m.userData.__pgMask != null, 'speck ' + i + ' should be hidden');
    else assert.ok(m.userData.__pgMask == null, 'near mesh ' + i + ' should be shown');
  });
});

t('stats().hidden matches meshes actually hidden', () => {
  assert.strictEqual(PG.stats().hidden, hiddenCount(meshes));
  assert.strictEqual(PG.stats().hidden, 20);
});

t('a speck that becomes resolvable is restored on a later sweep', () => {
  meshes[0].position.set(5, 2, 5); scene.updateMatrixWorld(true);
  for (let i = 0; i < 30; i++) PG.tick(1 / 60);
  assert.ok(meshes[0].userData.__pgMask == null);
  assert.strictEqual(PG.stats().hidden, 19);
});

t('enable(false) restores every mesh immediately', () => {
  PG.enable(false);
  assert.strictEqual(hiddenCount(meshes), 0);
  assert.strictEqual(PG.stats().hidden, 0);
  PG.enable(true);
  for (let i = 0; i < 30; i++) PG.tick(1 / 60);
  assert.strictEqual(PG.stats().hidden, 19);
});

t('single tick processes only a bounded slice (no full-list spike)', () => {
  PG.enable(false);
  PG.tick(1 / 60);
  assert.ok(hiddenCount(meshes) < meshes.length / 2, 'one 60fps tick must not sweep the whole list');
});

console.log('world-perf-guard: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
