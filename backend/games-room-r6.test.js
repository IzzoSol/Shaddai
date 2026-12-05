'use strict';
/**
 * Loop 6 tests: flag-off mount, account/result seams, park-cup supplied
 * course, server shells + tick-scheduled Triple Laser, trick-claim intake,
 * server AI seats. Deterministic: rooms are ticked manually (tickMs 1000
 * keeps the interval out of the way). Test-only state injections are labelled.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const WebSocket = require('ws');
const { GamesRoomService, mountIfEnabled } = require('./games-room.js');

function fakeWs(accountId) {
  return {
    readyState: 1, sent: [], __games: true, __gamesAccountId: accountId || null,
    __gamesRoomId: null, __gamesSeatId: null, __gamesSpectator: false,
    send(t) { this.sent.push(JSON.parse(t)); }, close() {}, on() {}
  };
}
function lastOf(ws, type) { return ws.sent.filter((m) => m.type === type).pop() || null; }
function stopTimer(svc, roomId) { const r = svc.rooms.get(roomId); if (r && r.timer) { clearInterval(r.timer); r.timer = null; } return r; }

test('mountIfEnabled: flag off registers nothing, flag on serves /ws/games only', async () => {
  const server = http.createServer();
  const wss = new WebSocket.Server({ server });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const before = wss.listenerCount('connection');
  assert.strictEqual(mountIfEnabled(wss, {}), null, 'flag off returns null');
  assert.strictEqual(mountIfEnabled(wss, { SHADDAI_GAMES_WS: '0' }), null);
  assert.strictEqual(wss.listenerCount('connection'), before, 'flag off adds no handler');
  const svc = mountIfEnabled(wss, { SHADDAI_GAMES_WS: '1' });
  assert(svc instanceof GamesRoomService, 'flag on returns service');
  const hello = await new Promise((resolve, reject) => {
    const c = new WebSocket(`ws://127.0.0.1:${port}/ws/games`);
    c.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.type === 'games.hello') { c.close(); resolve(m); } });
    c.on('error', reject);
    setTimeout(() => reject(new Error('no hello')), 5000);
  });
  assert.strictEqual(hello.path, '/ws/games');
  const silent = await new Promise((resolve) => {
    const c = new WebSocket(`ws://127.0.0.1:${port}/ws/other`);
    let got = false;
    c.on('message', () => { got = true; });
    setTimeout(() => { c.close(); resolve(!got); }, 400);
  });
  assert.strictEqual(silent, true, 'non-games path gets no games hello');
  svc.close(); wss.close(); server.close();
});

test('account seam: requireAccount rejects anonymous, binds accountId, onResult is sanitized', () => {
  const results = [];
  const svc = new GamesRoomService({ requireAccount: true, onResult: (r) => results.push(r) });
  const anon = fakeWs(null);
  svc.createRoom(anon, { type: 'games.create', game: 'race', roomId: 'acct-r6', config: { circuitId: 'dragon-gate', tickMs: 1000, stopAtTick: 5 } });
  assert.strictEqual(lastOf(anon, 'games.error').reason, 'account-required');
  const a = fakeWs('acct-123');
  svc.createRoom(a, { type: 'games.create', game: 'race', roomId: 'acct-r6', config: { circuitId: 'dragon-gate', tickMs: 1000, stopAtTick: 5, seats: [{ id: 'A' }, { id: 'AI1', kind: 'ai' }] } });
  assert(lastOf(a, 'games.created'), 'accounted create succeeds');
  const created = lastOf(a, 'games.created');
  const thief = fakeWs('acct-other');
  svc.reconnect(thief, { type: 'games.reconnect', roomId: 'acct-r6', seatId: 'A', seatToken: created.seatToken });
  assert.strictEqual(lastOf(thief, 'games.error').reason, 'account-mismatch', 'seat token alone cannot steal an account-bound seat');
  svc.startRoom(a, { type: 'games.start', roomId: 'acct-r6' });
  const room = stopTimer(svc, 'acct-r6');
  assert.strictEqual(room.seats.get('A').accountId, 'acct-123');
  for (let i = 0; i < 6; i++) svc.tickRace(room);
  assert.strictEqual(results.length, 1, 'onResult fired once at stop');
  const r = results[0];
  assert.strictEqual(r.seats.find((s) => s.seatId === 'A').accountId, 'acct-123');
  const flat = JSON.stringify(r).toLowerCase();
  for (const bad of ['prize', 'sparks', 'payout', 'reward']) assert(!flat.includes(bad), `result carries no ${bad}`);
  assert(Array.isArray(r.standings), 'result carries standings');
  svc.close();
});

test('account seam: async host resolver settles before create is processed', async () => {
  const server = http.createServer();
  const wss = new WebSocket.Server({ server });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const svc = mountIfEnabled(wss, { SHADDAI_GAMES_WS: '1' }, {
    requireAccount: true,
    resolveAccount: async (ws, req) => {
      await new Promise((r) => setTimeout(r, 25));
      return String(req.url || '').includes('acct=ok') ? 'acct-async' : null;
    }
  });
  const run = (suffix) => new Promise((resolve, reject) => {
    const c = new WebSocket(`ws://127.0.0.1:${port}/ws/games${suffix}`);
    const seen = [];
    c.on('message', (d) => {
      const m = JSON.parse(d.toString());
      seen.push(m);
      if (m.type === 'games.hello') c.send(JSON.stringify({ type: 'games.create', game: 'race', roomId: suffix ? 'async-ok' : 'async-anon', config: { circuitId: 'dragon-gate', tickMs: 1000, seats: [{ id: 'A' }, { id: 'AI1', kind: 'ai' }] } }));
      if (m.type === 'games.created' || m.type === 'games.error') { c.close(); resolve(seen); }
    });
    c.on('error', reject);
    setTimeout(() => reject(new Error('async account timeout')), 5000);
  });
  const ok = await run('?acct=ok');
  assert(ok.some((m) => m.type === 'games.created'), 'async-resolved account can create');
  assert.strictEqual(svc.rooms.get('async-ok').seats.get('A').accountId, 'acct-async');
  const anon = await run('');
  assert.strictEqual(anon.find((m) => m.type === 'games.error').reason, 'account-required');
  svc.close(); wss.close(); server.close();
});

// Fixture park geometry: circle loop with gates at loop fractions i/N — the
// same derivation park.gates(cid) uses (loopAt(i/N)); coordinates are fixture
// values, NOT real park world coordinates (host supplies those at wiring).
function fixtureCourse(nGates, nCrates) {
  const pts = [];
  for (let i = 0; i < 32; i++) { const t = (i / 32) * Math.PI * 2; pts.push({ x: Math.cos(t) * 100, y: 0, z: Math.sin(t) * 100 }); }
  const gates = [];
  for (let i = 0; i < nGates; i++) { const t = (i / nGates) * Math.PI * 2; gates.push({ x: Math.cos(t) * 100, y: 0, z: Math.sin(t) * 100 }); }
  const crates = [];
  for (let i = 0; i < nCrates; i++) { const t = ((i + 0.5) / nCrates) * Math.PI * 2; crates.push({ x: Math.cos(t) * 100, y: 0, z: Math.sin(t) * 100 }); }
  return { points: pts, gates, crates };
}

test('park cup: plaza-cup needs supplied course; fixture course runs and passes gates', () => {
  const svc = new GamesRoomService({});
  const a = fakeWs(null);
  svc.createRoom(a, { type: 'games.create', game: 'race', roomId: 'park-bad', config: { circuitId: 'plaza-cup', tickMs: 1000, seats: [{ id: 'A' }, { id: 'AI1', kind: 'ai' }] } });
  assert.throws(() => svc.startRoom(a, { type: 'games.start', roomId: 'park-bad' }), /course-required/, 'no trackWorld + no course refuses to start');
  const bad = svc.rooms.get('park-bad');
  assert.strictEqual(bad.status, 'lobby', 'room never entered running without geometry');
  svc.close();

  const svc2 = new GamesRoomService({});
  const b = fakeWs(null);
  svc2.createRoom(b, { type: 'games.create', game: 'race', roomId: 'park-r6', config: { circuitId: 'plaza-cup', tickMs: 1000, course: fixtureCourse(8, 4), seats: [{ id: 'A' }, { id: 'AI1', kind: 'ai' }] } });
  svc2.startRoom(b, { type: 'games.start', roomId: 'park-r6' });
  const room = stopTimer(svc2, 'park-r6');
  assert.strictEqual(room.status, 'running');
  assert.strictEqual(room.course.source, 'supplied-course');
  assert.strictEqual(room.course.gates.length, 8);
  // Scripted pose onto gate 0 (fixture gate at (100,0)); teleport cap: step in two hops.
  const seq = { n: 0 };
  const send = (x, z, extra) => svc2.input(b, { type: 'games.input', roomId: 'park-r6', seq: seq.n++, epoch: 1, input: Object.assign({ pose: { x, y: 0, z, yaw: 0 }, mode: 'pad', altM: 0 }, extra || {}) });
  const g0 = room.course.gates[0];
  room.authPose.A = { x: g0.x - 1, y: 0, z: g0.z, yaw: 0 }; // test-only rebase next to gate
  send(g0.x, g0.z);
  svc2.tickRace(room);
  assert.strictEqual(room.race.rider('A').gate, 1, 'authority passed gate 0 from server proximity');
  svc2.close();
});

test('trick claim: verb recorded, client clean ignored, no trick bonus granted', () => {
  const svc = new GamesRoomService({});
  const a = fakeWs(null);
  svc.createRoom(a, { type: 'games.create', game: 'race', roomId: 'trick-r6', config: { circuitId: 'plaza-cup', tickMs: 1000, course: fixtureCourse(8, 0), seats: [{ id: 'A' }, { id: 'AI1', kind: 'ai' }] } });
  svc.startRoom(a, { type: 'games.start', roomId: 'trick-r6' });
  const room = stopTimer(svc, 'trick-r6');
  const rider = room.race.rider('A');
  rider.gate = 2; // test-only injection: plaza-cup gate 2 is trick/flip
  const g2 = room.course.gates[2];
  room.authPose.A = { x: g2.x - 1, y: 0, z: g2.z, yaw: 0 };
  svc.input(a, { type: 'games.input', roomId: 'trick-r6', seq: 0, epoch: 1, input: { pose: { x: g2.x, y: 0, z: g2.z, yaw: 0 }, mode: 'pad', altM: 0, trick: { verb: 'flip', clean: true } } });
  svc.tickRace(room);
  assert.strictEqual(rider.gate, 3, 'gate passed');
  assert.strictEqual(rider.trickS, 0, 'no trick bonus from an unverified clean claim');
  assert.strictEqual(room.stats.trickCleanIgnored, 1);
  const claim = room.ledger.find((e) => e.type === 'trick-claim');
  assert(claim && claim.verbMatch === true && claim.clean === false, 'claim ledgered as unverified');
  svc.close();
});

test('Triple Laser: tick-scheduled bolts travel server-side and hit for core shellDmg', () => {
  const svc = new GamesRoomService({});
  const a = fakeWs(null);
  svc.createRoom(a, { type: 'games.create', game: 'race', roomId: 'shell-r6', config: { circuitId: 'dragon-gate', tickMs: 1000, seed: 7 } });
  const b = fakeWs(null);
  svc.joinRoom(b, { type: 'games.join', roomId: 'shell-r6' }, false);
  svc.startRoom(a, { type: 'games.start', roomId: 'shell-r6' });
  const room = stopTimer(svc, 'shell-r6');
  const ra = room.race.rider('A'), rb = room.race.rider('B');
  ra.item = 'triple'; // test-only injection (crate grant path is covered by Loop 5)
  room.authPose.A = { x: 0, y: 0, z: 0, yaw: 0 };
  room.authPose.B = { x: 0, y: 0, z: 30, yaw: 0 }; // 30 m ahead, inside 60 m shell range
  svc.input(a, { type: 'games.input', roomId: 'shell-r6', seq: 0, epoch: 1, input: { pose: { x: 0, y: 0, z: 0, yaw: 0 }, mode: 'pad', altM: 0, itemUse: true } });
  svc.tickRace(room);
  assert.strictEqual(room.scheduled.length + room.shells.length, 3, 'three bolts scheduled/spawned, no setTimeout');
  const spawnTicks = [];
  for (let i = 0; i < 120 && room.status === 'running'; i++) {
    const before = room.stats.shellsSpawned;
    svc.tickRace(room);
    if (room.stats.shellsSpawned > before) spawnTicks.push(room.tick);
  }
  assert.strictEqual(room.stats.shellsSpawned, 3);
  assert(room.stats.shellHits >= 1, 'at least one bolt hit');
  assert(rb.hp < 100, 'target hp reduced by server shell travel');
  assert.strictEqual((100 - rb.hp) % 22, 0, 'damage is whole core shellDmg (22) units');
  const hits = room.ledger.filter((e) => e.type === 'shell-hit');
  assert(hits.length >= 1 && hits[0].to === 'B');
  svc.close();
});

test('AI seat: server drives movement and gate passes without any client input', () => {
  const svc = new GamesRoomService({});
  const a = fakeWs(null);
  svc.createRoom(a, { type: 'games.create', game: 'race', roomId: 'ai-r6', config: { circuitId: 'dragon-gate', tickMs: 1000, seed: 11, seats: [{ id: 'A' }, { id: 'AI1', kind: 'ai' }] } });
  svc.startRoom(a, { type: 'games.start', roomId: 'ai-r6' });
  const room = stopTimer(svc, 'ai-r6');
  const start = Object.assign({}, room.authPose.AI1);
  svc.tickRace(room);
  assert.strictEqual(room.stats.aiGatePasses, 0, 'AI does not pass gate 0 before reaching it');
  for (let i = 0; i < 80; i++) svc.tickRace(room);
  const moved = Math.hypot(room.authPose.AI1.x - start.x, room.authPose.AI1.z - start.z);
  assert(moved > 5, `AI pose advanced server-side (${moved.toFixed(1)} m)`);
  assert(room.stats.aiGatePasses >= 1, 'AI passed a gate via server passGate');
  svc.close();
});
