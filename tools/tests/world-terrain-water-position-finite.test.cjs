'use strict';
/* world-terrain-water-position-finite.test.cjs — terrain/water position sampling
 * fails closed on bad numbers (2026-12-04 realm loop, terrain/water/FPS rotation).
 * meshHeightAt already returns sea level for NaN/Infinity samples; the sibling
 * seams must hold the same contract: groundAt never returns NaN, height extras
 * can never raise the ground to Infinity, and a bad camera sample never NaNs
 * the ocean follow meshes. Water bodyAt(Infinity) is pinned as already-null
 * (padded depth bake reads mask 0 beyond the bounds).
 * Run: node tools/tests/world-terrain-water-position-finite.test.cjs */
const assert = require('assert'), path = require('path'), fs = require('fs'), vm = require('vm');
const THREE = require(path.join(__dirname, '../ual/node_modules/three/build/three.cjs'));

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + ': ' + e.message); } }

const ROOT = path.join(__dirname, '..', '..');
const PM = 7 / 1.8;

// ── water ──
global.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'public/world-water.js'), 'utf8'), { filename: 'world-water.js' });

function buildOcean() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1.6, 1, 20000);
  camera.position.set(10 * PM, 30 * PM, 20 * PM);
  const renderer = { capabilities: { getMaxAnisotropy: () => 4 } };
  const heightAt = () => -4 * PM;   // deep everywhere: edge texels carry depth
  const w = window.buildWorldWater({
    THREE, scene, camera, renderer, heightAt,
    bodies: [{ type: 'ocean', center: [0, 0], radius: 100 * PM, level: 0, depthRes: 32 }]
  });
  return { w, camera };
}

t('water: Infinity/NaN positions read as off-water (null/false), never NaN heights', () => {
  const { w } = buildOcean();
  w.update(3.25, 0);
  const hRef = w.waterHeightAt(0, 0, 3.25);
  assert.ok(isFinite(hRef), 'reference height finite');
  for (const [x, z] of [[Infinity, 0], [0, -Infinity], [NaN, 0], [0, NaN], [Infinity, Infinity]]) {
    assert.strictEqual(w.waterHeightAt(x, z, 3.25), null, 'height null at ' + x + ',' + z);
    assert.strictEqual(w.waterSampleAt(x, z, 3.25), null, 'sample null at ' + x + ',' + z);
    assert.strictEqual(w.currentAt(x, z, 3.25, 0.3), null, 'current null at ' + x + ',' + z);
    assert.strictEqual(w.isWater(x, z), false, 'isWater false at ' + x + ',' + z);
  }
  assert.strictEqual(w.waterHeightAt(0, 0, 3.25), hRef, 'valid height unchanged');
  w.dispose();
});

t('water: a NaN camera sample never NaNs the ocean follow meshes', () => {
  const { w, camera } = buildOcean();
  w.update(1, 0);
  const xs = [], zs = [];
  w.group.traverse(o => { if (o.isMesh) { xs.push(o.position.x); zs.push(o.position.z); } });
  assert.ok(xs.length > 0 && xs.every(isFinite) && zs.every(isFinite), 'follow meshes finite after valid update');
  const xRef = xs[0], zRef = zs[0];
  camera.position.set(NaN, NaN, NaN);
  w.update(2, 0);
  const xs2 = [], zs2 = [];
  w.group.traverse(o => { if (o.isMesh) { xs2.push(o.position.x); zs2.push(o.position.z); } });
  assert.ok(xs2.every(isFinite) && zs2.every(isFinite), 'follow meshes stay finite after NaN camera, got ' + xs2[0] + ',' + zs2[0]);
  assert.strictEqual(xs2[0], xRef, 'follow X keeps last finite camera X');
  assert.strictEqual(zs2[0], zRef, 'follow Z keeps last finite camera Z');
  camera.position.set(Infinity, 0, -Infinity);
  w.update(3, 0);
  const xs3 = [];
  w.group.traverse(o => { if (o.isMesh) xs3.push(o.position.x); });
  assert.ok(xs3.every(isFinite), 'follow meshes stay finite after Infinity camera');
  camera.position.set(5 * PM, 30 * PM, 6 * PM);
  w.update(4, 0);
  const xs4 = [];
  w.group.traverse(o => { if (o.isMesh) xs4.push(o.position.x); });
  assert.ok(Math.abs(xs4[0] - 5 * PM) < 1e-9, 'valid camera still drives the follow meshes');
  w.dispose();
});

// ── terrain ──
const TSRC = fs.readFileSync(path.join(ROOT, 'public/world-terrain-v4.js'), 'utf8');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/terrain/terrain.json'), 'utf8'));
const bin = fs.readFileSync(path.join(ROOT, 'public/assets/terrain/height16.bin'));
const N = meta.size_px, NM1 = N - 1, HALF = +meta.half_units;
const HA = +meta.min_m * PM, HB = (+meta.max_m - +meta.min_m) / 65535 * PM;
const SEA_U = (+meta.sea_level_m || 0) * PM;
const INV_CELL = NM1 / (2 * HALF);
const HD = new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2);

function loadGroundAt() {
  const m = TSRC.match(/groundAt: function \(x, z\) \{([\s\S]*?)\},   \/\/ raw heightmap only/);
  assert(m, 'groundAt not found in source');
  const factory = new Function('HALF', 'INV_CELL', 'NM1', 'N', 'HD', 'HA', 'HB', 'SEA_U',
    'return function groundAt(x, z) {' + m[1] + '};');
  return factory(HALF, INV_CELL, NM1, N, HD, HA, HB, SEA_U);
}

function loadHeightAt() {
  const mh = TSRC.match(/function meshHeightAt\(x, z\) \{[\s\S]*?\n    \}/);
  const ha = TSRC.match(/function heightAt\(x, z\) \{[\s\S]*?\n    \}/);
  assert(mh && ha, 'heightAt/meshHeightAt not found in source');
  const factory = new Function('HALF', 'INV_CELL', 'NM1', 'N', 'HD', 'HA', 'HB', 'SEA_U',
    'var EXTRA = { fn: null }; var RIDE = [];\n' + mh[0] + '\n' + ha[0] +
    '\nreturn { heightAt: heightAt, meshHeightAt: meshHeightAt, EXTRA: EXTRA, RIDE: RIDE };');
  return factory(HALF, INV_CELL, NM1, N, HD, HA, HB, SEA_U);
}

t('terrain: groundAt(NaN) returns sea level, never NaN (same contract as meshHeightAt)', () => {
  const g = loadGroundAt();
  assert.strictEqual(g(NaN, 0), SEA_U, 'groundAt(NaN,0)');
  assert.strictEqual(g(0, NaN), SEA_U, 'groundAt(0,NaN)');
  assert.strictEqual(g(NaN, NaN), SEA_U, 'groundAt(NaN,NaN)');
  assert.strictEqual(g(Infinity, 0), SEA_U, 'Infinity returns sea level, mirroring meshHeightAt');
  assert.strictEqual(g(0, -Infinity), SEA_U, '-Infinity returns sea level, mirroring meshHeightAt');
  assert.strictEqual(g(-HALF, -HALF), HA + HB * HD[0], 'corner sample exact');
  assert.ok(isFinite(g(0, 0)), 'spawn ground finite');
});

t('terrain: height extras can never raise the ground to Infinity or NaN', () => {
  const T = loadHeightAt();
  const base = T.heightAt(0, 0);
  assert.ok(isFinite(base), 'base height finite');
  T.EXTRA.fn = () => Infinity;
  assert.strictEqual(T.heightAt(0, 0), base, 'Infinity height extra ignored');
  assert.strictEqual(T.meshHeightAt(0, 0), base, 'Infinity extra ignored by meshHeightAt too');
  T.EXTRA.fn = () => NaN;
  assert.strictEqual(T.heightAt(0, 0), base, 'NaN height extra ignored');
  T.EXTRA.fn = () => base + 10;
  assert.strictEqual(T.heightAt(0, 0), base + 10, 'valid height extra still raises the ground');
  T.EXTRA.fn = null;
  T.RIDE.push(() => Infinity);
  assert.strictEqual(T.heightAt(0, 0), base, 'Infinity ride extra ignored');
  T.RIDE.length = 0;
  T.RIDE.push(() => base + 5);
  assert.strictEqual(T.heightAt(0, 0), base + 5, 'valid ride extra still raises the ground');
  assert.strictEqual(T.meshHeightAt(0, 0), base, 'ride extras never raise the mesh ground');
});

console.log('\nworld-terrain-water-position-finite: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
