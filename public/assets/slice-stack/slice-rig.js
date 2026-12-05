// slice-rig.js — SliceRig: a walk cycle for a stacked character. Numbers only, no drawing.
//
// Two ideas carry the walk:
//  1. The step clock runs on distance, not time. step() adds (ground covered / stride) to
//     a phase; each foot is planted for the first `duty` of its cycle and swings for the
//     rest, the two feet half a cycle apart. The clock only advances when the body moves,
//     so feet can never slide, skate or run ahead of the body.
//  2. A planted foot is a fixed point in the world. The body travels over it while the
//     knee is re-solved every frame from hip and foot: analytic two-bone IK (law of
//     cosines). Elbows use the same solver.
(function (global) {
  'use strict';
  const TAU = Math.PI * 2;

  function easeInOut(t) { return t * t * t * (t * (t * 6 - 15) + 10); }   // smootherstep: softer landings than smoothstep
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function turnToward(a, b, t) {
    let d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return a + d * t;
  }

  // Two-bone IK. root/target are [x, y, z]; a, b the bone lengths; hint points the way
  // the middle joint should bend. Returns the middle joint position.
  function solveTwoBone(root, target, a, b, hint) {
    let dx = target[0] - root[0], dy = target[1] - root[1], dz = target[2] - root[2];
    const len = Math.hypot(dx, dy, dz) || 1e-6;
    dx /= len; dy /= len; dz /= len;
    const d = Math.min(Math.max(len, Math.abs(a - b) + 1e-3), a + b - 1e-3);
    const cosA = (a * a + d * d - b * b) / (2 * a * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    // Bend direction: the hint with its component along the limb removed.
    const along = hint[0] * dx + hint[1] * dy + hint[2] * dz;
    let px = hint[0] - along * dx, py = hint[1] - along * dy, pz = hint[2] - along * dz;
    const pl = Math.hypot(px, py, pz);
    if (pl < 1e-6) { px = 0; py = 0; pz = 1; } else { px /= pl; py /= pl; pz /= pl; }
    return [
      root[0] + dx * a * cosA + px * a * sinA,
      root[1] + dy * a * cosA + py * a * sinA,
      root[2] + dz * a * cosA + pz * a * sinA
    ];
  }

  const DEFAULTS = {
    thigh: 7, shin: 7,          // leg bone lengths (art px)
    ankle: 1.5,                 // ankle height above the sole
    hipHalf: 2.4,               // half the distance between the hips
    kneeHint: 1,                // 1 knees bend forward, -1 backward (bird/digitigrade)
    standHip: 13.2,             // hip height standing still
    stride: 18,                 // ground covered by one full cycle (two steps)
    duty: 0.6,                  // fraction of a cycle a foot stays planted (>0.5 walk, <0.5 run)
    lift: 2.4,                  // swing foot clearance
    bob: 0.35,                  // hip rise/fall, twice per cycle
    twist: 0.16,                // hips yaw with the leading leg; shoulders counter-yaw
    spine: 9.5,                 // hips to shoulders
    arms: true, shoulderHalf: 7.5, upperArm: 4.6, foreArm: 4.6, armSwing: 0.55,
    turnRate: 6,                // fastest the heading may swing, radians per second
    leanK: 0.055, leanMax: 2.6, // the body leans into its speed (art px at the top)
    bankK: 0.9, bankMax: 1.8    // ...and banks into a turn
  };

  function createWalker(cfg) {
    const c = Object.assign({}, DEFAULTS, cfg || {});
    const w = { c: c, x: 0, y: 0, h: 0, dx: 1, dy: 0, phase: 0, hipZ: c.standHip, steps: 0, feet: [], speed: 0, turn: 0, time: 0 };
    for (let i = 0; i < 2; i++) w.feet.push({ x: 0, y: 0, z: 0, rot: 0, planted: true, fx: 0, fy: 0, frot: 0 });
    place(w, 0, 0, 0);
    return w;
  }

  function hipGround(w, i, h) {
    const side = i ? 1 : -1, c = w.c;
    return [w.x - Math.sin(h) * side * c.hipHalf, w.y + Math.cos(h) * side * c.hipHalf];
  }

  // Teleport: both feet under the hips, no walk there.
  function place(w, x, y, h) {
    w.x = x; w.y = y; w.h = h;
    w.dx = Math.cos(h); w.dy = Math.sin(h);
    w.hipZ = w.c.standHip;
    for (let i = 0; i < 2; i++) {
      const g = hipGround(w, i, h), f = w.feet[i];
      f.x = g[0]; f.y = g[1]; f.z = 0; f.rot = h; f.planted = true;
    }
  }

  // Move the body to (x, y) facing h. Call once per fixed step; dt smooths the hip
  // height, the heading (capped at turnRate, so turns swing instead of snapping), and
  // the speed/turn estimates the pose leans and banks on.
  function step(w, x, y, h, dt) {
    const c = w.c;
    dt = dt || 1 / 60;
    w.time += dt;
    const mx = x - w.x, my = y - w.y, dist = Math.hypot(mx, my);
    w.x = x; w.y = y;
    let dh = (h - w.h) % TAU;
    if (dh > Math.PI) dh -= TAU;
    if (dh < -Math.PI) dh += TAU;
    const applied = clamp(dh, -c.turnRate * dt, c.turnRate * dt);
    w.h += applied;
    const blend = 1 - Math.exp(-dt * 8);
    w.turn += ((applied / dt) - w.turn) * blend;
    w.speed += ((dist / dt) - w.speed) * blend;
    h = w.h;
    if (dist > 1e-6) { w.dx = mx / dist; w.dy = my / dist; }
    w.phase = (w.phase + dist / c.stride) % 1;
    const stance = c.duty * c.stride;   // ground covered while one foot is down
    let far = 0;
    for (let i = 0; i < 2; i++) {
      const f = w.feet[i], g = hipGround(w, i, h), p = (w.phase + i * 0.5) % 1;
      if (p < c.duty) {
        if (!f.planted) {
          // Touchdown: land half a stance ahead of the hip so the hip passes over mid-stance.
          const ahead = stance / 2 - p * c.stride;
          f.planted = true;
          f.x = g[0] + w.dx * ahead; f.y = g[1] + w.dy * ahead;
          f.rot = h; w.steps++;
        }
        f.z = 0;   // planted: world position untouched until the foot lifts
        far = Math.max(far, Math.hypot(f.x - g[0], f.y - g[1]));
      } else {
        if (f.planted) { f.planted = false; f.fx = f.x; f.fy = f.y; f.frot = f.rot; }
        const u = (p - c.duty) / (1 - c.duty), e = easeInOut(u);
        const ahead = (1 - p) * c.stride + stance / 2;   // where the hip will be at touchdown
        f.x = f.fx + (g[0] + w.dx * ahead - f.fx) * e;
        f.y = f.fy + (g[1] + w.dy * ahead - f.fy) * e;
        f.z = c.lift * Math.sin(Math.PI * u);
        f.rot = turnToward(f.frot, h, e);
      }
    }
    // Hip height: standing height, but never higher than a planted leg can reach.
    const reach = c.thigh + c.shin - 0.3;
    const most = c.ankle + Math.sqrt(Math.max(1, reach * reach - far * far));
    const want = Math.min(c.standHip, most);
    w.hipZ += (want - w.hipZ) * Math.min(1, (dt || 1 / 60) * 14);
    if (w.hipZ > most) w.hipZ = most;
  }

  // The pose as plain data: joints are [x, y, z]. arms is empty when the character has none.
  // Beyond the joints, the pose carries the body's attitude: lean (forward, grows with
  // speed), bank (sideways, grows with turn rate) and each foot's pitch (heel-to-toe roll
  // in stance, toe-drop in swing). Standing still, the pose breathes instead of freezing.
  function pose(w, t) {
    const c = w.c, ph = w.phase * TAU;
    if (t === undefined) t = w.time;
    const fwd = [Math.cos(w.h), Math.sin(w.h), 0];
    const tw = c.twist * Math.cos(ph);
    const idle = clamp(1 - w.speed / 0.6, 0, 1);
    const breath = idle * Math.sin(t * 1.6) * 0.3;
    const hipsAngle = w.h + tw;
    const shouldersAngle = w.h - tw * 1.2 + idle * Math.sin(t * 0.8) * 0.03;
    const pz = w.hipZ - c.bob * Math.cos(2 * ph) + breath;
    const leanMag = clamp(w.speed * c.leanK, 0, c.leanMax);
    const bankMag = clamp(-w.turn * c.bankK, -c.bankMax, c.bankMax);
    const lean = [fwd[0] * leanMag, fwd[1] * leanMag];
    const bank = [-fwd[1] * bankMag, fwd[0] * bankMag];
    const P = {
      x: w.x, y: w.y, heading: w.h, phase: w.phase, speed: w.speed, idle: idle,
      lean: lean, bank: bank,
      pelvis: [w.x, w.y, pz],
      top: [w.x + lean[0] + bank[0], w.y + lean[1] + bank[1], pz + c.spine],
      hipsAngle: hipsAngle, shouldersAngle: shouldersAngle,
      legs: [], arms: []
    };
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, f = w.feet[i];
      const hip = [w.x - Math.sin(hipsAngle) * side * c.hipHalf, w.y + Math.cos(hipsAngle) * side * c.hipHalf, pz];
      const ankle = [f.x, f.y, f.z + c.ankle];
      // Foot pitch: in stance the foot rolls heel to toe; in swing the toe drops after
      // lift-off and levels again before touchdown.
      const pc = (w.phase + i * 0.5) % 1;
      let pitch;
      if (pc < c.duty) pitch = (pc / c.duty - 0.5) * 0.3;
      else { const u = (pc - c.duty) / (1 - c.duty); pitch = Math.sin(Math.PI * Math.min(1, u * 1.12)) * 0.55; }
      P.legs.push({
        hip: hip,
        knee: solveTwoBone(hip, ankle, c.thigh, c.shin, [fwd[0] * c.kneeHint, fwd[1] * c.kneeHint, 0]),
        ankle: ankle, sole: [f.x, f.y, f.z], rot: f.rot, planted: f.planted, pitch: pitch
      });
      if (!c.arms) continue;
      // Arms swing against the leg on their side, lagging the legs slightly the way real
      // arms trail the stride; elbows solved with the same IK, bending back.
      const sh = [w.x - Math.sin(shouldersAngle) * side * c.shoulderHalf + lean[0] + bank[0], w.y + Math.cos(shouldersAngle) * side * c.shoulderHalf + lean[1] + bank[1], pz + c.spine];
      const a = side * c.armSwing * Math.cos(ph - 0.55), L = (c.upperArm + c.foreArm) * 0.93;
      const hand = [sh[0] + fwd[0] * Math.sin(a) * L, sh[1] + fwd[1] * Math.sin(a) * L, sh[2] - Math.cos(a) * L];
      P.arms.push({ shoulder: sh, elbow: solveTwoBone(sh, hand, c.upperArm, c.foreArm, [-fwd[0], -fwd[1], 0]), hand: hand });
    }
    return P;
  }

  global.SliceRig = { solveTwoBone: solveTwoBone, createWalker: createWalker, place: place, step: step, pose: pose, DEFAULTS: DEFAULTS };
})(typeof window !== 'undefined' ? window : this);
