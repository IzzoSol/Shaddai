'use strict';
/**
 * tools/tests/world-interiors-door-floorgate.test.cjs — ground-door floor band
 * for public/world-interiors.js (2026-12-03 centre doors slice): the ENTER
 * prompt for ground doors must fire at lounge level only — not from the
 * floor-2 deck (+46u), not while flying, not from the bazaar cavern below.
 * The sky-temple door keeps its deck-altitude gate. Missing heightAt / missing
 * player y keep the old contract (mirrors the v3 door Y-gate).
 * Run: node tools/tests/world-interiors-door-floorgate.test.cjs
 */
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..', '..');

global.window = global;
global.location = { search: '' };
const el = () => ({ style: {}, appendChild() {}, addEventListener() {}, setAttribute() {}, querySelectorAll: () => [] });
global.document = { createElement: el, body: el(), addEventListener() {}, activeElement: null };
const THREE = require(path.join(ROOT, 'tools/ual/node_modules/three/build/three.cjs'));
global.THREE = THREE;
require(path.join(ROOT, 'public/world-layout.js'));
require(path.join(ROOT, 'public/world-interiors.js'));
const L = global.WORLD_LAYOUT;
const GROUND = 23.34;   /* real v4 heightmap centre pad height (units) */

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }

function build(playerPos) {
  return global.buildWorldInteriors({ THREE, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), controls: {}, playerPos, layout: L });
}
function at(I, pp, x, z, y) { pp.set(x, y, z); return I.nearestDoor(x, z); }

const pp = new THREE.Vector3(0, GROUND, 70);
global.WORLD_HEIGHT_AT = () => GROUND;
const I = build(pp);

test('ground door fires at lounge level (ORACLE front, inside wall+16)', () => {
  const d = at(I, pp, 270, 0, GROUND);
  assert.ok(d && d.code === 'ORACLE', 'expected ORACLE, got ' + JSON.stringify(d));
});

test('no ghost door from the floor-2 deck (+46u)', () => {
  assert.strictEqual(at(I, pp, 270, 0, GROUND + 46), null);
});

test('no ghost door while flying above the building', () => {
  assert.strictEqual(at(I, pp, 270, 0, GROUND + 120), null);
});

test('no ghost door from below (bazaar cavern depth)', () => {
  assert.strictEqual(at(I, pp, 270, 0, GROUND - 80), null);
});

test('door still fires standing on tall entry steps (+3.5 m, Colosseum podium)', () => {
  const d = at(I, pp, 270, 0, GROUND + 3.5 * (7 / 1.8));
  assert.ok(d && d.code === 'ORACLE', 'steps stand must keep the prompt, got ' + JSON.stringify(d));
});

test('QUILL door: ground fires, flying does not', () => {
  const qd = Math.hypot(170, 294), qx = 170 - 170 / qd * 120, qz = 294 - 294 / qd * 120;
  const d = at(I, pp, qx, qz, GROUND);
  assert.ok(d && d.code === 'QUILL', 'expected QUILL, got ' + JSON.stringify(d));
  assert.strictEqual(at(I, pp, qx, qz, GROUND + 120), null);
});

test('sky-temple door keeps its deck-altitude gate', () => {
  const d = at(I, pp, 0, -215, 216);
  assert.ok(d && d.code === 'SHADDAI', 'expected SHADDAI at temple deck, got ' + JSON.stringify(d));
  assert.strictEqual(at(I, pp, 0, -215, GROUND), null);
});

test('back-side approach still gated by the front cone', () => {
  assert.strictEqual(at(I, pp, 410, 0, GROUND), null);
});

test('missing heightAt keeps the old contract (no floor gate)', () => {
  delete global.WORLD_HEIGHT_AT;
  const pp2 = new THREE.Vector3(270, GROUND + 120, 0);
  const I2 = build(pp2);
  const d = I2.nearestDoor(270, 0);
  assert.ok(d && d.code === 'ORACLE', 'without terrain height the door must stay usable, got ' + JSON.stringify(d));
  global.WORLD_HEIGHT_AT = () => GROUND;
});

test('missing player y keeps the old contract', () => {
  const pp3 = { x: 270, z: 0 };   /* no y: pyKnown false → floor band must not block */
  const I3 = build(pp3);
  const d = I3.nearestDoor(270, 0);
  assert.ok(d && d.code === 'ORACLE', 'missing y must keep the old contract, got ' + JSON.stringify(d));
});

console.log('\nworld-interiors-door-floorgate: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
