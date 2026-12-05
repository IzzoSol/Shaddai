// node tools/tests/world-sit.test.cjs — WorldSit against the REAL interiors-v3 math (rotPt/toWorld) with a mock building
const assert = require('assert'), store = {}; let toasts = [];
const listeners = {}; global.window = global; global.localStorage = { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } };
global.document = { activeElement: null }; global.addEventListener = (t, f) => { (listeners[t] = listeners[t] || []).push(f); };
require('../../public/world-interiors-v3.js'); const P = window.buildWorldInteriorsV3.pure, U = 7 / 1.8;
const b = { id: 'test-home', cx: 1000, cz: 2000, rot: 0.6, w: 10, d: 8 };
const pp = { x: 1000, z: 2000, y: 0 }; window.__w3dDebug = { playerPos: pp }; window.Navi = { toast: m => toasts.push(m) };
let inside = true;
window.__interiorsV3 = { isInside: () => inside, current: () => b, layoutOf: () => ({ items: [{ kind: 'sofa', x: 1, z: 2, q: 0 }, { kind: 'stool', x: -2, z: 0, q: 1 }, { kind: 'rug', x: 0, z: 0, q: 0 }] }), nearestUse: () => null };
require('../../public/world-sit.js'); const WS = window.WorldSit;
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { console.log('  FAIL ' + n + ': ' + e.message); process.exitCode = 1; } };
const key = code => { const ev = { code, repeat: false, stopImmediatePropagation() { }, preventDefault() { } }; (listeners.keydown || []).forEach(f => f(ev)); };
t('interior seats come from the layout: sofa = 2, stool = 1, rug ignored', () => { const s = WS.seats(); assert.strictEqual(s.length, 3); assert.deepStrictEqual(s.map(x => x.kind).sort(), ['sofa', 'sofa', 'stool']); });
t('seat world positions use the building frame (rot + U scale)', () => {
  const w = P.toWorld(b, 1, 2.06), s = WS.seats().filter(x => x.kind === 'sofa'); const mid = [(s[0].x + s[1].x) / 2, (s[0].z + s[1].z) / 2];   // 2.06: meta seat points sit 0.06 m toward the cushion front (furniture 2026-12-03)
  assert(Math.hypot(mid[0] - w[0], mid[1] - w[1]) < 1e-6, 'sofa seats straddle the cushion centre'); assert(Math.hypot(s[0].x - s[1].x, s[0].z - s[1].z) / U > 0.9, 'seats are ~1.1 m apart');
});
t('E next to a seat sits; you are pinned to it, facing the sofa front, body dropped', () => {
  const s = WS.seats().find(x => x.kind === 'stool'); pp.x = s.x + 1.2 * U; pp.z = s.z; key('KeyE'); assert.strictEqual(WS.isSeated(), true);
  const drop = WS.update(0.5, pp, () => { }, 1, U); assert(Math.abs(pp.x - s.x) < 1e-6 && Math.abs(pp.z - s.z) < 1e-6, 'pinned to the seat'); assert(drop > 0.2 * U, 'body lowered: ' + drop);
  assert(Math.abs(WS.yaw() - s.yaw) < 1e-9);
});
t('sit clip is (re)played while seated', () => { let n = 0; WS.update(0.1, pp, name => { assert.strictEqual(name, 'ual_Sit_Chair_Loop'); n++; }, 5, U); assert.strictEqual(n, 1); });
t('a move key stands you up in front of the seat; a second E is free to sit elsewhere', () => {
  const s = WS._state.seated; key('KeyW'); assert.strictEqual(WS.isSeated(), false); const d = Math.hypot(pp.x - s.x, pp.z - s.z) / U; assert(d > 0.9 && d < 1.3, 'stood ' + d.toFixed(2) + ' m in front');
});
t('a seat taken by you is not offered twice, and out-of-reach seats do nothing', () => { pp.x = 5000; pp.z = 5000; key('KeyE'); assert.strictEqual(WS.isSeated(), false); });
t('leaving the interior stands you up automatically', () => { const s = WS.seats()[0]; pp.x = s.x; pp.z = s.z; WS.sitNearest(); assert(WS.isSeated()); inside = false; WS.update(0.1, pp, null, 9, U); assert.strictEqual(WS.isSeated(), false); });
t('furniture 2026-12-03: diagonal placed sofa seats face the placed angle (r8), not the quarter turn', () => {
  inside = true; b.id = 'test-home-diag';
  const L = P.makeLayout({ id: 'diag', recipe: 'home', w: 10, d: 8, h: 4, doorX: 0, solids: [], placedFurniture: [{ kind: 'sofa', x: -3.5, z: 0.5, q: 1, r8: 1, id: 'p1', itemId: 'furn-sofa' }] }, null);
  assert.strictEqual(L.placed.length, 1, 'diagonal sofa placed');
  window.__interiorsV3.layoutOf = () => L;
  const c = P.toWorld(b, -3.5, 0.5), near = WS.seats().filter(s => Math.hypot(s.x - c[0], s.z - c[1]) / U < 1.2);
  assert.strictEqual(near.length, 2, 'two seats on the diagonal sofa: ' + near.length);
  const f = P.rotPtA(0, 1, Math.PI / 4), co = Math.cos(b.rot), si = Math.sin(b.rot), exp = Math.atan2(f[0] * co + f[1] * si, -f[0] * si + f[1] * co);
  near.forEach(s => assert(Math.abs(s.yaw - exp) < 1e-9, 'seat yaw ' + s.yaw + ' vs placed-angle yaw ' + exp));
});
t('furniture 2026-12-03: high-end sofa seats are player-sittable like core sofas', () => {
  require('../../public/world-highend-homes.js');
  b.id = 'test-home-he';
  const L = P.makeLayout({ id: 'he', recipe: 'home', w: 10, d: 8, h: 4, doorX: 0, solids: [], placedFurniture: [{ kind: 'he-city-sofa', x: -3.5, z: 0, q: 0, r8: 0, id: 'p2', itemId: 'furn-he-city-sofa' }] }, null);
  assert.strictEqual(L.placed.length, 1, 'he sofa placed');
  window.__interiorsV3.layoutOf = () => L;
  assert.strictEqual(WS.seats().filter(s => s.kind === 'he-city-sofa').length, 2, 'he sofa seats');
});
t('furniture 2026-12-03: elevated registered seats do not sit a player on the floor below', () => {
  WS.register({ id: 'test-high-stand', x: 5000, z: 5000, y: 10.45 * U, yaw: 0, floorY: 10 * U });
  pp.x = 5000; pp.z = 5000; pp.y = 0;
  assert.strictEqual(WS.sitNearest(), false, 'ground player must not sit on a seat 10 m up');
  assert.strictEqual(WS.isSeated(), false);
  pp.y = 10 * U;
  assert.strictEqual(WS.sitNearest(), true, 'player standing on the seat floor can sit');
  assert.strictEqual(WS.isSeated(), true);
  WS.stand();
});
t('furniture 2026-12-03: interior seats are floor-gated to the active room floor', () => {
  b.id = 'test-home-floor';
  window.__interiorsV3.active = () => ({ floorY: 20 * U });
  window.__interiorsV3.layoutOf = () => ({ items: [{ kind: 'stool', x: -2, z: 0, q: 1 }] });
  const s = WS.seats().find(x => x.kind === 'stool');
  assert.ok(s, 'stool seat present');
  assert.strictEqual(s.floorY, 20 * U, 'v3 seat carries the room floor height');
  pp.x = s.x; pp.z = s.z; pp.y = 0;
  assert.strictEqual(WS.sitNearest(), false, 'player below the room floor must not sit through the floor');
  pp.y = 20 * U;
  assert.strictEqual(WS.sitNearest(), true, 'player on the room floor can sit');
  WS.stand();
});
t('furniture 2026-12-03: E chooses the closer of a seat and a real use point', () => {
  b.id = 'test-home-use-precedence';
  window.__interiorsV3.active = () => null;
  window.__interiorsV3.layoutOf = () => ({ items: [{ kind: 'stool', x: -2, z: 0, q: 1 }] });
  const s = WS.seats().find(x => x.kind === 'stool');
  assert.ok(s, 'stool seat present');
  let marker = null;
  window.__interiorsV3.nearestUse = () => marker;

  pp.x = s.x; pp.z = s.z; pp.y = 0;
  marker = { pos: { x: s.x + 1.5 * U, y: 0, z: s.z } };
  toasts = []; WS._state.hintT = 0;
  WS.update(0, pp, null, 12, U);
  assert.ok(toasts.includes('[E] Sit'), 'seat hint shows when the seat is closer than the use point');
  key('KeyE');
  assert.strictEqual(WS.isSeated(), true, 'closer seat wins E over a farther use point');
  WS.stand();

  pp.x = s.x + 1.2 * U; pp.z = s.z; pp.y = 0;
  marker = { pos: { x: pp.x + 0.2 * U, y: 0, z: pp.z } };
  toasts = []; WS._state.hintT = 0;
  WS.update(0, pp, null, 13, U);
  assert.ok(!toasts.includes('[E] Sit'), 'seat hint stays quiet when a use point is closer');
  key('KeyE');
  assert.strictEqual(WS.isSeated(), false, 'closer use point keeps E');
});
t('furniture 2026-12-04: sit update fails closed on a bad frame clock', () => {
  b.id = 'test-home-finite';
  window.__interiorsV3.active = () => null;
  window.__interiorsV3.nearestUse = () => null;
  window.__interiorsV3.layoutOf = () => ({ items: [{ kind: 'stool', x: -2, z: 0, q: 1 }] });
  const s = WS.seats().find(x => x.kind === 'stool');
  pp.x = s.x; pp.z = s.z; pp.y = 0;
  assert.strictEqual(WS.sitNearest(), true);
  const d0 = WS.update(0.1, pp, null, 20, U);
  assert(isFinite(d0) && d0 > 0, 'valid frame eases the drop: ' + d0);
  assert.strictEqual(WS.update(NaN, pp, null, 20.1, U), d0, 'NaN dt freezes the drop, never NaNs it');
  assert.strictEqual(WS.update(Infinity, pp, null, 20.2, U), d0, 'Infinity dt freezes instead of snapping');
  assert.strictEqual(WS.update(-1, pp, null, 20.3, U), d0, 'negative dt does not rewind the drop');
  assert(isFinite(WS.update(0.1, pp, null, 20.4, U)), 'drop still finite after bad frames');
  assert(isFinite(WS.update(0.1, pp, null, 20.5, Infinity)), 'a bad scale cannot poison the drop');
  WS.stand();
  WS._state.hintT = NaN; toasts = [];
  WS.update(0.1, pp, null, 21, U);
  assert.ok(toasts.includes('[E] Sit'), 'a poisoned hint timer recovers instead of going silent forever');
});
t('furniture 2026-12-04: registered seats with bad numbers cannot poison the player', () => {
  WS.register({ id: 'bad-yaw', x: 6000, z: 6000, yaw: Infinity });
  WS.register({ id: 'bad-x', x: NaN, z: 6000, yaw: 0 });
  assert.ok(WS.seats().every(x => isFinite(x.x) && isFinite(x.z)), 'no non-finite seat is ever offered');
  pp.x = 6000; pp.z = 6000; pp.y = 0;
  assert.strictEqual(WS.sitNearest(), true, 'the finite seat still sits');
  assert(isFinite(WS.yaw()), 'seated facing is finite: ' + WS.yaw());
  WS.stand();
  assert(isFinite(pp.x) && isFinite(pp.z), 'standing up lands on finite ground: ' + pp.x + ',' + pp.z);
});
console.log(pass + ' passed');
