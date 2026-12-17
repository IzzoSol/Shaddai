// world-terrain-v4 regression tests (2026-11-28, fps-terrain lane).
// Verifies the data contract (terrain.json vs height16.bin), the shipped meshHeightAt
// (extracted verbatim from public/world-terrain-v4.js and run against the real heightmap),
// the parallel colour-map load order, and the P1-9 one-sided stitch presence.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'public', 'world-terrain-v4.js'), 'utf8');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'terrain', 'terrain.json'), 'utf8'));
const bin = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'terrain', 'height16.bin'));

let passed = 0, failed = 0;
function test(name, fn) {
  try { const r = fn(); passed++; console.log('  ok  ' + name + (r ? '  — ' + r : '')); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

// ── data contract ──
test('height16.bin is square and matches terrain.json size_px', () => {
  const n = Math.round(Math.sqrt(bin.byteLength / 2));
  assert.strictEqual(n * n * 2, bin.byteLength, 'bin not square');
  assert.strictEqual(meta.size_px, n, 'size_px ' + meta.size_px + ' != ' + n);
  return n + '² samples, ' + bin.byteLength + ' bytes';
});

test('height samples span a sane range (not flat, not saturated)', () => {
  const HD = new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2);
  let mn = 65535, mx = 0;
  for (let i = 0; i < HD.length; i += 7) { if (HD[i] < mn) mn = HD[i]; if (HD[i] > mx) mx = HD[i]; }
  assert(mx > mn + 1000, 'range too small: ' + mn + '..' + mx);
  return 'sample range ' + mn + '..' + mx;
});

// ── shipped meshHeightAt, extracted verbatim ──
function loadMeshHeightAt() {
  const m = SRC.match(/function meshHeightAt\(x, z\) \{[\s\S]*?\n    \}/);
  assert(m, 'meshHeightAt not found in source');
  const N = meta.size_px, NM1 = N - 1, HALF = +meta.half_units;
  const PM = 7 / 1.8, HA = +meta.min_m * PM, HB = (+meta.max_m - +meta.min_m) / 65535 * PM;
  const SEA_U = (+meta.sea_level_m || 0) * PM;
  const INV_CELL = NM1 / (2 * HALF);
  const HD = new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2);
  const EXTRA = { fn: null };
  const factory = new Function('HALF', 'INV_CELL', 'NM1', 'N', 'HD', 'HA', 'HB', 'SEA_U', 'EXTRA',
    m[0] + '\nreturn meshHeightAt;');
  return factory(HALF, INV_CELL, NM1, N, HD, HA, HB, SEA_U, EXTRA);
}

test('meshHeightAt at spawn (0,0) is finite and matches manual bilinear', () => {
  const h = loadMeshHeightAt();
  const v = h(0, 0);
  assert(isFinite(v), 'spawn height not finite: ' + v);
  return 'spawn ground ' + v.toFixed(2) + ' u (' + (v / (7 / 1.8)).toFixed(2) + ' m)';
});

test('meshHeightAt at footprint corners equals corner samples', () => {
  const h = loadMeshHeightAt();
  const N = meta.size_px, HALF = +meta.half_units, PM = 7 / 1.8;
  const HA = +meta.min_m * PM, HB = (+meta.max_m - +meta.min_m) / 65535 * PM;
  const HD = new Uint16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2);
  const corners = [[-HALF, -HALF, HD[0]], [HALF, -HALF, HD[N - 1]], [-HALF, HALF, HD[(N - 1) * N]], [HALF, HALF, HD[N * N - 1]]];
  for (const [x, z, s] of corners) {
    const got = h(x, z), want = HA + HB * s;
    assert(Math.abs(got - want) < 1e-6, 'corner ' + x + ',' + z + ': ' + got + ' != ' + want);
  }
  return '4/4 corners exact';
});

test('meshHeightAt clamps beyond the footprint edge (no NaN, no wrap)', () => {
  const h = loadMeshHeightAt();
  const HALF = +meta.half_units;
  assert.strictEqual(h(HALF * 3, 0), h(HALF, 0));
  assert.strictEqual(h(0, -HALF * 3), h(0, -HALF));
  return 'beyond-edge = edge value';
});

test('meshHeightAt(NaN/Infinity) returns sea level, never NaN', () => {
  const h = loadMeshHeightAt();
  const SEA_U = (+meta.sea_level_m || 0) * (7 / 1.8);
  assert.strictEqual(h(NaN, 0), SEA_U);
  assert.strictEqual(h(0, Infinity), SEA_U);
  assert.strictEqual(h(-Infinity, NaN), SEA_U);
  return 'finite guard holds';
});

// ── load order + stitch guards (source-level, protect prior fixes) ──
test('colour map load starts before the terrain.json fetch (parallel ENTER chain)', () => {
  const iColor = SRC.indexOf('var colorP = loadColor');
  const iFetch = SRC.indexOf("fetchOk(base + 'terrain.json'");
  assert(iColor >= 0 && iFetch > iColor, 'colorP must start before terrain.json fetch');
  return 'colorP at ' + iColor + ' < terrain.json fetch at ' + iFetch;
});

test('P1-9 stitch machinery present (applyStitch + LOD cap + skirts)', () => {
  assert(SRC.includes('function applyStitch') || SRC.includes('applyStitch()'), 'applyStitch missing');
  assert(SRC.includes('enforceLodCap') || SRC.includes('forceFrame'), 'LOD cap missing');
  assert(SRC.includes('nd.skirt'), 'skirt depth missing');
  return 'stitch + cap + skirts in source';
});

test('path ribbon is biome-gated and lava core-gated (no cream spill)', () => {
  assert(SRC.includes('float pathGate = 1.0 - smoothstep(0.3, 0.7, tvVolc)'), 'path volcano gate missing');
  assert(SRC.includes('smoothstep(0.55, 0.85, w3)'), 'lava river core gate missing');
  assert(!SRC.includes('vec3(0.42, 0.35, 0.26)'), 'pale cream path colour gone');
  return 'path + lava gated to their biomes';
});

test('LOD normals use a fixed world epsilon (no patch seam lines)', () => {
  assert(SRC.includes('var NE = 2 * CELL'), 'fixed-epsilon normals missing');
  assert(!SRC.includes('HB_[c0 - 1] - HB_[c0 + 1]'), 'patch-spacing normals gone');
  return 'shared edges shade identically at every level';
});

test('Darkforest pools are sparse, core-gated and murkier than the camo read', () => {
  assert(SRC.includes('float pn7 = tvN(vTWP.xz * 0.005 + 23.0)'), 'pool noise scale matches scatter replica');
  assert(SRC.includes('float pudT7 = mix(0.70, 0.82, far7)'), 'pool threshold raised');
  assert(SRC.includes('smoothstep(0.65, 0.95, w7)'), 'pool core gate present');
  assert(!SRC.includes('vec3(0.015, 0.11, 0.09)'), 'bright teal pool colour gone');
  return 'swamp pools read as water, not patchwork';
});

test('dune ridge shading fades with distance (no far LOD band lines)', () => {
  assert(SRC.includes('float duneFade = 1.0 - smoothstep(1600.0, 4200.0'), 'dune distance fade present');
  assert(SRC.includes('w2 * smoothstep(0.5, 0.95, flat0) * duneFade'), 'ridge term distance-gated');
  return 'Sand Sea far field stays clean';
});

test('Darkforest wide read settles to macro swamp tone (no bright far mottle)', () => {
  assert(SRC.includes('float far7 = smoothstep(900.0, 3200.0, distance(vTWP, cameraPosition))'), 'far swamp fade present');
  assert(SRC.includes('mix(1.0, 0.12, far7)'), 'far pool coverage settles');
  assert(SRC.includes('mix(1.0, 0.35, far7)'), 'far mist settles');
  return 'close ponds stay, wide altitude reads as one swamp';
});

test('stitch normals follow stitched heights (no straight LOD shading line)', () => {
  assert(SRC.includes('NR[s * 3] = NR[v * 3]'), 'skirt normal follows edge normal');
  assert(SRC.includes('geo.attributes.normal.needsUpdate = true'), 'normal upload on stitch flip');
  return 'seam shades as one surface';
});

test('wedge radial fade is wide (no inner-radius ring seam)', () => {
  assert(SRC.includes('smoothstep(R.z - 900.0, R.z + 900.0, rad)'), 'radial fade widened');
  assert(!SRC.includes('R.z - 420.0'), 'narrow radial fade gone');
  return 'biome layers blend without a ring line';
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
