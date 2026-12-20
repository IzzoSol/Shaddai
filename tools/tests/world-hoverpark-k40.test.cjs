// world-hoverpark-k40.test.cjs — entry door corridor + ground query guards (2026-11-28 hover skate park lane)
// Loads the module with a stubbed GLTFLoader (kit never resolves) and checks the pure ground logic.
// Real THREE + canvas stub (lane-20 audit 2026-11-29): attach() now builds spectator stands
// synchronously (2026-11-29 seating pass), so the old THREE:{} stub crashed in buildStands.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const THREE = require('./_three.cjs');

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-hoverpark-k40.js'), 'utf8');
const ctxStub = new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true });
const sandbox = { console, setInterval: () => 0, addEventListener: () => {}, location: { search: '' }, document: { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }) } };
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

const U = 7 / 1.8;
const T = { heightAt: () => 10, setHeightExtra: () => {} };
function FakeLoader() {}
FakeLoader.prototype.load = () => {};
const api = sandbox.WorldHoverParkK40.attach({ THREE, GLTFLoader: FakeLoader, scene: new THREE.Scene(), park: null, T, hover: null, U, anchor: { x: 0, z: 0 } });

let pass = 0, fail = 0;
function check(name, cond) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } }
function hAt(bx, by) { const w = api.world(bx, by); return api.heightAt(w.x, w.z); }

check('api built', !!api && typeof api.heightAt === 'function');
check('door api present', typeof api.door === 'function' && api.door().by === -150);
check('park floor inside', Math.abs(hAt(0, 0) - (10 + 0.4 * U)) < 1e-6);
check('outside wall is null (no door)', hAt(40, -170) === null);
check('corridor far end meets terrain', Math.abs(hAt(0, -190) - 10) < 1e-6);
check('corridor mid ramps up', hAt(0, -170) > 10 && hAt(0, -170) < 10 + 0.4 * U);
check('corridor door end meets floor', Math.abs(hAt(0, -148.5) - (10 + 0.4 * U)) < 0.05 * U);
check('corridor is monotone', hAt(0, -185) < hAt(0, -170) && hAt(0, -170) < hAt(0, -155));
check('corridor width bounded', hAt(8, -170) === null);
check('far query early-out null', api.heightAt(5000 * U, 5000 * U) === null);
check('bowl ring height rises', hAt(41, 0) > 10 + 0.4 * U);
check('door starts closed, not culled', api.door().open === 0 && api.door().culled === false);
// venue detail pass: pedestals/tiles/rear rail are additive — seat count and access unchanged
check('seat count unchanged (462)', api.seats.length === 462 && api.standStats.seats === 462);
check('every seat has a pedestal', api.standStats.pedestals === api.seats.length);
check('tier tread tiles laid', api.standStats.treadTiles === 270);
check('rear rail top+mid segments', api.standStats.rearRailSegs === 58);

console.log(`world-hoverpark-k40: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
