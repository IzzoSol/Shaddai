'use strict';
/**
 * games-room.test.js — localhost integration proof for backend/games-room.js.
 * Run: node --test backend/games-room.test.js
 * Optional evidence: GAMES_ROOM_RESULTS=/path/results.json node --test backend/games-room.test.js
 *
 * Two real ws clients create/join/start rooms on 127.0.0.1, play scripted
 * league + race segments against the authority cores, inject stale/forged/
 * dropped/teleport inputs, reconnect/resync, and converge to the authority hash.
 * Fit check: Shaddai Ball layout is two goal mouths (rings []), golden ball is
 * +3 match points only, and the room emits no prize/Sparks/reward fields.
 */
const test = require('node:test');
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const { GamesRoomService, hashLeagueState, hashRaceSnapshot } = require('./games-room');
const LeagueCore = require('../public/world-hoverleague-core.js');
const L = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/assets/world/hoverleague-layout.json'), 'utf8'));

function waitFor(pred, timeoutMs, label) {
  const timeout = timeoutMs || 20000;
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const iv = setInterval(() => {
      let v;
      try { v = pred(); } catch (e) { clearInterval(iv); reject(e); return; }
      if (v) { clearInterval(iv); resolve(v); }
      else if (Date.now() - t0 > timeout) { clearInterval(iv); reject(new Error('timeout waiting for ' + label)); }
    }, 5);
  });
}
function makeLoop(points) {
  const cum = [0];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  const lengthM = cum[cum.length - 1] || 1;
  function posAt(u) {
    const d = (((u % 1) + 1) % 1) * lengthM;
    let k = 0;
    while (k < points.length - 1 && cum[k + 1] < d) k++;
    const a = points[k], b = points[(k + 1) % points.length];
    const f = (d - cum[k]) / Math.max(1e-6, cum[k + 1] - cum[k]);
    return { x: a.x + (b.x - a.x) * f, y: (a.y || 0) + ((b.y || 0) - (a.y || 0)) * f, z: a.z + (b.z - a.z) * f, yaw: Math.atan2(b.x - a.x, b.z - a.z), u: ((u % 1) + 1) % 1 };
  }
  function uOf(x, z) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < 800; i++) {
      const p = posAt(i / 800);
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d < bd) { bd = d; best = i / 800; }
    }
    return best;
  }
  return { lengthM, posAt, uOf };
}
class Client {
  constructor(url, name) {
    this.url = url; this.name = name; this.ws = null; this.messages = []; this.waiters = []; this.acks = []; this.errors = [];
    this.seq = 0; this.epoch = 1; this.roomId = null; this.seatId = null; this.token = null;
    this.lastSnapshot = null; this.stopped = null; this.onMessage = null; this.flags = {}; this.withheld = 0;
  }
  async connect() {
    this.ws = new WebSocket(this.url);
    this.ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      this.messages.push(m);
      if (m.type === 'games.snapshot') this.lastSnapshot = m;
      if (m.type === 'games.stopped') this.stopped = m;
      if (m.type === 'games.input-ack') this.acks.push(m);
      if (m.type === 'games.error') this.errors.push(m);
      if (this.onMessage) this.onMessage(m);
      this.waiters = this.waiters.filter((w) => { if (w.pred(m)) { w.resolve(m); return false; } return true; });
    });
    await new Promise((resolve, reject) => { this.ws.once('open', resolve); this.ws.once('error', reject); });
    await this.wait((m) => m.type === 'games.hello', 5000);
  }
  wait(pred, timeoutMs) {
    const found = this.messages.find(pred);
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const w = { pred, resolve };
      this.waiters.push(w);
      setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== w); reject(new Error(this.name + ' timeout waiting for message')); }, timeoutMs || 15000);
    });
  }
  send(obj) { this.ws.send(JSON.stringify(obj)); }
  close() { if (this.ws) this.ws.close(); }
  input(input, extra) {
    const seq = this.seq++;
    this.send(Object.assign({ type: 'games.input', roomId: this.roomId, seq, epoch: this.epoch, input }, extra || {}));
    return seq;
  }
  rawInput(seq, input, extra) {
    this.send(Object.assign({ type: 'games.input', roomId: this.roomId, seq, epoch: this.epoch, input }, extra || {}));
  }
}
async function startServer() {
  const server = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  const wss = new WebSocket.Server({ server });
  const svc = new GamesRoomService();
  svc.attach(wss);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    svc, url: 'ws://127.0.0.1:' + port + '/ws/games',
    async close() {
      svc.close();
      for (const c of wss.clients) { try { c.terminate(); } catch (_) {} }
      await new Promise((resolve) => wss.close(() => resolve()));
      await new Promise((resolve) => server.close(() => resolve()));
    }
  };
}
function assertNoRewardFields(obj, label) {
  const text = JSON.stringify(obj);
  assert(!/"(prize|sparks|reward|payout)"/i.test(text), label + ' must not carry prize/Sparks/reward fields');
}

async function leagueScenario(env) {
  const A = new Client(env.url, 'league-A');
  const B = new Client(env.url, 'league-B');
  await A.connect(); await B.connect();
  A.send({ type: 'games.create', game: 'league', roomId: 'league-r5', config: { seed: 42, bots: { cyon: 1, magma: 1 }, ball: 'shaddai', mode: 'league', tickMs: 2, stopAtTick: 1200, snapshotEvery: 3 } });
  const created = await A.wait((m) => m.type === 'games.created');
  A.roomId = created.roomId; A.seatId = created.seatId; A.token = created.seatToken; A.epoch = created.epoch;
  B.send({ type: 'games.join', roomId: 'league-r5' });
  const joined = await B.wait((m) => m.type === 'games.joined');
  B.roomId = joined.roomId; B.seatId = joined.seatId; B.token = joined.seatToken; B.epoch = joined.epoch;
  assert.strictEqual(A.seatId, 'A'); assert.strictEqual(B.seatId, 'B');

  const mkReplica = () => {
    const g = LeagueCore.create(L, { bots: { cyon: 1, magma: 1 }, seed: 42, ball: 'shaddai', mode: 'league' });
    g.addHuman('A', 'cyon'); g.addHuman('B', 'magma');
    return g;
  };
  for (const c of [A, B]) { c.replica = mkReplica(); c.pose = null; c.lastHash = null; c.lastTick = -1; }
  function leagueInput(client, snap) {
    const st = snap.snapshot.state;
    const me = st.players.find((p) => p.id === client.seatId);
    if (!me) return null;
    if (!client.pose) client.pose = { x: me.x, z: me.z, psi: me.psi || 0 };
    const dx = st.ball.x - client.pose.x, dz = st.ball.z - client.pose.z;
    const d = Math.hypot(dx, dz) || 1;
    const sp = Math.min(10, d * 2);
    const dtSnap = 3 / 60;
    client.pose.x += dx / d * sp * dtSnap;
    client.pose.z += dz / d * sp * dtSnap;
    client.pose.psi = Math.atan2(dx, dz);
    return { x: client.pose.x, y: 0, z: client.pose.z, vx: dx / d * sp, vz: dz / d * sp, psi: client.pose.psi, boosting: d > 25, attack: st.ball.holder === client.seatId && snap.tick % 90 === 0 };
  }
  function onSnapshot(client, m) {
    if (m.snapshot) {
      client.lastHash = hashLeagueState(m.snapshot.state);
      client.lastTick = m.tick;
      if (m.status === 'stopped') {
        assert.strictEqual(client.replica.restore(m.snapshot), true, client.name + ' final replica restore');
        assert.strictEqual(hashLeagueState(client.replica.state), client.lastHash, client.name + ' restored replica hash');
      }
      if (m.events && m.events.some((e) => e.type === 'kickoff' || (e.type === 'respawn' && e.id === client.seatId))) client.pose = null;
    }
    if (m.status === 'stopped') return;
    if (client === B && m.tick >= 600 && !B.flags.disconnected) {
      B.flags.disconnected = true;
      B.staleTick = B.lastTick;
      B.staleHash = B.lastHash;
      B.close();
      return;
    }
    if (client === B && m.tick >= 300 && m.tick <= 330) {
      B.withheld++;
      leagueInput(B, m);
      return;
    }
    if (client === A && m.tick >= 500 && !A.flags.stale) {
      A.flags.stale = true;
      const inp = leagueInput(A, m);
      const seq = A.input(inp);
      A.rawInput(seq, inp);
      return;
    }
    if (client === B && m.tick >= 540 && !B.flags.forged) {
      B.flags.forged = true;
      B.input(leagueInput(B, m), { score: { cyon: 0, magma: 99 } });
      return;
    }
    if (client === B && m.tick >= 570 && !B.flags.teleport) {
      B.flags.teleport = true;
      const inp = leagueInput(B, m);
      B.input(Object.assign({}, inp, { x: inp.x + 100, z: inp.z + 100 }));
      return;
    }
    const inp = leagueInput(client, m);
    if (inp) client.input(inp);
  }
  A.onMessage = (m) => {
    if (m.type === 'games.started' && m.snapshot && m.snapshot.snapshot) {
      A.replica.restore(m.snapshot.snapshot);
      A.lastHash = hashLeagueState(A.replica.state);
      A.lastTick = m.snapshot.tick;
    }
    if (m.type === 'games.snapshot') {
      onSnapshot(A, m);
      if (m.tick >= 900 && B.flags.disconnected && !B.flags.reconnecting) {
        B.flags.reconnecting = true;
        (async () => {
          await B.connect();
          B.send({ type: 'games.reconnect', roomId: B.roomId, seatId: B.seatId, seatToken: B.token });
          const rec = await B.wait((x) => x.type === 'games.reconnected');
          B.epoch = rec.epoch;
          B.seq = 0;
          B.pose = null;
          assert(rec.snapshot && rec.snapshot.snapshot, 'reconnect carries a full snapshot');
          assert.strictEqual(B.replica.restore(rec.snapshot.snapshot), true, 'B resync restore');
          B.lastHash = hashLeagueState(B.replica.state);
          B.lastTick = rec.snapshot.tick;
          B.resyncTick = rec.snapshot.tick;
          B.resyncHashOk = B.lastHash === rec.snapshot.hash;
          const inp = leagueInput(B, rec.snapshot);
          if (inp) B.input(inp);
        })().catch((e) => { B.reconnectError = e; });
      }
    }
  };
  B.onMessage = (m) => {
    if (m.type === 'games.started' && m.snapshot && m.snapshot.snapshot) {
      B.replica.restore(m.snapshot.snapshot);
      B.lastHash = hashLeagueState(B.replica.state);
      B.lastTick = m.snapshot.tick;
    }
    if (m.type === 'games.snapshot') onSnapshot(B, m);
  };
  A.send({ type: 'games.start', roomId: 'league-r5' });
  await waitFor(() => A.stopped && B.stopped, 45000, 'league stopped');
  if (B.reconnectError) throw B.reconnectError;
  const auth = env.svc.roomState('league-r5');
  assert.strictEqual(auth.tick, 1200);
  assert.strictEqual(A.lastTick, 1200);
  assert.strictEqual(B.lastTick, 1200);
  assert.strictEqual(A.lastHash, auth.hash, 'league A converged to authority hash');
  assert.strictEqual(B.lastHash, auth.hash, 'league B converged to authority hash after resync');
  assert.strictEqual(auth.ledgerOk, true, 'league ledger score equals core score');
  assert.deepStrictEqual(auth.score, auth.ledgerScore);
  assert.strictEqual(auth.stats.staleDiscarded, 1, 'one stale duplicate discarded');
  assert.strictEqual(auth.stats.forgedRejected, 1, 'one forged scoreline rejected');
  assert(auth.stats.speedClamps >= 1, 'core clamped a teleport-class league pose');
  assert.strictEqual(auth.stats.resyncs, 1);
  assert.strictEqual(B.withheld, 11, 'B withheld 11 snapshot inputs in ticks 300-330');
  assert(B.staleTick < 900 && B.resyncTick >= 900 && B.resyncHashOk, 'B was stale while disconnected, then resynced');
  assertNoRewardFields(A.stopped, 'league stopped');
  const grabs = auth.ledger.filter((e) => e.type === 'grab').length;
  const shots = auth.ledger.filter((e) => e.type === 'shot').length;
  const snitchEvents = auth.ledger.filter((e) => e.type === 'snitch');
  for (const e of snitchEvents) assert.strictEqual(e.points, 3, 'golden ball event is +3 match points');
  A.close(); B.close();
  return {
    ticks: auth.tick, hash: auth.hash, score: auth.score, ledgerScore: auth.ledgerScore, ledgerOk: auth.ledgerOk,
    stats: auth.stats, withheldInputs: B.withheld, staleTick: B.staleTick, resyncTick: B.resyncTick,
    events: auth.ledger.length, grabs, shots, snitchEvents: snitchEvents.length,
    clientHashes: { A: A.lastHash, B: B.lastHash }
  };
}

async function raceScenario(env) {
  const A = new Client(env.url, 'race-A');
  const B = new Client(env.url, 'race-B');
  A.speed = 13; B.speed = 11.5;
  await A.connect(); await B.connect();
  A.send({ type: 'games.create', game: 'race', roomId: 'race-r5', config: { circuitId: 'dragon-gate', seed: 12345, tickMs: 2, stopAtTick: 1200, snapshotEvery: 2 } });
  const created = await A.wait((m) => m.type === 'games.created');
  A.roomId = created.roomId; A.seatId = created.seatId; A.token = created.seatToken; A.epoch = created.epoch;
  B.send({ type: 'games.join', roomId: 'race-r5' });
  const joined = await B.wait((m) => m.type === 'games.joined');
  B.roomId = joined.roomId; B.seatId = joined.seatId; B.token = joined.seatToken; B.epoch = joined.epoch;
  assert.strictEqual(A.seatId, 'A'); assert.strictEqual(B.seatId, 'B');

  function setupCourse(client, course) {
    client.course = course;
    const loop = makeLoop(course.points);
    client.posAt = loop.posAt;
    client.uOf = loop.uOf;
    client.u = 0.99;
    client.lane = course.startPoses[client.seatId].lane;
  }
  function racePose(client, advance) {
    if (advance) client.u += client.speed * 0.1 / client.course.lengthM;
    const q = client.posAt(client.u);
    return { x: q.x + Math.cos(q.yaw) * client.lane, y: q.y, z: q.z - Math.sin(q.yaw) * client.lane, yaw: q.yaw };
  }
  function raceInput(client, snap, advance, rebase) {
    const me = snap.snapshot.riders.find((r) => r.id === client.seatId);
    const gate = client.course.gates[me.gate];
    let pose = racePose(client, advance !== false);
    const auth = snap.authPose[client.seatId];
    if (rebase !== false && auth && Math.hypot(pose.x - auth.x, pose.z - auth.z) > 4.0) {
      client.u = client.uOf(auth.x, auth.z);
      pose = racePose(client, true);
    }
    return { pose, mode: gate.kind === 'foil' || gate.kind === 'kiss' ? 'foil' : 'pad', altM: gate.kind === 'foil' ? 5 : 0.2, kissed: true, itemUse: false };
  }
  function onSnapshot(client, m) {
    client.lastHash = hashRaceSnapshot(m.snapshot, m.authPose);
    client.lastTick = m.tick;
    client.authPose = m.authPose;
    if (m.status === 'stopped') return;
    if (client === B && m.tick >= 200 && m.tick <= 260) {
      B.withheld++;
      raceInput(B, m, true, false);
      return;
    }
    if (client === B && m.tick === 262 && !B.flags.catchup) {
      B.flags.catchup = true;
      B.input(raceInput(B, m, true, false));
      return;
    }
    if (client === B && m.tick >= 264 && !B.flags.rebased) {
      if (m.stats.teleportRejected >= 1) {
        B.flags.rebased = true;
        B.u = B.uOf(m.authPose.B.x, m.authPose.B.z);
        B.input(raceInput(B, m, true));
        return;
      }
      return;
    }
    if (client === A && m.tick >= 400 && !A.flags.forgedGate) {
      A.flags.forgedGate = true;
      const me = m.snapshot.riders.find((r) => r.id === 'A');
      A.input({ pose: m.authPose.A, mode: 'pad', altM: 0.2, kissed: true, itemUse: false }, { gate: me.gate });
      return;
    }
    if (client === B && m.tick >= 500 && !B.flags.forgedScore) {
      B.flags.forgedScore = true;
      B.send({ type: 'games.claim-score', roomId: B.roomId, score: 1, finished: true });
      return;
    }
    client.input(raceInput(client, m, true));
  }
  for (const c of [A, B]) {
    c.onMessage = (m) => {
      if (m.type === 'games.started') {
        setupCourse(c, m.course);
        c.lastHash = hashRaceSnapshot(m.snapshot.snapshot, m.snapshot.authPose);
        c.lastTick = m.snapshot.tick;
        c.authPose = m.snapshot.authPose;
      }
      if (m.type === 'games.snapshot') onSnapshot(c, m);
    };
  }
  A.send({ type: 'games.start', roomId: 'race-r5' });
  await waitFor(() => A.stopped && B.stopped, 45000, 'race stopped');
  const auth = env.svc.roomState('race-r5');
  assert.strictEqual(auth.tick, 1200);
  assert.strictEqual(A.lastTick, 1200);
  assert.strictEqual(B.lastTick, 1200);
  assert.strictEqual(A.lastHash, auth.hash, 'race A converged to authority hash');
  assert.strictEqual(B.lastHash, auth.hash, 'race B converged to authority hash');
  assert.strictEqual(B.withheld, 31, 'B withheld 31 snapshot inputs in ticks 200-260');
  assert.strictEqual(auth.stats.teleportRejected, 1, 'catch-up teleport rejected once');
  assert.strictEqual(auth.stats.forgedRejected, 2, 'forged gate + forged score rejected');
  assert(auth.stats.gatePasses >= 8, 'authority passed gates from server proximity');
  assert(auth.stats.crateGrants >= 1, 'authority granted a crate from the seeded core');
  assert.strictEqual(auth.standings[0].id, 'A', 'faster scripted rider leads the segment');
  assertNoRewardFields(A.stopped, 'race stopped');
  A.close(); B.close();
  return {
    ticks: auth.tick, hash: auth.hash, standings: auth.standings, stats: auth.stats,
    withheldInputs: B.withheld, clientHashes: { A: A.lastHash, B: B.lastHash },
    gateEvents: auth.ledger.filter((e) => e.type === 'gate').length,
    crateEvents: auth.ledger.filter((e) => e.type === 'crate')
  };
}

test('localhost games rooms: two ws clients converge in league and race segments', { timeout: 60000 }, async () => {
  assert.strictEqual(L.goals.length, 2, 'fit: two goal mouths');
  assert.strictEqual((L.rings || []).length, 0, 'fit: no rings/hoops in layout');
  for (const g of L.goals) { assert(g.w > 0 && g.h > 0, 'fit: goal mouth carries w/h'); assert.strictEqual(g.r, undefined, 'fit: no hoop radius'); }
  assert.strictEqual(LeagueCore.TUNE.snitchPts, 3, 'fit: golden ball is +3 match points');

  const env = await startServer();
  try {
    const league = await leagueScenario(env);
    const race = await raceScenario(env);
    const results = {
      date: new Date().toISOString(),
      transport: 'ws://127.0.0.1:<ephemeral>/ws/games',
      fit: { goalMouths: L.goals.length, rings: (L.rings || []).length, snitchPts: LeagueCore.TUNE.snitchPts, rewards: 'none emitted by games-room' },
      league, race
    };
    if (process.env.GAMES_ROOM_RESULTS) fs.writeFileSync(process.env.GAMES_ROOM_RESULTS, JSON.stringify(results, null, 2));
    console.log('GAMES ROOM LOCALHOST: PASS league hash ' + league.hash + ' race hash ' + race.hash);
  } finally {
    await env.close();
  }
});
