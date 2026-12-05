'use strict';
/**
 * Loop 7 tests: park-cup LOOP geometry (all 4 cups), host transform, pad
 * ownership, item parity seams (seeker/wave/yank/mine/phase/warp/chrono),
 * AI levels + effect factors, trick clean-evidence seam. Deterministic:
 * rooms ticked manually (tickMs 1000). Test-only injections are labelled.
 */
const test = require('node:test');
const assert = require('node:assert');
const { GamesRoomService } = require('./games-room.js');
const { buildParkCourse, LOOP_LEN_M } = require('./games-park-course.js');
require('../public/world-race.js');
const WorldRace = globalThis.WorldRace;

function fakeWs(accountId) {
  return {
    readyState: 1, sent: [], __games: true, __gamesAccountId: accountId || null,
    __gamesRoomId: null, __gamesSeatId: null, __gamesSpectator: false,
    send(t) { this.sent.push(JSON.parse(t)); }, close() {}, on() {}
  };
}
function stopTimer(svc, roomId) { const r = svc.rooms.get(roomId); if (r && r.timer) { clearInterval(r.timer); r.timer = null; } return r; }
function parkRoom(svc, roomId, circuitId, extra) {
  const a = fakeWs(null);
  svc.createRoom(a, { type: 'games.create', game: 'race', roomId, config: Object.assign({ circuitId, tickMs: 1000, parkLocal: true, seats: [{ id: 'A' }, { id: 'AI1', kind: 'ai' }] }, extra || {}) });
  svc.startRoom(a, { type: 'games.start', roomId });
  return { a, room: stopTimer(svc, roomId) };
}
function dragonRoom(svc, roomId, extra) {
  const a = fakeWs(null);
  svc.createRoom(a, { type: 'games.create', game: 'race', roomId, config: Object.assign({ circuitId: 'dragon-gate', tickMs: 1000, seed: 7 }, extra || {}) });
  const b = fakeWs(null);
  svc.joinRoom(b, { type: 'games.join', roomId }, false);
  svc.startRoom(a, { type: 'games.start', roomId });
  return { a, b, room: stopTimer(svc, roomId) };
}
function sendPose(svc, ws, roomId, seq, pose, extra) {
  svc.input(ws, { type: 'games.input', roomId, seq, epoch: 1, input: Object.assign({ pose, mode: 'pad', altM: 0 }, extra || {}) });
}

test('park cups: all four start on genuine LOOP geometry and pass gates', () => {
  const expect = { 'plaza-cup': 8, 'spine-cup': 9, 'forum-grand': 12, 'rift-cut': 8 };
  for (const [cid, nGates] of Object.entries(expect)) {
    const svc = new GamesRoomService({});
    const { a, room } = parkRoom(svc, 'park-' + cid, cid);
    assert.strictEqual(room.status, 'running', cid + ' running');
    assert.strictEqual(room.course.gates.length, nGates, cid + ' gate count');
    assert.strictEqual(room.course.points.length, 20, cid + ' LOOP points');
    assert.strictEqual(room.course.crates.length, 12, cid + ' park crates');
    assert.strictEqual(room.course.pads.length, 6, cid + ' park pads');
    assert.match(room.course.source, /park-local/, cid + ' labelled park-local, not world-absolute');
    assert.ok(Math.abs(room.course.lengthM - LOOP_LEN_M) < 1, cid + ' length is the park LOOP length');
    assert.deepStrictEqual(room.course.gates.map((g) => g.kind), WorldRace.CIRCUITS[cid].gates.map((g) => g.kind), cid + ' gate kinds match circuit');
    // Human passes gate 0 from server proximity (test-only rebase next to gate).
    const g0 = room.course.gates[0];
    room.authPose.A = { x: g0.x - 1, y: 0, z: g0.z, yaw: 0 };
    sendPose(svc, a, room.id, 0, { x: g0.x, y: 0, z: g0.z, yaw: 0 });
    svc.tickRace(room);
    assert.strictEqual(room.race.rider('A').gate, 1, cid + ' human passed gate 0');
    // AI passes gates server-side on the same geometry.
    for (let i = 0; i < 60; i++) svc.tickRace(room);
    assert(room.stats.aiGatePasses >= 1, cid + ' AI passed a gate');
    svc.close();
  }
  // Without parkLocal/course the cups still refuse to start.
  const svc = new GamesRoomService({});
  const a = fakeWs(null);
  svc.createRoom(a, { type: 'games.create', game: 'race', roomId: 'park-refuse', config: { circuitId: 'rift-cut', tickMs: 1000, seats: [{ id: 'A' }, { id: 'AI1', kind: 'ai' }] } });
  assert.throws(() => svc.startRoom(a, { type: 'games.start', roomId: 'park-refuse' }), /course-required/);
  svc.close();
});

test('park transform: host anchor/yaw/U lands gates in room metres', () => {
  const U = 7 / 1.8;
  const local = buildParkCourse(WorldRace.CIRCUITS['plaza-cup'], ['A'], null);
  const world = buildParkCourse(WorldRace.CIRCUITS['plaza-cup'], ['A'], { anchorX: 100 * U, anchorZ: -200 * U, yaw: 0, deckY: 10 * U, U });
  assert.match(world.source, /park-world/);
  assert.ok(Math.abs(world.gates[0].x - (local.gates[0].x + 100)) < 1e-6, 'gate x offset by anchorX/U');
  assert.ok(Math.abs(world.gates[0].z - (local.gates[0].z - 200)) < 1e-6, 'gate z offset by anchorZ/U');
  assert.ok(Math.abs(world.gates[0].y - 10) < 1e-6, 'gate y is deckY/U');
});

test('pad ownership: server proximity grants pad event once per cooldown', () => {
  const svc = new GamesRoomService({});
  const { a, room } = parkRoom(svc, 'pad-r7', 'plaza-cup');
  const pad = room.course.pads[0];
  room.authPose.A = { x: pad.x, y: 0, z: pad.z, yaw: 0 }; // test-only rebase onto pad
  sendPose(svc, a, room.id, 0, { x: pad.x, y: 0, z: pad.z, yaw: 0 });
  svc.tickRace(room);
  assert.strictEqual(room.stats.padsHit, 1, 'pad granted by server proximity');
  const rec = room.ledger.find((e) => e.type === 'pad');
  assert(rec && rec.mul === 1.35 && rec.dur === 1.0, 'pad event carries existing FX.PAD_BOOST');
  sendPose(svc, a, room.id, 1, { x: pad.x, y: 0, z: pad.z, yaw: 0 });
  svc.tickRace(room);
  assert.strictEqual(room.stats.padsHit, 1, 'cooldown blocks immediate re-grant');
  const snap = svc.buildSnapshot(room, {});
  assert(snap.effects.A.pad > 0, 'snapshot carries pad timer for client modifier');
  svc.close();
});

test('seeker: homes on first place for core seeker dmg 30 with stun', () => {
  const svc = new GamesRoomService({});
  const { a, room } = dragonRoom(svc, 'seeker-r7');
  const ra = room.race.rider('A'), rb = room.race.rider('B');
  rb.gate = 3; // test-only injection: B leads, so B is first place
  ra.item = 'seeker'; // test-only injection
  room.authPose.A = { x: 0, y: 0, z: 0, yaw: Math.PI }; // facing away: seeker still homes on first place
  room.authPose.B = { x: 0, y: 0, z: 20, yaw: 0 };
  sendPose(svc, a, room.id, 0, { x: 0, y: 0, z: 0, yaw: Math.PI }, { itemUse: true });
  svc.tickRace(room);
  assert.strictEqual(room.shells.length + room.scheduled.length, 1, 'one seeker drone spawned/scheduled');
  for (let i = 0; i < 60 && rb.hp === 100; i++) svc.tickRace(room);
  assert.strictEqual(rb.hp, 70, 'seeker hit for core ITEMS dmg 30');
  assert(room.seats.get('B').fx.stun > 1.5, 'seeker stun 2.0 applied server-side');
  svc.close();
});

test('wave hits within 16 m for 4; yank steals an item within 12 m', () => {
  const svc = new GamesRoomService({});
  const { a, room } = dragonRoom(svc, 'wave-r7');
  const ra = room.race.rider('A'), rb = room.race.rider('B');
  room.authPose.A = { x: 0, y: 0, z: 0, yaw: 0 };
  room.authPose.B = { x: 0, y: 0, z: 10, yaw: 0 };
  ra.item = 'wave'; // test-only injection
  sendPose(svc, a, room.id, 0, { x: 0, y: 0, z: 0, yaw: 0 }, { itemUse: true });
  svc.tickRace(room);
  assert.strictEqual(rb.hp, 96, 'wave hit for existing 4 dmg');
  assert(room.seats.get('B').fx.stun > 0, 'wave stun applied');
  rb.item = 'ward'; // test-only injection
  ra.item = 'yank'; // test-only injection
  sendPose(svc, a, room.id, 1, { x: 0, y: 0, z: 0, yaw: 0 }, { itemUse: true });
  svc.tickRace(room);
  assert.strictEqual(ra.item, 'ward', 'yank stole the item');
  assert.strictEqual(rb.item, null, 'victim item cleared');
  assert.strictEqual(room.stats.yanks, 1);
  svc.close();
});

test('mine arms then hits for 14; phase blocks a shell without consuming ward', () => {
  const svc = new GamesRoomService({});
  const { a, b, room } = dragonRoom(svc, 'mine-r7');
  const ra = room.race.rider('A'), rb = room.race.rider('B');
  room.authPose.A = { x: 0, y: 0, z: 0, yaw: 0 };
  room.authPose.B = { x: 0, y: 0, z: 30, yaw: 0 };
  ra.item = 'mine'; // test-only injection
  sendPose(svc, a, room.id, 0, { x: 0, y: 0, z: 0, yaw: 0 }, { itemUse: true });
  svc.tickRace(room);
  assert.strictEqual(room.mines.length, 1, 'mine dropped server-side');
  assert.strictEqual(room.mines[0].z, -5, 'mine dropped 5 m behind');
  room.authPose.B = { x: 0, y: 0, z: -5, yaw: 0 }; // test-only placement on the mine
  for (let i = 0; i < 30 && rb.hp === 100; i++) svc.tickRace(room);
  assert.strictEqual(rb.hp, 86, 'armed mine hit for core ITEMS dmg 14');
  assert.strictEqual(room.mines.length, 0, 'mine consumed on hit');
  // Phase: B phases with ward up; A's shell must not damage or eat the ward.
  rb.ward = true; // test-only injection
  rb.item = 'phase'; // test-only injection
  room.authPose.B = { x: 0, y: 0, z: 20, yaw: 0 };
  sendPose(svc, b, room.id, 0, { x: 0, y: 0, z: 20, yaw: 0 }, { itemUse: true });
  svc.tickRace(room);
  assert(room.seats.get('B').fx.phase > 0, 'phase timer running');
  ra.item = 'shell'; // test-only injection
  sendPose(svc, a, room.id, 1, { x: 0, y: 0, z: 0, yaw: 0 }, { itemUse: true });
  for (let i = 0; i < 40; i++) svc.tickRace(room);
  assert.strictEqual(rb.hp, 86, 'phase blocked the shell');
  assert.strictEqual(rb.ward, true, 'phase block did not consume ward');
  svc.close();
});

test('warp repositions capped before the next gate; chrono slows AI', () => {
  const svc = new GamesRoomService({});
  const { a, room } = dragonRoom(svc, 'warp-r7');
  const ra = room.race.rider('A');
  ra.gate = 1; // test-only injection: next gate is gate 1 at u=0.1
  const p0 = room.course.posAt(0.05);
  room.authPose.A = { x: p0.x, y: 0, z: p0.z, yaw: p0.yaw };
  ra.item = 'warp'; // test-only injection
  sendPose(svc, a, room.id, 0, { x: p0.x, y: 0, z: p0.z, yaw: p0.yaw }, { itemUse: true });
  svc.tickRace(room);
  const rec = room.ledger.find((e) => e.type === 'warp');
  assert(rec, 'warp ledgered');
  assert(rec.toU < 0.1, `warp stopped before gate 1 (toU ${rec.toU})`);
  assert.strictEqual(ra.gate, 1, 'warp did not pass the gate');
  assert.strictEqual(room.stats.warps, 1);
  svc.close();

  const mk = (slow) => {
    const s2 = new GamesRoomService({});
    const r2 = parkRoom(s2, 'chrono-' + slow, 'plaza-cup');
    if (slow) r2.room.seats.get('AI1').fx.slow = 3.5; // test-only injection of chrono effect state
    const t0 = r2.room.seats.get('AI1').ai.tot;
    for (let i = 0; i < 10; i++) s2.tickRace(r2.room);
    const d = r2.room.seats.get('AI1').ai.tot - t0;
    s2.close();
    return d;
  };
  assert(mk(true) < mk(false), 'chrono slow factor reduces AI advance');
});

test('AI levels: elite advances faster than pro, pro faster than rookie', () => {
  const advance = (level) => {
    const svc = new GamesRoomService({});
    const { room } = parkRoom(svc, 'ai-' + level, 'plaza-cup', { aiLevel: level, rubber: false });
    const t0 = room.seats.get('AI1').ai.tot;
    for (let i = 0; i < 20; i++) svc.tickRace(room);
    const d = room.seats.get('AI1').ai.tot - t0;
    svc.close();
    return d;
  };
  const rookie = advance('rookie'), pro = advance('pro'), elite = advance('elite');
  assert(elite > pro && pro > rookie, `level ordering elite ${elite} > pro ${pro} > rookie ${rookie}`);
});

test('trick evidence: default grants nothing; host rule grants on server evidence only', () => {
  const run = (svcOpts) => {
    const svc = new GamesRoomService(svcOpts || {});
    const { a, room } = parkRoom(svc, 'trick-ev', 'plaza-cup');
    const rider = room.race.rider('A');
    rider.gate = 2; // test-only injection: plaza-cup gate 2 is trick/flip
    const g2 = room.course.gates[2];
    room.authPose.A = { x: g2.x - 14, y: 0, z: g2.z, yaw: 0 };
    let seq = 0;
    for (let i = 1; i <= 4; i++) { // airborne approach outside the 8 m gate radius: server observes altM>0 samples
      sendPose(svc, a, room.id, seq++, { x: g2.x - 14 + i * 1.4, y: 0, z: g2.z, yaw: 0 }, { altM: 2 });
      svc.tickRace(room);
    }
    sendPose(svc, a, room.id, seq++, { x: g2.x - 7, y: 0, z: g2.z, yaw: 0 }, { altM: 0, trick: { verb: 'flip', clean: true } }); // landed, inside gate radius
    svc.tickRace(room);
    const claim = room.ledger.find((e) => e.type === 'trick-claim');
    const out = { trickS: rider.trickS, claim, ignored: room.stats.trickCleanIgnored, grants: room.stats.trickEvidenceGrants };
    svc.close();
    return out;
  };
  const dflt = run(null);
  assert.strictEqual(dflt.trickS, 0, 'default: no bonus without a host clean rule');
  assert.strictEqual(dflt.ignored, 1, 'client clean still ignored');
  assert(dflt.claim.evidence.airS >= 0.18 && dflt.claim.evidence.landed === true, 'server evidence ledgered (air window + landing)');
  // Host rule example uses the existing trick-core minAir 0.18 s threshold.
  const hosted = run({ trickCleanRule: (room, seat, ev) => ev.verbMatch && ev.landed && ev.airS >= 0.18 });
  assert.strictEqual(hosted.trickS, 0.1, 'host rule grants core trick tenth on server evidence');
  assert.strictEqual(hosted.grants, 1);
});
