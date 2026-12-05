'use strict';
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const src = fs.readFileSync(__dirname + '/../../public/world-boat-physics.js', 'utf8');
const ctx = {}; vm.createContext(ctx); vm.runInContext(src, ctx);
const BP = ctx.WorldBoatPhysics; assert(BP && BP.create, 'module loads');
let pass = 0; const ok = (c, m) => { assert(c, m); pass++; };
// flat water: no motion
let bp = BP.create({ len: 8, beam: 3 });
let out = bp.step({ x: 0, z: 0, psi: 0, v: 0, turn: 0 }, () => 0, 0, 0.016);
ok(Math.abs(out.heave) < 1e-6 && Math.abs(out.pitch) < 1e-6 && Math.abs(out.roll) < 1e-6, 'flat water = level');
// slope along heading: bow higher than stern -> pitch responds, slope resists
const slopeH = (x, z) => z * 0.1;
bp = BP.create({ len: 8, beam: 3 });
for (let i = 0; i < 120; i++) out = bp.step({ x: 0, z: 0, psi: 0, v: 5, turn: 0 }, slopeH, i * 0.016, 0.016);
ok(out.pitch < -0.05, 'pitch follows slope sign: ' + out.pitch);
ok(out.slopeResist > 0, 'climbing slope resists: ' + out.slopeResist);
// cross slope -> roll
const crossH = (x) => x * 0.1;
bp = BP.create({ len: 8, beam: 3 });
for (let i = 0; i < 120; i++) out = bp.step({ x: 0, z: 0, psi: 0, v: 0, turn: 0 }, crossH, i * 0.016, 0.016);
ok(Math.abs(out.roll) > 0.03, 'roll follows cross slope: ' + out.roll);
// wave riding: heave tracks a travelling sine, bounded
const waveH = (x, z, t) => Math.sin(z * 0.3 - t * 2) * 0.5;
bp = BP.create({ len: 8, beam: 3 });
let maxH = 0, minH = 0;
for (let i = 0; i < 600; i++) { out = bp.step({ x: 0, z: i * 0.08, psi: 0, v: 5, turn: 0 }, waveH, i * 0.016, 0.016); maxH = Math.max(maxH, out.heave); minH = Math.min(minH, out.heave); }
ok(maxH > 0.15 && minH < -0.15, 'heave rides waves: ' + minH.toFixed(2) + '..' + maxH.toFixed(2));
ok(maxH < 0.8 && minH > -0.8, 'heave bounded by wave amplitude');
// drag grows quadratically
bp = BP.create({});
const d1 = bp.step({ x: 0, z: 0, psi: 0, v: 5, turn: 0 }, () => 0, 0, 0.016).drag;
const d2 = bp.step({ x: 0, z: 0, psi: 0, v: 10, turn: 0 }, () => 0, 0, 0.016).drag;
ok(Math.abs(d2 / d1 - 4) < 0.01, 'drag quadratic: ' + d1 + ' -> ' + d2);
// wake tied to speed
ok(bp.step({ x: 0, z: 0, psi: 0, v: 0.2, turn: 0 }, () => 0, 0, 0.016).wakeRate === 0, 'no wake at drift');
const fast = bp.step({ x: 0, z: 0, psi: 0, v: 12, turn: 0 }, () => 0, 0, 0.016);
ok(fast.wakeRate > 0 && fast.wakeWidth > 3, 'wake at speed: rate ' + fast.wakeRate + ' width ' + fast.wakeWidth);
// turn heel
bp = BP.create({});
for (let i = 0; i < 60; i++) out = bp.step({ x: 0, z: 0, psi: 0, v: 10, turn: 1 }, () => 0, i * 0.016, 0.016);
ok(out.heel < -0.05, 'heel in turn: ' + out.heel);
// missing sampler degrades cleanly
out = BP.create({}).step({ x: 0, z: 0, psi: 0, v: 3, turn: 0 }, null, 0, 0.016);
ok(out.samples === 0 && isFinite(out.heave), 'null sampler safe');
// plane fit: a pure tilted plane is recovered exactly as targets (15 hull samples)
bp = BP.create({ len: 12, beam: 5 });
out = bp.step({ x: 0, z: 0, psi: 0, v: 0, turn: 0 }, (x, z) => 0.2 + z * 0.05 + x * 0.04, 0, 0.016);
ok(out.samples === 15, 'hull grid samples: ' + out.samples);
ok(Math.abs(out.targetHeave - 0.2) < 1e-9, 'plane heave target: ' + out.targetHeave);
ok(Math.abs(out.targetPitch - Math.atan(-0.05)) < 1e-9, 'plane pitch target: ' + out.targetPitch);
ok(Math.abs(out.targetRoll - Math.atan(0.04)) < 1e-9, 'plane roll target: ' + out.targetRoll);
// substepped springs stay stable and converge at coarse dt
bp = BP.create({ len: 8, beam: 3 });
for (let i = 0; i < 60; i++) out = bp.step({ x: 0, z: 0, psi: 0, v: 0, turn: 0 }, () => 0.3, i * 0.1, 0.1);
ok(isFinite(out.heave) && Math.abs(out.heaveErr) < 0.01, 'coarse-dt convergence: heave ' + out.heave + ' err ' + out.heaveErr);
// real turn rate drives heel when supplied
bp = BP.create({});
for (let i = 0; i < 60; i++) out = bp.step({ x: 0, z: 0, psi: 0, v: 10, turn: 0, turnRate: 0.8 }, () => 0, i * 0.016, 0.016);
ok(out.heel < -0.05, 'heel from turnRate: ' + out.heel);
ok(out.wakeOffset > 0, 'wake offset reported: ' + out.wakeOffset);
// round 2 wake presentation fields: strength/bow wave grow with speed; turning widens the wake
{ const straight = BP.create({}).step({ x: 0, z: 0, psi: 0, v: 8, turn: 0 }, () => 0, 0, 0.016);
  const turning = BP.create({}).step({ x: 0, z: 0, psi: 0, v: 8, turn: 0, turnRate: 0.8 }, () => 0, 0, 0.016);
  ok(straight.wakeStrength > 0 && straight.bowWave > 0 && straight.speedK > 0, 'wake strength + bow wave reported');
  ok(turning.wakeWidth > straight.wakeWidth && turning.turnK === 0.8, 'turning wake wider: ' + straight.wakeWidth + ' -> ' + turning.wakeWidth); }
console.log('world-boat-physics: ' + pass + ' passed');
