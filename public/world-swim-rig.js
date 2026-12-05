/* world-swim-rig.js — SWIMMING RIGGING (2026-11-28, owner: "We need swimming rigging as well").
 *
 * Procedural swim pose layered on top of whatever clip the mixer is playing, so every
 * rigged body (player avatar in any council/forged body, companion bots) swims the same way:
 *   - treading water   (speed ~0): upright, head above water, sculling arms, bicycle legs
 *   - surface swim     (moving):   freestyle stroke cycle (alternating arms), flutter kick,
 *                                  body pitched forward, slight spine roll
 *   - dive / underwater:           both arms sweep together, legs kick together, head down
 *
 *   WorldSwimRig.poseAt({ time, speedMps, swimming, diving, underwater }) -> pose (pure math, testable)
 *   WorldSwimRig.apply(model, pose)        discover + cache bones on a model, apply pose deltas
 *   WorldSwimRig.applyToBones(bones, pose) bones = { larm, rarm, lforearm, rforearm, lleg, rleg, lfoot, rfoot, spine, hips, head }
 *   WorldSwimRig.applyToParts(parts, pose) code-built bodies with pivot parts { armL, armR, legL, legR, ... }
 *
 * Deltas are applied as local quaternion multiplies AFTER the mixer has posed the skeleton,
 * so they never accumulate. Locomotion/buoyancy stay with world-player-controller.js
 * (swim handoff, 2.5 m/s) and world-survival.js (dive/breath); this module is the rig only.
 */
(function (root) {
  'use strict';
  var TUNE = {
    treadMaxMps: 0.35,        // below this the body treads water instead of stroking
    strokeHz: 0.85,           // freestyle cycle rate at full swim speed
    treadHz: 0.55,            // sculling rate while treading
    kickHz: 1.7,              // flutter-kick rate
    surfacePitch: 0.95,       // rad, body pitch while surface swimming
    treadPitch: 0.16,         // rad, near-upright while treading (head above water)
    divePitch: 1.25,          // rad, body pitch while diving/underwater
    bobM: 0.06                // vertical bob amplitude while treading (metres)
  };
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smooth(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  function poseAt(o) {
    o = o || {};
    var t = +o.time || 0, sp = Math.max(0, +o.speedMps || 0);
    var pose = {
      active: false, state: 'dry', phase: 0, stroke: 0, breath: 0,
      rootPitch: 0, rootRoll: 0, bobM: 0,
      armL: [0, 0, 0], armR: [0, 0, 0], foreL: [0, 0, 0], foreR: [0, 0, 0],
      legL: [0, 0, 0], legR: [0, 0, 0], shinL: [0, 0, 0], shinR: [0, 0, 0],
      spine: [0, 0, 0], head: [0, 0, 0]
    };
    if (!o.swimming) return pose;
    pose.active = true;
    var diving = !!(o.diving || o.underwater);
    var moveK = smooth(TUNE.treadMaxMps, 1.6, sp);           // 0 treading -> 1 full stroke
    var ph = t * Math.PI * 2 * (TUNE.treadHz + (TUNE.strokeHz - TUNE.treadHz) * moveK);
    var kick = t * Math.PI * 2 * TUNE.kickHz;
    pose.phase = ph;
    if (diving) {
      pose.state = 'dive';
      pose.rootPitch = TUNE.divePitch;
      pose.rootRoll = Math.sin(ph * 0.7) * 0.03;
      pose.bobM = Math.sin(ph * 0.7) * 0.015;
      pose.stroke = 0.5 + 0.5 * Math.sin(ph * 0.7);
      var sweep = Math.sin(ph * 0.7);
      pose.armL = [-0.9 + sweep * 0.85, 0, 0.35]; pose.armR = [-0.9 + sweep * 0.85, 0, -0.35];   // both arms sweep together
      pose.foreL = [0.35 + Math.max(0, sweep) * 0.3, 0, 0]; pose.foreR = [0.35 + Math.max(0, sweep) * 0.3, 0, 0];
      var dk = Math.sin(kick * 0.6);
      pose.legL = [dk * 0.45, 0, 0.04]; pose.legR = [dk * 0.45, 0, -0.04];                        // dolphin kick, legs together
      pose.shinL = [Math.max(0, dk) * 0.4, 0, 0]; pose.shinR = [Math.max(0, dk) * 0.4, 0, 0];
      pose.spine = [0.22 + Math.sin(ph * 0.7) * 0.08, 0, 0];
      pose.head = [0.35, 0, 0];                                                                     // head down into the dive
      return pose;
    }
    pose.state = moveK < 0.5 ? 'tread' : 'surface';
    pose.rootPitch = TUNE.treadPitch + (TUNE.surfacePitch - TUNE.treadPitch) * moveK;
    pose.rootRoll = Math.sin(ph) * 0.12 * moveK;
    pose.stroke = 0.5 + 0.5 * Math.sin(ph);
    pose.breath = Math.sin(ph) * moveK;   // head-turn cue rides the stroke cycle
    pose.bobM = Math.sin(t * Math.PI * 2 * 0.5) * TUNE.bobM * (1 - moveK) + Math.sin(ph * 2) * 0.04 * moveK;   // surface bob locks to the stroke
    var sL = Math.sin(ph), sR = Math.sin(ph + Math.PI);
    // arms: treading scull (small, out to the sides) blends into freestyle (big alternating circles)
    pose.armL = [sL * (0.25 + 0.95 * moveK) - 0.35 * moveK, 0, 0.55 * (1 - moveK) + 0.12];
    pose.armR = [sR * (0.25 + 0.95 * moveK) - 0.35 * moveK, 0, -0.55 * (1 - moveK) - 0.12];
    pose.foreL = [0.3 + Math.max(0, sL) * (0.25 + 0.55 * moveK), 0, 0];
    pose.foreR = [0.3 + Math.max(0, sR) * (0.25 + 0.55 * moveK), 0, 0];
    // legs: treading bicycle (slow, bent) blends into flutter kick (fast, opposite)
    var bk = Math.sin(ph * 0.8), fk = Math.sin(kick);
    pose.legL = [bk * 0.35 * (1 - moveK) + fk * 0.5 * moveK, 0, 0.05];
    pose.legR = [-bk * 0.35 * (1 - moveK) - fk * 0.5 * moveK, 0, -0.05];
    pose.shinL = [(0.45 + Math.max(0, bk) * 0.4) * (1 - moveK) + Math.max(0, fk) * 0.35 * moveK, 0, 0];
    pose.shinR = [(0.45 + Math.max(0, -bk) * 0.4) * (1 - moveK) + Math.max(0, -fk) * 0.35 * moveK, 0, 0];
    pose.spine = [0.10 * moveK, Math.sin(ph) * 0.07 * moveK, Math.sin(ph) * 0.03 * moveK];
    pose.head = [-0.28 * (1 - moveK) - 0.05, pose.breath * 0.28, pose.breath * 0.06];   // chin up while treading; surface breath turn reads at a glance
    return pose;
  }

  // ── bone discovery (same naming rules as world-main _discoverPlayerBones, + head/neck) ──
  function discoverBones(model) {
    var b = {};
    if (!model || !model.traverse) return b;
    model.traverse(function (obj) {
      var n = String(obj.name || '').toLowerCase();
      if (!b.rarm && /right.*(arm|upperarm|shoulder)/.test(n) && !/fore/.test(n)) b.rarm = obj;
      if (!b.larm && /left.*(arm|upperarm|shoulder)/.test(n) && !/fore/.test(n)) b.larm = obj;
      if (!b.rforearm && /right.*(fore|lowerarm|elbow)/.test(n)) b.rforearm = obj;
      if (!b.lforearm && /left.*(fore|lowerarm|elbow)/.test(n)) b.lforearm = obj;
      if (!b.rleg && /right.*(upleg|thigh)/.test(n)) b.rleg = obj;
      if (!b.lleg && /left.*(upleg|thigh)/.test(n)) b.lleg = obj;
      if (!b.rfoot && /right.*(leg$|knee|shin|lowerleg)/.test(n)) b.rfoot = obj;
      if (!b.lfoot && /left.*(leg$|knee|shin|lowerleg)/.test(n)) b.lfoot = obj;
      if (!b.spine && /spine[12]?$/.test(n)) b.spine = obj;
      if (!b.hips && /(hips?|pelvis)/.test(n)) b.hips = obj;
      if (!b.head && /(^|[^a-z])head$/.test(n)) b.head = obj;
    });
    return b;
  }
  var cache = {};   // model.uuid -> bones
  function bonesFor(model) {
    if (!model) return {};
    var id = model.uuid || 'anon';
    if (!cache[id]) cache[id] = discoverBones(model);
    return cache[id];
  }

  // apply one euler delta to a bone/pivot without accumulating (mixer resets bones each frame;
  // for plain pivots the caller re-poses from rest, so direct rotation set is used there instead)
  function delta(obj, e) {
    if (!obj || !e) return;
    if (obj.quaternion && obj.isBone) {
      var q = delta._q || (delta._q = new obj.quaternion.constructor());
      var eu = delta._e || (delta._e = { x: 0, y: 0, z: 0, order: 'XYZ' });
      eu.x = e[0]; eu.y = e[1]; eu.z = e[2];
      if (q.setFromEuler) { q.setFromEuler(eu); obj.quaternion.multiply(q); }
      else if (obj.rotation) { obj.rotation.x += e[0]; obj.rotation.y += e[1]; obj.rotation.z += e[2]; }
    } else if (obj.rotation) {
      obj.rotation.x = e[0]; obj.rotation.y = e[1]; obj.rotation.z = e[2];
    }
  }
  function applyToBones(b, pose) {
    if (!b || !pose || !pose.active) return false;
    delta(b.larm, pose.armL); delta(b.rarm, pose.armR);
    delta(b.lforearm, pose.foreL); delta(b.rforearm, pose.foreR);
    delta(b.lleg, pose.legL); delta(b.rleg, pose.legR);
    delta(b.lfoot, pose.shinL); delta(b.rfoot, pose.shinR);
    delta(b.spine, pose.spine); delta(b.head, pose.head);
    return true;
  }
  function apply(model, pose) { return applyToBones(bonesFor(model), pose); }
  function applyToParts(p, pose) {
    if (!p || !pose || !pose.active) return false;
    delta(p.armL, pose.armL); delta(p.armR, pose.armR);
    delta(p.foreL, pose.foreL); delta(p.foreR, pose.foreR);
    delta(p.legL, pose.legL); delta(p.legR, pose.legR);
    delta(p.shinL, pose.shinL); delta(p.shinR, pose.shinR);
    return true;
  }

  root.WorldSwimRig = { TUNE: TUNE, poseAt: poseAt, discoverBones: discoverBones, bonesFor: bonesFor, applyToBones: applyToBones, apply: apply, applyToParts: applyToParts };
})(typeof window !== 'undefined' ? window : globalThis);
