/* world-boat-physics.js — BOAT BUOYANCY + MOTION PHYSICS (pure, no THREE/DOM).
 * Multi-point hull sampling of the SAME wave field the water renders (waveH / waterHeightAt):
 * a weighted 5x3 hull grid is plane-fit (heave = plane height at centre, pitch/roll = plane
 * slopes), then spring-damper integration (substepped for stability) so the hull rides with
 * inertia instead of snapping to the surface.
 * Also: quadratic drag + wave-slope resistance along the heading, turn heel from the actual
 * turn rate, wake emission tied to speed. The naval sim keeps its deterministic rules; this
 * layer drives how boats sit and move on the water in the view.
 *
 *   var bp = WorldBoatPhysics.create({ len: 7, beam: 3.4, draft: 0.5, response: 1 });
 *   var out = bp.step({ x, z, psi, v, turn, turnRate? }, waveH (sampler fn), t, dt);
 *   out -> { heave, pitch, roll, heel, drag, slopeResist, wakeRate, wakeWidth, wakeOffset,
 *            wakeStrength, bowWave, speedK, turnK,
 *            targetHeave, targetPitch, targetRoll, heaveErr, pitchErr, rollErr, samples }
 */
(function (root) {
  'use strict';
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function create(o) {
    o = o || {};
    // hull/response config fails closed to finite defaults (Infinity len or NaN response NaNed the springs forever);
    // huge finite values cap above every real caller (canal len 16 / beam 5.2 / response 0.8, naval len <= 8.4,
    // response 1): len 1e308 put wakeOffset at 5e307, response 1e308 overflowed K to Infinity and 0*Inf NaNed rest
    var len = (typeof o.len === 'number' && isFinite(o.len) && o.len > 0) ? Math.min(o.len, 64) : 7;
    var beam = (typeof o.beam === 'number' && isFinite(o.beam) && o.beam > 0) ? Math.min(o.beam, 64) : 3.2;
    var response = (typeof o.response === 'number' && isFinite(o.response) && o.response >= 0) ? Math.min(o.response, 4) : 1;
    // spring-damper constants: heave stiffer than roll (boats pitch/roll slower than they bob)
    var K = { heave: 14 * response, pitch: 9 * response, roll: 7 * response };
    var D = { heave: 2 * Math.sqrt(K.heave) * 0.85, pitch: 2 * Math.sqrt(K.pitch) * 0.8, roll: 2 * Math.sqrt(K.roll) * 0.75 };
    var s = { heave: 0, pitch: 0, roll: 0, hv: 0, pv: 0, rv: 0, heel: 0, wakeT: 0 };
    // weighted hull grid: longitudinal stations x lateral stations (centre-heavy weights)
    var LONS = [-1, -0.5, 0, 0.5, 1], LW = [0.7, 1, 1.2, 1, 0.7];
    var LATS = [-1, 0, 1], SW = [0.8, 1.2, 0.8];
    function spring(cur, vel, target, k, d, dt) {
      var a = (target - cur) * k - vel * d;
      vel = clamp(vel + a * dt, -3, 3); cur += vel * dt;
      return [cur, vel];
    }
    function step(b, waveH, t, dt) {
      b = b || {};
      // strict dt: only a positive finite number integrates (string dt NaNed heel/roll via clamp coercion);
      // every positive finite dt keeps the exact old clamp, anything else reads as one default frame
      dt = (typeof dt === 'number' && isFinite(dt) && dt > 0) ? clamp(dt, 0.001, 0.1) : 0.016;
      // self-heal: a poisoned spring state resets to level instead of staying NaN forever
      if (!isFinite(s.heave)) s.heave = 0; if (!isFinite(s.pitch)) s.pitch = 0; if (!isFinite(s.roll)) s.roll = 0;
      if (!isFinite(s.hv)) s.hv = 0; if (!isFinite(s.pv)) s.pv = 0; if (!isFinite(s.rv)) s.rv = 0; if (!isFinite(s.heel)) s.heel = 0;
      var poseOk = typeof b.x === 'number' && isFinite(b.x) && typeof b.z === 'number' && isFinite(b.z) && typeof b.psi === 'number' && isFinite(b.psi);   // a non-finite or string pose must not sample the wave field at bogus (or concatenated) coords
      var fx = Math.sin(b.psi), fz = Math.cos(b.psi), sx = fz, sz = -fx;
      var hl = len * 0.5, hb = beam * 0.5;
      // weighted plane fit h = a + bl*long + bs*lat over the hull grid (grid is symmetric,
      // so the normal equations decouple; missing samples just drop their weight)
      var sw = 0, swh = 0, swl = 0, swlh = 0, sws = 0, swsh = 0, ok = 0, i, j, h;
      for (i = 0; i < LONS.length; i++) for (j = 0; j < LATS.length; j++) {
        var lo = LONS[i] * hl, la = LATS[j] * hb;
        h = (poseOk && waveH) ? waveH(b.x + fx * lo + sx * la, b.z + fz * lo + sz * la, t) : null;
        if (typeof h !== 'number' || !isFinite(h)) continue;
        var w = LW[i] * SW[j]; ok++;
        sw += w; swh += w * h; swl += w * lo * lo; swlh += w * lo * h; sws += w * la * la; swsh += w * la * h;
      }
      var tHeave = 0, tPitch = 0, tRoll = 0, slope = 0;
      if (ok >= 5 && sw > 0) {
        tHeave = swh / sw;
        var bl = swl > 0 ? swlh / swl : 0, bs = sws > 0 ? swsh / sws : 0;
        if (!isFinite(tHeave)) tHeave = 0; if (!isFinite(bl)) bl = 0; if (!isFinite(bs)) bs = 0;   // overflowed fits settle level, never NaN the springs
        tPitch = clamp(Math.atan(-bl), -0.45, 0.45);   // bow (+long) higher -> bow-up pitch is negative here
        tRoll = clamp(Math.atan(bs), -0.45, 0.45);     // port (+lat) higher -> roll toward starboard
        slope = bl;
      }
      // substepped spring integration: stable at frame dt up to the 0.1 clamp
      var nSub = Math.max(1, Math.min(7, Math.ceil(dt / 0.016))), sdt = dt / nSub, r;
      for (i = 0; i < nSub; i++) {
        r = spring(s.heave, s.hv, tHeave, K.heave, D.heave, sdt); s.heave = r[0]; s.hv = r[1];
        r = spring(s.pitch, s.pv, tPitch, K.pitch, D.pitch, sdt); s.pitch = r[0]; s.pv = r[1];
        r = spring(s.roll, s.rv, tRoll, K.roll, D.roll, sdt); s.roll = r[0]; s.rv = r[1];
      }
      // speed fails closed: only a finite number counts (Infinity drag/wake poisoned consumers; string v coerced)
      var v = (typeof b.v === 'number' && isFinite(b.v)) ? b.v : 0;
      // turn heel: hull leans outward in a turn, from the real turn rate when supplied (strict numbers only)
      var effTurn = (typeof b.turnRate === 'number' && isFinite(b.turnRate)) ? b.turnRate : ((typeof b.turn === 'number' && isFinite(b.turn)) ? b.turn : 0);
      var heelT = clamp(-effTurn * Math.min(Math.abs(v), 12) * 0.012, -0.16, 0.16);
      s.heel += (heelT - s.heel) * (1 - Math.exp(-dt * 3));   // frame-rate independent heel easing
      // drag: quadratic hull drag + climbing a wave face costs speed, surfing down gains a little.
      // Speed caps at 48 for the drag product (fastest legit hull ~34 with boost+pickup): |v| <= 48 is
      // bit-identical, huge finite v no longer overflows drag to Infinity for consumers.
      var dv = clamp(v, -48, 48);
      var drag = 0.012 * dv * Math.abs(dv);
      var slopeResist = clamp(slope * 6, -1.2, 2.4) * (v >= 0 ? 1 : 0.4);
      // wake: emission interval + width grow with speed; bow-wave lift at speed
      var sp = Math.abs(v);
      var wakeRate = sp > 0.8 ? clamp(0.5 - sp * 0.03, 0.08, 0.5) : 0;
      var turnK = clamp(Math.abs(effTurn), 0, 1);
      var wakeWidth = clamp(0.8 + sp * 0.35 + turnK * sp * 0.08, 0.8, 6.5);   // turning hulls throw a wider wake
      var wakeStrength = sp > 0.8 ? clamp((sp - 0.8) / 10, 0, 1) : 0;
      var bowLift = clamp(sp * sp * 0.004, 0, 0.35);
      var bowWave = clamp(sp * sp * 0.003, 0, 0.3);
      return {
        heave: s.heave + bowLift, pitch: s.pitch - bowLift * 0.12, roll: s.roll + s.heel, heel: s.heel,
        drag: drag, slopeResist: slopeResist, wakeRate: wakeRate, wakeWidth: wakeWidth, wakeOffset: hl,
        wakeStrength: wakeStrength, bowWave: bowWave, speedK: clamp(sp / 12, 0, 1), turnK: turnK,
        targetHeave: tHeave, targetPitch: tPitch, targetRoll: tRoll,
        heaveErr: tHeave - s.heave, pitchErr: tPitch - s.pitch, rollErr: tRoll - s.roll, samples: ok
      };
    }
    return { step: step, state: function () { return { heave: s.heave, pitch: s.pitch, roll: s.roll, heel: s.heel }; }, reset: function () { s = { heave: 0, pitch: 0, roll: 0, hv: 0, pv: 0, rv: 0, heel: 0, wakeT: 0 }; } };
  }
  root.WorldBoatPhysics = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
