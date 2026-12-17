// node tools/tests/world-sit-agent.test.cjs — WorldSit agent sitting: walk -> align -> seated -> rise -> exit
const assert = require('assert');
global.window = global; global.document = { activeElement: null }; global.addEventListener = () => {};
global.__w3dDebug = { playerPos: { x: 0, z: 0 } }; global.Navi = { toast: () => {} };
require('../../public/world-sit.js'); const WS = window.WorldSit, U = 7 / 1.8;
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
function mkAgent(id, x, z) { const played = []; return { id, body: { position: { x, y: 0, z }, rotation: { y: 0 } }, hipSitM: 0.5, play: n => played.push(n), played }; }
function run(agent, seconds) { for (let s = 0; s < seconds; s += 1 / 60) WS.agentUpdate(1 / 60); }
const seat = { id: 'train:std:1', x: 100, z: 200, yaw: 0, y: 0.45 * U, floorY: 0 };
t('agentSit accepts a free seat and rejects a taken one', () => {
  const a = mkAgent('a1', 100 - 3 * U, 200); assert.strictEqual(WS.agentSit(a, seat), true);
  const b = mkAgent('a2', 100, 210); assert.strictEqual(WS.agentSit(b, seat), false, 'seat taken');
  run(a, 5); assert.strictEqual(WS.agentState('a1'), 'seated');
});
t('agent walks, aligns, and sits pinned at cushion height', () => {
  const a = WS._agents['a1'].agent, p = a.body.position;
  assert(Math.abs(p.x - seat.x) < 1e-9 && Math.abs(p.z - seat.z) < 1e-9, 'pinned to seat');
  assert(Math.abs(p.y - Math.max(seat.y - 0.5 * U, seat.floorY - 0.02 * U)) < 1e-9, 'origin = max(cushion-hipSit, floor-soleSit): ' + p.y);
  assert(Math.abs(a.body.rotation.y - seat.yaw) < 1e-9, 'facing seat yaw');
  assert(a.played.includes('walk') && a.played.includes('sit'), 'walk then sit clips: ' + a.played.join(','));
});
t('stand rises to floor, exits to the approach point, and frees the seat', () => {
  assert.strictEqual(WS.agentStand('a1'), true); run(WS._agents['a1'].agent, 4);
  assert.strictEqual(WS.agentState('a1'), null, 'agent released');
  const a2 = mkAgent('a3', 100 - 3 * U, 200); assert.strictEqual(WS.agentSit(a2, seat), true, 'seat free again');
  run(a2, 5); assert.strictEqual(WS.agentState('a3'), 'seated');
});
t('default cushion height is floor + 0.45 m when seat.y is absent', () => {
  const s2 = { id: 'colo:stand:7', x: 300, z: 400, yaw: Math.PI / 2, floorY: 2 * U };
  const a = mkAgent('a4', 300, 400 - 3 * U); a.body.position.y = 2 * U; assert.strictEqual(WS.agentSit(a, s2), true);
  run(a, 5); assert.strictEqual(WS.agentState('a4'), 'seated');
  assert(Math.abs(a.body.position.y - Math.max(2 * U + 0.45 * U - 0.5 * U, 2 * U - 0.02 * U)) < 1e-9, 'origin math: ' + a.body.position.y);
});
t('player path still works alongside agents (sitNearest unaffected)', () => {
  WS.register({ id: 'bench1', x: 0, z: 0, yaw: 0 }); global.__w3dDebug.playerPos.x = 0; global.__w3dDebug.playerPos.z = 0;
  assert.strictEqual(WS.sitNearest(), true); assert.strictEqual(WS.isSeated(), true); WS.stand(); assert.strictEqual(WS.isSeated(), false);
});
t('furniture 2026-12-04: agent update fails closed on a bad frame clock', () => {
  const s3 = { id: 'finite:1', x: 500, z: 600, yaw: 0, y: 0.45 * U, floorY: 0 };
  const a = mkAgent('a5', 500 - 3 * U, 600); assert.strictEqual(WS.agentSit(a, s3), true);
  const x0 = a.body.position.x, z0 = a.body.position.z;
  WS.agentUpdate(NaN);
  assert.strictEqual(a.body.position.x, x0, 'NaN dt does not NaN the walk');
  WS.agentUpdate(Infinity);
  assert.strictEqual(a.body.position.x, x0, 'Infinity dt does not teleport the agent');
  WS.agentUpdate(-1);
  assert.strictEqual(a.body.position.x, x0, 'negative dt does not walk the agent backward');
  assert.strictEqual(a.body.position.z, z0);
  run(a, 5); assert.strictEqual(WS.agentState('a5'), 'seated', 'valid frames still seat the agent');
  assert(isFinite(a.body.position.y), 'seated height finite');
});
t('furniture 2026-12-04: agentSit refuses bad seat numbers without taking the seat', () => {
  const a = mkAgent('a6', 700, 800);
  assert.strictEqual(WS.agentSit(a, { id: 'finite:bad', x: NaN, z: 800, yaw: 0 }), false, 'NaN seat x refused');
  assert.strictEqual(WS.agentSit(a, { id: 'finite:bad2', x: 700, z: Infinity, yaw: 0 }), false, 'Infinity seat z refused');
  assert.strictEqual(WS.agentState('a6'), null, 'refused agent is not tracked');
  const ok = { id: 'finite:bad', x: 700, z: 800, yaw: Infinity, floorY: NaN };
  assert.strictEqual(WS.agentSit(a, ok), true, 'the same seat id is free and usable once finite');
  run(a, 5); assert.strictEqual(WS.agentState('a6'), 'seated');
  assert(isFinite(a.body.position.y) && isFinite(a.body.rotation.y), 'bad yaw/floor fall back to finite values');
});
console.log(pass + ' passed');
