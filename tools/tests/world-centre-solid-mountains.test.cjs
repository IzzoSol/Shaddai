// Centre solid-finish + Emberfall mountains/lava/stairs pins (2026-12-04).
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const B = fs.readFileSync(path.join(ROOT, 'public', 'world-buildings.js'), 'utf8');
const T = fs.readFileSync(path.join(ROOT, 'public', 'world-terrain.js'), 'utf8');
const V = fs.readFileSync(path.join(ROOT, 'public', 'world-volcano.js'), 'utf8');
const M = fs.readFileSync(path.join(ROOT, 'public', 'world-main.js'), 'utf8');
let passed = 0, failed = 0;
function test(name, fn) {
  try { const r = fn(); passed++; console.log('  ok  ' + name + (r ? '  — ' + r : '')); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}
test('facade bodies stay deep/solid with lit windows', () => {
  assert(B.includes('mat.color.lerp(new THREE.Color(0x9a9a9a), 0.10)'), 'solid body lift missing');
  assert(B.includes('mat.emissiveIntensity = Math.max(mat.emissiveIntensity || 0, 0.85)'), 'lit windows missing');
});
test('bands and belt courses are solid trim, not additive halos', () => {
  assert(!/function _band[\s\S]{0,600}AdditiveBlending/.test(B), '_band still additive');
  assert(!/function _beltCourses[\s\S]{0,600}AdditiveBlending/.test(B), '_beltCourses still additive');
});
test('nexus conduits are solid emissive strips', () => {
  assert(B.includes('BoxGeometry(fp * 0.010, H, 0.5)'), 'solid conduit width missing');
});
test('oracle orrery rings are tight solid metal', () => {
  assert(B.includes('domeR * (1.08 + i * 0.14)'), 'tight orrery radius missing');
});
test('square roof crowns rotate with their building (no diagonal bars)', () => {
  assert(B.includes('g.rotation.y = rotY || 0'), 'crown rotation missing');
  assert((B.match(/false, faceAng\)/g) || []).length >= 4, 'square crown calls do not pass faceAng');
  assert((B.match(/R \* 0\.012, 30, pal/g) || []).length >= 2, 'tower belt courses not spaced out');
});
test('museum dome is solid', () => {
  const m = B.match(/const glassMat = new THREE\.MeshStandardMaterial\(\{([\s\S]*?)\}\);/);
  assert(m, 'glassMat not found');
  assert(!/transparent/.test(m[1]), 'museum dome still transparent');
});
test('emberfall rim crest raised for skyline', () => {
  assert(T.includes('crest * 105'), 'rim crest 105 missing');
});
test('volcano builds peaks, lava flows, pools and stairs', () => {
  assert(V.includes("'emberfall-peak'") && V.includes("'emberfall-lava-flow'") && V.includes("'emberfall-lava-pool'") && V.includes("'emberfall-stair'"), 'volcano finish meshes missing');
  assert(V.includes('stats: _stats'), 'volcano stats missing');
});
test('volcano rebuild: displaced peaks, crater depth, carved channels (2026-12-05)', () => {
  assert(V.includes('_makePeak') && V.includes('vertexColors: true') && V.includes('flatShading: true'), 'displaced rocky peaks missing');
  assert(!V.includes('new THREE.ConeGeometry(RAD * 0.085'), 'bare cone peaks still present');
  assert(V.includes("'emberfall-crater'") && V.includes('LatheGeometry'), 'crater bowl missing');
  assert(V.includes("'emberfall-lava-channel'"), 'carved lava channels missing');
  assert(V.includes('RAD * 0.075') && V.includes('landing'), 'wide stairway with landings missing');
});
test('volcano ships by default in main', () => {
  assert(M.includes('!/[?&]volcano=0\\b/.test(location.search)'), 'volcano default-on gate missing');
});
console.log(`\nworld-centre-solid-mountains: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
