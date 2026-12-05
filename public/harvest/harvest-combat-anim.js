'use strict';
/* Shaddai harvest-combat-anim — original combat-animation timing + VFX recipe helpers.
 * Clean-room implementation of general combat-animation technique (phase timing on a
 * game clock, hit-stop on one shared clock, hits landing on arrival, layered impact
 * recipes). No third-party code, assets, or names. Pure data + math: no DOM, no Three.
 * Browser: window.SHarvestCombatAnim. Node: module.exports. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.SHarvestCombatAnim = api;
})(typeof window !== 'undefined' ? window : null, function () {

  const finiteNum = (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, finiteNum(v, lo)));
  const lerp = (a, b, t) => a + (b - a) * t;

  /* ---------- 1. Attack phase timing ----------
   * Every move is specified on the game clock: anticipation (startup/telegraph),
   * strike (active/contact window), recovery. Contact lands inside the active
   * window, never on the input click. */
  function makeMove(spec) {
    const s = spec || {};
    const startup = Math.max(0, finiteNum(s.startup, 0));
    const move = {
      id: String(s.id || 'move'),
      startup,                                      // anticipation seconds
      active: Math.max(0.001, finiteNum(s.active, 0.1)), // contact window seconds
      recovery: Math.max(0, finiteNum(s.recovery, 0)),
      contactAt: clamp(finiteNum(s.contactAt, 0.35), 0, 1), // fraction into active
      cancelFrom: clamp(finiteNum(s.cancelFrom, 1), 0, 1), // fraction of recovery where cancel opens
      travel: Math.max(0, finiteNum(s.travel, 0)),  // projectile/wave travel seconds (hit waits for arrival)
      hitStop: clamp(finiteNum(s.hitStop, 0.05), 0, 0.25),
      // A telegraph is the readable tail of anticipation, so it cannot claim
      // warning time before the move itself has begun.
      telegraph: Math.min(startup, Math.max(0, finiteNum(s.telegraph, 0)))
    };
    move.total = move.startup + move.active + move.recovery;
    move.contactTime = move.startup + move.active * move.contactAt;
    move.hitTime = move.contactTime + move.travel; // when the result may land
    return Object.freeze(move);
  }

  function phaseAt(move, t) {
    const time = finiteNum(t, -1);
    const EPS = 1e-9; // frame-boundary sums such as 0.2 + 0.1 drift by ~1e-17
    if (time < 0) return 'idle';
    if (time + EPS < move.startup) return 'startup';
    if (time + EPS < move.startup + move.active) return 'active';
    if (time + EPS < move.total) return 'recovery';
    return 'done';
  }
  function phaseProgress(move, t) {
    const time = finiteNum(t, -1);
    const p = phaseAt(move, time);
    if (p === 'startup') return clamp(move.startup ? time / move.startup : 1, 0, 1);
    if (p === 'active') return clamp((time - move.startup) / move.active, 0, 1);
    if (p === 'recovery') return clamp((time - move.startup - move.active) / (move.recovery || 1), 0, 1);
    return p === 'done' ? 1 : 0;
  }
  function canCancel(move, t) { // cancel window opens late in recovery, never during active
    return phaseAt(move, t) === 'recovery' && phaseProgress(move, t) >= move.cancelFrom;
  }
  function isTelegraphing(move, t) { // enemy warning readable before the strike
    const time = finiteNum(t, -1);
    return move.telegraph > 0 && time >= move.startup - move.telegraph && time < move.startup + move.active;
  }

  /* Anticipation/strike easing: wind-up eases out (slow settle into the chamber),
   * strike eases in hard (fast arrival), recovery eases out (follow-through keeps
   * moving, never a frozen straight-arm hold). */
  const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const easeInCubic = (t) => Math.pow(clamp(t, 0, 1), 3);
  const easeInOut = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  function swingAmount(move, t) { // 0 = chambered, 1 = full extension; follow-through overshoots then settles
    const p = phaseAt(move, t);
    if (p === 'startup') return -0.25 * easeOutCubic(phaseProgress(move, t));       // pull back into anticipation
    if (p === 'active') return lerp(-0.25, 1, easeInCubic(phaseProgress(move, t))); // strike accelerates
    if (p === 'recovery') { const r = phaseProgress(move, t); return lerp(1, 0, easeInOut(r)) + 0.08 * Math.sin(r * Math.PI); } // carry past, rebound
    return 0;
  }

  /* Kinetic chain: hips lead, chest follows, arm last. Returns per-link delays
   * (seconds) so a rig driver can offset bone layers instead of moving as one block. */
  function kineticChain(move) {
    const lead = Math.min(0.09, move.startup * 0.35);
    return Object.freeze({ hips: 0, chest: lead * 0.5, arm: lead, weapon: lead * 1.4 });
  }

  /* ---------- 2. One shared combat clock (hit-stop freezes every layer) ----------
   * A single clock drives animation, VFX and reactions so a hit-stop hold stops
   * sparks, trails and bodies together — layers never drift apart. */
  function makeClock() {
    let time = 0, holdRemaining = 0, scale = 1, rampTo = null;
    return {
      now: () => time,
      hitStop(dur) { holdRemaining = Math.max(holdRemaining, clamp(finiteNum(dur, 0), 0, 0.3)); },
      setScale(s) { scale = clamp(finiteNum(s, 1), 0.05, 2); rampTo = null; },
      rampScale(target, seconds) {
        rampTo = {
          from: scale,
          to: clamp(finiteNum(target, 1), 0.05, 2),
          dur: Math.max(0.01, finiteNum(seconds, 0.2)),
          t: 0
        };
      },
      tick(dtReal) {
        let realDt = Math.max(0, finiteNum(dtReal, 0));
        if (holdRemaining > 0) {
          // Hit-stop is measured in real time. Combat time stays still, but
          // the hold itself must count down or the clock would freeze forever.
          const held = Math.min(holdRemaining, realDt);
          holdRemaining -= held;
          realDt -= held;
          if (realDt <= 0) return 0;
        }
        if (rampTo) {
          rampTo.t += realDt;
          scale = lerp(rampTo.from, rampTo.to, clamp(rampTo.t / rampTo.dur, 0, 1));
          if (rampTo.t >= rampTo.dur) rampTo = null;
        }
        const dt = realDt * scale;
        time += dt;
        return dt;
      },
      get frozen() { return holdRemaining > 0; },
      get scale() { return scale; }
    };
  }

  /* ---------- 3. Hits land on arrival, staggered along the arc ----------
   * scheduleHits returns absolute hit times: contact + travel + per-target stagger
   * along the measured sweep, so a wave/arc never resolves everything on one frame. */
  function scheduleHits(move, startTime, targets) {
    const start = finiteNum(startTime, 0);
    const list = (targets || []).filter((tg) => tg && tg.id != null)
      .slice()
      .sort((a, b) => finiteNum(a.arc, 0) - finiteNum(b.arc, 0));
    return list.map((tg) => ({
      id: tg.id,
      contactId: move.id + ':' + String(tg.id) + ':' + start,
      at: start + move.hitTime + clamp(finiteNum(tg.arc, 0), 0, 1) * move.active * 0.8,
      reaction: tg.reaction || 'recoil'
    }));
  }
  function dueHits(schedule, t) {
    const time = finiteNum(t, -Infinity);
    return (schedule || []).filter((h) => h && time >= h.at);
  }
  function takeDueHits(schedule, t) {
    const time = finiteNum(t, -Infinity);
    const due = [], pending = [];
    (schedule || []).forEach((h) => {
      if (!h) return;
      (time >= h.at ? due : pending).push(h);
    });
    return { due, pending };
  }

  /* ---------- 4. Layered VFX recipes (data only; renderer consumes) ----------
   * Impact stack, in draw order: telegraph -> trail/ribbon -> hot core -> debris ->
   * low dust -> ground mark -> light -> target reaction. Rules baked in:
   *  - light sits beside/above the effect, never inside the body, never a detached pool
   *  - smoke/dark layers use premultiplied 'over', never additive
   *  - no flat white disc hiding the target; core stays small and hot
   *  - trails are camera-facing ribbons sampled along motion, width grows with path
   *  - every recipe carries a particle/draw budget so polish cannot blow the frame */
  const ELEMENTS = {
    fire:  { core: [1, 0.85, 0.5], mid: [1, 0.45, 0.12], edge: [0.55, 0.12, 0.03], smoke: [0.08, 0.07, 0.07], mark: 'scorch',   light: [1, 0.55, 0.25], note: 'temperature ramp: white-hot core slightly above fuel, deep red tips; advect noise upward with buoyancy, never scroll a texture' },
    ice:   { core: [0.9, 0.98, 1], mid: [0.55, 0.8, 1], edge: [0.2, 0.45, 0.8], smoke: [0.75, 0.85, 0.95], mark: 'frost',    light: [0.7, 0.85, 1], note: 'frost grows by arrival time (reveal a baked growth field), never re-rolled per frame; glints small (1.5-3px) on lit crests only' },
    bolt:  { core: [1, 1, 1], mid: [0.75, 0.85, 1], edge: [0.35, 0.45, 1], smoke: [0.05, 0.05, 0.08], mark: 'scorch',   light: [0.8, 0.85, 1], note: 'channel grows from origin in 30-90ms then flares on connect; re-roll at fixed Hz, hold shape a few ticks, fade via afterglow' },
    water: { core: [0.95, 1, 1], mid: [0.6, 0.85, 0.95], edge: [0.25, 0.5, 0.7], smoke: [0.8, 0.9, 0.95], mark: 'wet',      light: [0.75, 0.9, 1], note: 'clear water takes colour only from path length; silver rims + sharp highlights carry it, never a teal fill; never scroll noise on the surface' },
    arcane:{ core: [1, 0.9, 1], mid: [0.75, 0.5, 1], edge: [0.4, 0.2, 0.8], smoke: [0.12, 0.08, 0.18], mark: 'rune',     light: [0.8, 0.6, 1], note: 'generic Shaddai default; gradient-map painted textures to this palette before shipping' }
  };

  function vfxRecipe(element, kind) {
    const el = ELEMENTS[element] || ELEMENTS.arcane;
    const k = ['cast', 'projectile', 'melee', 'impact'].includes(kind) ? kind : 'impact';
    const rgb = (c) => Object.freeze(c.slice());
    const layers = [];
    if (k === 'cast' || k === 'projectile') layers.push({ name: 'telegraph', blend: 'additive', life: 0.35, budget: 8, note: 'readable gather/warning before release; light ~1m out toward caster, never inside the body' });
    if (k === 'projectile' || k === 'melee') layers.push({ name: 'trail', blend: 'additive', life: 0.3, budget: 24, note: 'camera-facing ribbon sampled along the motion path; width grows with path drawn, soft across width; a thin uniform line reads as a debug line' });
    layers.push({ name: 'core', blend: 'additive', life: 0.12, budget: 12, color: rgb(el.core), note: 'small hot core; never a big white disc hiding the target' });
    layers.push({ name: 'debris', blend: 'additive', life: 0.6, budget: 60, color: rgb(el.mid), note: 'flung outward, falls under gravity; short dashes, head brighter than tail' });
    layers.push({ name: 'dust', blend: 'over', life: 0.9, budget: 20, color: rgb(el.smoke), note: 'low and dark, premultiplied over — additive dark reads as grey haze' });
    layers.push({ name: 'mark', blend: 'over', life: 4, budget: 2, mark: el.mark, note: 'ground mark left behind that cools/fades; gradient-mapped to palette' });
    layers.push({ name: 'light', blend: 'light', life: 0.25, budget: 1, color: rgb(el.light), note: 'on the object or beside the body; too bright bleaches the target' });
    layers.push({ name: 'reaction', blend: 'anim', life: 0.4, budget: 0, note: 'recoil/buckle/knock-back on the target, fired at hit arrival — half the read; status labels alone score low' });
    layers.forEach((layer) => Object.freeze(layer));
    const totalBudget = layers.reduce((n, l) => n + l.budget, 0);
    const palette = Object.freeze({
      core: rgb(el.core), mid: rgb(el.mid), edge: rgb(el.edge),
      smoke: rgb(el.smoke), mark: el.mark, light: rgb(el.light), note: el.note
    });
    return Object.freeze({ element: ELEMENTS[element] ? element : 'arcane', kind: k, palette, layers: Object.freeze(layers), totalBudget, flashLimitPerSec: 3 });
  }

  /* ---------- 5. Skill-polish audit (readability bar, deterministic) ----------
   * Scores a skill spec 0..10 on the readability criteria that can be measured
   * without footage: own schedule, hit lands on arrival, telegraph present for
   * enemy moves, reaction present, budget sane, no borrowed schedule. */
  function auditSkill(spec) {
    const s = spec || {};
    const move = makeMove(s.move || {});
    const recipe = s.recipe || vfxRecipe(s.element, s.kind);
    const checks = [];
    const add = (name, ok, weight, fix) => checks.push({ name, ok: !!ok, weight, fix: ok ? null : fix });
    add('own-schedule', s.ownSchedule !== false && !s.borrowedFrom && move.total > 0, 2, 'give the skill its own startup/active/recovery; a borrowed schedule cannot have its own body');
    const needsTravel = s.kind === 'projectile' || s.kind === 'wave';
    add('hit-on-arrival', move.hitTime >= move.contactTime && (!needsTravel || move.travel > 0) && (move.travel === 0 || move.hitTime > move.contactTime), 2, 'the result must land when the blow/missile/wave arrives, never on the click');
    add('contact-in-active', move.contactTime >= move.startup && move.contactTime <= move.startup + move.active, 1.5, 'contact must sit inside the active window');
    add('telegraph', !s.enemy || move.telegraph >= 0.25, 1.5, 'enemy moves need a readable telegraph (>=0.25s) at normal camera distance');
    add('reaction', (recipe.layers || []).some((l) => l && l.name === 'reaction'), 1.5, 'add a target reaction (recoil/buckle/knock-back); labels alone do not read');
    add('budget', recipe.totalBudget <= 160, 1, 'trim particle/draw budget; polish must respect the frame budget');
    add('flash-safe', recipe.flashLimitPerSec <= 3, 0.5, 'cap impact flashes at 3 per second');
    const max = checks.reduce((n, c) => n + c.weight, 0);
    const got = checks.reduce((n, c) => n + (c.ok ? c.weight : 0), 0);
    return { score: Math.round((got / max) * 100) / 10, checks, fixes: checks.filter((c) => !c.ok).map((c) => c.fix) };
  }

  /* ---------- 6. Rig-safety guardrails (cross-feed from rigging lane) ----------
   * Numeric limits a pose/key driver can clamp against so strikes never wring or
   * lock a limb. Values are general animation-safety ranges, applied as clamps. */
  const RIG_LIMITS = Object.freeze({
    elbowFlexDeg: [10, 152], strikingElbowMinDeg: 20, wristBendDeg: 50, wristRollDeg: 45,
    forearmRollDeg: 52, upperArmRollDeg: 52, raiseDeg: 105, contactReachMin: 0.6,
    bladeOffForearmDeg: [25, 115]
  });
  function clampPose(pose) {
    const p = pose || {};
    const out = Object.assign({}, p); const flags = [];
    const range = (key, lo, hi, label) => {
      if (p[key] == null) return;
      const value = finiteNum(p[key], NaN);
      if (!Number.isFinite(value) || value < lo || value > hi) {
        flags.push(label);
        out[key] = clamp(value, lo, hi);
      }
    };
    range('elbowFlexDeg', RIG_LIMITS.elbowFlexDeg[0], RIG_LIMITS.elbowFlexDeg[1], 'elbow-flex');
    range('wristBendDeg', 0, RIG_LIMITS.wristBendDeg, 'wrist-bend');
    range('wristRollDeg', -RIG_LIMITS.wristRollDeg, RIG_LIMITS.wristRollDeg, 'wrist-roll');
    range('forearmRollDeg', -RIG_LIMITS.forearmRollDeg, RIG_LIMITS.forearmRollDeg, 'forearm-roll');
    range('upperArmRollDeg', -RIG_LIMITS.upperArmRollDeg, RIG_LIMITS.upperArmRollDeg, 'upper-arm-roll');
    range('raiseDeg', 0, RIG_LIMITS.raiseDeg, 'raise');
    range('bladeOffForearmDeg', RIG_LIMITS.bladeOffForearmDeg[0], RIG_LIMITS.bladeOffForearmDeg[1], 'blade-cone');
    range('contactReach', RIG_LIMITS.contactReachMin, 1, 'contact-reach');
    const progress = finiteNum(p.phaseProgress, NaN);
    if (p.striking && Number.isFinite(progress) && progress >= 0.1 && progress <= 0.9 &&
        finiteNum(out.elbowFlexDeg, Infinity) < RIG_LIMITS.strikingElbowMinDeg) {
      flags.push('striking-elbow');
      out.elbowFlexDeg = RIG_LIMITS.strikingElbowMinDeg;
    }
    return { pose: out, flags };
  }

  return { makeMove, phaseAt, phaseProgress, canCancel, isTelegraphing, swingAmount, kineticChain,
    makeClock, scheduleHits, dueHits, takeDueHits, vfxRecipe, auditSkill, clampPose, RIG_LIMITS, ELEMENTS,
    easeOutCubic, easeInCubic, easeInOut };
});
