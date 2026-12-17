'use strict';
/**
 * tools/tests/world-elevators-finite.test.cjs — finite seams for
 * public/world-elevators.js (2026-12-04 buildings slice): boarding must fail
 * closed on a non-finite player height (the floor gate must not vanish), and a
 * bad frame clock (NaN/Infinity dt or t) must not poison pad position, cabin
 * doors, or the rider. Valid inputs keep the exact old behaviour.
 * Run: node tools/tests/world-elevators-finite.test.cjs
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
const el = (tag) => ({ style: {}, width: 0, height: 0, appendChild() {}, addEventListener() {}, setAttribute() {}, querySelectorAll: () => [], getContext: () => ctx2d() });
global.document = { createElement: el, body: el(), addEventListener() {}, activeElement: null };
const THREE = require('./_three.cjs');
global.THREE = THREE;
require(path.join(ROOT, 'public/world-layout.js'));
require(path.join(ROOT, 'public/world-elevators.js'));

const GROUND = 23.34;
const pp = new THREE.Vector3(0, GROUND, 0);
const E = global.buildWorldElevators({ THREE, scene: new THREE.Scene(), layout: global.WORLD_LAYOUT, playerPos: pp, getGroundY: () => GROUND });

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }

const p = E.platforms.find((q) => !q.interiorOnly && !q.locked && q.type === 'elev');
assert.ok(p, 'no plaza-boardable elevator platform built');

function placeAtPad() { pp.set(p.curPos.x, p.curPos.y, p.curPos.z); p.isRiding = false; global._elevatorRiding = false; }

test('valid boarding still works at the pad floor', () => {
  placeAtPad();
  const info = E.nearestInfo(pp.x, pp.z);
  assert.ok(info && isFinite(info.dist), 'expected ride prompt at pad, got ' + JSON.stringify(info));
  assert.strictEqual(E.tryBoard(pp.x, pp.z), true, 'valid tryBoard must board');
  assert.strictEqual(pp.y, p.curPos.y, 'rider must dock onto the pad');
});

test('NaN player height fails closed: no prompt, no teleport board', () => {
  placeAtPad();
  const x0 = pp.x, z0 = pp.z;
  pp.y = NaN;
  assert.strictEqual(E.nearestInfo(pp.x, pp.z), null, 'NaN height must not show a ride prompt');
  assert.strictEqual(E.tryBoard(pp.x, pp.z), false, 'NaN height must not board');
  assert.ok(pp.x === x0 && pp.z === z0 && Number.isNaN(pp.y), 'refused board must not move the player');
});

test('NaN scan coords fail closed', () => {
  placeAtPad();
  assert.strictEqual(E.nearestInfo(NaN, pp.z), null);
  assert.strictEqual(E.tryBoard(pp.x, NaN), false);
});

test('NaN frame clock does not poison pad, cabin, or player', () => {
  placeAtPad();
  for (let i = 0; i < 5; i++) E.update(NaN, NaN);
  assert.ok(isFinite(p.curPos.y), 'pad Y poisoned by NaN clock: ' + p.curPos.y);
  assert.ok(isFinite(p.group.position.y), 'pad mesh Y poisoned by NaN clock: ' + p.group.position.y);
  assert.ok(isFinite(pp.y), 'player Y poisoned by NaN clock: ' + pp.y);
  if (p.cabin) assert.ok(isFinite(p.doorOpen), 'cabin door state poisoned: ' + p.doorOpen);
});

test('Infinity frame clock does not poison pad mesh', () => {
  placeAtPad();
  E.update(Infinity, Infinity);
  assert.ok(isFinite(p.curPos.y), 'pad Y poisoned by Infinity clock: ' + p.curPos.y);
  assert.ok(isFinite(p.group.position.y), 'pad mesh Y poisoned by Infinity clock: ' + p.group.position.y);
});

// bounded seam (2026-12-06): huge finite t overflowed t*1.3..t*3.5 into
// sin(Infinity)=NaN pad meshes, and huge finite dt blew pauseT to -1e308,
// unlocking a locked lift's 1e9 dwell.
test('huge finite frame clock does not poison pad mesh', () => {
  placeAtPad();
  E.update(0.016, 1.5e308);
  assert.ok(isFinite(p.curPos.y), 'pad Y poisoned by huge clock: ' + p.curPos.y);
  assert.ok(isFinite(p.group.position.y), 'pad mesh Y poisoned by huge clock: ' + p.group.position.y);
  if (p.halo) assert.ok(isFinite(p.halo.material.opacity), 'halo opacity poisoned: ' + p.halo.material.opacity);
});

test('huge finite dt stays bounded and cannot unlock a locked lift', () => {
  placeAtPad();
  p.pauseT = 3.6;
  E.update(1e308, 1.0);
  assert.ok(p.pauseT > -5, 'pauseT blew past the dt cap: ' + p.pauseT);
  const locked = E.platforms.find((q) => q.locked);
  if (locked) {
    const y0 = locked.curPos.y;
    E.update(1e308, 1.0);
    assert.ok(locked.pauseT > 0, 'locked dwell consumed by huge dt: ' + locked.pauseT);
    assert.strictEqual(locked.curPos.y, y0, 'locked pad moved on huge dt');
  }
});

test('valid clock still runs after bad frames', () => {
  placeAtPad();
  E.update(0.016, 1.0);
  assert.ok(isFinite(p.curPos.y) && isFinite(pp.y), 'valid frame after bad frames must stay finite');
  placeAtPad();
  assert.ok(E.nearestInfo(pp.x, pp.z), 'boarding prompt must work again on valid state');
});

console.log(`world-elevators-finite: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
