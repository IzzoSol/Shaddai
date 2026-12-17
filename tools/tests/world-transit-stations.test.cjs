'use strict';
/**
 * tools/tests/world-transit-stations.test.cjs — station level + finish (public/world-transit.js).
 * A1: Central Station's platform top must equal the spoke deck height (DECK_Y = max ring
 * ground + 9 m), not its local ground + 9 m. Also pins the station finish: platform piers
 * grounded, benches and platform lamps present at every station.
 * Run: node tools/tests/world-transit-stations.test.cjs < /dev/null
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const ROOT = path.join(__dirname, '..', '..');
const PM = 7 / 1.8;
const THREE = require('./_three.cjs');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); } }
const ctx2d = new Proxy({}, { get: () => () => {}, set: () => true });
const R = 1150;
const window = {
  WORLD_LAYOUT: {
    transit: { radius: R }, realmColliders: [], biomes: [], city: { radius: 650 }, landmark: () => null,
    stations: [
      { id: 'central', name: 'Central Station', pos: [700, 0] },
      { id: 'east', name: 'East Terminal', pos: [R, 0] },
      { id: 'north', name: 'North Halt', pos: [0, R] },
    ],
  },
  __w3dDebug: { playerPos: new THREE.Vector3(0, 0, 0) },
  __toast: () => {},
  enterPlayMode: () => {},
};
// sloped ground: east side high (40 at x=R), central local ground ~24.3 — the A1 mismatch setup
const heightAt = (x) => Math.max(0, (x / R) * 40);
const ctx = {
  window, Math, console, location: { search: '' },
  document: { createElement: (t) => t === 'canvas' ? { width: 0, height: 0, getContext: () => ctx2d } : { style: {}, addEventListener() {}, remove() {} }, body: { appendChild() {} }, exitPointerLock() {} },
  addEventListener: () => {},
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'world-transit.js'), 'utf8'), ctx, { filename: 'world-transit.js' });
const api = window.buildWorldTransit({ THREE, scene: { add() {}, remove() {} }, heightAt });
const DECK_Y = 40 + 9 * PM;
test('A1: Central Station platform top equals the spoke deck height', () => {
  const c = api.stations.find((s) => s.id === 'central');
  assert(c, 'central station missing');
  assert(Math.abs(c.top - DECK_Y) < 0.01, 'central top ' + c.top + ' vs deck ' + DECK_Y);
});
test('every station platform top is the deck height', () => {
  api.stations.forEach((s) => assert(Math.abs(s.top - DECK_Y) < 0.01, s.id + ' top ' + s.top));
});
test('station finish: grounded piers, benches, lamps at every station', () => {
  // mergeStatic bakes the named pieces into per-material meshes at build end, so the
  // build records the finish counts on the station entry (finish.piers/benches/lamps).
  api.stations.forEach((s) => {
    assert(s.finish, s.id + ' finish record missing');
    assert.strictEqual(s.finish.piers, 5, s.id + ' piers');
    assert.strictEqual(s.finish.benches, 3, s.id + ' benches');
    assert.strictEqual(s.finish.lamps, 2, s.id + ' lamps');
  });
});
test('platform piers reach the ground (no floating platform)', () => {
  const c = api.stations.find((s) => s.id === 'central');
  const g = heightAt(700, 0);
  assert(c.finish.pierBottom <= g + 0.01, 'pier bottom ' + c.finish.pierBottom + ' above ground ' + g);
  api.group.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(api.group);
  assert(b.min.y <= g + 0.01, 'merged group minY ' + b.min.y + ' above central ground ' + g);
});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
