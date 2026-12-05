'use strict';
// tools/tests/world-fog-output.test.cjs — white-film regression: the realm composer must end with an
// output (tone-map + sRGB) pass, fog must stay off by default, train seat bases must reach the floor.
// Run: node tools/tests/world-fog-output.test.cjs
const fs = require('fs'), path = require('path'), assert = require('assert');
let pass = 0, fail = 0; const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };
const main = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-main.js'), 'utf8');
test('composer ends with an output pass applying tonemapping + colorspace (no linear-raw film)', () => {
  const bloomAt = main.indexOf('composer.addPass(bloom)');
  const outAt = main.indexOf('composer.addPass(_outputPass)');
  assert(bloomAt > 0 && outAt > bloomAt, 'output pass must be added after bloom');
  assert(main.includes('#include <tonemapping_fragment>') && main.includes('#include <colorspace_fragment>'), 'output shader must tonemap + convert');
  assert(!main.includes('#include <tonemapping_fragment> #include'), 'output shader includes must be on their own lines (mid-line includes do not compile)');
  assert(main.includes("from 'three/addons/postprocessing/ShaderPass.js'"), 'ShaderPass import present');
});
test('flat sky background is inverse-ACES compensated so the composer cannot pale it into a film', () => {
  const sky = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-sky-v4.js'), 'utf8');
  assert(sky.includes('function setBackground(') && sky.includes('_rrtInv'), 'inverse-ACES background compensation present');
  assert((sky.match(/setBackground\(/g) || []).length >= 3, 'both themed and day/night background writes go through setBackground');
  assert(!sky.includes('scene.background.copy(palCur.bg)'), 'no uncompensated themed background write remains');
});
test('scene fog stays off by default (density 0 unless ?fog=1)', () => {
  assert(main.includes("window.__SHD_FOG_ON = /[?&]fog=1\\b/.test(location.search)"));
  assert(main.includes('if(!window.__SHD_FOG_ON) scene.fog.density = 0;'));
});
const T = require(path.join(__dirname, '..', 'ual', 'node_modules', 'three', 'build', 'three.cjs'));
global.window = {}; require(path.join(__dirname, '..', '..', 'public', 'world-train-v2.js'));
const g = window.buildMaglevTrainV2({ THREE: T }), ud = g.userData;
const inst = []; g.traverse(o => { if (o.isInstancedMesh) inst.push(o); });
test('train seat bases reach the cabin floor and tops meet the sit points (no floating cushions)', () => {
  const base = inst[0], m = new T.Matrix4(), p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3();
  ud.seats.forEach((seat, i) => {
    if (seat.kind === 'bar') return; // stools: post instance carries them
    base.getMatrixAt(i, m); m.decompose(p, q, s);
    const bottom = p.y - 0.06 * s.y, top = p.y + 0.06 * s.y;
    assert(Math.abs(bottom - ud.cabin.floorY) < 0.02, seat.kind + ' seat ' + i + ' bottom ' + bottom.toFixed(3) + ' != floor ' + ud.cabin.floorY);
    assert(Math.abs(top - seat.y) < 0.02, seat.kind + ' seat ' + i + ' top ' + top.toFixed(3) + ' != sit y ' + seat.y);
  });
});
test('lounge seat backs stay inside the cabin wall (outer face <= halfW)', () => {
  const back = inst[1], m = new T.Matrix4(), p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3();
  ud.seats.forEach((seat, i) => {
    if (seat.kind !== 'lounge') return;
    back.getMatrixAt(i, m); m.decompose(p, q, s);
    const outer = Math.abs(p.x) + 0.05 * s.z; // back depth axis after yaw: half-depth 0.05*scaleZ
    assert(outer <= ud.cabin.halfW + 0.01, 'lounge back ' + i + ' outer ' + outer.toFixed(3) + ' > ' + ud.cabin.halfW);
  });
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
