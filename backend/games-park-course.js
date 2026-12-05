'use strict';
/**
 * Park-cup course geometry for the games room (Loop 7).
 *
 * Source of truth: public/world-hoverpark-v2.js — the park LOOP (line 11,
 * 20 points, local metres), loopAt(t) index interpolation (line 172),
 * gates(cid) at loopAt(i/N) (lines 175-187), crates at loopAt(ci/12+0.02)
 * with a 2.5 m offset (line 190), pads at u in [0.06,0.2,0.34,0.5,0.66,0.82]
 * (line 196). Start poses mirror public/world-race-run.js: player at
 * arc-length u=0.99 (api.startPose, line 269), staggered seats at
 * u=0.985-k*0.004 with lane ((k%4)-1.5)*2.2 m (line 49).
 *
 * Frame honesty: without a host transform this returns PARK-LOCAL metres
 * (origin at the park centre, +z south/entrance) — the genuine park race
 * line, but NOT world-absolute coordinates. The host must supply the park
 * transform (anchor world x/z, yaw, deckY, U) so the room course lands in
 * the same metre frame as the clients' world poses:
 *   roomX = anchorX/U + lx*cos(yaw) + lz*sin(yaw)
 *   roomZ = anchorZ/U - lx*sin(yaw) + lz*cos(yaw)
 *   roomY = deckY/U + ly
 *   roomYaw = localYaw + yaw
 * (forward form of the park's local() inverse, world-hoverpark-v2.js
 * lines 198-199, with the room's divide-by-U metre convention.)
 */

const LOOP = [];
for (let i = 0; i < 20; i++) {
  const a = i / 20 * Math.PI * 2, r = 104 + 10 * Math.cos(a * 4);
  LOOP.push([Math.round(Math.sin(a) * r), Math.round(Math.cos(a) * r)]);
}
const PAD_US = [0.06, 0.2, 0.34, 0.5, 0.66, 0.82];
const PARK_CUPS = ['plaza-cup', 'spine-cup', 'forum-grand', 'rift-cut'];

// Exact park loopAt: index interpolation over LOOP (not arc-length).
function loopAt(t) {
  const n = LOOP.length, f = ((t % 1) + 1) % 1 * n, i = Math.floor(f), k = f - i;
  const a = LOOP[i % n], b = LOOP[(i + 1) % n];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, Math.atan2(b[0] - a[0], b[1] - a[1])];
}

// Arc-length posAt over LOOP points (race-run setLoop/posAt semantics),
// used for start poses only; gates keep the park's index-based loopAt.
const CUM = [0];
for (let i = 0; i < LOOP.length; i++) {
  const a = LOOP[i], b = LOOP[(i + 1) % LOOP.length];
  CUM.push(CUM[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
}
const LOOP_LEN_M = CUM[CUM.length - 1];
function arcPosAt(u) {
  const d = (((u % 1) + 1) % 1) * LOOP_LEN_M;
  let k = 0;
  while (k < LOOP.length - 1 && CUM[k + 1] < d) k++;
  const a = LOOP[k], b = LOOP[(k + 1) % LOOP.length];
  const f = (d - CUM[k]) / Math.max(1e-6, CUM[k + 1] - CUM[k]);
  return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) };
}

function finite(v) { return typeof v === 'number' && Number.isFinite(v); }

function buildParkCourse(circuit, seatIds, transform) {
  if (!circuit || !Array.isArray(circuit.gates)) throw new Error('park-course: circuit with gates required');
  const ids = Array.isArray(seatIds) && seatIds.length ? seatIds : ['A'];
  const tr = transform && typeof transform === 'object' ? transform : null;
  const hasTr = !!(tr && finite(tr.anchorX) && finite(tr.anchorZ) && finite(tr.U) && tr.U > 0);
  const U = hasTr ? tr.U : 1;
  const ax = hasTr ? tr.anchorX / U : 0;
  const az = hasTr ? tr.anchorZ / U : 0;
  const yaw = hasTr && finite(tr.yaw) ? tr.yaw : 0;
  const deckY = hasTr && finite(tr.deckY) ? tr.deckY / U : 0;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const conv = (lx, ly, lz, lyaw) => {
    const out = { x: ax + lx * cy + lz * sy, y: deckY + ly, z: az - lx * sy + lz * cy };
    if (lyaw != null) out.yaw = lyaw + yaw;
    return out;
  };
  const points = LOOP.map((p) => conv(p[0], 0.4, p[1]));
  const gates = circuit.gates.map((g, i) => {
    const q = loopAt(i / circuit.gates.length);
    return conv(q[0], 0, q[1]);
  });
  const crates = [];
  for (let ci = 0; ci < 12; ci++) {
    const q = loopAt(ci / 12 + 0.02);
    crates.push(conv(q[0] + Math.cos(ci) * 2.5, 1.5, q[1] + Math.sin(ci) * 2.5));
  }
  const pads = PAD_US.map((u) => {
    const q = loopAt(u);
    return conv(q[0], 0.3, q[1], q[2]);
  });
  const startPoses = {};
  ids.forEach((id, idx) => {
    const k = idx - 1;
    const u = idx === 0 ? 0.99 : 0.985 - k * 0.004;
    const lane = idx === 0 ? 0 : ((k % 4) - 1.5) * 2.2;
    const p = arcPosAt(u);
    const lx = p.x + Math.cos(p.yaw) * lane;
    const lz = p.z - Math.sin(p.yaw) * lane;
    const c = conv(lx, 0.4, lz, p.yaw);
    startPoses[id] = { x: c.x, y: c.y, z: c.z, yaw: c.yaw, u, lane };
  });
  return {
    points, gates, crates, pads, startPoses,
    source: hasTr
      ? 'park-world:world-hoverpark-v2 LOOP + host transform'
      : 'park-local:world-hoverpark-v2 LOOP (host transform owed)'
  };
}

module.exports = { LOOP, LOOP_LEN_M, PAD_US, PARK_CUPS, loopAt, arcPosAt, buildParkCourse };
