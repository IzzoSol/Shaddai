/* world-combat-moves.js — COMBAT MOVES presentation layer (2026-11-30).
 * Israel: "keep working on attacks and swim moves and jumping flips and quick dodge, blocks etc."
 * Presentation + rigging ONLY. This module never owns a damage, HP, timing, i-frame, or
 * cooldown number: WorldDodge keeps the i-frame window, the host keeps every hit frame,
 * WorldSwimCombat keeps the water strike timing. What lives here is how moves READ:
 *   - attackMoveFor(comboStep, opts)  richer attack identity per combo step (arc direction
 *     alternates, finisher spins) — the host feeds arcDir into the sacred-geometry cleave.
 *   - flipPose(dir, t01)              jumping flips (front/back/side): rotation completes
 *     before touchdown, a short settle dip absorbs the landing, rotation is exactly 0 at
 *     t=1 so landings are clean (no residual tilt into the stance clamp).
 *   - dodgeRead(state, cfg)           quick-dodge i-frame read: trail/ring drives derived
 *     from the dodge state; the i-frame window itself is read, never moved.
 *   - blockRead(kind)                 block holds a steady guard ring, parry snaps — the
 *     same outcome language as world-attack-fx, exposed for HUD/host reads.
 *   - reactionReadFor(result, t01)    target-body reaction drives per decided outcome:
 *     hit flinches back, block braces, parry turns the blow aside, dodge slips past,
 *     kill folds down. t01 is host-owned progress; this only shapes the pose read.
 *   - swimMoveFor(ctx)                swim move variety names (surface-lunge, dive-spiral,
 *     tread-cross) layered on WorldSwimCombat's base moves; same hit frame for all.
 *   - transitionBlendFor(from,to,ctx) phase-safe presentation blend plan between locomotion,
 *     windup/strike/recover, dodge, guard, flip and swim states. Windup blends finish before
 *     first contact, strike/recover stay continuous through contact, and recovery blends run
 *     only in the post-contact tail. The host still owns every hit frame and number.
 *   - createTransitionBlender()       interrupt-safe weight blender: a new target captures the
 *     current weights instead of snapping back to a single source pose.
 *   - blendAngles / blendPoseQuaternions / posePop
 *                                     shortest-path pose interpolation plus a joint-angle pop
 *                                     measurement for harness proof on real rigs.
 * Pure (no THREE, no DOM). Tested in tools/tests/world-combat-moves.test.cjs.
 */
(function (root) {
  'use strict';
  var TAU = Math.PI * 2;
  function clamp01(v) { v = +v; return !(v > 0) ? 0 : v > 1 ? 1 : v; }
  function easeOut(v) { return 1 - Math.pow(1 - clamp01(v), 3); }
  function easeInOut(v) { v = clamp01(v); return v * v * (3 - 2 * v); }
  // Smootherstep has zero first derivative at both ends, so a blend starts and lands
  // without the velocity kick a linear or exponential fade can leave at a boundary.
  function smootherstep(v) { v = clamp01(v); return v * v * v * (v * (v * 6 - 15) + 10); }
  function finitePositive(v, fallback) { v = +v; return v > 0 && isFinite(v) ? v : fallback; }
  function finiteOr(v, fallback) { v = +v; return isFinite(v) ? v : fallback; }

  // ── attacks ────────────────────────────────────────────────────────────────
  // Combo identity: step 0 sweeps right-to-left, step 1 mirrors it, step 2+ is the
  // spinning finisher. Airborne attacks read as a diving cleave. Heavy keeps its own
  // read. arcDir feeds the cleave sweep direction; nothing here changes damage.
  var ATTACK_MOVES = {
    'slash-open':    { arcDir: 1,  flourish: 'sweep',        spinK: 1 },
    'slash-mirror':  { arcDir: -1, flourish: 'sweep-mirror', spinK: 1 },
    'spin-finisher': { arcDir: 1,  flourish: 'full-spin',    spinK: 1.8 },
    'dive-cleave':   { arcDir: -1, flourish: 'downward',     spinK: 1.2 },
    'heavy-cleave':  { arcDir: 1,  flourish: 'heavy',        spinK: 0.8 }
  };
  function attackMoveFor(comboStep, opts) {
    opts = opts || {};
    var id;
    if (opts.heavy) id = 'heavy-cleave';
    else if (opts.airborne) id = 'dive-cleave';
    else if ((comboStep || 0) >= 2) id = 'spin-finisher';
    else id = (comboStep || 0) === 1 ? 'slash-mirror' : 'slash-open';
    var m = ATTACK_MOVES[id];
    return { id: id, arcDir: m.arcDir, flourish: m.flourish, spinK: m.spinK, visualOnly: true };
  }

  // ── jumping flips ──────────────────────────────────────────────────────────
  // Rotation runs on an ease that completes at FLIP_DONE (0.82 of airtime), leaving the
  // last stretch for the landing settle: a small dip that returns to 0 at t=1. The body
  // tucks mid-flip (knees-up read via tuck drive) and extends before touchdown.
  var FLIP_DONE = 0.82;
  var FLIP_DIRS = { front: { axis: 'x', sign: -1 }, back: { axis: 'x', sign: 1 }, left: { axis: 'z', sign: 1 }, right: { axis: 'z', sign: -1 } };
  function flipPose(dir, t01) {
    var d = FLIP_DIRS[dir] || FLIP_DIRS.back;
    t01 = clamp01(t01);
    var rot = t01 >= FLIP_DONE ? TAU : easeInOut(t01 / FLIP_DONE) * TAU;
    var settle = (t01 > FLIP_DONE && t01 < 1) ? Math.sin((t01 - FLIP_DONE) / (1 - FLIP_DONE) * Math.PI) : 0;
    var tuck = t01 < FLIP_DONE ? Math.sin(clamp01(t01 / FLIP_DONE) * Math.PI) : 0;
    return {
      dir: FLIP_DIRS[dir] ? dir : 'back',
      rotX: d.axis === 'x' ? d.sign * rot : 0,
      rotZ: d.axis === 'z' ? d.sign * rot : 0,
      tuck: tuck, settle: settle, landed: t01 >= 1, visualOnly: true
    };
  }
  function flipDirFor(input) {
    input = input || {};
    if (input.left) return 'left';
    if (input.right) return 'right';
    if (input.back) return 'back';
    return 'front';
  }

  // ── quick dodge read ───────────────────────────────────────────────────────
  // Reads the WorldDodge state; never writes it. iframeK is 1 inside the i-frame
  // window and eases at its edges so the trail reads as "protected now"; trailK peaks
  // early in the roll; ringK marks the protected band on the ground.
  function dodgeRead(state, cfg) {
    state = state || {}; cfg = cfg || {};
    var dur = Math.min(5, finitePositive(cfg.dur, 0.5)), iFrom = cfg.iFrom != null ? finiteOr(cfg.iFrom, 0.04) : 0.04, iTo = cfg.iTo != null ? finiteOr(cfg.iTo, 0.42) : 0.42;
    iFrom = Math.min(5, Math.max(0, iFrom)); iTo = Math.min(5, Math.max(iFrom, iTo)); // huge finite cfg stays in the readable band (real window 0.04–0.42)
    var cooldown = Math.min(30, finitePositive(cfg.cooldown, 0.9));
    if (!state.rolling) return { rolling: false, iframe: false, iframeK: 0, trailK: 0, ringK: 0, cooldownK: clamp01(finiteOr(state.cooldownLeft, 0) / cooldown), visualOnly: true };
    var t = state.t != null ? finiteOr(state.t, state.invulnerable ? (iFrom + iTo) / 2 : 0) : (state.invulnerable ? (iFrom + iTo) / 2 : 0);
    var edge = 0.05;
    var iframeK = 0;
    if (t >= iFrom && t <= iTo) iframeK = Math.min((t - iFrom) / edge, (iTo - t) / edge);
    iframeK = clamp01(iframeK);
    return {
      rolling: true, iframe: !!state.invulnerable, iframeK: iframeK,
      trailK: easeOut(1 - clamp01(t / dur)), ringK: iframeK,
      cooldownK: clamp01(finiteOr(state.cooldownLeft, 0) / cooldown), visualOnly: true
    };
  }

  // ── block / parry read ─────────────────────────────────────────────────────
  function blockRead(kind) {
    if (kind === 'parry') return { kind: 'parry', shape: 'counter-flash', holdK: 0, snapK: 1, visualOnly: true };
    return { kind: 'block', shape: 'guard-hexagon', holdK: 1, snapK: 0, visualOnly: true };
  }

  // ── phase / transition reads (2026-11-30 deep pass) ───────────────────────
  // Shared presentation language for hosts: windup telegraphs, strike reads on
  // arrival, recover settles back to guard. These reads name the visual state
  // only; the host still owns every contact frame and number.
  function attackPhaseRead(phase) {
    if (phase === 'windup') return { phase: 'windup', weaponState: 'charge', read: 'telegraph gathers on the driving hand', transition: 'charge-in', visualOnly: true };
    if (phase === 'strike') return { phase: 'strike', weaponState: 'attack', read: 'contact reads on arrival', transition: 'contact', visualOnly: true };
    if (phase === 'recover') return { phase: 'recover', weaponState: 'drawn', read: 'guard returns and feet plant', transition: 'settle-out', visualOnly: true };
    return { phase: 'idle', weaponState: 'idle', read: 'guard held', transition: 'hold', visualOnly: true };
  }
  // ── transition blends ──────────────────────────────────────────────────────
  // Presentation weights only. A plan never moves a contact frame: entry into a
  // windup is capped to the pre-contact window, windup→strike and strike→recover
  // are continuous (the authored clip already carries those boundaries), and exit
  // from recover starts only after the host's post-contact guard. Locomotion can
  // keep driving the lower body while an upper-body move blends in.
  var TRANSITION_STATES = {
    idle: true, walk: true, run: true, windup: true, strike: true, recover: true,
    dodge: true, block: true, parry: true, flip: true, swim: true, airborne: true, land: true
  };
  var TRANSITION_ALIASES = {
    locomotion: 'walk', moving: 'walk', attack: 'windup', charge: 'windup', contact: 'strike',
    settle: 'recover', roll: 'dodge', guard: 'block', jump: 'airborne', landing: 'land'
  };
  function normalizeTransitionState(v) {
    v = String(v || 'idle').toLowerCase();
    if (TRANSITION_ALIASES[v]) v = TRANSITION_ALIASES[v];
    return TRANSITION_STATES[v] ? v : 'idle';
  }
  function isLocomotionState(v) { return v === 'idle' || v === 'walk' || v === 'run'; }
  function isMoveState(v) { return v === 'windup' || v === 'strike' || v === 'recover'; }
  function preContactBlend(ctx) {
    var firstHit = finitePositive(ctx.firstHitIn != null ? ctx.firstHitIn : ctx.timeToFirstHit, 0.333);
    return Math.min(0.12, Math.max(0.04, firstHit * 0.3));
  }
  function recoveryTailBlend(ctx) {
    var recover = finitePositive(ctx.recoverSeconds != null ? ctx.recoverSeconds : ctx.recoverySeconds, 0.5);
    return Math.min(0.45, Math.max(0.12, recover * 0.45));
  }
  function transitionBlendFor(from, to, ctx) {
    ctx = ctx || {};
    from = normalizeTransitionState(from); to = normalizeTransitionState(to);
    var duration = 0.14, startDelay = 0, mode = 'crossfade', layer = ctx.layer === 'upper' ? 'upper' : 'full';
    var contactGuard = 'priority-poses-preserved';
    if (from === to) { duration = 0; mode = 'hold'; }
    else if (isLocomotionState(from) && isLocomotionState(to)) {
      duration = (from === 'idle' || to === 'idle') ? 0.18 : 0.16;
      mode = 'locomotion-crossfade'; contactGuard = 'phase-locked-gait';
    } else if (from === 'windup' && to === 'strike') {
      duration = 0; mode = 'contact-locked'; contactGuard = 'blend-complete-before-contact';
    } else if (from === 'strike' && to === 'recover') {
      duration = 0; mode = 'continuous-clip'; contactGuard = 'authored-follow-through-preserved';
    } else if (to === 'windup') {
      duration = preContactBlend(ctx); mode = from === 'recover' ? 'chain-crossfade' : 'pre-contact';
      contactGuard = 'blend-complete-before-contact';
      if (ctx.moving || isLocomotionState(from)) layer = ctx.layer === 'full' ? 'full' : 'upper';
    } else if (from === 'recover' && isLocomotionState(to)) {
      duration = recoveryTailBlend(ctx); startDelay = Math.min(1, finitePositive(ctx.afterLastHitGuard, 0.06));
      mode = 'recovery-tail'; contactGuard = 'starts-after-last-contact-guard';
    } else if (to === 'dodge') {
      duration = 0.06; mode = 'dodge-entry'; contactGuard = 'dodge-window-read-only';
    } else if (from === 'dodge') {
      duration = isMoveState(to) ? preContactBlend(ctx) : 0.14; mode = 'dodge-exit';
      contactGuard = isMoveState(to) ? 'blend-complete-before-contact' : 'dodge-window-read-only';
      if (isMoveState(to) && ctx.moving) layer = ctx.layer === 'full' ? 'full' : 'upper';
    } else if (to === 'block') {
      duration = 0.08; mode = 'guard-rise';
    } else if (to === 'parry') {
      duration = 0.035; mode = 'guard-snap';
    } else if (from === 'block' || from === 'parry') {
      duration = 0.12; mode = 'guard-release';
    } else if (to === 'flip' || to === 'airborne') {
      duration = 0.06; mode = 'air-entry';
    } else if (from === 'flip' || from === 'airborne' || to === 'land') {
      duration = 0.12; mode = 'landing-settle';
    } else if (to === 'swim' || from === 'swim') {
      duration = 0.1; mode = 'water-crossfade'; contactGuard = 'shared-contact-read-preserved';
    } else if (isMoveState(to) && ctx.moving) {
      layer = ctx.layer === 'full' ? 'full' : 'upper';
    }
    return {
      from: from, to: to, curve: 'smootherstep', duration: duration, startDelay: startDelay,
      mode: mode, layer: layer, contactGuard: contactGuard,
      fromWeight: duration > 0 ? 1 : 0, toWeight: duration > 0 ? 0 : 1, visualOnly: true
    };
  }
  function transitionWeightsAt(plan, elapsed) {
    plan = plan || transitionBlendFor('idle', 'idle');
    var duration = Math.min(5, finitePositive(plan.duration, 0));
    var progress = duration > 0 ? clamp01((finiteOr(elapsed, 0) - Math.min(1, finiteOr(plan.startDelay, 0))) / duration) : 1;
    var k = smootherstep(progress);
    return { from: 1 - k, to: k, progress: progress, complete: progress >= 1, visualOnly: true };
  }
  function dominantWeight(weights) {
    var best = 'idle', bestW = -1;
    for (var key in weights) if (Object.prototype.hasOwnProperty.call(weights, key) && weights[key] > bestW) { best = key; bestW = weights[key]; }
    return best;
  }
  function createTransitionBlender(initial) {
    var first = normalizeTransitionState(initial || 'idle');
    var B = {
      from: first, to: first, locomotion: isLocomotionState(first) ? first : 'idle',
      plan: transitionBlendFor(first, first), elapsed: 0, active: false,
      startWeights: {}, weights: {}
    };
    B.startWeights[first] = 1; B.weights[first] = 1;
    function sample() {
      var w = transitionWeightsAt(B.plan, B.elapsed), out = {}, sum = 0, key;
      for (key in B.startWeights) if (Object.prototype.hasOwnProperty.call(B.startWeights, key)) out[key] = B.startWeights[key];
      if (out[B.to] == null) out[B.to] = 0;
      for (key in out) if (Object.prototype.hasOwnProperty.call(out, key)) {
        out[key] += ((key === B.to ? 1 : 0) - out[key]) * w.to;
        if (out[key] < 0.000001) delete out[key]; else sum += out[key];
      }
      if (sum <= 0) { out[B.to] = 1; sum = 1; }
      for (key in out) if (Object.prototype.hasOwnProperty.call(out, key)) out[key] /= sum;
      B.weights = out;
      var lower = {}, upper = {}, k2;
      if (B.plan.layer === 'upper') lower[B.locomotion] = 1;
      else for (k2 in out) if (Object.prototype.hasOwnProperty.call(out, k2)) lower[k2] = out[k2];
      for (k2 in out) if (Object.prototype.hasOwnProperty.call(out, k2)) upper[k2] = out[k2];
      return {
        from: B.from, to: B.to, weights: out, lower: lower, upper: upper,
        fromWeight: out[B.from] || 0, toWeight: out[B.to] || 0,
        progress: w.progress, complete: w.complete, plan: B.plan, visualOnly: true
      };
    }
    function go(to, ctx) {
      ctx = ctx || {};
      var current = sample().weights, captured = {}, key;
      for (key in current) if (Object.prototype.hasOwnProperty.call(current, key)) captured[key] = current[key];
      B.from = dominantWeight(captured); B.to = normalizeTransitionState(to);
      if (ctx.locomotion) B.locomotion = normalizeTransitionState(ctx.locomotion);
      else if (isLocomotionState(B.to)) B.locomotion = B.to;
      else if (isLocomotionState(B.from)) B.locomotion = B.from;
      B.plan = transitionBlendFor(B.from, B.to, ctx);
      B.startWeights = captured; B.elapsed = 0; B.active = B.plan.duration > 0;
      if (!B.active) { B.startWeights = {}; B.startWeights[B.to] = 1; }
      return sample();
    }
    function step(dt) {
      B.elapsed += (typeof dt === 'number' && isFinite(dt) && dt > 0) ? Math.min(0.25, dt) : 0; // bad clock reads as the frozen frame
      var out = sample();
      if (out.complete && B.active) {
        B.active = false; B.startWeights = {}; B.startWeights[B.to] = 1; B.from = B.to;
        out = sample();
      }
      return out;
    }
    return {
      go: go, step: step, sample: sample,
      state: function () { return { from: B.from, to: B.to, locomotion: B.locomotion, active: B.active, plan: B.plan, visualOnly: true }; }
    };
  }

  // Pose interpolation helpers use shortest-path rotations. They operate on plain
  // angle maps or bone→[x,y,z,w] quaternion maps so a host or harness can apply the
  // same blend weights without this module depending on a renderer.
  function shortestAngleDelta(a, b) {
    var d = (finiteOr(b, 0) - finiteOr(a, 0)) % TAU;
    if (!isFinite(d)) d = ((finiteOr(b, 0) % TAU) - (finiteOr(a, 0) % TAU)) % TAU; // difference overflowed: reduce each side first
    if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU;
    return d;
  }
  function blendAngles(fromPose, toPose, k, out) {
    fromPose = fromPose || {}; toPose = toPose || {}; out = out || {}; k = smootherstep(k);
    var seen = {}, key;
    for (key in fromPose) if (Object.prototype.hasOwnProperty.call(fromPose, key)) seen[key] = true;
    for (key in toPose) if (Object.prototype.hasOwnProperty.call(toPose, key)) seen[key] = true;
    for (key in seen) if (Object.prototype.hasOwnProperty.call(seen, key)) {
      var a = finiteOr(fromPose[key], 0), b = toPose[key] == null ? a : finiteOr(toPose[key], 0);
      var base = a;
      if (Math.abs(base) > 1e6) { base = base % TAU; if (base > Math.PI) base -= TAU; else if (base < -Math.PI) base += TAU; } // huge finite angle wraps bounded; joint angles never reach 1e6 rad
      out[key] = base + shortestAngleDelta(a, b) * k;
    }
    return out;
  }
  function normalizeQuat(q) {
    q = q || [0, 0, 0, 1];
    var x = finiteOr(q[0], 0), y = finiteOr(q[1], 0), z = finiteOr(q[2], 0), w = q[3] == null ? 1 : finiteOr(q[3], 0);
    var len = Math.sqrt(x * x + y * y + z * z + w * w);
    if (len > 1e-9 && isFinite(len)) return [x / len, y / len, z / len, w / len];
    var m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z), Math.abs(w));
    if ((len === Infinity || len === 0) && m > 0 && isFinite(m)) { // squares overflowed/underflowed: scale first, direction preserved
      x /= m; y /= m; z /= m; w /= m;
      len = Math.sqrt(x * x + y * y + z * z + w * w);
      return [x / len, y / len, z / len, w / len];
    }
    return [0, 0, 0, 1];
  }
  function slerpQuat(a, b, k, out) {
    a = normalizeQuat(a); b = normalizeQuat(b); k = smootherstep(k); out = out || [0, 0, 0, 1];
    var dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], sign = 1;
    if (dot < 0) { sign = -1; dot = -dot; }
    if (dot > 0.9995) {
      for (var i = 0; i < 4; i++) out[i] = a[i] + (sign * b[i] - a[i]) * k;
      var n = normalizeQuat(out); for (var j = 0; j < 4; j++) out[j] = n[j];
      return out;
    }
    var theta = Math.acos(Math.min(1, dot)), sinTheta = Math.sin(theta);
    var wa = Math.sin((1 - k) * theta) / sinTheta, wb = Math.sin(k * theta) / sinTheta;
    for (var m = 0; m < 4; m++) out[m] = wa * a[m] + wb * sign * b[m];
    return out;
  }
  function blendPoseQuaternions(fromPose, toPose, k, out) {
    fromPose = fromPose || {}; toPose = toPose || {}; out = out || {};
    var seen = {}, key;
    for (key in fromPose) if (Object.prototype.hasOwnProperty.call(fromPose, key)) seen[key] = true;
    for (key in toPose) if (Object.prototype.hasOwnProperty.call(toPose, key)) seen[key] = true;
    for (key in seen) if (Object.prototype.hasOwnProperty.call(seen, key)) {
      out[key] = slerpQuat(fromPose[key] || toPose[key], toPose[key] || fromPose[key], k, out[key] || [0, 0, 0, 1]);
    }
    return out;
  }
  function posePop(fromPose, toPose) {
    fromPose = fromPose || {}; toPose = toPose || {};
    var maxDeg = 0, sumSq = 0, sum = 0, count = 0, worst = null, key;
    for (key in fromPose) if (Object.prototype.hasOwnProperty.call(fromPose, key) && toPose[key]) {
      var a = normalizeQuat(fromPose[key]), b = normalizeQuat(toPose[key]);
      var dot = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
      var deg = 2 * Math.acos(Math.min(1, dot)) * 180 / Math.PI;
      if (deg > maxDeg) { maxDeg = deg; worst = key; }
      sumSq += deg * deg; sum += deg; count++;
    }
    return {
      maxDeg: maxDeg, rmsDeg: count ? Math.sqrt(sumSq / count) : 0,
      meanDeg: count ? sum / count : 0, worstBone: worst, bones: count, visualOnly: true
    };
  }
  function phaseBlendFor(kind, phase) {
    if (kind === 'block') return transitionBlendFor('idle', phase === 'recover' ? 'idle' : 'block');
    if (kind === 'parry') return transitionBlendFor('idle', phase === 'recover' ? 'idle' : 'parry');
    if (kind === 'dodge') return transitionBlendFor('idle', 'dodge');
    if (kind === 'swim') return transitionBlendFor('idle', 'swim');
    if (kind === 'flip') return transitionBlendFor(phase === 'recover' ? 'flip' : 'idle', phase === 'recover' ? 'idle' : 'flip');
    if (phase === 'strike') return transitionBlendFor('windup', 'strike');
    if (phase === 'recover') return transitionBlendFor('strike', 'recover');
    return transitionBlendFor('idle', 'windup');
  }
  function moveTransitionFor(kind, phase) {
    if (kind === 'block') return { kind: 'block', weaponState: 'charge', read: 'guard rises, holds, then settles', transition: phase === 'recover' ? 'settle-out' : 'hold', blend: phaseBlendFor(kind, phase), visualOnly: true };
    if (kind === 'parry') return { kind: 'parry', weaponState: 'attack', read: 'counter flash snaps and releases', transition: 'snap', blend: phaseBlendFor(kind, phase), visualOnly: true };
    if (kind === 'dodge') return { kind: 'dodge', weaponState: 'drawn', read: 'trail peaks early and fades with the roll', transition: 'trail-fade', blend: phaseBlendFor(kind, phase), visualOnly: true };
    if (kind === 'swim') return { kind: 'swim', weaponState: 'attack', read: 'water strike keeps the shared contact read', transition: 'contact', blend: phaseBlendFor(kind, phase), visualOnly: true };
    if (kind === 'flip') return { kind: 'flip', weaponState: 'drawn', read: 'tuck turns, extends, then settles clean', transition: phase === 'recover' ? 'settle-out' : 'turn', blend: phaseBlendFor(kind, phase), visualOnly: true };
    var a = attackPhaseRead(phase);
    return { kind: 'attack', weaponState: a.weaponState, read: a.read, transition: a.transition, blend: phaseBlendFor(kind, phase), visualOnly: true };
  }

  // ── agent signature moves ──────────────────────────────────────────────────
  // Presentation identity per council agent. The host still owns contact frames
  // and numbers; these reads only name the telegraph, contact flash and recover
  // settle so agent attacks read distinct in staged and in-game frames.
  var AGENT_MOVES = {
    SHADDAI: { signature: 'source-stamp', telegraph: 'gold seal gathers overhead', contact: 'seal stamps the guard line', recover: 'robe settles, seal fades' },
    ZEROX: { signature: 'market-cut', telegraph: 'chart edge draws a rising line', contact: 'line breaks across the target', recover: 'ticker ticks back to guard' },
    ORACLE: { signature: 'omen-thread', telegraph: 'thread of light finds the weak seam', contact: 'thread snaps taut on arrival', recover: 'omens dim to a held guard' },
    NEXUS: { signature: 'arcade-combo', telegraph: 'combo pips light in sequence', contact: 'final pip flashes on contact', recover: 'combo meter cools to idle' },
    TURTLE: { signature: 'shell-guard', telegraph: 'shell rim brightens before the push', contact: 'rim meets the blow with a soft ring', recover: 'shell settles, feet plant' },
    QUILL: { signature: 'ink-lash', telegraph: 'ink ribbon coils behind the hand', contact: 'ribbon inks the strike path', recover: 'ink dries back to the nib' },
    PIKADON: { signature: 'refusal-gate', telegraph: 'gate bars light one by one', contact: 'gate slams the lane shut', recover: 'bars cool, gate stays posted' }
  };
  function agentMoveFor(agentId, phase, comboStep, opts) {
    var key = String(agentId || '').toUpperCase();
    var sig = AGENT_MOVES[key] || AGENT_MOVES.SHADDAI;
    var base = attackMoveFor(comboStep, opts || {});
    var ph = attackPhaseRead(phase);
    return {
      agent: AGENT_MOVES[key] ? key : 'SHADDAI', signature: sig.signature, baseMove: base.id,
      arcDir: base.arcDir, flourish: base.flourish, phase: ph.phase, weaponState: ph.weaponState,
      telegraph: sig.telegraph, contact: sig.contact, recover: sig.recover,
      read: ph.phase === 'windup' ? sig.telegraph : ph.phase === 'strike' ? sig.contact : ph.phase === 'recover' ? sig.recover : ph.read,
      transition: ph.transition, blend: phaseBlendFor('attack', phase), visualOnly: true
    };
  }
  function hitFeedbackFor(result) {
    result = result || {};
    var stop = finiteOr(result.stopMs, 0);
    var impactK = clamp01(stop / 120);
    if (result.parried) return { kind: 'parry', flashK: 1, shakeK: 0.25, healthPulseK: 0, read: 'counter flash snaps, no health pulse', visualOnly: true };
    if (result.dodged) return { kind: 'dodge', flashK: 0.35, shakeK: 0, healthPulseK: 0, read: 'trail passes through, no contact read', visualOnly: true };
    if (result.blocked) return { kind: 'block', flashK: 0.55, shakeK: Math.max(0.15, impactK * 0.5), healthPulseK: 0.35, read: 'guard ring holds and pulses once', visualOnly: true };
    if (result.applied) return { kind: result.killed ? 'kill' : 'hit', flashK: Math.max(0.45, impactK), shakeK: impactK, healthPulseK: 1, read: result.killed ? 'final flash, health bar empties clean' : 'contact flash with health-bar pulse', visualOnly: true };
    return { kind: 'none', flashK: 0, shakeK: 0, healthPulseK: 0, read: 'no contact read', visualOnly: true };
  }
  // Target reaction read: the body language that sells contact after the host has
  // already decided the outcome. Drives are unitless pose weights for the host/rig to
  // scale; t01 is the host's own reaction progress, so no reaction window is owned here.
  function reactionReadFor(result, t01) {
    result = result || {}; t01 = clamp01(t01);
    var pulse = t01 === 0 || t01 === 1 ? 0 : Math.sin(Math.PI * t01);
    var snap = t01 < 0.7 ? Math.sin(Math.PI * clamp01(t01 / 0.7)) : 0;
    var brace = clamp01(t01 / 0.18) * (1 - 0.35 * clamp01((t01 - 0.78) / 0.22));
    var fold = smootherstep(t01);
    var out = {
      kind: 'none', pose: 'no-reaction', t01: t01,
      flinchK: 0, braceK: 0, deflectK: 0, slipK: 0, foldK: 0,
      leanK: 0, twistK: 0, dipK: 0, sideK: 0,
      read: 'no target reaction', visualOnly: true
    };
    if (result.parried) {
      out.kind = 'parry'; out.pose = 'deflect-turn'; out.deflectK = snap;
      out.leanK = 0.22 * snap; out.twistK = 0.9 * snap; out.dipK = 0.05 * snap; out.sideK = 0.35 * snap;
      out.read = 'shoulders turn the blow aside';
    } else if (result.dodged) {
      out.kind = 'dodge'; out.pose = 'slip-past'; out.slipK = pulse;
      out.leanK = 0.18 * pulse; out.twistK = 0.3 * pulse; out.sideK = pulse;
      out.read = 'body slips past the line';
    } else if (result.blocked) {
      out.kind = 'block'; out.pose = 'brace-hold'; out.braceK = brace;
      out.leanK = -0.18 * brace; out.twistK = 0.08 * brace; out.dipK = 0.18 * brace;
      out.read = 'guard braces and holds its ground';
    } else if (result.applied && result.killed) {
      out.kind = 'kill'; out.pose = 'fold-down'; out.foldK = fold;
      out.leanK = 0.65 * fold; out.twistK = 0.25 * fold; out.dipK = fold;
      out.read = 'body folds down and stays down';
    } else if (result.applied) {
      out.kind = 'hit'; out.pose = 'flinch-back'; out.flinchK = pulse;
      out.leanK = 0.8 * pulse; out.twistK = 0.4 * pulse; out.dipK = 0.25 * pulse;
      out.read = 'torso flinches back, then recovers';
    }
    return out;
  }
  function lockOnRead(target) {
    target = target || {};
    var dist = finiteOr(target.distance, NaN);
    var locked = !!target.locked && isFinite(dist) && dist >= 0;
    return {
      locked: locked, ringK: locked ? clamp01(1 - dist / 40) : 0,
      bracket: locked ? 'corner-brackets' : 'none',
      read: locked ? 'brackets hold the target, health bar stays readable' : 'no lock read', visualOnly: true
    };
  }

  // ── swim move variety ──────────────────────────────────────────────────────
  // Layered on WorldSwimCombat.moveFor's base names; variety comes from speed and
  // combo step only. Every name resolves to the same host hit frame.
  function swimMoveFor(ctx) {
    ctx = ctx || {};
    var step = ctx.comboStep || 0, spd = +ctx.speedMps || 0;
    if (ctx.state === 'dive') return step >= 1 ? 'dive-spiral' : 'dive-strike';
    if (ctx.state === 'tread') return step >= 1 ? 'tread-cross' : 'tread-strike';
    return spd >= 1.2 ? 'surface-lunge' : 'surface-strike';
  }

  // ── flip state machine (host steps it; pose is presentation only) ─────────
  function create() {
    var F = { active: false, dir: 'back', t: 0, dur: 0.55, flips: 0 };
    function startFlip(dir, dur) {
      F.active = true; F.dir = FLIP_DIRS[dir] ? dir : 'back'; F.t = 0;
      F.dur = Math.min(5, Math.max(0.2, finitePositive(dur, 0.55))); F.flips++;
      return F.dir;
    }
    function stepFlip(dt) {
      if (!F.active) return flipPose(F.dir, 1);
      F.t += (typeof dt === 'number' && isFinite(dt) && dt > 0) ? Math.min(0.05, dt) : 0; // bad clock reads as the frozen frame
      var t01 = F.t / F.dur;
      if (t01 >= 1) { F.active = false; return flipPose(F.dir, 1); }
      return flipPose(F.dir, t01);
    }
    return { startFlip: startFlip, stepFlip: stepFlip, flipState: function () { return F; } };
  }

  root.WorldCombatMoves = {
    ATTACK_MOVES: ATTACK_MOVES, attackMoveFor: attackMoveFor,
    flipPose: flipPose, flipDirFor: flipDirFor, FLIP_DONE: FLIP_DONE,
    dodgeRead: dodgeRead, blockRead: blockRead, attackPhaseRead: attackPhaseRead, moveTransitionFor: moveTransitionFor, swimMoveFor: swimMoveFor,
    AGENT_MOVES: AGENT_MOVES, agentMoveFor: agentMoveFor, hitFeedbackFor: hitFeedbackFor, reactionReadFor: reactionReadFor, lockOnRead: lockOnRead,
    TRANSITION_STATES: TRANSITION_STATES, normalizeTransitionState: normalizeTransitionState,
    smootherstep: smootherstep, transitionBlendFor: transitionBlendFor, transitionWeightsAt: transitionWeightsAt,
    createTransitionBlender: createTransitionBlender, blendAngles: blendAngles,
    slerpQuat: slerpQuat, blendPoseQuaternions: blendPoseQuaternions, posePop: posePop,
    create: create
  };
})(typeof window !== 'undefined' ? window : globalThis);
