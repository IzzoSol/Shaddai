'use strict';
/**
 * SHADDAI games room authority (Loop 5 local backend layer).
 *
 * Transport pattern mirrors backend/academy-socket.js and backend/arena/socket.js:
 * init(wss) registers one connection handler on the shared ws server and owns
 * only /ws/games. This module is NOT wired into server-production.js yet; the
 * r383 host lane still has to mount it, bind seats to signed-in accounts, and
 * deploy it before any networked match exists.
 *
 * Authority rules:
 * - Clients send sequenced inputs only. Score, ball, clock, gates, standings,
 *   finishes and items are never accepted from clients.
 * - League score is read from the authority ledger: goals + 3 * golden-ball
 *   catches. The layout/core fit is goal mouths only (no hoops/rings); the
 *   golden ball is +3 match points only. No Sparks/reward/payout code lives here.
 * - League ticks call HoverLeagueCore.step(core.fixedDt, inputsById).
 * - Race ticks call WorldRace.update(0.05); the room validates poses against
 *   server course geometry and calls passGate/grabCrate itself.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LeagueCore = require('../public/world-hoverleague-core.js');
require('../public/world-race.js');
const WorldRace = globalThis.WorldRace || (global.window && global.window.WorldRace);
if (!WorldRace) throw new Error('WorldRace failed to load');

const LEAGUE_LAYOUT = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/assets/world/hoverleague-layout.json'), 'utf8'));
const RACE_DT = 0.05;
const RACE_U = 7 / 1.8;
const RACE_GATE_M = 8;       // existing race runtime FX.GATE_M
const RACE_PICK_M = 3.5;     // existing race runtime FX.PICK_M
const RACE_CRATE_RESPAWN_S = 8; // existing race runtime FX.CRATE_RESPAWN_S
const RACE_MAX_SPEED_MS = 20;   // Loop 3 authority plausibility cap (not a core TUNE change)
// Loop 6 server shell/AI constants: copied from the existing local race runtime
// (public/world-race-run.js FX line 17, shell travel line 264, triple delays
// line 152, AI advance line 256, AI item delay line 260). No new balance
// numbers: shell damage is WorldRace.TUNE.shellDmg (22, same as local shells).
const SHELL_MS = 34;            // FX.SHELL_MS
const SHELL_LIFE_S = 4;         // spawnShell life for kind 'shell'
const SHELL_HIT_PAD_M = 1.2;    // shell hit reach beyond one step (line 264)
const TRIPLE_DELAYS_S = [0, 0.25, 0.5]; // Triple Laser bolt delays (line 152)
const AI_BASE_MS = 12.5;        // FX.AI_BASE_MS
const AI_ITEM_DELAY_S = [1.2, 3.5];     // FX.AI_ITEM_DELAY_S (seeded, not Math.random)
const AI_DECK_K = { race: 1.0, park: 1.0, street: 0.97 }; // line 256 deck factors
const AI_CRATE_U_WINDOW = 0.006;        // line 260 crate proximity in loop-u
// Loop 7 item/AI/pad constants: every number copied from the existing local
// race runtime (public/world-race-run.js FX line 17, useFor lines 146-172,
// itemsTick lines 119-130, AI advance line 256, LEVELS line 14) or core
// ITEMS (public/world-race.js lines 16-20). No new balance numbers.
const { buildParkCourse, PARK_CUPS } = require('./games-park-course.js');
const SEEKER_ITEM = WorldRace.ITEMS.find((i) => i.id === 'seeker') || {};
const MINE_ITEM = WorldRace.ITEMS.find((i) => i.id === 'mine') || {};
const SEEKER_DMG = SEEKER_ITEM.dmg;              // core ITEMS seeker dmg 30
const SEEKER_SPEED_MUL = 1.5;                    // shell travel seeker factor (line 264)
const SEEKER_LIFE_S = 9;                         // spawnShell seeker life (line 145)
const SEEKER_STUN_S = 2.0;                       // hitRider seeker stun (line 264)
const SHELL_STUN_S = 0.7;                        // hitRider shell stun (line 264)
const WAVE_M = 16, WAVE_DMG = 4, WAVE_STUN_S = 0.6;   // FX.WAVE_M + wave hit (line 154)
const YANK_M = 12;                               // FX.YANK_M / ITEMS yank range
const INK_RANGE_M = 60, INK_DUR_S = 2.5;         // ink target range + ITEMS dur (line 155)
const SWAY_RANGE_M = 50, SWAY_DUR_S = 2;         // sway range + ITEMS dur (line 157)
const PINCH_RANGE_M = 40, PINCH_STUN_S = 1.2;    // pinch range + ITEMS dur (line 158)
const MINE_DROP_M = 5, MINE_ARM_S = 1.2, MINE_LIFE_S = 40, MINE_HIT_M = 4.5, MINE_STUN_S = 1.1; // lines 119-130/161; dmg from ITEMS
const PHASE_DUR_S = 3;                           // ITEMS phase dur (line 163)
const CHRONO_RANGE_M = 140, CHRONO_DUR_S = 3.5;  // chrono radius + ITEMS dur (lines 164-168)
const WARP_RANGE_M = 110, WARP_GATE_MARGIN_U = 0.004; // ITEMS warp range + never-past-gate cap (line 170)
const ITEM_BOOST_DUR_S = 1.6;                    // FX.ITEM_BOOST.dur
const PAD_M = 4.5, PAD_COOLDOWN_S = 0.6;         // FX.PAD_M + padCool reset (line 222)
const PAD_BOOST = { mul: 1.35, dur: 1.0 };       // FX.PAD_BOOST (client applies on server pad event)
const RESPAWN_STUN_S = 1.4;                      // hitRider respawn stun (line 141)
const AI_FX_MUL = { stun: 0.15, ink: 0.8, boost: 1.5, noise: 0.9, slow: 0.68 }; // AI speed factors (line 256)
const AI_LEVELS = { rookie: { mul: 0.88, rubber: 0.12 }, pro: { mul: 1.0, rubber: 0.08 }, elite: { mul: 1.1, rubber: 0.05 } }; // LEVELS (line 14)
const MAX_MESSAGE_BYTES = 8192;
const FORBIDDEN_KEYS = new Set([
  'score', 'ball', 'clock', 'winner', 'state', 'snapshot', 'goals', 'catches', 'snitch',
  'standings', 'gate', 'finished', 'dnf', 'item', 'hp', 'penaltyS', 'trickS', 'time',
  'place', 'ledger', 'hash', 'prize', 'sparks', 'reward', 'payout'
]);

function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
function r3(v) { return Math.round((Number(v) || 0) * 1000) / 1000; }
function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
function finite(v) { return typeof v === 'number' && Number.isFinite(v); }
function clampInt(v, lo, hi, dflt) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(lo, Math.min(hi, Math.floor(n)));
}
function cleanRoomId(v) {
  const s = String(v || '');
  return /^[A-Za-z0-9_-]{1,48}$/.test(s) ? s : null;
}
function cleanSeatId(v) {
  const s = String(v || '');
  return /^[A-Za-z0-9_-]{1,24}$/.test(s) ? s : null;
}
function safeSend(ws, obj) {
  try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); } catch (_) {}
}
function findForbidden(obj, depth) {
  if (!obj || typeof obj !== 'object' || depth > 3) return null;
  for (const k of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(k)) return k;
    const hit = findForbidden(obj[k], depth + 1);
    if (hit) return hit;
  }
  return null;
}
function hashLeagueState(st) {
  return fnv(JSON.stringify({
    t: r3(st.t), clock: r3(st.clock), score: st.score, over: !!st.over, winner: st.winner || null,
    ball: [r3(st.ball.x), r3(st.ball.y), r3(st.ball.z), st.ball.holder || null],
    catches: st.snitch ? st.snitch.catches : null,
    players: (st.players || []).map((p) => [p.id, r3(p.x), r3(p.z), r3(p.boost), p.out > 0 ? 1 : 0])
  }));
}
function hashRaceSnapshot(snap, authPose) {
  const riders = (snap.riders || []).map((r) => [r.id, r.gate, r.lap, r.checkpoint, r3(r.time), r.penaltyS, r.trickS, r.hp, r.item || null, !!r.finished, !!r.dnf]);
  const standings = (snap.standings || []).map((s) => [s.id, s.place, s.lap, s.gate, s.hp, s.item || null, !!s.finished, !!s.dnf, s.score]);
  const poses = Object.keys(authPose || {}).sort().map((id) => [id, r3(authPose[id].x), r3(authPose[id].z), r3(authPose[id].yaw || 0)]);
  return fnv(JSON.stringify({ t: r3(snap.t), riders, standings, poses, rngState: snap.rngState }));
}
function ledgerLeagueScore(ledger) {
  const score = { cyon: 0, magma: 0 };
  const goals = { cyon: 0, magma: 0 };
  const catches = { cyon: 0, magma: 0 };
  for (const e of ledger) {
    if (e.type === 'goal' && score[e.team] != null) { goals[e.team]++; score[e.team] += 1; }
    if (e.type === 'snitch' && score[e.team] != null) { catches[e.team]++; score[e.team] += 3; }
  }
  return { score, goals, catches };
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
    const samples = 800;
    for (let i = 0; i < samples; i++) {
      const p = posAt(i / samples);
      const d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
      if (d < bd) { bd = d; best = i / samples; }
    }
    return best;
  }
  return { points, cum, lengthM, posAt, uOf };
}
function buildRaceCourse(circuit, config, seatCount) {
  const gateRadiusM = finite(config.gateRadiusM) ? config.gateRadiusM : RACE_GATE_M;
  const pickRadiusM = finite(config.pickRadiusM) ? config.pickRadiusM : RACE_PICK_M;
  const maxSpeedMS = finite(config.maxSpeedMS) ? config.maxSpeedMS : RACE_MAX_SPEED_MS;
  // Loop 7: park cups may opt into the genuine park LOOP geometry
  // (games-park-course.js). parkLocal without a host transform is park-local
  // metres — labelled as such; the host transform makes it world-absolute.
  let supplied = config.course || null;
  if (!supplied && config.parkLocal && PARK_CUPS.includes(circuit.id)) {
    supplied = buildParkCourse(circuit, config.seats.map((s) => s.id), config.parkTransform || null);
  }
  if (supplied) {
    const c = supplied;
    if (!Array.isArray(c.gates) || c.gates.length !== circuit.gates.length) throw new Error('course-required: supplied course gates must match circuit gates');
    const points = Array.isArray(c.points) && c.points.length > 2 ? c.points.map((p) => ({ x: p.x, y: p.y || 0, z: p.z })) : c.gates.map((g) => ({ x: g.x, y: g.y || 0, z: g.z }));
    const loop = makeLoop(points);
    const gates = circuit.gates.map((g, i) => ({ x: c.gates[i].x, y: c.gates[i].y || 0, z: c.gates[i].z, kind: g.kind, verb: g.verb || null, idx: i }));
    const crates = (c.crates || []).map((cr, i) => ({ x: cr.x, y: cr.y || 0, z: cr.z, on: true, t: 0, u: finite(cr.u) ? cr.u : loop.uOf(cr.x, cr.z), i }));
    const pads = (c.pads || []).map((p, i) => ({ x: p.x, y: p.y || 0, z: p.z, yaw: p.yaw || 0, i }));
    const startPoses = {};
    const seatIds = config.seats.map((s) => s.id);
    seatIds.forEach((id, i) => {
      const sp = (c.startPoses && c.startPoses[id]) || loop.posAt(0.99);
      startPoses[id] = { x: sp.x, y: sp.y || 0, z: sp.z, yaw: sp.yaw || 0, u: finite(sp.u) ? sp.u : loop.uOf(sp.x, sp.z), lane: finite(sp.lane) ? sp.lane : 0 };
    });
    return { points, gates, crates, pads, startPoses, lengthM: loop.lengthM, gateRadiusM, pickRadiusM, maxSpeedMS, posAt: loop.posAt, uOf: loop.uOf, source: c.source || 'supplied-course' };
  }
  const tw = WorldRace.trackWorld ? WorldRace.trackWorld(circuit.id, RACE_U) : null;
  if (!tw) throw new Error('course-required: circuit has no WorldRace.trackWorld geometry; host must supply park gates/crates/start poses');
  const points = tw.map((p) => ({ x: p.x / RACE_U, y: 0, z: p.z / RACE_U }));
  const loop = makeLoop(points);
  const gates = circuit.gates.map((g, i) => {
    const q = loop.posAt(i / circuit.gates.length);
    return { x: q.x, y: q.y, z: q.z, kind: g.kind, verb: g.verb || null, idx: i };
  });
  const crates = [];
  for (let k = 0; k < 24; k++) {
    const q = loop.posAt((k + 0.5) / 24);
    const off = (k % 2 ? 1 : -1) * 3;
    crates.push({ x: q.x + Math.cos(q.yaw) * off, y: q.y, z: q.z - Math.sin(q.yaw) * off, on: true, t: 0, u: (k + 0.5) / 24, i: k });
  }
  const startPoses = {};
  config.seats.forEach((seat, i) => {
    const q = loop.posAt(0.99);
    const lane = (i - (seatCount - 1) / 2) * 4.4;
    startPoses[seat.id] = { x: q.x + Math.cos(q.yaw) * lane, y: q.y, z: q.z - Math.sin(q.yaw) * lane, yaw: q.yaw, u: 0.99, lane };
  });
  // Loop 7 pads: city circuits carry 16 turbo pads at (pk+0.25)/16 (race-run line 47).
  const pads = [];
  for (let pk = 0; pk < 16; pk++) { const q = loop.posAt((pk + 0.25) / 16); pads.push({ x: q.x, y: q.y, z: q.z, yaw: q.yaw, i: pk }); }
  return { points, gates, crates, pads, startPoses, lengthM: loop.lengthM, gateRadiusM, pickRadiusM, maxSpeedMS, posAt: loop.posAt, uOf: loop.uOf, source: 'WorldRace.trackWorld' };
}
function publicCourse(course) {
  if (!course) return null;
  return {
    source: course.source, lengthM: course.lengthM, gateRadiusM: course.gateRadiusM, pickRadiusM: course.pickRadiusM, maxSpeedMS: course.maxSpeedMS,
    points: course.points, gates: course.gates, crates: course.crates.map((c) => ({ x: c.x, y: c.y, z: c.z, on: c.on, u: c.u, i: c.i })), pads: (course.pads || []).map((p) => ({ x: p.x, y: p.y, z: p.z, yaw: p.yaw, i: p.i })), startPoses: course.startPoses
  };
}
function sanitizeLeagueInput(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!finite(raw.x) || !finite(raw.z)) return null;
  return {
    x: raw.x, y: finite(raw.y) ? raw.y : 0, z: raw.z,
    vx: finite(raw.vx) ? raw.vx : 0, vz: finite(raw.vz) ? raw.vz : 0,
    psi: finite(raw.psi) ? raw.psi : 0,
    boosting: !!raw.boosting, air: !!raw.air, attack: !!raw.attack
  };
}
function sanitizeRaceInput(raw) {
  if (!raw || typeof raw !== 'object' || !raw.pose || typeof raw.pose !== 'object') return null;
  const p = raw.pose;
  if (!finite(p.x) || !finite(p.z)) return null;
  return {
    pose: { x: p.x, y: finite(p.y) ? p.y : 0, z: p.z, yaw: finite(p.yaw) ? p.yaw : 0 },
    mode: raw.mode === 'foil' ? 'foil' : 'pad',
    altM: finite(raw.altM) ? Math.max(0, Math.min(50, raw.altM)) : 0,
    kissed: raw.kissed === true,
    itemUse: !!raw.itemUse,
    // Loop 6 trick intake: verb claim only. A client 'clean' assertion is never
    // trusted; clean evidence is a host-supplied server rule (not landed).
    trickVerb: typeof raw.trickVerb === 'string' ? raw.trickVerb.slice(0, 16) : (raw.trick && typeof raw.trick.verb === 'string' ? raw.trick.verb.slice(0, 16) : null),
    trickCleanClaimed: !!(raw.trick && raw.trick.clean)
  };
}

class GamesRoomService {
  constructor(opts = {}) {
    this.opts = opts || {};
    this.rooms = new Map();
    this.nextRoom = 1;
  }

  attach(wss) {
    if (!wss || typeof wss.on !== 'function') throw new Error('games-room attach requires a ws WebSocketServer');
    wss.on('connection', (ws, req) => {
      let url;
      try { url = new URL((req && req.url) || '/ws/games', 'http://localhost'); } catch (_) { return; }
      if (url.pathname !== '/ws/games') return;
      ws.__games = true; // Loop 6 routing tag: host generic handler must skip tagged sockets
      ws.__gamesAccountId = null;
      // Account resolution may be async (host token verification). Messages are
      // processed in arrival order only after resolution settles; a failed or
      // empty resolution leaves the socket anonymous (fail closed when the
      // host sets requireAccount).
      ws.__gamesAccountReady = Promise.resolve();
      if (typeof this.opts.resolveAccount === 'function') {
        ws.__gamesAccountReady = Promise.resolve()
          .then(() => this.opts.resolveAccount(ws, req))
          .then((id) => { ws.__gamesAccountId = id || null; })
          .catch(() => { ws.__gamesAccountId = null; });
      }
      ws.__gamesMsgChain = Promise.resolve();
      ws.__gamesRoomId = null;
      ws.__gamesSeatId = null;
      ws.__gamesSpectator = false;
      safeSend(ws, { type: 'games.hello', protocol: 1, path: '/ws/games' });
      ws.on('message', (raw) => {
        ws.__gamesMsgChain = ws.__gamesMsgChain
          .then(async () => { await ws.__gamesAccountReady; this.onMessage(ws, raw); })
          .catch(() => {});
      });
      ws.on('close', () => this.onClose(ws));
      ws.on('error', () => {});
    });
    return this;
  }

  close() {
    for (const room of this.rooms.values()) {
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      room.status = 'stopped';
    }
  }

  onClose(ws) {
    const room = this.rooms.get(ws.__gamesRoomId);
    if (!room) return;
    if (ws.__gamesSpectator) room.spectators.delete(ws);
    const seat = room.seats.get(ws.__gamesSeatId);
    if (seat && seat.ws === ws) {
      seat.ws = null;
      seat.connected = false;
      seat.pendingAttack = false;
    }
  }

  sendError(ws, reason, extra) {
    safeSend(ws, Object.assign({ type: 'games.error', reason }, extra || {}));
  }
  sendRejected(ws, room, seat, msg, reason) {
    if (room) room.stats.inputsRejected++;
    safeSend(ws, { type: 'games.input-ack', roomId: room && room.id, seatId: seat && seat.id, seq: msg && msg.seq, epoch: seat && seat.epoch, accepted: false, reason });
  }

  onMessage(ws, raw) {
    const text = raw == null ? '' : raw.toString();
    if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) { this.sendError(ws, 'message-too-large'); return; }
    let msg;
    try { msg = JSON.parse(text); } catch (_) { this.sendError(ws, 'bad-json'); return; }
    if (!msg || typeof msg.type !== 'string' || !msg.type.startsWith('games.')) return;
    try {
      if (msg.type === 'games.create') this.createRoom(ws, msg);
      else if (msg.type === 'games.join') this.joinRoom(ws, msg, false);
      else if (msg.type === 'games.reconnect') this.reconnect(ws, msg);
      else if (msg.type === 'games.start') this.startRoom(ws, msg);
      else if (msg.type === 'games.input') this.input(ws, msg);
      else if (msg.type === 'games.claim' || msg.type === 'games.claim-score' || msg.type === 'games.score') this.forgedClaim(ws, msg);
      else if (msg.type === 'games.leave') this.leave(ws, msg);
      else if (msg.type === 'games.ping') safeSend(ws, { type: 'games.pong', roomId: ws.__gamesRoomId || null });
      else this.sendError(ws, 'unknown-message');
    } catch (e) {
      this.sendError(ws, 'room-error', { detail: String(e && e.message || e).slice(0, 160) });
    }
  }

  normalizeConfig(game, raw) {
    const cfg = raw && typeof raw === 'object' ? clone(raw) : {};
    if (game === 'league') {
      const seats = Array.isArray(cfg.seats) && cfg.seats.length ? cfg.seats : [{ id: 'A', team: 'cyon' }, { id: 'B', team: 'magma' }];
      cfg.seats = seats.slice(0, 6).map((s, i) => ({ id: cleanSeatId(s.id) || ('S' + (i + 1)), team: s.team === 'magma' ? 'magma' : 'cyon', name: String(s.name || s.id || ('S' + (i + 1))).slice(0, 24) }));
      cfg.bots = { cyon: clampInt(cfg.bots && cfg.bots.cyon, 0, 2, 1), magma: clampInt(cfg.bots && cfg.bots.magma, 0, 2, 1) };
      cfg.ball = LeagueCore.BALLS[cfg.ball] ? cfg.ball : 'shaddai';
      cfg.mode = cfg.mode === 'paint' ? 'paint' : 'league';
      cfg.seed = Number.isFinite(Number(cfg.seed)) ? (Number(cfg.seed) >>> 0) || 1 : crypto.randomInt(1, 0xffffffff);
      cfg.snapshotEvery = clampInt(cfg.snapshotEvery, 1, 60, 3);
      cfg.tickMs = clampInt(cfg.tickMs, 1, 1000, 17);
    } else {
      const circuitId = String(cfg.circuitId || 'dragon-gate');
      if (!WorldRace.CIRCUITS[circuitId]) throw new Error('unknown-circuit');
      const seats = Array.isArray(cfg.seats) && cfg.seats.length ? cfg.seats : [{ id: 'A', name: 'A' }, { id: 'B', name: 'B' }];
      cfg.circuitId = circuitId;
      cfg.seats = seats.slice(0, WorldRace.TUNE.maxRiders).map((s, i) => ({ id: cleanSeatId(s.id) || ('S' + (i + 1)), name: String(s.name || s.id || ('S' + (i + 1))).slice(0, 24), deck: String(s.deck || 'park').slice(0, 24), kind: s.kind === 'ai' ? 'ai' : 'human' }));
      cfg.ranked = !!cfg.ranked;
      // Loop 7: AI level/rubber mirror race-run start opts (LEVELS line 14;
      // rubber on when a level is given unless explicitly off, line 50).
      cfg.aiLevel = AI_LEVELS[cfg.aiLevel] ? cfg.aiLevel : 'pro';
      cfg.rubber = cfg.rubber == null ? (raw && raw.aiLevel != null) : !!cfg.rubber;
      cfg.parkLocal = !!cfg.parkLocal;
      cfg.parkTransform = cfg.parkTransform && typeof cfg.parkTransform === 'object'
        ? { anchorX: finite(cfg.parkTransform.anchorX) ? cfg.parkTransform.anchorX : null, anchorZ: finite(cfg.parkTransform.anchorZ) ? cfg.parkTransform.anchorZ : null, yaw: finite(cfg.parkTransform.yaw) ? cfg.parkTransform.yaw : 0, deckY: finite(cfg.parkTransform.deckY) ? cfg.parkTransform.deckY : 0, U: finite(cfg.parkTransform.U) && cfg.parkTransform.U > 0 ? cfg.parkTransform.U : null }
        : null;
      cfg.seed = Number.isFinite(Number(cfg.seed)) ? (Number(cfg.seed) >>> 0) || 1 : crypto.randomInt(1, 0xffffffff);
      cfg.snapshotEvery = clampInt(cfg.snapshotEvery, 1, 60, 2);
      cfg.tickMs = clampInt(cfg.tickMs, 1, 1000, Math.round(RACE_DT * 1000));
    }
    cfg.stopAtTick = cfg.stopAtTick == null ? null : clampInt(cfg.stopAtTick, 1, 1000000, null);
    return cfg;
  }

  createRoom(ws, msg) {
    if (ws.__gamesRoomId) { this.sendError(ws, 'already-bound'); return; }
    const game = msg.game === 'race' ? 'race' : msg.game === 'league' ? 'league' : null;
    if (!game) { this.sendError(ws, 'unknown-game'); return; }
    const roomId = cleanRoomId(msg.roomId) || ('room-' + (this.nextRoom++));
    if (this.rooms.has(roomId)) { this.sendError(ws, 'room-exists', { roomId }); return; }
    const config = this.normalizeConfig(game, msg.config || {});
    const room = {
      id: roomId, game, config, status: 'lobby', tick: 0, timer: null, core: null, race: null, course: null,
      seats: new Map(), spectators: new Set(), authPose: {}, ledger: [], pendingEvents: [], error: null,
      shells: [], scheduled: [], aiRng: null, resultSent: false, // Loop 6 server shells/schedule/AI
      mines: [], // Loop 7 server mine entities
      stats: { inputsReceived: 0, inputsAccepted: 0, inputsRejected: 0, staleDiscarded: 0, forgedRejected: 0, teleportRejected: 0, speedClamps: 0, gatePasses: 0, gateRejected: 0, crateGrants: 0, itemUses: 0, snapshotsBroadcast: 0, snapshotDeliveries: 0, resyncs: 0, errors: 0, shellsSpawned: 0, shellHits: 0, shellsExpired: 0, aiGatePasses: 0, trickClaims: 0, trickCleanIgnored: 0, minesDropped: 0, mineHits: 0, padsHit: 0, warps: 0, yanks: 0, trickEvidenceGrants: 0 }
    };
    config.seats.forEach((s) => {
      const isAi = s.kind === 'ai'; // Loop 6: server-driven AI seats need no socket
      room.seats.set(s.id, {
        id: s.id, team: s.team || null, name: s.name || s.id, deck: s.deck || 'park', kind: isAi ? 'ai' : 'human', filled: isAi, ws: null, connected: isAi, accountId: null, ai: isAi ? { tot: 0.99, u: 0.99, itemT: 0 } : null,
        token: null, epoch: 1, lastSeq: -1, latestInput: null, pendingInput: null, pendingAttack: false, lastPoseTick: 0,
        fx: { stun: 0, ink: 0, noise: 0, slow: 0, phase: 0, boost: 0, pad: 0 }, padCool: 0, // Loop 7 server effect timers (seconds)
        trickEv: { curAirS: 0, curYawDeg: 0, bestAirS: 0, bestYawDeg: 0, landed: false, lastYaw: null } // Loop 7 server-observed trick evidence
      });
    });
    this.rooms.set(roomId, room);
    const seat = this.bindSeat(room, ws, msg.seatId, msg.name);
    if (!seat) { this.rooms.delete(roomId); return; }
    safeSend(ws, { type: 'games.created', roomId, game, seatId: seat.id, seatToken: seat.token, epoch: seat.epoch, config: this.publicConfig(room), snapshot: this.buildSnapshot(room, { lobby: true }) });
  }

  publicConfig(room) {
    const c = room.config;
    if (room.game === 'league') return { seats: c.seats, bots: c.bots, ball: c.ball, mode: c.mode, seed: c.seed, snapshotEvery: c.snapshotEvery, tickMs: c.tickMs, stopAtTick: c.stopAtTick, fixedDt: 1 / 60 };
    return { seats: c.seats, circuitId: c.circuitId, ranked: c.ranked, aiLevel: c.aiLevel, rubber: c.rubber, parkLocal: c.parkLocal, seed: c.seed, snapshotEvery: c.snapshotEvery, tickMs: c.tickMs, stopAtTick: c.stopAtTick, fixedDt: RACE_DT };
  }

  bindSeat(room, ws, requestedSeatId, name) {
    if (this.opts.requireAccount && !ws.__gamesAccountId) { this.sendError(ws, 'account-required', { roomId: room.id }); return null; }
    let seat = null;
    const wanted = cleanSeatId(requestedSeatId);
    if (wanted) {
      seat = room.seats.get(wanted) || null;
      if (!seat) { this.sendError(ws, 'unknown-seat', { roomId: room.id }); return null; }
      if (seat.filled) { this.sendError(ws, 'seat-taken', { roomId: room.id, seatId: wanted }); return null; }
    } else {
      for (const s of room.seats.values()) if (!s.filled) { seat = s; break; }
    }
    if (!seat) { this.sendError(ws, 'room-full', { roomId: room.id }); return null; }
    seat.filled = true;
    seat.accountId = ws.__gamesAccountId || null; // Loop 6 account seat-binding seam
    seat.ws = ws;
    seat.connected = true;
    seat.token = crypto.randomBytes(16).toString('hex');
    seat.epoch = 1;
    seat.lastSeq = -1;
    seat.latestInput = null;
    seat.pendingInput = null;
    seat.pendingAttack = false;
    if (name) seat.name = String(name).slice(0, 24);
    ws.__gamesRoomId = room.id;
    ws.__gamesSeatId = seat.id;
    ws.__gamesSpectator = false;
    return seat;
  }

  joinRoom(ws, msg, isReconnect) {
    if (ws.__gamesRoomId) { this.sendError(ws, 'already-bound'); return; }
    const room = this.rooms.get(cleanRoomId(msg.roomId) || '');
    if (!room) { this.sendError(ws, 'unknown-room', { roomId: msg.roomId || null }); return; }
    if (msg.role === 'spectator') {
      ws.__gamesRoomId = room.id;
      ws.__gamesSeatId = null;
      ws.__gamesSpectator = true;
      room.spectators.add(ws);
      safeSend(ws, { type: 'games.joined', roomId: room.id, game: room.game, spectator: true, config: this.publicConfig(room), course: room.game === 'race' ? publicCourse(room.course) : null, snapshot: this.buildSnapshot(room, { resync: room.status !== 'lobby' }) });
      return;
    }
    if (room.status !== 'lobby' && !isReconnect) { this.sendError(ws, 'already-started', { roomId: room.id }); return; }
    const seat = this.bindSeat(room, ws, msg.seatId, msg.name);
    if (!seat) return;
    safeSend(ws, { type: 'games.joined', roomId: room.id, game: room.game, seatId: seat.id, seatToken: seat.token, epoch: seat.epoch, config: this.publicConfig(room), snapshot: this.buildSnapshot(room, { lobby: room.status === 'lobby' }) });
  }

  reconnect(ws, msg) {
    if (ws.__gamesRoomId) { this.sendError(ws, 'already-bound'); return; }
    const room = this.rooms.get(cleanRoomId(msg.roomId) || '');
    if (!room) { this.sendError(ws, 'unknown-room', { roomId: msg.roomId || null }); return; }
    const seat = room.seats.get(cleanSeatId(msg.seatId) || '');
    if (!seat || !seat.filled) { this.sendError(ws, 'unknown-seat', { roomId: room.id }); return; }
    if (!seat.token || msg.seatToken !== seat.token) { room.stats.forgedRejected++; this.sendError(ws, 'bad-seat-token', { roomId: room.id, seatId: seat.id }); return; }
    if (this.opts.requireAccount && (!seat.accountId || ws.__gamesAccountId !== seat.accountId)) { room.stats.forgedRejected++; this.sendError(ws, 'account-mismatch', { roomId: room.id, seatId: seat.id }); return; }
    if (seat.ws && seat.ws !== ws && seat.ws.readyState === 1) { try { seat.ws.close(4001, 'seat reconnected'); } catch (_) {} }
    seat.ws = ws;
    seat.connected = true;
    seat.epoch += 1;
    seat.lastSeq = -1;
    seat.pendingAttack = false;
    seat.pendingInput = null;
    ws.__gamesRoomId = room.id;
    ws.__gamesSeatId = seat.id;
    ws.__gamesSpectator = false;
    room.stats.resyncs++;
    safeSend(ws, { type: 'games.reconnected', roomId: room.id, game: room.game, seatId: seat.id, epoch: seat.epoch, config: this.publicConfig(room), course: room.game === 'race' ? publicCourse(room.course) : null, snapshot: this.buildSnapshot(room, { resync: true }) });
    room.stats.snapshotDeliveries++;
  }

  leave(ws) {
    const room = this.rooms.get(ws.__gamesRoomId);
    if (room) {
      if (ws.__gamesSpectator) room.spectators.delete(ws);
      const seat = room.seats.get(ws.__gamesSeatId);
      if (seat && seat.ws === ws) {
        seat.ws = null;
        seat.connected = false;
        if (room.status === 'lobby') { seat.filled = false; seat.token = null; }
      }
    }
    ws.__gamesRoomId = null;
    ws.__gamesSeatId = null;
    ws.__gamesSpectator = false;
    safeSend(ws, { type: 'games.left' });
  }

  boundRoomSeat(ws, msg) {
    const room = this.rooms.get(ws.__gamesRoomId || '');
    if (!room) return {};
    if (msg.roomId && msg.roomId !== room.id) return { room, seat: null, wrongRoom: true };
    const seat = room.seats.get(ws.__gamesSeatId || '');
    return { room, seat };
  }

  startRoom(ws, msg) {
    const { room, seat, wrongRoom } = this.boundRoomSeat(ws, msg);
    if (!room || wrongRoom || !seat) { this.sendError(ws, 'not-seated'); return; }
    if (room.status === 'running') { this.sendError(ws, 'already-started', { roomId: room.id }); return; }
    if (room.status === 'stopped') { this.sendError(ws, 'room-stopped', { roomId: room.id }); return; }
    for (const s of room.seats.values()) if (!s.filled) { this.sendError(ws, 'seats-unfilled', { roomId: room.id, seatId: s.id }); return; }
    if (room.game === 'league') {
      room.core = LeagueCore.create(LEAGUE_LAYOUT, { mode: room.config.mode, ball: room.config.ball, bots: room.config.bots, seed: room.config.seed });
      for (const s of room.seats.values()) room.core.addHuman(s.id, s.team);
    } else {
      const circuit = WorldRace.CIRCUITS[room.config.circuitId];
      room.course = buildRaceCourse(circuit, room.config, room.seats.size);
      const riders = Array.from(room.seats.values()).map((s) => ({ id: s.id, name: s.name, deck: s.deck }));
      room.race = WorldRace.create(circuit, { ranked: room.config.ranked, riders, seed: room.config.seed });
      room.race.start();
      room.aiRng = WorldRace.seededRng((room.config.seed ^ 0xA17) >>> 0); // seeded AI item delays (replaces local Math.random)
      for (const s of room.seats.values()) {
        room.authPose[s.id] = clone(room.course.startPoses[s.id]);
        s.lastPoseTick = 0;
        if (s.ai) {
          const sp = room.course.startPoses[s.id] || {};
          const u = finite(sp.u) ? sp.u : 0.99;
          s.ai.u = u;
          s.ai.tot = u > 0.5 ? u - 1 : u; // start behind gate 0; gate 0 falls at tot 0
          s.ai.lane = finite(sp.lane) ? sp.lane : 0;
          s.ai.itemT = 0;
        }
      }
    }
    room.status = 'running';
    room.tick = 0;
    const started = { type: 'games.started', roomId: room.id, game: room.game, config: this.publicConfig(room), course: room.game === 'race' ? publicCourse(room.course) : null, snapshot: this.buildSnapshot(room, {}) };
    this.broadcast(room, started, false);
    room.timer = setInterval(() => this.tickRoom(room), room.config.tickMs);
  }

  forgedClaim(ws, msg) {
    const { room, seat } = this.boundRoomSeat(ws, msg);
    if (room) room.stats.forgedRejected++;
    safeSend(ws, { type: 'games.input-ack', roomId: room && room.id, seatId: seat && seat.id, accepted: false, reason: 'forged-score' });
  }

  input(ws, msg) {
    const { room, seat, wrongRoom } = this.boundRoomSeat(ws, msg);
    if (!room || wrongRoom || !seat) { this.sendRejected(ws, room, seat, msg, 'not-seated'); return; }
    room.stats.inputsReceived++;
    if (room.status !== 'running') { this.sendRejected(ws, room, seat, msg, 'room-not-started'); return; }
    const epoch = msg.epoch == null ? seat.epoch : Number(msg.epoch);
    if (epoch !== seat.epoch) { room.stats.staleDiscarded++; this.sendRejected(ws, room, seat, msg, 'stale-epoch'); return; }
    const seq = Number(msg.seq);
    if (!Number.isInteger(seq) || seq < 0) { this.sendRejected(ws, room, seat, msg, 'bad-seq'); return; }
    if (seq <= seat.lastSeq) { room.stats.staleDiscarded++; this.sendRejected(ws, room, seat, msg, 'stale-seq'); return; }
    seat.lastSeq = seq;
    const forbidden = findForbidden(msg, 0);
    if (forbidden) {
      room.stats.forgedRejected++;
      this.sendRejected(ws, room, seat, msg, forbidden === 'score' || forbidden === 'prize' || forbidden === 'sparks' || forbidden === 'reward' || forbidden === 'payout' ? 'forged-score' : 'forged-authority-field');
      return;
    }
    if (room.game === 'league') {
      const clean = sanitizeLeagueInput(msg.input);
      if (!clean) { this.sendRejected(ws, room, seat, msg, 'bad-input'); return; }
      seat.latestInput = clean;
      seat.pendingAttack = seat.pendingAttack || clean.attack;
    } else {
      const clean = sanitizeRaceInput(msg.input);
      if (!clean) { this.sendRejected(ws, room, seat, msg, 'bad-input'); return; }
      seat.pendingInput = clean;
    }
    room.stats.inputsAccepted++;
    safeSend(ws, { type: 'games.input-ack', roomId: room.id, seatId: seat.id, seq, epoch: seat.epoch, accepted: true });
  }

  tickRoom(room) {
    if (room.status !== 'running') return;
    try {
      if (room.game === 'league') this.tickLeague(room);
      else this.tickRace(room);
    } catch (e) {
      room.stats.errors++;
      room.error = String(e && e.message || e);
      this.stopRoom(room, 'error');
    }
  }

  tickLeague(room) {
    room.tick++;
    const core = room.core;
    const inputs = {};
    const pre = {};
    for (const seat of room.seats.values()) {
      const p = core.state.players.find((x) => x.id === seat.id);
      pre[seat.id] = p ? { x: p.x, z: p.z, poseInit: !!p._poseInit } : null;
      if (seat.latestInput) {
        inputs[seat.id] = Object.assign({}, seat.latestInput, { attack: seat.pendingAttack });
        seat.pendingAttack = false;
      }
    }
    const ev = core.step(core.fixedDt, inputs);
    for (const e of ev) {
      const rec = Object.assign({ tick: room.tick }, e);
      room.ledger.push(rec);
      room.pendingEvents.push(rec);
    }
    const cap = LeagueCore.TUNE.boostV * core.fixedDt * 1.5;
    const kickoff = ev.some((e) => e.type === 'kickoff');
    for (const seat of room.seats.values()) {
      const inp = inputs[seat.id], before = pre[seat.id];
      if (!inp || !before || !before.poseInit || kickoff) continue;
      if (ev.some((e) => e.type === 'respawn' && e.id === seat.id)) continue;
      const p = core.state.players.find((x) => x.id === seat.id);
      if (!p) continue;
      const req = Math.hypot(inp.x - before.x, inp.z - before.z);
      const got = Math.hypot(p.x - before.x, p.z - before.z);
      if (req > cap + 1e-9 && got <= cap + 1e-9) room.stats.speedClamps++;
    }
    if (core.state.over) this.stopRoom(room, 'final');
    else if (room.config.stopAtTick && room.tick >= room.config.stopAtTick) this.stopRoom(room, 'segment-end');
    else if (room.tick % room.config.snapshotEvery === 0) this.broadcastSnapshot(room);
  }

  tickRace(room) {
    room.tick++;
    const race = room.race;
    race.update(RACE_DT);
    for (const c of room.course.crates) {
      if (!c.on) { c.t -= RACE_DT; if (c.t <= 0) c.on = true; }
    }
    for (const seat of room.seats.values()) {
      if (!seat.pendingInput) continue;
      const inp = seat.pendingInput;
      seat.pendingInput = null;
      const prev = room.authPose[seat.id];
      const disp = Math.hypot(inp.pose.x - prev.x, inp.pose.z - prev.z);
      const elapsedTicks = Math.max(1, room.tick - seat.lastPoseTick);
      const allowedTicks = Math.min(elapsedTicks, 3); // bounded jitter window; long drop catch-up still rejects
      const cap = room.course.maxSpeedMS * RACE_DT * allowedTicks * 1.5;
      if (disp > cap + 1e-9) {
        room.stats.teleportRejected++;
        room.ledger.push({ tick: room.tick, type: 'teleport-rejected', id: seat.id, dispM: +disp.toFixed(3), capM: cap });
        continue;
      }
      room.authPose[seat.id] = clone(inp.pose);
      seat.lastPoseTick = room.tick;
      // Loop 7 trick evidence: server-observed airborne window + cumulative
      // yaw rotation during it, from the accepted pose stream only. Client
      // clean claims are still ignored; clean is granted only if the host
      // opts in via opts.trickCleanRule(room, seat, evidence, gate).
      {
        const ev7 = seat.trickEv, sampleDt = elapsedTicks * RACE_DT;
        if (inp.altM > 0) {
          if (ev7.lastYaw != null) {
            let dy = (inp.pose.yaw || 0) - ev7.lastYaw;
            dy = Math.atan2(Math.sin(dy), Math.cos(dy));
            ev7.curYawDeg += Math.abs(dy) * 180 / Math.PI;
          }
          ev7.curAirS += sampleDt;
          ev7.landed = false;
        } else {
          if (ev7.curAirS > ev7.bestAirS) { ev7.bestAirS = ev7.curAirS; ev7.bestYawDeg = ev7.curYawDeg; }
          if (ev7.bestAirS > 0) ev7.landed = true;
          ev7.curAirS = 0; ev7.curYawDeg = 0;
        }
        ev7.lastYaw = inp.pose.yaw || 0;
      }
      const rider = race.rider(seat.id);
      if (rider && !rider.finished && !rider.dnf) {
        const gate = room.course.gates[rider.gate];
        if (gate && Math.hypot(inp.pose.x - gate.x, inp.pose.z - gate.z) < room.course.gateRadiusM) {
          let trick = null;
          if (gate.kind === 'trick' && inp.trickVerb) {
            room.stats.trickClaims++;
            if (inp.trickCleanClaimed) room.stats.trickCleanIgnored++;
            const ev7 = seat.trickEv;
            const evidence = { airS: +Math.max(ev7.bestAirS, ev7.curAirS).toFixed(3), yawDeg: Math.round(ev7.curAirS >= ev7.bestAirS ? ev7.curYawDeg : ev7.bestYawDeg), landed: !!ev7.landed, verbMatch: inp.trickVerb === gate.verb };
            let clean = false, cleanWhy = 'clean-evidence-not-server-verified';
            if (typeof this.opts.trickCleanRule === 'function') {
              try { clean = !!this.opts.trickCleanRule(room, seat, evidence, gate); } catch (_) { clean = false; }
              cleanWhy = clean ? 'host-trick-clean-rule' : 'evidence-below-host-rule';
              if (clean) room.stats.trickEvidenceGrants++;
            }
            trick = { verb: inp.trickVerb, clean };
            const trec = { tick: room.tick, type: 'trick-claim', id: seat.id, gate: gate.idx, verb: inp.trickVerb, verbMatch: evidence.verbMatch, clean, cleanWhy, evidence };
            room.ledger.push(trec); room.pendingEvents.push(trec);
          }
          const res = race.passGate(seat.id, rider.gate, { mode: inp.mode, altM: inp.altM, kissed: inp.kissed, trick });
          if (res.ok) {
            room.stats.gatePasses++;
            seat.trickEv = { curAirS: 0, curYawDeg: 0, bestAirS: 0, bestYawDeg: 0, landed: false, lastYaw: inp.pose.yaw || 0 };
            const rec = { tick: room.tick, type: 'gate', id: seat.id, gate: gate.idx, lap: res.lap, finished: !!res.finished, note: res.note || '' };
            room.ledger.push(rec); room.pendingEvents.push(rec);
            if (res.finished) {
              const fin = { tick: room.tick, type: 'finish', id: seat.id, score: race.score(seat.id) };
              room.ledger.push(fin); room.pendingEvents.push(fin);
            }
          } else {
            room.stats.gateRejected++;
            room.ledger.push({ tick: room.tick, type: 'gate-rejected', id: seat.id, gate: gate.idx, why: res.why || 'rejected' });
          }
        }
        // Loop 7 pad ownership: server proximity + per-seat cooldown; the
        // client applies FX.PAD_BOOST only on this server pad event.
        if (seat.padCool <= 0) {
          for (const pad of room.course.pads || []) {
            if (Math.hypot(inp.pose.x - pad.x, inp.pose.z - pad.z) < PAD_M) {
              seat.padCool = PAD_COOLDOWN_S;
              seat.fx.pad = PAD_BOOST.dur;
              room.stats.padsHit++;
              const prec = { tick: room.tick, type: 'pad', id: seat.id, pad: pad.i, mul: PAD_BOOST.mul, dur: PAD_BOOST.dur };
              room.ledger.push(prec); room.pendingEvents.push(prec);
              break;
            }
          }
        }
        if (!rider.item) {
          for (const crate of room.course.crates) {
            if (!crate.on) continue;
            if (Math.hypot(inp.pose.x - crate.x, inp.pose.z - crate.z) < room.course.pickRadiusM) {
              const item = race.grabCrate(seat.id, !!race.circuit.prime);
              if (item) {
                crate.on = false;
                crate.t = RACE_CRATE_RESPAWN_S;
                room.stats.crateGrants++;
                const rec = { tick: room.tick, type: 'crate', id: seat.id, crate: crate.i, item: item.id };
                room.ledger.push(rec); room.pendingEvents.push(rec);
              }
              break;
            }
          }
        }
        if (inp.itemUse && rider.item) this.useRaceItem(room, seat.id);
      }
    }
    this.driveAi(room);
    this.tickShells(room);
    this.tickMines(room);
    this.tickEffects(room);
    if (race.finished()) this.stopRoom(room, 'final');
    else if (room.config.stopAtTick && room.tick >= room.config.stopAtTick) this.stopRoom(room, 'segment-end');
    else if (room.tick % room.config.snapshotEvery === 0) this.broadcastSnapshot(room);
  }

  // Loop 7 hit wrapper mirroring local hitRider (race-run lines 138-144):
  // Phase Shift blocks before core hit (ward untouched); stun applies when
  // the core hit was not ward-blocked; respawn stun is 1.4 s.
  hitRider(room, targetId, dmg, stunS, why) {
    const seat = room.seats.get(targetId);
    if (seat && seat.fx.phase > 0) return { blocked: true, phase: true, hp: room.race.rider(targetId) ? room.race.rider(targetId).hp : null };
    const res = room.race.hit(targetId, dmg);
    if (res && seat && !res.blocked) {
      const st = res.respawned ? RESPAWN_STUN_S : (stunS || 0);
      if (st > 0) seat.fx.stun = Math.max(seat.fx.stun, st);
    }
    return res;
  }

  firstPlace(room, exceptId) {
    const s = room.race.standings().filter((x) => x.id !== exceptId && !x.dnf);
    return s.length ? s[0].id : null;
  }

  // Loop 6/7: server-owned item effects. Shell/Triple/Seeker travel
  // server-side; wave/yank/ink/sway/pinch/mine/phase/chrono/warp mirror
  // local useFor (race-run lines 146-172) with existing numbers only.
  // ward/boost/blue stay core useItem effects (blue: core instant shellDmg;
  // the local runtime's 30-dmg travelling variant remains a host decision).
  useRaceItem(room, seatId) {
    const race = room.race;
    const rider = race.rider(seatId);
    if (!rider || !rider.item) return;
    const item = rider.item;
    const seat = room.seats.get(seatId);
    const ledgerUse = (target, extra) => {
      room.stats.itemUses++;
      const rec = Object.assign({ tick: room.tick, type: 'item-use', id: seatId, target: target || null, item }, extra || {});
      room.ledger.push(rec); room.pendingEvents.push(rec);
    };
    const fizzle = (why) => {
      const fz = { tick: room.tick, type: 'item-fizzle', id: seatId, item, why };
      room.ledger.push(fz); room.pendingEvents.push(fz);
    };
    if (item === 'shell' || item === 'triple' || item === 'seeker') {
      const target = item === 'seeker' ? this.firstPlace(room, seatId) : this.raceTarget(room, seatId);
      race.useItem(seatId); // no target: core clears the item without an instant hit
      ledgerUse(target);
      if (!target) { fizzle('no-target-in-range'); return; }
      const delays = item === 'triple' ? TRIPLE_DELAYS_S : [0];
      for (const d of delays) {
        room.scheduled.push({ atTick: room.tick + Math.round(d / RACE_DT), kind: 'shell-spawn', from: seatId, to: target, shellKind: item === 'seeker' ? 'seeker' : 'shell' });
      }
      return;
    }
    if (item === 'ward' || item === 'boost') {
      const out = race.useItem(seatId);
      if (item === 'boost') {
        rider.boosting = false; // local runtime clears core boosting; the modifier carries speed (line 149)
        if (seat) seat.fx.boost = ITEM_BOOST_DUR_S;
      }
      ledgerUse(null, { item: out && out.item || item });
      return;
    }
    if (item === 'blue') {
      const target = this.firstPlace(room, seatId);
      const out = race.useItem(seatId, target || undefined);
      ledgerUse(target, { item: out && out.item || item });
      return;
    }
    race.useItem(seatId); // clears the item; remaining effects are server-owned below
    const me = room.authPose[seatId];
    if (item === 'wave') {
      const hits = [];
      if (me) for (const s of room.seats.values()) {
        if (s.id === seatId) continue;
        const p = room.authPose[s.id];
        if (p && Math.hypot(p.x - me.x, p.z - me.z) < WAVE_M) { this.hitRider(room, s.id, WAVE_DMG, WAVE_STUN_S, 'wave'); hits.push(s.id); }
      }
      ledgerUse(null, { hits });
      return;
    }
    if (item === 'ink') {
      const target = this.raceTarget(room, seatId, INK_RANGE_M) || this.firstPlace(room, seatId);
      ledgerUse(target);
      if (target) room.seats.get(target).fx.ink = INK_DUR_S;
      else fizzle('no-target-in-range');
      return;
    }
    if (item === 'yank') {
      let near = null, bd = YANK_M;
      if (me) for (const s of room.seats.values()) {
        if (s.id === seatId) continue;
        const p = room.authPose[s.id], rr = race.rider(s.id);
        if (p && rr && rr.item) { const d = Math.hypot(p.x - me.x, p.z - me.z); if (d < bd) { bd = d; near = s.id; } }
      }
      ledgerUse(near);
      if (near) {
        const stolen = race.rider(near).item;
        race.rider(near).item = null;
        rider.item = stolen;
        room.stats.yanks++;
        const rec = { tick: room.tick, type: 'yank', id: seatId, from: near, item: stolen };
        room.ledger.push(rec); room.pendingEvents.push(rec);
      } else fizzle('no-item-in-range');
      return;
    }
    if (item === 'sway') {
      const target = this.raceTarget(room, seatId, SWAY_RANGE_M);
      ledgerUse(target);
      if (target) room.seats.get(target).fx.noise = SWAY_DUR_S;
      else fizzle('no-target-in-range');
      return;
    }
    if (item === 'pinch') {
      const target = this.raceTarget(room, seatId, PINCH_RANGE_M);
      ledgerUse(target);
      if (target) this.hitRider(room, target, 0, PINCH_STUN_S, 'pinch');
      else fizzle('no-target-in-range');
      return;
    }
    if (item === 'mine') {
      ledgerUse(null);
      if (me) {
        const mine = { owner: seatId, x: me.x - Math.sin(me.yaw || 0) * MINE_DROP_M, z: me.z - Math.cos(me.yaw || 0) * MINE_DROP_M, arm: MINE_ARM_S, life: MINE_LIFE_S };
        room.mines.push(mine);
        room.stats.minesDropped++;
        const rec = { tick: room.tick, type: 'mine-drop', id: seatId, x: +mine.x.toFixed(3), z: +mine.z.toFixed(3) };
        room.ledger.push(rec); room.pendingEvents.push(rec);
      } else fizzle('no-pose');
      return;
    }
    if (item === 'phase') {
      ledgerUse(null);
      if (seat) seat.fx.phase = PHASE_DUR_S;
      return;
    }
    if (item === 'chrono') {
      const targets = [];
      if (me) for (const s of room.seats.values()) {
        if (s.id === seatId) continue;
        const p = room.authPose[s.id];
        if (p && Math.hypot(p.x - me.x, p.z - me.z) <= CHRONO_RANGE_M) { s.fx.slow = CHRONO_DUR_S; targets.push(s.id); }
      }
      ledgerUse(null, { targets });
      return;
    }
    if (item === 'warp') {
      ledgerUse(null);
      const gate = room.course.gates[rider.gate];
      const u0 = seat && seat.kind === 'ai' && seat.ai ? seat.ai.u : (me ? room.course.uOf(me.x, me.z) : null);
      if (u0 == null || !gate) { fizzle('no-pose'); return; }
      let du = WARP_RANGE_M / room.course.lengthM;
      const dg = (((room.course.uOf(gate.x, gate.z) - u0) % 1) + 1) % 1;
      du = Math.min(du, Math.max(0, dg - WARP_GATE_MARGIN_U)); // never skip the next gate
      const toU = (((u0 + du) % 1) + 1) % 1;
      const pw = room.course.posAt(toU);
      if (seat && seat.kind === 'ai' && seat.ai) {
        seat.ai.tot += du;
        seat.ai.u = toU;
        const lane = seat.ai.lane || 0;
        room.authPose[seatId] = { x: pw.x + Math.cos(pw.yaw || 0) * lane, y: pw.y || 0, z: pw.z - Math.sin(pw.yaw || 0) * lane, yaw: pw.yaw || 0, u: toU, lane };
      } else {
        room.authPose[seatId] = { x: pw.x, y: pw.y || 0, z: pw.z, yaw: pw.yaw || 0, u: toU };
      }
      if (seat) seat.lastPoseTick = room.tick; // server-initiated move: next client pose is judged from the warped pose
      room.stats.warps++;
      const rec = { tick: room.tick, type: 'warp', id: seatId, fromU: +u0.toFixed(4), toU: +toU.toFixed(4), du: +du.toFixed(4) };
      room.ledger.push(rec); room.pendingEvents.push(rec);
      return;
    }
    ledgerUse(this.raceTarget(room, seatId));
  }

  spawnShell(room, from, to, shellKind) {
    const sp = room.authPose[from];
    if (!sp || !to) return;
    const seek = shellKind === 'seeker';
    const sh = { from, to, x: sp.x, z: sp.z, kind: seek ? 'seeker' : 'shell', dmg: seek ? SEEKER_DMG : WorldRace.TUNE.shellDmg, life: seek ? SEEKER_LIFE_S : SHELL_LIFE_S, speedMul: seek ? SEEKER_SPEED_MUL : 1, stunS: seek ? SEEKER_STUN_S : SHELL_STUN_S };
    room.shells.push(sh);
    room.stats.shellsSpawned++;
    const rec = { tick: room.tick, type: 'shell-spawn', from, to, kind: sh.kind };
    room.ledger.push(rec); room.pendingEvents.push(rec);
  }

  tickMines(room) {
    for (let i = room.mines.length - 1; i >= 0; i--) {
      const m = room.mines[i];
      m.life -= RACE_DT;
      m.arm -= RACE_DT;
      let hit = null;
      if (m.arm <= 0) {
        for (const s of room.seats.values()) {
          const r = room.race.rider(s.id), p = room.authPose[s.id];
          if (r && !r.finished && !r.dnf && p && Math.hypot(p.x - m.x, p.z - m.z) < MINE_HIT_M) { hit = s.id; break; }
        }
      }
      if (hit || m.life <= 0) {
        room.mines.splice(i, 1);
        if (hit) {
          const res = this.hitRider(room, hit, MINE_ITEM.dmg, MINE_STUN_S, 'mine');
          room.stats.mineHits++;
          const rec = { tick: room.tick, type: 'mine-hit', id: hit, from: m.owner, hp: res ? res.hp : null, blocked: !!(res && res.blocked), respawned: !!(res && res.respawned) };
          room.ledger.push(rec); room.pendingEvents.push(rec);
        } else {
          const rec = { tick: room.tick, type: 'mine-expired', from: m.owner };
          room.ledger.push(rec); room.pendingEvents.push(rec);
        }
      }
    }
  }

  tickEffects(room) {
    for (const seat of room.seats.values()) {
      for (const k of Object.keys(seat.fx)) if (seat.fx[k] > 0) seat.fx[k] = Math.max(0, seat.fx[k] - RACE_DT);
      if (seat.padCool > 0) seat.padCool = Math.max(0, seat.padCool - RACE_DT);
    }
  }

  tickShells(room) {
    // Tick-scheduled spawns (Triple Laser bolts replace local setTimeout).
    for (let i = room.scheduled.length - 1; i >= 0; i--) {
      const s = room.scheduled[i];
      if (s.atTick <= room.tick) { room.scheduled.splice(i, 1); if (s.kind === 'shell-spawn') this.spawnShell(room, s.from, s.to, s.shellKind); }
    }
    for (let i = room.shells.length - 1; i >= 0; i--) {
      const sh = room.shells[i];
      const tp = room.authPose[sh.to];
      sh.life -= RACE_DT;
      if (!tp || sh.life <= 0) {
        room.shells.splice(i, 1);
        room.stats.shellsExpired++;
        const rec = { tick: room.tick, type: 'shell-expired', from: sh.from, to: sh.to };
        room.ledger.push(rec); room.pendingEvents.push(rec);
        continue;
      }
      const dx = tp.x - sh.x, dz = tp.z - sh.z, dd = Math.hypot(dx, dz);
      const stepM = SHELL_MS * (sh.speedMul || 1) * RACE_DT;
      if (dd <= stepM + SHELL_HIT_PAD_M) {
        const hit = this.hitRider(room, sh.to, sh.dmg, sh.stunS || SHELL_STUN_S, sh.kind || 'shell');
        room.shells.splice(i, 1);
        room.stats.shellHits++;
        const rec = { tick: room.tick, type: 'shell-hit', from: sh.from, to: sh.to, hp: hit ? hit.hp : null, blocked: !!(hit && hit.blocked), immune: !!(hit && hit.immune), respawned: !!(hit && hit.respawned) };
        room.ledger.push(rec); room.pendingEvents.push(rec);
      } else {
        sh.x += dx / dd * stepM;
        sh.z += dz / dd * stepM;
      }
    }
  }

  // Loop 6/7: server AI movement mirrors local race-run AI advance (line
  // 256): level mul + effect factors + rubber-band vs the leading human
  // progress (local: the single player), host opts.aiMul still multiplies.
  driveAi(room) {
    const race = room.race;
    const N = room.course.gates.length;
    const len = room.course.lengthM || 1;
    const LV = AI_LEVELS[room.config.aiLevel] || AI_LEVELS.pro;
    let refProg = null;
    for (const s of room.seats.values()) {
      if (s.kind === 'ai') continue;
      const hr = race.rider(s.id), hp = room.authPose[s.id];
      if (hr && hp) { const prog = hr.lap + room.course.uOf(hp.x, hp.z); if (refProg == null || prog > refProg) refProg = prog; }
    }
    for (const seat of room.seats.values()) {
      if (seat.kind !== 'ai' || !seat.ai) continue;
      const r = race.rider(seat.id);
      if (!r || r.finished || r.dnf) continue;
      let mul = LV.mul
        * (seat.fx.stun > 0 ? AI_FX_MUL.stun : 1)
        * (seat.fx.ink > 0 ? AI_FX_MUL.ink : 1)
        * (seat.fx.boost > 0 ? AI_FX_MUL.boost : 1)
        * (seat.fx.noise > 0 ? AI_FX_MUL.noise : 1)
        * (seat.fx.slow > 0 ? AI_FX_MUL.slow : 1);
      if (room.config.rubber && refProg != null) {
        const gap = refProg - (r.lap + seat.ai.u);
        mul *= 1 + Math.max(-1, Math.min(1, gap / 0.5)) * LV.rubber;
      }
      if (typeof this.opts.aiMul === 'function') mul *= Number(this.opts.aiMul(room, seat)) || 1;
      const deckK = AI_DECK_K[r.deck] || 1;
      seat.ai.tot += (AI_BASE_MS * deckK * mul * RACE_DT) / len;
      seat.ai.u = ((seat.ai.tot % 1) + 1) % 1;
      const p = room.course.posAt(seat.ai.u);
      const lane = seat.ai.lane || 0;
      room.authPose[seat.id] = { x: p.x + Math.cos(p.yaw || 0) * lane, y: p.y || 0, z: p.z - Math.sin(p.yaw || 0) * lane, yaw: p.yaw || 0, u: seat.ai.u, lane };
      seat.lastPoseTick = room.tick;
      let guard = 6;
      while (guard-- > 0 && !r.finished && seat.ai.tot >= r.lap + r.gate / N) {
        const gk = room.course.gates[r.gate];
        const res = race.passGate(seat.id, r.gate, { mode: gk.kind === 'foil' ? 'foil' : 'pad', altM: gk.kind === 'foil' ? 6 : 0.2, kissed: true, trick: null });
        if (res.ok) {
          room.stats.gatePasses++; room.stats.aiGatePasses++;
          const rec = { tick: room.tick, type: 'gate', id: seat.id, gate: gk.idx, lap: res.lap, finished: !!res.finished, ai: true };
          room.ledger.push(rec); room.pendingEvents.push(rec);
        } else break;
      }
      if (!r.item) {
        for (const crate of room.course.crates) {
          if (crate.on && Math.abs(((seat.ai.u - crate.u + 1.5) % 1) - 0.5) < AI_CRATE_U_WINDOW) {
            const item = race.grabCrate(seat.id, false);
            if (item) {
              crate.on = false; crate.t = RACE_CRATE_RESPAWN_S; room.stats.crateGrants++;
              seat.ai.itemT = AI_ITEM_DELAY_S[0] + (AI_ITEM_DELAY_S[1] - AI_ITEM_DELAY_S[0]) * (room.aiRng ? room.aiRng() : 0);
              const rec = { tick: room.tick, type: 'crate', id: seat.id, crate: crate.i, item: item.id, ai: true };
              room.ledger.push(rec); room.pendingEvents.push(rec);
            }
            break;
          }
        }
      } else {
        seat.ai.itemT -= RACE_DT;
        if (seat.ai.itemT <= 0) this.useRaceItem(room, seat.id);
      }
    }
  }

  raceTarget(room, seatId, maxM) {
    const me = room.authPose[seatId];
    if (!me) return null;
    const fx = Math.sin(me.yaw || 0), fz = Math.cos(me.yaw || 0);
    let best = null, bd = finite(maxM) ? maxM : 60;
    for (const s of room.seats.values()) {
      if (s.id === seatId) continue;
      const p = room.authPose[s.id];
      if (!p) continue;
      const dx = p.x - me.x, dz = p.z - me.z, d = Math.hypot(dx, dz);
      if (d < bd && d > 1e-6 && (dx * fx + dz * fz) / d > 0.2) { bd = d; best = s.id; }
    }
    return best;
  }

  acks(room) {
    const out = {};
    for (const s of room.seats.values()) out[s.id] = { lastSeq: s.lastSeq, epoch: s.epoch, connected: s.connected };
    return out;
  }

  buildSnapshot(room, opts = {}) {
    const base = {
      type: 'games.snapshot', roomId: room.id, game: room.game, status: room.status, tick: room.tick,
      acks: this.acks(room), stats: clone(room.stats), resync: !!opts.resync,
      events: opts.resync ? room.ledger.slice(-50) : room.pendingEvents.slice()
    };
    if (room.game === 'league') {
      if (!room.core) return Object.assign(base, { hash: null, snapshot: null, ledgerScore: { cyon: 0, magma: 0 }, ledgerOk: true });
      const led = ledgerLeagueScore(room.ledger);
      const snap = room.core.snapshot();
      return Object.assign(base, {
        hash: hashLeagueState(room.core.state), snapshot: snap, score: clone(room.core.state.score),
        ledgerScore: led.score, ledgerGoals: led.goals, ledgerCatches: led.catches,
        ledgerOk: led.score.cyon === room.core.state.score.cyon && led.score.magma === room.core.state.score.magma,
        over: !!room.core.state.over, winner: room.core.state.winner || null
      });
    }
    if (!room.race) return Object.assign(base, { hash: null, snapshot: null, standings: [], authPose: {}, crates: [] });
    const snap = room.race.snapshot();
    return Object.assign(base, {
      hash: hashRaceSnapshot(snap, room.authPose), snapshot: snap, standings: snap.standings,
      authPose: clone(room.authPose), crates: room.course.crates.map((c) => ({ i: c.i, on: c.on, t: +c.t.toFixed(3), u: c.u })),
      shells: room.shells.map((s) => ({ from: s.from, to: s.to, kind: s.kind || 'shell', x: +s.x.toFixed(3), z: +s.z.toFixed(3) })),
      mines: room.mines.map((m) => ({ owner: m.owner, x: +m.x.toFixed(3), z: +m.z.toFixed(3), armed: m.arm <= 0 })),
      effects: Object.fromEntries(Array.from(room.seats.values()).map((s) => [s.id, Object.fromEntries(Object.entries(s.fx).map(([k, v]) => [k, +v.toFixed(3)]))]))
    });
  }

  broadcast(room, obj, countSnapshot) {
    const text = JSON.stringify(obj);
    let deliveries = 0;
    const send = (ws) => { try { if (ws && ws.readyState === 1) { ws.send(text); deliveries++; } } catch (_) {} };
    for (const s of room.seats.values()) send(s.ws);
    for (const ws of room.spectators) send(ws);
    if (countSnapshot) {
      room.stats.snapshotsBroadcast++;
      room.stats.snapshotDeliveries += deliveries;
    }
    return deliveries;
  }

  broadcastSnapshot(room) {
    const snap = this.buildSnapshot(room, {});
    room.pendingEvents.length = 0;
    this.broadcast(room, snap, true);
  }

  stopRoom(room, reason) {
    if (room.status === 'stopped') return;
    room.status = 'stopped';
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    const snap = this.buildSnapshot(room, {});
    room.pendingEvents.length = 0;
    this.broadcast(room, snap, true);
    const stopped = { type: 'games.stopped', roomId: room.id, game: room.game, reason, tick: room.tick, hash: snap.hash, stats: clone(room.stats), error: room.error || null };
    if (room.game === 'league') {
      const led = ledgerLeagueScore(room.ledger);
      stopped.score = snap.score;
      stopped.ledgerScore = led.score;
      stopped.ledgerGoals = led.goals;
      stopped.ledgerCatches = led.catches;
      stopped.ledgerOk = snap.ledgerOk;
      stopped.over = snap.over;
      stopped.winner = snap.winner;
    } else {
      stopped.standings = snap.standings;
    }
    this.broadcast(room, stopped, false);
    // Loop 6 result-persistence seam: host callback receives a sanitized result
    // (standings/score + account-bound seats only — no prize/Sparks fields exist).
    if (!room.resultSent && typeof this.opts.onResult === 'function') {
      room.resultSent = true;
      const result = {
        roomId: room.id, game: room.game, reason, tick: room.tick, hash: snap.hash,
        seats: Array.from(room.seats.values()).map((s) => ({ seatId: s.id, accountId: s.accountId || null, kind: s.kind || 'human', team: s.team || null }))
      };
      if (room.game === 'league') { result.score = snap.score; result.ledgerScore = stopped.ledgerScore; result.ledgerOk = snap.ledgerOk; result.winner = snap.winner; }
      else result.standings = snap.standings;
      try { this.opts.onResult(result); } catch (_) {}
    }
  }

  roomState(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    const snap = this.buildSnapshot(room, {});
    return {
      roomId: room.id, game: room.game, status: room.status, tick: room.tick, hash: snap.hash,
      stats: clone(room.stats), ledger: clone(room.ledger), score: snap.score || null, ledgerScore: snap.ledgerScore || null,
      ledgerOk: snap.ledgerOk == null ? null : snap.ledgerOk, standings: snap.standings || null, authPose: snap.authPose || null, error: room.error || null
    };
  }
}

function init(wss, opts) {
  const svc = new GamesRoomService(opts || {});
  svc.attach(wss);
  return svc;
}

// Loop 6 flag-off mount: returns null and registers nothing unless the host
// explicitly enables SHADDAI_GAMES_WS=1. server-production.js is NOT edited by
// this loop; the r383 host lane calls this beside the academy/arena inits.
function mountIfEnabled(wss, env, opts) {
  const e = env || process.env;
  if (!e || e.SHADDAI_GAMES_WS !== '1') return null;
  return init(wss, opts || {});
}

module.exports = {
  GamesRoomService,
  init,
  mountIfEnabled,
  buildParkCourse,
  hashLeagueState,
  hashRaceSnapshot,
  ledgerLeagueScore,
  LEAGUE_LAYOUT,
  RACE_DT
};
