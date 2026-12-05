/* world-rigkit.js — original rig/animation helpers for realm characters.
 * Techniques: contract-first actor packages, canonical action roles, socket-bound
 * equipment, shoulder-relative hand targets with arc interpolation, kinetic-chain
 * key design (hips -> chest -> arm), and measurable rig QA gates.
 */
(function (root) {
  'use strict';
  var ACTION_ROLES = ['idle', 'walk', 'run', 'primary-attack', 'hit', 'dodge', 'death'];
  var EQUIP_SLOTS = ['headgear', 'vestment', 'gloves', 'leggings', 'boots', 'main-hand', 'offhand', 'back'];
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function vec(x, y, z) { return { x: x || 0, y: y || 0, z: z || 0 }; }
  function add(a, b) { return vec(a.x + b.x, a.y + b.y, a.z + b.z); }
  function sub(a, b) { return vec(a.x - b.x, a.y - b.y, a.z - b.z); }
  function scale(a, s) { return vec(a.x * s, a.y * s, a.z * s); }
  function len(a) { return Math.hypot(a.x, a.y, a.z); }
  function norm(a) { var l = len(a) || 1; return scale(a, 1 / l); }
  function cross(a, b) { return vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }

  // Contract check: every required action role + equipment slot must be declared;
  // unsupported slots are named, never silently omitted.
  function actorContract(spec) {
    spec = spec || {};
    var actions = spec.actions || {}, slots = spec.slots || {};
    var missingActions = ACTION_ROLES.filter(function (r) { return !actions[r]; });
    var undeclaredSlots = EQUIP_SLOTS.filter(function (s) { return !(s in slots); });
    var unsupportedSlots = EQUIP_SLOTS.filter(function (s) { return slots[s] === 'unsupported'; });
    return {
      ok: missingActions.length === 0 && undeclaredSlots.length === 0,
      missingActions: missingActions,
      undeclaredSlots: undeclaredSlots,
      unsupportedSlots: unsupportedSlots,
      sockets: spec.sockets || {}
    };
  }

  // Two-bone arm solve from directions: pick upper-arm dir u and forearm dir f,
  // derive elbow/hand targets; flags elbow crush (forearm folding back on upper arm).
  function armKey(shoulder, upperLen, foreLen, u, f) {
    var un = norm(u), fn = norm(f);
    var elbow = add(shoulder, scale(un, upperLen));
    var hand = add(elbow, scale(fn, foreLen));
    var dot = un.x * fn.x + un.y * fn.y + un.z * fn.z;
    return { elbow: elbow, hand: hand, elbowCrush: dot < -0.55, straight: dot > 0.985, bendDeg: Math.acos(clamp(dot, -1, 1)) * 180 / Math.PI };
  }

  // Shoulder-relative hand path with arc lift so the elbow never folds shut mid-blend.
  function handArc(from, to, t, lift) {
    var p = vec(lerp(from.x, to.x, t), lerp(from.y, to.y, t), lerp(from.z, to.z, t));
    p.y += Math.sin(t * Math.PI) * (lift || 0.06);
    return p;
  }

  // Kinetic chain: hips lead, chest follows, arm last. Returns phase offsets (seconds).
  function kineticChain(lead) {
    lead = lead == null ? 0.07 : lead;
    return { hips: 0, chest: lead, arm: lead * 2, weapon: lead * 2.6 };
  }

  // Rig QA gates measured from landmark positions (metres). Fails closed with named faults.
  function rigQA(lm) {
    lm = lm || {};
    var faults = [];
    function need(name) { if (!lm[name]) faults.push('missing-landmark:' + name); }
    ['hip', 'chest', 'head', 'handL', 'handR', 'footL', 'footR'].forEach(need);
    if (lm.footL && Math.abs(lm.footL.y) > 0.03) faults.push('footL-off-floor');
    if (lm.footR && Math.abs(lm.footR.y) > 0.03) faults.push('footR-off-floor');
    if (lm.hip && lm.head && lm.head.y <= lm.hip.y) faults.push('head-below-hip');
    if (lm.handL && lm.hip && len(sub(lm.handL, lm.hip)) < 0.08) faults.push('handL-inside-body');
    if (lm.handR && lm.hip && len(sub(lm.handR, lm.hip)) < 0.08) faults.push('handR-inside-body');
    return { ok: faults.length === 0, faults: faults };
  }

  // Attack phase windows from hit times: windup ends at first strike window,
  // strike ends at contact, recovery follows. Mirrors measurable combat timing.
  function attackWindows(duration, hitTimes) {
    var hits = (hitTimes || []).slice().sort(function (a, b) { return a - b; });
    var windows = [], prev = 0;
    hits.forEach(function (h) {
      var start = h - Math.min(0.16, (h - prev) / 2);
      windows.push({ windupStart: prev, strikeStart: start, contact: h, recoverEnd: Math.min(duration, h + 0.06) });
      prev = h;
    });
    return { duration: duration, windows: windows, recovery: hits.length ? Math.max(0, duration - hits[hits.length - 1]) : duration };
  }

  root.WorldRigKit = { ACTION_ROLES: ACTION_ROLES, EQUIP_SLOTS: EQUIP_SLOTS, actorContract: actorContract, armKey: armKey, handArc: handArc, kineticChain: kineticChain, rigQA: rigQA, attackWindows: attackWindows, _vec: { vec: vec, norm: norm, cross: cross } };
})(typeof window !== 'undefined' ? window : globalThis);
