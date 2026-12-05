'use strict';
// node tools/tests/world-dragonfish-swim.test.cjs — dragon-fish behaviour core + swim rig pose math
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/../../public/world-dragonfish.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync(__dirname + '/../../public/world-swim-rig.js', 'utf8'), ctx);
const DF = ctx.WorldDragonFish, SR = ctx.WorldSwimRig;
assert(DF && DF.createCore && SR && SR.poseAt, 'modules load');
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; };
const U = 7 / 1.8;
// deterministic rng
let seed = 42; const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const deepWater = () => 0;            // surface y=0
const deepFloor = () => -30 * U;      // 30 m deep
const swimmer = (x = 0, z = 0) => ({ pos: { x, y: -1.25 * U, z }, alive: true, swimming: true, inBoat: false });
function mkCore(extra = {}) {
  const hits = [], events = [];
  const core = DF.createCore(Object.assign({ rng, waterHeightAt: deepWater, heightAt: deepFloor,
    onHitPlayer: (d, k, info) => hits.push({ d, k, info }), onEvent: t => events.push(t) }, extra));
  return { core, hits, events };
}
function run(core, p, secs, dt = 1 / 30) { let s; for (let t = 0; t < secs; t += dt) s = core.step(dt, p); return s; }

// damage stays inside the existing mob range
ok(DF.TUNE.dmg >= 4 && DF.TUNE.dmg <= 16, 'dmg in mob range: ' + DF.TUNE.dmg);
// never hunts a player who is not swimming
{ const { core, hits } = mkCore(); const p = swimmer(); p.swimming = false; core.forceApproach(p); const s = run(core, p, 200);
  ok(s.mode === 'deep' && hits.length === 0, 'dry player never approached'); }
// never hunts a player in a boat
{ const { core, hits } = mkCore(); const p = swimmer(); p.inBoat = true; core.forceApproach(p); const s = run(core, p, 200);
  ok(s.mode === 'deep' && hits.length === 0, 'boat player safe'); }
// shallow water is safe
{ const { core, hits } = mkCore({ heightAt: () => -2 * U }); const p = swimmer(); core.forceApproach(p); const s = run(core, p, 200);
  ok(s.mode === 'deep' && hits.length === 0 && s.depthM < DF.TUNE.minDepthM, 'shallow water safe, depth ' + s.depthM); }
// full approach: telegraph precedes circle precedes lunge; a stationary swimmer gets bitten once
{ const { core, hits, events } = mkCore(); const p = swimmer();
  core.forceApproach(p);
  let sawTelegraph = false, sawCircle = false, sawLunge = false;
  for (let t = 0; t < 30 && !hits.length; t += 1 / 30) { const s = core.step(1 / 30, p);
    if (s.mode === 'telegraph') sawTelegraph = true; if (s.mode === 'circle') sawCircle = true; if (s.mode === 'lunge') sawLunge = true; }
  ok(sawTelegraph && sawCircle && sawLunge, 'telegraph -> circle -> lunge order');
  ok(events.indexOf('telegraph') < events.indexOf('lunge'), 'telegraph event before lunge');
  ok(hits.length === 1 && hits[0].d === DF.TUNE.dmg && hits[0].k === 'dragonfish', 'one bite at mob-range dmg');
  ok(hits[0].info.knockback && Math.hypot(hits[0].info.knockback.x, hits[0].info.knockback.z) > 0, 'knockback rides the mob channel');
  const s = run(core, p, 10); ok(s.mode === 'deep' || s.mode === 'retreat', 'retreats after the bite: ' + s.mode); }
// dodgeable: swimmer who moves away during the lunge is not hit
{ const { core, hits } = mkCore(); const p = swimmer(); core.forceApproach(p);
  for (let t = 0; t < 30; t += 1 / 30) { const s = core.step(1 / 30, p); if (s.mode === 'lunge') { p.pos.x += 30 * U; break; } }
  run(core, p, 5); ok(hits.length === 0, 'lunge locks the old spot: dodge works'); }
// leaving the water mid-approach aborts with no damage
{ const { core, hits, events } = mkCore(); const p = swimmer(); core.forceApproach(p); run(core, p, 1);
  p.swimming = false; const s = run(core, p, 5);
  ok(hits.length === 0 && events.includes('abort') && (s.mode === 'deep' || s.mode === 'retreat'), 'exit water aborts'); }
// rare cadence: after an approach the next one waits at least the cooldown floor
{ const { core } = mkCore(); const p = swimmer(); core.forceApproach(p); run(core, p, 30);
  const s = core.state(); ok(s.mode === 'deep' && s.cooldown > 30, 'long random cooldown after approach: ' + s.cooldown.toFixed(1)); }

// ── swim rig ──
{ const dry = SR.poseAt({ time: 1, speedMps: 2, swimming: false });
  ok(!dry.active && dry.state === 'dry' && dry.rootPitch === 0, 'dry pose inactive'); }
{ const tread = SR.poseAt({ time: 1.3, speedMps: 0, swimming: true });
  ok(tread.active && tread.state === 'tread' && tread.rootPitch < 0.3, 'treading: upright, head up');
  ok(tread.head[0] < 0, 'treading chin up'); ok(Math.abs(tread.armL[2]) > 0.4, 'treading arms scull out'); }
{ const surf = SR.poseAt({ time: 0.4, speedMps: 2.5, swimming: true });
  ok(surf.state === 'surface' && surf.rootPitch > 0.8, 'surface swim pitched forward');
  ok(surf.armL[0] * surf.armR[0] < 0 || Math.abs(surf.armL[0] - surf.armR[0]) > 0.5, 'freestyle arms alternate');
  ok(surf.legL[0] * surf.legR[0] <= 0, 'flutter kick legs oppose'); }
{ const dive = SR.poseAt({ time: 0.4, speedMps: 2.5, swimming: true, underwater: true });
  ok(dive.state === 'dive' && dive.rootPitch > 1.1 && dive.head[0] > 0, 'dive pose head down');
  ok(Math.abs(dive.armL[0] - dive.armR[0]) < 1e-9, 'dive arms sweep together'); }
{ const surf = SR.poseAt({ time: 0.4, speedMps: 2.5, swimming: true });
  ok(surf.stroke >= 0 && surf.stroke <= 1 && Math.abs(surf.breath) > 0.5, 'surface stroke + breath cues exposed');
  ok(Math.abs(surf.head[1] - surf.breath * 0.28) < 1e-9 && isFinite(surf.bobM), 'breath turn rides the stroke cycle');
  const dive = SR.poseAt({ time: 1.1, speedMps: 2.5, swimming: true, underwater: true });
  ok(dive.stroke >= 0 && dive.stroke <= 1 && isFinite(dive.rootRoll) && isFinite(dive.bobM), 'dive stroke/roll/bob cues bounded'); }
{ // applyToBones rotates fake bones
  const mkBone = () => ({ isBone: true, quaternion: { x: 0, y: 0, z: 0, w: 1, multiply(q) { this._m = { _e: { x: q._e.x, y: q._e.y, z: q._e.z } }; }, constructor: function () { return { setFromEuler(e) { this._e = e; } }; } }, rotation: { x: 0, y: 0, z: 0 } });
  const bones = { larm: mkBone(), rarm: mkBone(), lleg: mkBone(), rleg: mkBone(), spine: mkBone(), head: mkBone() };
  const pose = SR.poseAt({ time: 0.4, speedMps: 2.5, swimming: true });
  ok(SR.applyToBones(bones, pose) === true, 'applyToBones runs');
  ok(bones.larm.quaternion._m && Math.abs(bones.larm.quaternion._m._e.x - pose.armL[0]) < 1e-9, 'bone delta carries the pose'); }
console.log('world-dragonfish-swim: ' + pass + ' passed');
