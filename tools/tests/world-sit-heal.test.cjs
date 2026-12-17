'use strict';
/**
 * tools/tests/world-sit-heal.test.cjs — sit system self-heal seams
 * (2026-12-05 furniture rotation): the sit layer must fail closed when its
 * scale, seat, or body state is poisoned after the guarded entry points —
 * a huge finite unit scale must not defeat the reach gate or blow the
 * camera drop to Infinity, a body poisoned mid-walk must heal instead of
 * NaNing forever, a negative hip height must not levitate an agent, and a
 * seat poisoned while the player sits must stand them up in place instead
 * of pinning them to NaN. Valid paths keep the exact old behaviour.
 * Run: node tools/tests/world-sit-heal.test.cjs
 */
const assert = require('assert');
global.window = global; global.document = { activeElement: null }; global.addEventListener = () => {};
global.__w3dDebug = { playerPos: { x: 0, y: 0, z: 0 } }; global.Navi = { toast: () => {} };
require('../../public/world-sit.js');
const WS = window.WorldSit, U = 7 / 1.8, P = global.__w3dDebug.playerPos;

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }
function mkAgent(id, x, z) { const played = []; return { id, body: { position: { x, y: 0, z }, rotation: { y: 0 } }, hipSitM: 0.5, play: n => played.push(n), played }; }
function run(seconds) { for (let s = 0; s < seconds; s += 1 / 60) WS.agentUpdate(1 / 60); }

test('valid path: near seat still sits, drop eases to 0.42 m in world units', () => {
  WS.register({ id: 'heal:near', x: 1, z: 0, yaw: 0 });
  P.x = 0; P.z = 0; P.y = 0;
  assert.strictEqual(WS.sitNearest(), true);
  let drop = 0; for (let i = 0; i < 120; i++) drop = WS.update(1 / 60, P, null, i / 60, U);
  assert.ok(Math.abs(drop - 0.42 * U) < 1e-6, 'drop ' + drop);
  WS.stand();
});

test('huge finite unit scale cannot defeat the reach gate or blow up the drop', () => {
  WS.unregister('heal:near');   // isolate: only the far seat may compete for this sit
  WS.register({ id: 'heal:far', x: 5000, z: 0, yaw: 0 });
  P.x = 0; P.z = 0; P.y = 0;
  WS.update(1 / 60, P, null, 0, 1e308);   // poisoned scale sample
  assert.strictEqual(WS.sitNearest(), false, 'far seat must stay out of reach');
  assert.strictEqual(P.x, 0, 'player must not teleport to the far seat');
  WS.register({ id: 'heal:near2', x: 1, z: 0, yaw: 0 });
  assert.strictEqual(WS.sitNearest(), true, 'near seat still reachable at the healed scale');
  let drop = 0; for (let i = 0; i < 120; i++) drop = WS.update(1 / 60, P, null, i / 60, 1e308);
  assert.ok(Number.isFinite(drop) && drop <= 0.42 * 100, 'drop stays bounded, got ' + drop);
  WS.stand();
  WS.update(1 / 60, P, null, 0, U);   // restore the real scale for later tests
});

test('agent body poisoned mid-walk heals and still seats', () => {
  const seat = { id: 'heal:walk', x: 100, z: 200, yaw: 0, y: 0.45 * U, floorY: 0 };
  const a = mkAgent('h1', 100 - 3 * U, 200);
  assert.strictEqual(WS.agentSit(a, seat), true);
  run(0.5);
  assert.strictEqual(WS.agentState('h1'), 'walk', 'agent is mid-walk before the poison');
  a.body.position.x = NaN; a.body.position.z = Infinity; a.body.position.y = NaN; a.body.rotation.y = NaN;
  run(6);
  assert.strictEqual(WS.agentState('h1'), 'seated', 'poisoned body must heal, not wedge in walk');
  const p = a.body.position;
  assert.ok([p.x, p.y, p.z, a.body.rotation.y].every(Number.isFinite), 'body finite after heal: ' + JSON.stringify(p));
  assert.ok(Math.abs(p.x - seat.x) < 1e-9 && Math.abs(p.z - seat.z) < 1e-9, 'healed body seats at the seat');
});

test('negative hip height cannot levitate a seated agent', () => {
  const seat = { id: 'heal:hip', x: 300, z: 400, yaw: 0, y: 0.45 * U, floorY: 0 };
  const a = mkAgent('h2', 300 - 3 * U, 400); a.hipSitM = -5; a.soleSitM = -5;
  assert.strictEqual(WS.agentSit(a, seat), true);
  run(6);
  assert.strictEqual(WS.agentState('h2'), 'seated');
  assert.ok(a.body.position.y <= 0.45 * U + 1e-9, 'origin must not float above the cushion, got ' + a.body.position.y);
  assert.ok(a.body.position.y >= -0.1 * U, 'origin stays at the feet-planted floor band, got ' + a.body.position.y);
});

test('seat poisoned while the player sits stands them up in place, never NaNs them', () => {
  WS.register({ id: 'heal:pin', x: 10, z: 10, yaw: 0 });
  P.x = 10; P.z = 10; P.y = 0;
  assert.strictEqual(WS.sitNearest(), true);
  WS.update(1 / 60, P, null, 0, U);
  const reg = WS._state.extra.find(s => s.id === 'reg:heal:pin');
  reg.x = NaN; reg.z = NaN; reg.fx = NaN; reg.fz = NaN;   // caller-side poison of the shared seat object
  WS.update(1 / 60, P, null, 1 / 60, U);
  assert.ok(Number.isFinite(P.x) && Number.isFinite(P.z), 'player position stays finite: ' + P.x + ',' + P.z);
  assert.strictEqual(WS.isSeated(), false, 'poisoned seat releases the player');
  assert.strictEqual(P.x, 10, 'player stays where they were, no teleport');
});

test('stand() with a poisoned facing keeps the player finite', () => {
  WS.register({ id: 'heal:stand', x: 20, z: 20, yaw: 0 });
  P.x = 20; P.z = 20; P.y = 0;
  assert.strictEqual(WS.sitNearest(), true);
  WS._state.seated.fx = NaN; WS._state.seated.fz = NaN; WS._state.seated.yaw = NaN;
  assert.strictEqual(WS.stand(), true);
  assert.ok(Number.isFinite(P.x) && Number.isFinite(P.z), 'stand keeps the player finite: ' + P.x + ',' + P.z);
});

console.log(pass + ' passed, ' + fail + ' failed');
if (fail) process.exitCode = 1;
