/* world-hover-combat.js — FIGHTING WHILE HOVERING (2026-11-30).
 * Presentation + mechanics wiring only: the host keeps owning every damage number and hit
 * frame (playerBasicAttack schedules damage at the clip hit frame exactly as on foot).
 * This module turns a riding attack press into a readable hover move — windup synced to
 * the SAME hit delay, a strike window, a recover — and reports a pose spec the hoverboard
 * rider solver blends into its surf stance. Feet targets are never touched: the rider's
 * feet stay planted on the deck through every swing (footShift is always 0).
 *
 *   var hc = WorldHoverCombat.create();
 *   hc.startStrike({ hitDelay, comboStep, airborne, speedMS, yawRate, boosting, side })
 *   hc.startBlock()
 *   var pose = hc.step(dt, { riding, airborne, speedMS, yawRate, boosting })
 *   // pose: { active, move, phase, phaseT, swing, twist, counterRoll, block, aimFactor, footShift }
 * Pure (no THREE). Tested in tools/tests/world-hover-combat.test.cjs.
 */
(function (root) {
  'use strict';
  var TUNE = {
    strikeWindow: 0.14,     // s of strike presentation after the hit frame
    recoverWindow: 0.30,    // s of settle after the strike
    blockWindow: 0.35,      // s of shield-raise presentation (matches the host block flash)
    carveYawRate: 0.55,     // rad/s of board yaw rate that reads as a carve
    boostSpeedMS: 14.5,     // m/s past cruise top = boosting (board cruise top is 14)
    aimRiding: 1.35,        // lock-on assist multiplier while riding grounded
    aimAirborne: 1.15,      // gentler while airborne (the board is already turning)
    counterRollMax: 0.05,   // rad of board counter-roll compensation at full swing
    twistMax: 0.85          // spine twist drive at full swing (unitless, host scales)
  };
  // Finite guard (2026-12-04): NaN comparisons are false, so a NaN read as itself and
  // poisoned envelopes; NaN now reads as 0. Finite values are unchanged.
  function clamp01(v) { return v !== v ? 0 : (v < 0 ? 0 : v > 1 ? 1 : v); }
  function finiteOr(v, dflt) { return typeof v === 'number' && isFinite(v) ? v : dflt; }
  function easeOut(v) { return 1 - Math.pow(1 - clamp01(v), 3); }
  function easeInOut(v) { v = clamp01(v); return v * v * (3 - 2 * v); }

  // Move identity from board state at the press. Presentation only — every move deals the
  // host's existing basic-attack damage at the existing hit frame.
  function moveFor(ctx) {
    ctx = ctx || {};
    if (ctx.airborne) return 'aerial-strike';
    if (ctx.boosting || (ctx.speedMS || 0) > TUNE.boostSpeedMS) return 'boost-strike';
    if (Math.abs(ctx.yawRate || 0) > TUNE.carveYawRate) return 'carve-strike';
    return 'hover-strike';
  }
  function aimFactorFor(ctx) {
    ctx = ctx || {};
    if (!ctx.riding) return 1;
    return ctx.airborne ? TUNE.aimAirborne : TUNE.aimRiding;
  }
  // Swing envelope by phase: windup builds (weapon arm coils), strike peaks through the
  // hit window, recover decays. swing = overall drive; coil = windup-only anticipation.
  function swingEnvelope(phase, t01) {
    t01 = clamp01(t01);
    if (phase === 'windup') return { swing: easeInOut(t01) * 0.55, coil: easeOut(t01), thru: 0 };
    if (phase === 'strike') return { swing: 0.55 + easeOut(t01) * 0.45, coil: 1 - t01, thru: easeOut(t01) };
    if (phase === 'recover') return { swing: 1 - easeInOut(t01), coil: 0, thru: 1 - t01 * 0.4 };
    return { swing: 0, coil: 0, thru: 0 };
  }

  function create(tune) {
    var T = {}, k; for (k in TUNE) T[k] = TUNE[k];
    // Tune guard (2026-12-04): a non-finite window wedged the block/strike forever and a
    // NaN twist poisoned every pose; bad overrides keep the standard tune.
    if (tune) for (k in tune) {
      var v = tune[k];
      if (typeof v !== 'number' || !isFinite(v)) continue;
      if ((k === 'strikeWindow' || k === 'recoverWindow' || k === 'blockWindow' ||
           k === 'aimRiding' || k === 'aimAirborne') && v <= 0) continue;
      T[k] = v;
    }
    var S = { active: false, move: null, side: 'R', t: 0, windup: 0.18, comboStep: 0,
              blockT: 0, strikes: 0, blocks: 0, lastMove: null };
    var pose = { active: false, move: null, phase: 'idle', phaseT: 0, swing: 0, coil: 0, thru: 0,
                 twist: 0, counterRoll: 0, block: 0, aimFactor: 1, footShift: 0, side: 'R', airborne: false };
    function startStrike(o) {
      o = o || {};
      S.active = true; S.t = 0;
      var hd = +o.hitDelay;   // non-finite hitDelay reads as the standard windup, never an endless one
      S.windup = isFinite(hd) ? (hd === 0 ? 0.18 : Math.max(0.05, hd)) : 0.18;
      S.comboStep = o.comboStep || 0;
      S.side = o.side === 'L' ? 'L' : 'R';
      S.move = moveFor(o); S.lastMove = S.move;
      S.strikes++;
      return S.move;
    }
    function startBlock() { S.blockT = T.blockWindow; S.blocks++; }
    function step(dt, ctx) {
      ctx = ctx || {};
      dt = Math.max(0, Math.min(0.05, +dt || 0));
      pose.aimFactor = aimFactorFor(ctx);
      pose.airborne = !!ctx.airborne;
      pose.footShift = 0;   // feet stay planted on the deck by construction
      // block envelope: fast raise, hold, decay
      if (S.blockT > 0) {
        S.blockT = Math.max(0, S.blockT - dt);
        var bp = 1 - S.blockT / T.blockWindow;
        pose.block = bp < 0.25 ? easeOut(bp / 0.25) : (bp > 0.7 ? 1 - (bp - 0.7) / 0.3 : 1);
      } else pose.block = 0;
      if (!S.active || !ctx.riding) {
        if (!ctx.riding) { S.active = false; }
        pose.active = false; pose.phase = 'idle'; pose.swing = 0; pose.coil = 0; pose.thru = 0;
        pose.twist = 0; pose.counterRoll = 0; pose.move = S.move;
        return pose;
      }
      S.t += dt;
      var total = S.windup + T.strikeWindow + T.recoverWindow;
      var phase, t01;
      if (S.t < S.windup) { phase = 'windup'; t01 = S.t / S.windup; }
      else if (S.t < S.windup + T.strikeWindow) { phase = 'strike'; t01 = (S.t - S.windup) / T.strikeWindow; }
      else if (S.t < total) { phase = 'recover'; t01 = (S.t - S.windup - T.strikeWindow) / T.recoverWindow; }
      else { S.active = false; phase = 'idle'; t01 = 1; }
      var env = swingEnvelope(phase, t01);
      // carve/boost strikes swing wider; aerial strikes drive downward (thru reads stronger)
      var wide = S.move === 'carve-strike' || S.move === 'boost-strike' ? 1.15 : 1;
      pose.active = S.active; pose.move = S.move; pose.phase = phase; pose.phaseT = t01;
      pose.swing = Math.min(1, env.swing * wide); pose.coil = env.coil; pose.thru = env.thru;
      pose.side = S.side;
      // spine twist: coil away during windup, whip through on strike; sign follows weapon side
      var sgn = S.side === 'L' ? -1 : 1;
      pose.twist = sgn * T.twistMax * (env.thru - env.coil * 0.7) * wide;
      // board counter-roll: lean against the swing so the rider's weight reads planted;
      // carve direction adds its own sign so a carve strike rolls WITH the carve exit
      var carveSign = (ctx.yawRate || 0) > 0 ? 1 : -1;
      pose.counterRoll = -sgn * T.counterRollMax * env.swing + (S.move === 'carve-strike' ? carveSign * T.counterRollMax * 0.6 * env.thru : 0);
      return pose;
    }
    return { startStrike: startStrike, startBlock: startBlock, step: step,
             state: function () { return S; }, tune: T };
  }
  root.WorldHoverCombat = { create: create, moveFor: moveFor, aimFactorFor: aimFactorFor, swingEnvelope: swingEnvelope, TUNE: TUNE };
})(typeof window !== 'undefined' ? window : globalThis);
