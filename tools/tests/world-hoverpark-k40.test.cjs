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

// quality/anisotropy hook: MEDIUM = old fixed 4; tiers follow, bogus names no-op, AF clamps
check('stats default MEDIUM af4', api.stats().quality === 'MEDIUM' && api.stats().anisotropy === 4 && api.stats().pinned === false);
check('sync textures registered (4 stand signs + league floor + 4 banners + jumbotron)', api.stats().textures === 10);
check('HIGH -> af8', api.setQuality('HIGH') === 'HIGH' && api.stats().anisotropy === 8);
check('ULTRA -> af16', api.setQuality('ultra') === 'ULTRA' && api.stats().anisotropy === 16);
check('POTATO -> af2', api.setQuality('POTATO') === 'POTATO' && api.stats().anisotropy === 2);
check('MEDIUM restores old af4', api.setQuality('MEDIUM') === 'MEDIUM' && api.stats().anisotropy === 4);
check('bogus tier no-op', api.setQuality('TURBO') === 'MEDIUM' && api.stats().anisotropy === 4);
check('setAnisotropy clamps 1..16', api.setAnisotropy(99) === 16 && api.setAnisotropy(-5) === 1 && api.setAnisotropy(4) === 4);

console.log(`world-hoverpark-k40: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
