'use strict';
// node tools/tests/world-colosseum-reef-line.test.cjs — direct Colosseum tunnel -> Reef glass
// waterway (Izzo 2026-12-16, SIM/held-local). E at the metro platform's glass portal rides
// directly to window.__reefAnchor; locked or anchor missing/invalid = fail-closed, no move.
// Same unlocked() rule as the ring train. No price/toll, no Sparks/balance touching.
const path = require('path'), fs = require('fs'), assert = require('assert');
const T = require('./_three.cjs');
const PUB = path.join(__dirname, '..', '..', 'public');
const src = fs.readFileSync(path.join(PUB, 'world-colosseum-metro.js'), 'utf8');

const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'measureText' ? () => ({ width: 10 }) : () => ({ addColorStop() {} }))), set: (t, k, v) => { t[k] = v; return true; } });
const mem = {}; const store = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
global.window = global;
Object.defineProperty(global, 'localStorage', { value: store, configurable: true, writable: true });
Object.defineProperty(global, 'location', { value: { search: '', origin: 'http://x' }, configurable: true, writable: true });
global.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d }), activeElement: null, body: { appendChild() {} } };
global.addEventListener = () => {}; global.__quality = 'POTATO';

require(path.join(PUB, 'world-colosseum-metro.js'));
require(path.join(PUB, 'world-colosseum.js'));
const CM = window.ColosseumMetro;
const arena = window.buildColosseumArena(T, { scene: new T.Scene() });
const api = arena.metroApi, M = arena.metro, U = arena.dims.U;
const toasts = []; window.__toast = m => toasts.push(m);
const player = { x: 0, y: 0, z: 0 };
window.__w3dDebug = { playerPos: player };
function standAtReefPad() { player.x = arena.origin.x + api.reefPad[0] * U; player.z = api.reefPad[1] * U; player.y = 0; }

let pass = 0, fail = 0;
const test = (n, f) => { try { f(); pass++; console.log('  ok  ' + n); } catch (e) { fail++; console.log('  FAIL ' + n + '\n       ' + e.message); } };

test('pure decision: locked fails closed even with a valid anchor (ring-train rule)', () => {
  const d = CM.reefLineDecision({ unlocked: false, anchor: { x: 10, z: -20 }, cutscene: true });
  assert.strictEqual(d.allow, false); assert.strictEqual(d.mode, 'locked'); assert.strictEqual(d.dest, null);
  assert.ok(/visit 3 districts or own a room/.test(d.msg));
});
test('pure decision: missing/invalid anchor fails closed, honest no-service text', () => {
  for (const a of [null, undefined, {}, { x: NaN, z: 1 }, { x: 1 }, { x: '5', z: 2 }, { x: Infinity, z: 0 }]) {
    const d = CM.reefLineDecision({ unlocked: true, anchor: a, cutscene: true });
    assert.strictEqual(d.allow, false, JSON.stringify(a)); assert.strictEqual(d.mode, 'no-anchor'); assert.strictEqual(d.dest, null);
    assert.ok(/unavailable/.test(d.msg) && /No service claim/.test(d.msg));
  }
});
test('pure decision: direct destination is the reef anchor itself, cutscene preferred, fade fallback', () => {
  const a = { x: -7678.5, z: 12745.25 };
  const d1 = CM.reefLineDecision({ unlocked: true, anchor: a, cutscene: true });
  assert.deepStrictEqual([d1.allow, d1.mode, d1.dest], [true, 'cutscene', { x: a.x, z: a.z }]);
  const d2 = CM.reefLineDecision({ unlocked: true, anchor: a, cutscene: false });
  assert.deepStrictEqual([d2.allow, d2.mode, d2.dest], [true, 'fade', { x: a.x, z: a.z }]);
});
test('portal/board/sign wired in the metro group; pad on the walkable platform strip', () => {
  const names = {}; api.group.traverse(o => { if (o.name) names[o.name] = (names[o.name] || 0) + 1; });
  for (const n of ['colosseum-reef-portal', 'colosseum-reef-portal-glass', 'colosseum-reef-portal-rim', 'colosseum-reef-sign', 'colosseum-reef-board'])
    assert.strictEqual(names[n], 1, n);
  assert.ok(api.reefPad[0] >= M.x0 && api.reefPad[0] <= M.x1, 'pad inside hall');
  assert.ok(api.reefPad[1] >= M.z0 && api.reefPad[1] <= M.z0 + M.platform, 'pad on platform strip');
  assert.strictEqual(arena.hLocal(api.reefPad[0], api.reefPad[1]), 0, 'pad walkable, not trench-solid');
  assert.ok(src.includes("useReefLine() || useElevator()"), 'E handler tries Reef Line first');
  assert.ok(src.includes("travelTo('reef')"), 'reuses tunnel-line cutscene');
});
test('board state honest across locked / unavailable / active', () => {
  store.setItem('shd_dist_visited', '0'); window.__reefAnchor = { x: 1, z: 2 };
  assert.strictEqual(api.reefLineState().state, 'locked');
  store.setItem('shd_dist_visited', '3'); delete window.__reefAnchor;
  assert.strictEqual(api.reefLineState().state, 'unavailable');
  window.__reefAnchor = { x: 1, z: 2 };
  const s = api.reefLineState();
  assert.strictEqual(s.state, 'active'); assert.ok(/direct glass tunnel to Reef City/.test(s.line2));
});
test('E at portal, anchor missing: consumed, honest toast, player does not move', () => {
  store.setItem('shd_dist_visited', '3'); delete window.__reefAnchor; delete window.WorldCutsceneTravel;
  standAtReefPad(); const before = { ...player }; toasts.length = 0;
  assert.strictEqual(api.useReefLine(), true);
  assert.deepStrictEqual(player, before);
  assert.ok(toasts.some(m => /unavailable/.test(m) && /No service claim/.test(m)), toasts.join('|'));
});
test('E at portal, locked: consumed, locked toast, player does not move', () => {
  store.setItem('shd_dist_visited', '0'); window.__reefAnchor = { x: 111, z: 222 };
  standAtReefPad(); const before = { ...player }; toasts.length = 0;
  assert.strictEqual(api.useReefLine(), true);
  assert.deepStrictEqual(player, before);
  assert.ok(toasts.some(m => /locked/.test(m)), toasts.join('|'));
});
test('E away from portal: not consumed (elevator/other E handlers keep the key)', () => {
  store.setItem('shd_dist_visited', '3'); window.__reefAnchor = { x: 111, z: 222 };
  player.x = arena.origin.x + M.metroPad[0] * U; player.z = M.metroPad[1] * U;
  assert.strictEqual(api.useReefLine(), false);
});
test('E at portal, unlocked + anchor: rides via tunnel-line cutscene to reef, direct', () => {
  store.setItem('shd_dist_visited', '3'); window.__reefAnchor = { x: 111, z: 222 };
  let called = null; window.WorldCutsceneTravel = { travelTo: id => { called = id; return true; } };
  standAtReefPad();
  assert.strictEqual(api.useReefLine(), true);
  assert.strictEqual(called, 'reef');
  delete window.WorldCutsceneTravel;
});
test('no Sparks/balance/price touching in the metro source', () => {
  assert.ok(!/ShdSparks|\.spend\(|sparksAdd|addSparks|TollSparks|TOLL_HOOK/i.test(src), 'realm code must not touch Sparks/balances or invent a toll');
});

(async () => {
  // fade fallback: no cutscene -> exit interior, land exactly on the anchor (async timers)
  try {
    store.setItem('shd_dist_visited', '3');
    window.__reefAnchor = { x: -5000, z: 9000 };
    delete window.WorldCutsceneTravel;
    let exited = false;
    window.__w3dDebug.interiors = { isInside: () => true, exit: () => { exited = true; } };
    window.__w3dDebug.terrainV4 = { heightAt: () => 42 };
    standAtReefPad();
    assert.strictEqual(api.useReefLine(), true);
    await new Promise(r => setTimeout(r, 900));
    assert.strictEqual(exited, true, 'arena interior exited');
    assert.deepStrictEqual([player.x, player.y, player.z], [-5000, 43, 9000], 'landed on reef anchor');
    pass++; console.log('  ok  fade fallback lands exactly on __reefAnchor and exits the arena');
  } catch (e) { fail++; console.log('  FAIL fade fallback\n       ' + e.message); }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
