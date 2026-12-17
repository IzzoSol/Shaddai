'use strict';
/**
 * tools/tests/world-elevators-bridge-signage.test.cjs — skybridge destination
 * signage guard (2026-12-16 polish pass): every agent-building skybridge off
 * the Sky Nexus deck names where it lands (previously origin signs only).
 * Run: node tools/tests/world-elevators-bridge-signage.test.cjs
 */
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..', '..');

global.window = global;
global.location = { search: '' };
const ctx2d = () => new Proxy({}, {
  get(t, p) {
    if (p in t) return t[p];
    if (p === 'measureText') return () => ({ width: 10 });
    if (p === 'createLinearGradient' || p === 'createRadialGradient') return () => ({ addColorStop() {} });
    return () => {};
  },
  set(t, p, v) { t[p] = v; return true; },
});
const el = () => ({ style: {}, width: 0, height: 0, appendChild() {}, addEventListener() {}, setAttribute() {}, querySelectorAll: () => [], getContext: () => ctx2d() });
global.document = { createElement: el, body: el(), addEventListener() {}, activeElement: null };
const THREE = require('./_three.cjs');
global.THREE = THREE;
require(path.join(ROOT, 'public/world-layout.js'));
require(path.join(ROOT, 'public/world-elevators.js'));

const scene = new THREE.Scene();
const pp = new THREE.Vector3(0, 23.34, 0);
global.buildWorldElevators({ THREE, scene, layout: global.WORLD_LAYOUT, playerPos: pp, getGroundY: () => 23.34 });
scene.updateMatrixWorld(true);

const signs = [];
scene.traverse(o => { if (o.name === 'nexus-bridge-destination-sign') signs.push(o); });
const codes = (global.WORLD_LAYOUT.sectors || [])
  .map(s => String(s.code).toUpperCase()).filter(c => c !== 'SHADDAI');

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }

test('one destination sign per agent-building skybridge (' + codes.length + ')', () =>
  assert.strictEqual(signs.length, codes.length, 'signs=' + signs.map(s => s.userData.signText).join('|')));
codes.forEach(c => test('destination sign: ' + c + ' BRIDGE', () =>
  assert(signs.some(s => s.userData.signText === c + ' BRIDGE'), 'missing ' + c)));
test('signs sit above deck level, finite positions', () =>
  signs.forEach(s => assert(isFinite(s.position.x) && isFinite(s.position.z) && s.position.y > 3,
    'bad sign pos ' + JSON.stringify(s.position))));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
