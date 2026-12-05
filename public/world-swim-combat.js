/* world-swim-combat.js — FIGHTING IN WATER (2026-11-30).
 * Presentation + rigging only: the host keeps owning every damage number and hit frame
 * (playerBasicAttack schedules damage at the clip hit frame exactly as on land). This
 * module turns an attack press while swimming into a readable water strike — windup
 * synced to the SAME hit delay, a strike window, a recover — and reports a pose spec
 * the host blends over the swim rig: the weapon arm strikes, the other arm keeps
 * stroking, the kick never stops. Boats stay the safer crossing: swimming is slower
 * and this module changes no speed, damage, HP, or timing numbers.
 *
 *   var sc = WorldSwimCombat.create();
 *   sc.startStrike({ hitDelay, comboStep, state, speedMps, side })  // state: tread|surface|dive
 *   sc.startBlock()
 *   var pose = sc.step(dt, { swimming, state, speedMps })
 *   // pose: { active, move, phase, phaseT, swing, coil, thru, twist, block, aimFactor, kickK, strokeK, side,
 *   //         raise, lean, counterK }  // readability drives (2026-12-01 companion-bot pose pass)
 * Pure (no THREE). Tested in tools/tests/world-swim-combat.test.cjs.
 */
(function (root) {
  'use strict';
  var TUNE = {
    strikeWindow: 0.14,     // s of strike presentation after the hit frame (same as hover combat)
    recoverWindow: 0.34,    // s of settle — water drag reads in the recover
    blockWindow: 0.35,      // s of shield-raise presentation (matches the host block flash)
    aimSurface: 1.2,        // lock-on assist multiplier while surface swimming
    aimTread: 1.3,          // steadier while treading — the body is upright and still
    aimDive: 1.05,          // gentlest underwater — depth is already turning the body
    twistMax: 0.8,          // spine twist drive at full swing (unitless, host scales)
    kickHold: 1             // the kick never stops for a swing (rigging invariant)
  };
  // Finite guard (2026-12-04): NaN comparisons are false, so a NaN read as itself and
  // poisoned envelopes/deltas; NaN now reads as 0. Finite values are unchanged.
  function clamp01(v) { return v !== v ? 0 : (v < 0 ? 0 : v > 1 ? 1 : v); }
  function finiteOr(v, dflt) { return typeof v === 'number' && isFinite(v) ? v : dflt; }
  function easeOut(v) { return 1 - Math.pow(1 - clamp01(v), 3); }
  function easeInOut(v) { v = clamp01(v); return v * v * (3 - 2 * v); }

  // Move identity from the swim state at the press. Presentation only — every move deals
  // the host's existing basic-attack damage at the existing hit frame.
  function moveFor(ctx) {
    ctx = ctx || {};
    // combat-moves variety (2026-11-30): speed/combo step pick richer reads; base names
    // unchanged when no speed/step is supplied. Same hit frame for every move.
    if (root.WorldCombatMoves && root.WorldCombatMoves.swimMoveFor) return root.WorldCombatMoves.swimMoveFor(ctx);
    if (ctx.state === 'dive') return 'dive-strike';
    if (ctx.state === 'tread') return 'tread-strike';
    return 'surface-strike';
  }
  function aimFactorFor(ctx) {
    ctx = ctx || {};
    if (!ctx.swimming) return 1;
    if (ctx.state === 'dive') return TUNE.aimDive;
    if (ctx.state === 'tread') return TUNE.aimTread;
    return TUNE.aimSurface;
  }
  // Swing envelope by phase — same shape as hover combat so land/hover/water strikes read
  // as one family: windup coils, strike peaks through the hit window, recover decays.
  // Companion-bot pose pass (2026-12-01): phase boundaries and the hit frame are untouched;
  // only the inbetween shaping changed — recover now settles thru toward 0.25 (was 0.6) so
  // the recover reads as a settle instead of a held strike, and three readability drives
  // ride the same envelope: raise (weapon arm lifts clear of the waterline through the
  // windup, releases through the strike), lean (spine coils back, then drives forward),
  // counterK (off-arm scull drive that balances the twist so the pose never reads capsizing).
  function swingEnvelope(phase, t01) {
    t01 = clamp01(t01);
    if (phase === 'windup') return { swing: easeInOut(t01) * 0.55, coil: easeOut(t01), thru: 0 };
    if (phase === 'strike') return { swing: 0.55 + easeOut(t01) * 0.45, coil: 1 - t01, thru: easeOut(t01) };
    if (phase === 'recover') return { swing: 1 - easeInOut(t01), coil: 0, thru: 1 - easeInOut(t01) * 0.75 };
    return { swing: 0, coil: 0, thru: 0 };
  }
  // Readability drives derived from the envelope (presentation only, no new timing):
  // raise peaks at the end of the windup key pose and is spent by the strike key pose;
  // lean is negative coiled back, positive driving through; counterK tracks the swing.
  function poseDrives(env) {
    return {
      raise: clamp01(env.coil) * (1 - clamp01(env.thru)),
      lean: clamp01(env.thru) - clamp01(env.coil) * 0.6,
      counterK: clamp01(env.swing)
    };
  }
  // Weapon-arm euler delta for the strike (host multiplies it over the swim pose). The
  // arm coils back through the windup, whips forward through the hit frame, settles in
  // the recover. Sign follows the weapon side; dive strikes drive more downward.
  function armDelta(pose) {
    if (!pose || !pose.active) return [0, 0, 0];
    var sgn = pose.side === 'L' ? -1 : 1;
    var down = (pose.move === 'dive-strike' || pose.move === 'dive-spiral') ? 0.35 : 0;
    var lunge = pose.move === 'surface-lunge' ? 0.3 : 0;   // lunge drives the arm further through
    var thru = clamp01(pose.thru), coil = clamp01(pose.coil), swing = clamp01(pose.swing);
    var raise = pose.raise != null ? clamp01(pose.raise) : coil * (1 - thru);
    return [
      // waterline break: the windup cocks the weapon arm up-back overhead (pitch lift,
      // measured on the SCRAP body: hand +0.16 m above water at full raise vs -0.25 m
      // without it) so the telegraph reads above the chop; the strike whips it forward
      -1.5 * thru + 0.6 * coil + 1.05 * raise + down * thru - lunge * thru,
      sgn * 0.45 * (thru - coil * 0.6),
      sgn * (-0.25 * swing - 0.55 * raise)
    ];
  }

  // Guard deltas for the block envelope (finish polish, 2026-11-30): the block number now has
  // a readable pose — weapon forearm folds up across the body, upper arm tucks. Zero at rest.
  function blockDelta(pose) {
    var b = pose ? clamp01(+pose.block || 0) : 0;
    if (!b) return { arm: [0, 0, 0], fore: [0, 0, 0] };
    var sgn = pose.side === 'L' ? -1 : 1;
    return {
      arm: [0.35 * b, sgn * -0.3 * b, sgn * 0.2 * b],
      fore: [-1.05 * b, sgn * 0.45 * b, sgn * -0.3 * b]
    };
  }
  // One-call euler deltas for any body (player or companion bot): weapon arm + forearm fold
  // through the strike, spine twist, guard folded in. Hosts multiply these over the swim
  // pose exactly like armDelta; kick/stroke invariants stay in the pose numbers. Every
  // component is capped (arm ±1.6, fore ±1.4, spine ±0.5 rad) so a correction can never
  // launch a limb, whatever pose values arrive.
  function cap(v, lim) { return v !== v ? 0 : (v < -lim ? -lim : (v > lim ? lim : v)); }
  function strikeDeltas(pose) {
    var zero = { arm: [0, 0, 0], fore: [0, 0, 0], spine: [0, 0, 0], counter: [0, 0, 0], counterFore: [0, 0, 0], head: [0, 0, 0] };
    if (!pose) return zero;
    var bd = blockDelta(pose);
    if (!pose.active && !pose.block) return zero;
    var sgn = pose.side === 'L' ? -1 : 1;
    var thru = clamp01(pose.thru), coil = clamp01(pose.coil), swing = clamp01(pose.swing);
    var drives = poseDrives({ coil: coil, thru: thru, swing: swing });
    var raise = pose.raise != null ? clamp01(pose.raise) : drives.raise;
    var lean = pose.lean != null ? Math.max(-1, Math.min(1, finiteOr(+pose.lean, 0))) : drives.lean;
    var counterK = pose.counterK != null ? clamp01(pose.counterK) : drives.counterK;
    var arm = armDelta(pose);
    // forearm key poses: cocks outward/up through the windup (telegraph), snaps across
    // through the strike — windup and strike silhouettes differ at a glance
    var fore = pose.active
      ? [-0.55 * thru + 0.35 * coil, sgn * (0.35 * coil - 0.15 * thru), sgn * -0.2 * raise]
      : [0, 0, 0];
    // counterbalance (balance-cue technique): the off arm sculls back against the twist
    // and the head counter-rotates so the gaze holds the target — the bot reads as driving
    // the strike from a stable kick, never capsizing into it
    var counter = pose.active
      ? [0.45 * thru - 0.2 * coil, sgn * -0.2 * counterK, sgn * 0.3 * counterK]
      : [0, 0, 0];
    var counterFore = pose.active ? [0.25 * counterK, 0, 0] : [0, 0, 0];
    var head = pose.active
      ? [cap(0.1 * thru - 0.06 * coil, 0.35), cap(-(pose.twist || 0) * 0.25, 0.3), 0]
      : [0, 0, 0];
    return {
      arm: [cap(arm[0] + bd.arm[0], 1.6), cap(arm[1] + bd.arm[1], 1.6), cap(arm[2] + bd.arm[2], 1.6)],
      fore: [cap(fore[0] + bd.fore[0], 1.4), cap(fore[1] + bd.fore[1], 1.4), cap(fore[2] + bd.fore[2], 1.4)],
      // spine now pitches with the lean (coil back -> drive forward) and rolls a touch
      // toward the weapon side at the strike peak; twist unchanged
      spine: [cap(0.3 * lean, 0.35), cap((pose.twist || 0) * 0.4, 0.5), cap(sgn * -0.12 * swing, 0.35)],
      counter: [cap(counter[0], 1.2), cap(counter[1], 1.2), cap(counter[2], 1.2)],
      counterFore: [cap(counterFore[0], 1.2), cap(counterFore[1], 1.2), cap(counterFore[2], 1.2)],
      head: head
    };
  }
  // Per-bot water strike (closes the companion-bot follow-up at the API level): each bot
  // holds one controller; step returns the pose, deltas() the euler set to blend over the
  // bot's swim pose. Same hit-frame sync, same kick invariant — presentation only.
  function botStrike(tune) {
    var inner = create(tune), last = null;
    return {
      startStrike: function (o) { return inner.startStrike(o); },
      startBlock: function () { inner.startBlock(); },
      step: function (dt, ctx) { last = inner.step(dt, ctx); return last; },
      deltas: function () { return strikeDeltas(last); },
      state: function () { return inner.state(); }
    };
  }

  function create(tune) {
    var T = {}, k; for (k in TUNE) T[k] = TUNE[k];
    // Tune guard (2026-12-04): a non-finite window wedged the block/strike forever and a
    // NaN twist/kick poisoned every pose; bad overrides keep the standard tune.
    if (tune) for (k in tune) {
      var v = tune[k];
      if (typeof v !== 'number' || !isFinite(v)) continue;
      if ((k === 'strikeWindow' || k === 'recoverWindow' || k === 'blockWindow' ||
           k === 'aimSurface' || k === 'aimTread' || k === 'aimDive') && v <= 0) continue;
      T[k] = v;
    }
    var S = { active: false, move: null, side: 'R', t: 0, windup: 0.18, comboStep: 0,
              blockT: 0, strikes: 0, blocks: 0, lastMove: null };
    var pose = { active: false, move: null, phase: 'idle', phaseT: 0, swing: 0, coil: 0, thru: 0,
                 twist: 0, block: 0, aimFactor: 1, kickK: 1, strokeK: 1, side: 'R',
                 raise: 0, lean: 0, counterK: 0 };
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
      pose.kickK = T.kickHold;   // legs keep kicking through every swing
      if (S.blockT > 0) {
        S.blockT = Math.max(0, S.blockT - dt);
        var bp = 1 - S.blockT / T.blockWindow;
        pose.block = bp < 0.25 ? easeOut(bp / 0.25) : (bp > 0.7 ? 1 - (bp - 0.7) / 0.3 : 1);
      } else pose.block = 0;
      if (!S.active || !ctx.swimming) {
        if (!ctx.swimming) S.active = false;   // leaving the water ends the water strike
        pose.active = false; pose.phase = 'idle'; pose.swing = 0; pose.coil = 0; pose.thru = 0;
        pose.twist = 0; pose.strokeK = 1; pose.move = S.move;
        pose.raise = 0; pose.lean = 0; pose.counterK = 0;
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
      var drives = poseDrives(env);
      pose.active = S.active; pose.move = S.move; pose.phase = phase; pose.phaseT = t01;
      pose.swing = env.swing; pose.coil = env.coil; pose.thru = env.thru;
      pose.raise = drives.raise; pose.lean = drives.lean; pose.counterK = drives.counterK;
      pose.side = S.side;
      var sgn = S.side === 'L' ? -1 : 1;
      pose.twist = sgn * T.twistMax * (env.thru - env.coil * 0.7);
      // the non-weapon arm keeps stroking; stroke drive dips only at the strike peak
      pose.strokeK = 1 - 0.35 * env.thru;
      return pose;
    }
    return { startStrike: startStrike, startBlock: startBlock, step: step,
             state: function () { return S; }, tune: T };
  }
  root.WorldSwimCombat = { create: create, moveFor: moveFor, aimFactorFor: aimFactorFor, swingEnvelope: swingEnvelope, poseDrives: poseDrives, armDelta: armDelta, blockDelta: blockDelta, strikeDeltas: strikeDeltas, botStrike: botStrike, TUNE: TUNE };
})(typeof window !== 'undefined' ? window : globalThis);
