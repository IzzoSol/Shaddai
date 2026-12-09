'use strict';
/**
 * tools/tests/world-centre-excess-cut.test.cjs — centre excess cut
 * (Izzo 2026-12-08 "Cut the excess first, then fix"). Default: white
 * placeholder boxes/diamond hidden, sky beams opacity 0, duplicate bazaar
 * zone [-100,100] (floor/ring/arch + its 8 stalls) not built, underground
 * bazaar not built, NEWS kiosk label hidden, QUILL'S STUDY not built.
 * ?excess=1 restores all of it. Kept untouched: seven agent sector
 * buildings, hub monument (fountain/lamp/holo), centre stall ring.
 * Run: node tools/tests/world-centre-excess-cut.test.cjs
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
const main = fs.readFileSync(path.join(ROOT, 'public', 'world-main.js'), 'utf8');
const bld = fs.readFileSync(path.join(ROOT, 'public', 'world-buildings.js'), 'utf8');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

const FLAG = '/[?&]excess=1(?:&|$|#)/';

test('flag: CENTRE_EXCESS is exactly ?excess=1 in location.search (world-main)', () => {
  assert.ok(main.includes('const CENTRE_EXCESS = ' + FLAG + '.test(location.search);'),
    'CENTRE_EXCESS flag line missing or changed');
  const re = /[?&]excess=1(?:&|$|#)/;
  assert.strictEqual(re.test(''), false);
  assert.strictEqual(re.test('?time=0.5&bundle=0'), false);
  assert.strictEqual(re.test('?excess=1'), true);
  assert.strictEqual(re.test('?time=0.5&excess=1'), true);
  assert.strictEqual(re.test('?excess=1&time=0.5'), true);
  assert.strictEqual(re.test('?excess=10'), false);
  assert.strictEqual(re.test('?excess=0'), false);
});

test('flag: world-buildings uses the same ?excess=1 test inline', () => {
  assert.ok(bld.includes('if(' + FLAG + '.test(location.search)) _buildQuillStudy(qsx, qsz);'),
    'QUILL STUDY gate missing or changed');
});

test('default cut: placeholder boxes/diamond hidden, restored by ?excess=1', () => {
  assert.ok(main.includes('placeholder.visible = CENTRE_EXCESS; scene.add(placeholder);'),
    'placeholder visibility gate missing');
});

test('default cut: sky beams opacity 0, pulse restored by ?excess=1, rotation kept', () => {
  assert.ok(main.includes('padBeam.material.opacity=CENTRE_EXCESS?0.08+0.05*pulse:0; padBeam.rotation.y=t*0.3;'),
    'padBeam opacity gate missing or rotation dropped');
});

test('default cut: underground bazaar build gated', () => {
  assert.ok(main.includes('if(CENTRE_EXCESS && window.WorldUndergroundBazaar) window.WorldUndergroundBazaar.build('),
    'underground bazaar gate missing');
  assert.ok(!/(^|[^&])if\(window\.WorldUndergroundBazaar\)/.test(main),
    'ungated underground bazaar build remains');
});

test('default cut: NEWS kiosk label hidden before any render', () => {
  assert.ok(main.includes("function renderNewsLabel(){ if(!CENTRE_EXCESS){ newsLabel.style.display='none'; return; }"),
    'news label gate missing');
});

test('default cut: duplicate bazaar zone [-100,100] floor/ring/arch gated', () => {
  assert.ok(main.includes('const BAZAAR = { pos:new THREE.Vector3(-100,0,100), stalls:[], near:null };'),
    'BAZAAR anchor moved');
  assert.ok(main.includes('if(CENTRE_EXCESS){ // cut: duplicate bazaar zone (centre marketplace kept)'),
    'duplicate bazaar zone gate missing');
});

test('default cut: duplicate bazaar 8 stalls gated (no floating stalls)', () => {
  assert.ok(main.includes('for(let i=0;CENTRE_EXCESS&&i<8;i++){ // cut: duplicate bazaar stalls'),
    'duplicate bazaar stalls gate missing');
});

test('default cut: QUILL STUDY build gated, study builder itself kept', () => {
  assert.ok(bld.includes('function _buildQuillStudy') || bld.includes('_buildQuillStudy =') || bld.includes('_buildQuillStudy('),
    'quill study builder gone');
  const calls = bld.match(/_buildQuillStudy\(qsx, qsz\)/g) || [];
  assert.strictEqual(calls.length, 1, 'expected exactly one gated _buildQuillStudy call');
});

test('kept: seven agent sector buildings ungated in build queue', () => {
  for (const name of ['SHADDAI', 'NEXUS', 'ZEROX', 'QUILL', 'ORACLE', 'PIKADON', 'TURTLE']) {
    assert.ok(bld.includes("sec('" + name + "')"), name + ' sector missing');
  }
  for (const call of [
    "_buildBazaarCenter(S.SHADDAI.pos[0], S.SHADDAI.pos[1])",
    "buildProceduralBuilding('nexus-hub'",
    "buildProceduralBuilding('library'",
    "buildProceduralBuilding('aegis'",
    "buildProceduralBuilding('museum'",
    "buildProceduralBuilding('markets-exchange'",
    "buildProceduralBuilding('oracle-spire'",
  ]) {
    assert.ok(bld.includes('function(){ ' + call), 'kept build missing/changed: ' + call);
  }
});

test('kept: hub monument fountain/lamp/holo + centre stall ring ungated', () => {
  assert.ok(bld.includes('window.__hubMonument = { group: monument'),
    'hub monument export missing');
  assert.ok(bld.includes('const STALL_R = 72;'), 'centre stall ring radius changed');
  assert.ok(bld.includes('const sx = cx + Math.cos(a) * STALL_R;'),
    'centre stall ring placement missing');
  assert.ok(!bld.includes('excess=1') || (bld.match(/excess=1/g) || []).length === 1,
    'excess gate leaked into kept world-buildings code');
});

test('scope: no Sky Nexus/Observatory or canon GLB gating added', () => {
  const gates = (main.match(/CENTRE_EXCESS/g) || []).length;
  assert.strictEqual(gates, 7, 'expected flag definition + exactly 6 CENTRE_EXCESS gates in world-main, got ' + gates);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
