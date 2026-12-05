/* world-combat-moves tests (2026-11-30): presentation-only move reads.
 * Balance guard: no spec carries damage/HP/timing fields; dodge CFG untouched. */
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
global.window = globalThis;
require(path.join(__dirname, '../../public/world-combat-moves.js'));
require(path.join(__dirname, '../../public/world-dodge.js'));
const CM = globalThis.WorldCombatMoves, D = globalThis.WorldDodge;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// attacks: combo identity + alternating arcs, heavy/airborne reads
ok(CM.attackMoveFor(0).id === 'slash-open' && CM.attackMoveFor(0).arcDir === 1, 'step0 opens right');
ok(CM.attackMoveFor(1).id === 'slash-mirror' && CM.attackMoveFor(1).arcDir === -1, 'step1 mirrors');
ok(CM.attackMoveFor(2).id === 'spin-finisher' && CM.attackMoveFor(3).id === 'spin-finisher', 'step2+ finisher');
ok(CM.attackMoveFor(0, { heavy: true }).id === 'heavy-cleave', 'heavy read');
ok(CM.attackMoveFor(0, { airborne: true }).id === 'dive-cleave', 'airborne read');
ok(CM.attackMoveFor(0).visualOnly === true, 'attack spec visualOnly');

// flips: rotation completes before touchdown, clean landing at t=1
for (const dir of ['front', 'back', 'left', 'right']) {
  const mid = CM.flipPose(dir, 0.5), done = CM.flipPose(dir, CM.FLIP_DONE), end = CM.flipPose(dir, 1);
  ok(Math.abs(mid.rotX) + Math.abs(mid.rotZ) > 1, dir + ' rotates mid-flip');
  ok(Math.abs(Math.abs(done.rotX) + Math.abs(done.rotZ) - Math.PI * 2) < 1e-9, dir + ' full rotation by FLIP_DONE');
  ok(Math.abs(end.rotX % (Math.PI * 2)) < 1e-9 && Math.abs(end.rotZ % (Math.PI * 2)) < 1e-9 && end.landed, dir + ' clean landing');
  ok(CM.flipPose(dir, 0.9).settle > 0 && end.settle === 0, dir + ' settle absorbs then releases');
}
ok(CM.flipDirFor({ left: true }) === 'left' && CM.flipDirFor({ back: true }) === 'back' && CM.flipDirFor({}) === 'front', 'flip dir from input');
const fc = CM.create(); fc.startFlip('front', 0.5);
let last = null; for (let i = 0; i < 20; i++) last = fc.stepFlip(0.05);
ok(last.landed && fc.flipState().active === false, 'flip machine lands and stops');

// dodge read: i-frame band read from state, CFG never moved
const cfgBefore = JSON.stringify(D.CFG);
const mid = CM.dodgeRead({ rolling: true, invulnerable: true, t: 0.2, cooldownLeft: 0.7 }, D.CFG);
ok(mid.iframe && mid.iframeK > 0.5 && mid.ringK === mid.iframeK, 'mid-window i-frame read');
ok(CM.dodgeRead({ rolling: true, invulnerable: false, t: 0.48 }, D.CFG).iframeK === 0, 'past window reads unprotected');
ok(CM.dodgeRead({ rolling: false }, D.CFG).trailK === 0, 'idle dodge reads nothing');
ok(JSON.stringify(D.CFG) === cfgBefore, 'dodge CFG untouched');

// block/parry reads
ok(CM.blockRead('block').holdK === 1 && CM.blockRead('parry').snapK === 1, 'block holds, parry snaps');

// phase / transition reads: windup telegraphs, strike contacts, recover settles
ok(CM.attackPhaseRead('windup').weaponState === 'charge' && CM.attackPhaseRead('windup').transition === 'charge-in', 'windup charges');
ok(CM.attackPhaseRead('strike').weaponState === 'attack' && CM.attackPhaseRead('strike').transition === 'contact', 'strike contacts');
ok(CM.attackPhaseRead('recover').weaponState === 'drawn' && CM.attackPhaseRead('recover').transition === 'settle-out', 'recover settles');
ok(CM.moveTransitionFor('block', 'strike').transition === 'hold' && CM.moveTransitionFor('parry', 'strike').transition === 'snap', 'block holds, parry snaps');
ok(CM.moveTransitionFor('swim', 'strike').transition === 'contact' && CM.moveTransitionFor('flip', 'recover').transition === 'settle-out', 'swim/flip transitions read clean');

// swim variety: base names preserved without speed/step
ok(CM.swimMoveFor({ state: 'surface' }) === 'surface-strike', 'base surface');
ok(CM.swimMoveFor({ state: 'surface', speedMps: 1.5 }) === 'surface-lunge', 'fast surface lunges');
ok(CM.swimMoveFor({ state: 'dive', comboStep: 1 }) === 'dive-spiral', 'dive combo spirals');
ok(CM.swimMoveFor({ state: 'tread', comboStep: 2 }) === 'tread-cross', 'tread combo crosses');

// transition blends: smootherstep endpoints, phase guards, layered locomotion
const locoPlan = CM.transitionBlendFor('idle', 'walk');
ok(locoPlan.curve === 'smootherstep' && locoPlan.duration > 0 && locoPlan.visualOnly, 'locomotion blend plan');
const w0 = CM.transitionWeightsAt(locoPlan, 0), wMid = CM.transitionWeightsAt(locoPlan, locoPlan.duration / 2), w1 = CM.transitionWeightsAt(locoPlan, locoPlan.duration);
ok(w0.from === 1 && w0.to === 0 && w1.from === 0 && w1.to === 1 && w1.complete, 'blend endpoints land clean');
ok(Math.abs(wMid.from + wMid.to - 1) < 1e-12 && wMid.to > 0.49 && wMid.to < 0.51, 'blend weights sum to one at midpoint');
const slopeStart = (CM.transitionWeightsAt(locoPlan, 0.001).to - w0.to) / 0.001;
const slopeEnd = (w1.to - CM.transitionWeightsAt(locoPlan, locoPlan.duration - 0.001).to) / 0.001;
ok(slopeStart < 0.05 && slopeEnd < 0.05, 'blend starts and lands without a velocity kick');
const windupPlan = CM.transitionBlendFor('walk', 'windup', { moving: true, firstHitIn: 0.25 });
ok(windupPlan.duration <= 0.075 + 1e-12 && windupPlan.duration < 0.25, 'windup blend completes before first contact');
ok(windupPlan.layer === 'upper' && windupPlan.contactGuard === 'blend-complete-before-contact', 'moving windup keeps lower locomotion layered');
ok(CM.transitionBlendFor('windup', 'strike').duration === 0, 'no blend crosses the contact boundary');
ok(CM.transitionBlendFor('strike', 'recover').mode === 'continuous-clip', 'strike follow-through stays continuous');
const recoverPlan = CM.transitionBlendFor('recover', 'walk', { recoverSeconds: 0.8 });
ok(recoverPlan.startDelay === 0.06 && recoverPlan.duration <= 0.45, 'recovery exit waits for the post-contact guard and stays capped');
ok(CM.transitionBlendFor('recover', 'windup', { firstHitIn: 0.3 }).mode === 'chain-crossfade', 'combo chain crossfades into the next windup');
ok(CM.transitionBlendFor('strike', 'dodge').duration === 0.06 && CM.transitionBlendFor('dodge', 'walk').duration === 0.14, 'dodge entry/exit blends stay quick and smooth');
ok(CM.moveTransitionFor('attack', 'strike').blend.mode === 'contact-locked', 'move transition read carries the contact-safe blend plan');

// interrupt-safe blender: retargeting captures current weights instead of snapping
const blender = CM.createTransitionBlender('idle');
blender.go('walk');
const partial = blender.step(0.07);
const beforeInterrupt = { ...partial.weights };
const interrupted = blender.go('dodge');
let interruptJump = 0;
for (const key of new Set([...Object.keys(beforeInterrupt), ...Object.keys(interrupted.weights)])) {
  interruptJump = Math.max(interruptJump, Math.abs((beforeInterrupt[key] || 0) - (interrupted.weights[key] || 0)));
}
ok(interruptJump < 1e-9, 'interrupting a blend does not pop weights');
let dodgeOut = interrupted;
for (let i = 0; i < 20 && !dodgeOut.complete; i++) dodgeOut = blender.step(1 / 60);
ok(dodgeOut.complete && Math.abs(dodgeOut.weights.dodge - 1) < 1e-9, 'interrupted blend lands on the new target');
const layered = CM.createTransitionBlender('walk');
layered.go('windup', { moving: true, firstHitIn: 0.3, locomotion: 'walk' });
const layeredMid = layered.step(0.03);
ok(Math.abs(layeredMid.lower.walk - 1) < 1e-12 && layeredMid.upper.windup > 0 && layeredMid.upper.windup < 1, 'upper move blends while walk keeps the legs');

// pose interpolation: shortest-path angles, quaternion slerp, pop measurement
const wrapped = CM.blendAngles({ shoulder: 3.1 }, { shoulder: -3.1 }, 0.5);
ok(Math.abs(Math.abs(wrapped.shoulder) - Math.PI) < 0.05, 'angle blend takes the short way across the wrap');
const q0 = [0, 0, 0, 1], q1 = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
const qMid = CM.slerpQuat(q0, q1, 0.5);
ok(Math.abs(Math.hypot(...qMid) - 1) < 1e-9 && qMid[1] > 0.38 && qMid[1] < 0.39, 'quaternion midpoint stays normalized on the short arc');
const pop = CM.posePop({ RightArm: q0, LeftArm: q0 }, { RightArm: q1, LeftArm: q0 });
ok(Math.abs(pop.maxDeg - 90) < 1e-6 && pop.worstBone === 'RightArm' && pop.bones === 2, 'pose pop reports the worst joint-angle delta');
const poseMid = CM.blendPoseQuaternions({ RightArm: q0 }, { RightArm: q1 }, 0.5);
ok(CM.posePop({ RightArm: q0 }, poseMid).maxDeg < pop.maxDeg, 'blended pose splits the boundary delta instead of snapping it');

// balance guard: no spec exposes combat numbers; module source has no damage writes
const src = fs.readFileSync(path.join(__dirname, '../../public/world-combat-moves.js'), 'utf8');
ok(!/damage\s*[:=]|hp\s*[:=]|cfg\.(iFrom|iTo|cooldown|dur)\s*=|state\.\w+\s*=/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')), 'no balance fields or state writes in module');
for (const s of [CM.attackMoveFor(1), CM.flipPose('back', 0.5), mid, CM.blockRead('block')]) ok(s.visualOnly === true, 'every spec visualOnly');

// finite seams (2026-12-04): bad numbers fail closed, never NaN presentation
const nanFlip = CM.flipPose('back', NaN);
ok(Number.isFinite(nanFlip.rotX) && Number.isFinite(nanFlip.tuck) && Number.isFinite(nanFlip.settle) && nanFlip.rotX === 0 && !nanFlip.landed, 'flipPose NaN t reads as t=0');
ok(CM.smootherstep(NaN) === 0 && CM.smootherstep(Infinity) === 1, 'smootherstep guards NaN/Infinity');
const nanDodge = CM.dodgeRead({ rolling: true, t: NaN, invulnerable: true, cooldownLeft: NaN }, { dur: NaN, cooldown: Infinity });
ok(Number.isFinite(nanDodge.trailK) && Number.isFinite(nanDodge.cooldownK) && nanDodge.trailK >= 0 && nanDodge.trailK <= 1, 'dodgeRead NaN t/cfg stays finite');
ok(CM.dodgeRead({ rolling: true, t: 5 }, { dur: Infinity }).trailK < 1, 'dodgeRead Infinity dur falls back, trail decays');
ok(Number.isFinite(CM.blendAngles({ a: 0 }, { a: Infinity }, 0.5).a), 'blendAngles Infinity target stays finite');
ok(Number.isFinite(CM.blendAngles({ a: Infinity }, { a: 1 }, 0.5).a), 'blendAngles Infinity source stays finite');
const infSlerp = CM.slerpQuat([Infinity, 0, 0, 1], q0, 0.5);
ok(infSlerp.every(Number.isFinite) && Math.abs(Math.hypot(...infSlerp) - 1) < 1e-9, 'slerpQuat Infinity component stays a unit quat');
const infPop = CM.posePop({ b: [Infinity, 0, 0, 1] }, { b: q0 });
ok(Number.isFinite(infPop.rmsDeg) && Number.isFinite(infPop.meanDeg) && Number.isFinite(infPop.maxDeg), 'posePop Infinity quat stays finite');
const fcInf = CM.create(); fcInf.startFlip('back', Infinity);
let flipOut = null; for (let i = 0; i < 40; i++) flipOut = fcInf.stepFlip(0.05);
ok(flipOut.landed && !fcInf.flipState().active, 'flip with Infinity dur falls back and lands');
ok(CM.transitionWeightsAt({ duration: Infinity, startDelay: NaN }, 10).complete === true, 'transitionWeightsAt Infinity duration completes instead of sticking');
ok(CM.transitionWeightsAt({ duration: 0.2, startDelay: 0 }, NaN).progress === 0, 'transitionWeightsAt NaN elapsed reads 0');

console.log('world-combat-moves: ' + n + ' passed');
