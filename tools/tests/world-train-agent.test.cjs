'use strict';
/**
 * tools/tests/world-train-agent.test.cjs — agent sitting ON THE TRAIN, end to end (2026-11-28).
 * Loads world-train-v2.js + world-transit.js + world-sit.js in a vm against real three.js:
 * transit.agentSeat(idx) claims a seat (player E-sit skips it) and hands WorldSit.agentSit a
 * follow seat; the agent walks/aligns/sits, stays glued while the train runs, stands, exits,
 * and the seat is released. Also: seated camera drop (seatDrop) and the doorway step ramp.
 * Run: node tools/tests/world-train-agent.test.cjs < /dev/null
 */
const path = require('path');
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
const PM = 7 / 1.8, U = PM;
const THREE_REAL = require(path.join(ROOT, 'tools', 'ual', 'node_modules', 'three', 'build', 'three.cjs'));

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('  ok  ' + name); }
  catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); }
}

function load() {
  const stats = { toasts: [] };
  const listeners = [];
  const R = 1150;
  const ctx2d = new Proxy({}, { get: () => () => {}, set: () => true });
  const window = {
    WORLD_LAYOUT: {
      transit: { radius: R }, realmColliders: [], biomes: [], city: { radius: 650 }, landmark: () => null,
      stations: [
        { id: 'central', name: 'Central Station', pos: [700, 0] },
        { id: 'east', name: 'East Terminal', pos: [R, 0] },
        { id: 'north', name: 'North Halt', pos: [0, R] },
      ],
    },
    __w3dDebug: { playerPos: new THREE_REAL.Vector3(R - 30, 0, 0) },
    __toast: (m) => stats.toasts.push(m),
    enterPlayMode: () => {},
  };
  const ctx = {
    window, Math, console, location: { search: '' },
    document: { createElement: (t) => t === 'canvas' ? { width: 0, height: 0, getContext: () => ctx2d } : { style: {}, remove() {}, addEventListener() {} }, body: { appendChild() {} }, exitPointerLock() {} },
    addEventListener: (type, fn, cap) => listeners.push({ type, fn, cap }),
  };
  vm.createContext(ctx);
  ['world-train-v2.js', 'world-transit.js', 'world-sit.js'].forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', f), 'utf8'), ctx, { filename: f }));
  const api = window.buildWorldTransit({ THREE: THREE_REAL, scene: { add() {}, remove() {} }, heightAt: () => 0 });
  const train = window.buildMaglevTrainV2({ THREE: THREE_REAL });
  api.setTrainModel(train, train.userData.lengthM, 1);
  function key(code) {
    const ev = { code, key: code, repeat: false, stopped: false, stopImmediatePropagation() { this.stopped = true; }, preventDefault() {} };
    for (const l of listeners) { if (l.type !== 'keydown') continue; l.fn(ev); if (ev.stopped) break; }
    return ev;
  }
  return { window, api, ud: train.userData, key, stats, station: (id) => api.stations.find((s) => s.id === id), P: window.__w3dDebug.playerPos };
}

function camYawFor(W, mx, mz) {
  const tr = W.api._debug.trains[0], a = { x: 0, y: 0, z: 0 }, b = { x: 0, y: 0, z: 0 };
  W.api._debug.toWorld(tr, 0, 0, 0, a); W.api._debug.toWorld(tr, mx, 0, mz, b);
  return Math.atan2(b.x - a.x, b.z - a.z);
}
const DT = 1 / 30;
function step(W, secs, agent) {
  for (let i = 0; i < secs * 30; i++) { W.api.update(i * DT, DT); if (agent) W.window.WorldSit.agentUpdate(DT); }
}
function walkIn(W) {
  const side = W.api.aboardInfo().side;
  for (let i = 0; i < 1.3 * 30; i++) { W.api.update(i * DT, DT); W.api.walk(DT, { fwd: true }, camYawFor(W, -side, 0)); }
}

test('doorway ramp: boarding step rises smoothly from platform to cabin floor (no teleport pop)', () => {
  const W = load();
  W.api.ride(W.station('east'), W.station('north'));
  step(W, 1);
  const side = W.api.aboardInfo().side, ab = W.api._debug.ab;
  const ys = [ab.y];
  for (let i = 0; i < 1.3 * 30; i++) { W.api.update(i * DT, DT); W.api.walk(DT, { fwd: true }, camYawFor(W, -side, 0)); ys.push(ab.y); }
  const platY = W.api._debug.platY, floorY = W.ud.cabin.floorY;
  assert.ok(Math.abs(ys[0] - platY) < 1e-9 && Math.abs(ab.y - floorY) < 1e-9, 'platform -> floor');
  assert.ok(ys.some((y) => y > platY + 0.05 && y < floorY - 0.05), 'an intermediate ramp height was visited: ' + ys.map((y) => y.toFixed(2)).join(','));
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] >= ys[i - 1] - 1e-9, 'monotonic rise');
});

test('seated camera drop: seatDrop eases to the seat drop while seated, back to 0 on stand', () => {
  const W = load();
  W.api.ride(W.station('east'), W.station('north'));
  step(W, 1); walkIn(W); step(W, 2);
  assert.strictEqual(W.api.aboardInfo().phase, 'run');
  assert.ok(Math.abs(W.api.seatDrop()) < 1e-9, 'no drop standing');
  W.key('KeyE'); assert.ok(W.api.aboardInfo().seat >= 0, 'seated');
  step(W, 1.5);
  const s = W.ud.seats[W.api.aboardInfo().seat];
  const want = Math.min(0.55, Math.max(0.1, 0.9 - (s.y - W.ud.cabin.floorY))) * PM;
  assert.ok(Math.abs(W.api.seatDrop() - want) < 0.05 * PM, 'drop ' + W.api.seatDrop().toFixed(2) + ' want ~' + want.toFixed(2));
  W.key('KeyE'); step(W, 1.5);
  assert.ok(W.api.seatDrop() < 0.05 * PM, 'drop released on stand: ' + W.api.seatDrop().toFixed(3));
});

test('agent sits on the train end to end: claim -> sit -> glued while running -> stand -> exit -> release', () => {
  const W = load();
  W.api.ride(W.station('east'), W.station('north'));
  step(W, 1);   // doors open, train parked
  const idx = W.ud.seats.findIndex((s) => s.kind === 'standard' && s.car === 1);
  const seat = W.api.agentSeat(idx);
  assert.ok(seat && seat.follow, 'agentSeat returns a follow seat');
  assert.strictEqual(W.api.agentSeat(idx), null, 'double claim refused');
  assert.ok(W.api._debug.occ()[idx], 'seat marked occupied for the player sit');
  // player E-sit skips the agent-claimed seat
  const ab = W.api._debug.ab; ab.x = W.ud.seats[idx].ax; ab.z = W.ud.seats[idx].az;
  W.key('KeyE'); assert.notStrictEqual(W.api.aboardInfo().seat, idx, 'player did not take the agent seat'); W.key('KeyE');
  // agent starts at the approach point
  const o = { x: 0, y: 0, z: 0 }; W.api.seatWorld(idx, o);
  const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw);
  const agent = { id: 'turtle', hipSitM: 0.6121, soleSitM: 0.022, body: { position: { x: o.x + fx * 0.55 * U, y: o.floorY, z: o.z + fz * 0.55 * U }, rotation: { y: o.yaw } }, played: [], play(n) { this.played.push(n); } };
  assert.ok(W.window.WorldSit.agentSit(agent, seat), 'agentSit accepted');
  step(W, 2, agent);
  assert.strictEqual(W.window.WorldSit.agentState('turtle'), 'seated', 'agent seated');
  W.api.seatWorld(idx, o);
  assert.ok(Math.hypot(agent.body.position.x - o.x, agent.body.position.z - o.z) < 1e-6, 'agent on the cushion');
  assert.ok(agent.body.position.y >= o.floorY - 0.03 * U, 'soles not under the floor');
  // board the player, depart, ride: the agent must travel glued to the moving seat
  walkIn(W); step(W, 2, agent);
  assert.strictEqual(W.api.aboardInfo().phase, 'run');
  const p0 = { x: agent.body.position.x, z: agent.body.position.z };
  step(W, 5, agent);
  assert.ok(Math.hypot(agent.body.position.x - p0.x, agent.body.position.z - p0.z) > 10 * PM, 'agent travelled with the train');
  W.api.seatWorld(idx, o);
  assert.ok(Math.hypot(agent.body.position.x - o.x, agent.body.position.z - o.z) < 1e-6, 'still glued mid-ride');
  assert.strictEqual(W.window.WorldSit.agentState('turtle'), 'seated');
  // stand + exit + release
  assert.ok(W.window.WorldSit.agentStand('turtle'));
  for (let i = 0; i < 4 * 30 && W.window.WorldSit.agentState('turtle') !== null; i++) { W.api.update(i * DT, DT); W.window.WorldSit.agentUpdate(DT); }
  assert.strictEqual(W.window.WorldSit.agentState('turtle'), null, 'agent finished exiting');
  W.api.seatWorld(idx, o);
  assert.ok(Math.hypot(agent.body.position.x - (o.x + Math.sin(o.yaw) * 0.55 * U), agent.body.position.z - (o.z + Math.cos(o.yaw) * 0.55 * U)) < 0.2 * U, 'agent back at the approach point');
  W.api.agentSeatRelease(idx);
  assert.ok(!W.api._debug.occ()[idx], 'seat released for the player');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exitCode = fail ? 1 : 0;
