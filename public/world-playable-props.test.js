/* world-playable-props.test.js — node world-playable-props.test.js */
'use strict';
const P = require('./world-playable-props.js');
let n = 0, fail = 0;
function ok(c, m) { n++; if (!c) { fail++; console.log('FAIL', m); } }
function run(ball, secs, player, gy) { let s; for (let t = 0; t < secs; t += 1 / 60) s = ball.step(1 / 60, player, gy || 0); return s; }

// rests on ground, no drift
let b = P.createBall({ x: 0, y: P.R, z: 0 }), s = run(b, 2, null);
ok(Math.abs(s.y - P.R) < 1e-6 && s.x === 0 && s.grounded, 'rest');
// falls and bounces, settles
b = P.createBall({ x: 0, y: 2, z: 0 }); s = run(b, 0.3, null); ok(s.y < 2, 'falls');
s = run(b, 4, null); ok(Math.abs(s.y - P.R) < 1e-6 && s.grounded, 'settles after bounce');
// walk-in kick: moves away from player, lifts
b = P.createBall({ x: 0, y: P.R, z: 0 });
s = b.step(1 / 60, { x: -0.4, z: 0, vx: 1.4, vz: 0 }, 0);
ok(s.kicks === 1 && s.vx > 2 && s.vy > 0, 'walk kick power+lift ' + s.vx + ',' + s.vy);
const xAfterKick = s.x; s = run(b, 1, null); ok(s.x > xAfterKick + 1, 'travels after kick');
// sprint kick stronger than walk kick
const b2 = P.createBall({ x: 0, y: P.R, z: 0 });
const s2 = b2.step(1 / 60, { x: -0.4, z: 0, vx: 6, vz: 0 }, 0);
ok(s2.vx > 8 && s2.vy > 3, 'sprint strike ' + s2.vx + ',' + s2.vy);
// no kick from far / from above head height
b = P.createBall({ x: 0, y: P.R, z: 0 }); s = run(b, 1, { x: 5, z: 5, vx: 0, vz: 0 });
ok(s.kicks === 0 && s.x === 0, 'no far kick');
b = P.createBall({ x: 0, y: 2, z: 0 }); s = b.step(1 / 60, { x: 0, z: 0, vx: 3, vz: 0 }, 0);
ok(s.kicks === 0, 'no head-height kick');
// rolling friction stops it; spin matches speed/r while rolling
b = P.createBall({ x: 0, y: P.R, z: 0 }); b.step(1 / 60, { x: -0.4, z: 0, vx: 1.4, vz: 0 }, 0);
s = run(b, 8, null); ok(Math.hypot(s.vx, s.vz) < 0.01 && s.spin < 0.1, 'rolls to stop');
// leash reset
b = P.createBall({ x: 0, y: P.R, z: 0 }); b.step(1 / 60, { x: -0.4, z: 0, vx: 6, vz: 0 }, 0);
for (let i = 0; i < 60 * 30; i++) { s = b.step(1 / 60, { x: s.x - 0.4, z: s.z, vx: 6, vz: 0 }, 0); }
ok(Math.hypot(s.x, s.z) <= P.LEASH + 1, 'leash keeps ball near home ' + s.x);
// fail-closed: NaN dt / player never corrupts state
b = P.createBall({ x: 1, y: P.R, z: 2 });
s = b.step(NaN, { x: NaN, z: 0 }, NaN); ok(s.x === 1 && s.z === 2, 'NaN dt no-op');
s = run(b, 1, { x: NaN, z: NaN, vx: NaN, vz: NaN }); ok(isFinite(s.x + s.y + s.z), 'NaN player finite');
// raised ground respected
b = P.createBall({ x: 0, y: 5 + P.R, z: 0 }); s = run(b, 2, null, 5);
ok(Math.abs(s.y - (5 + P.R)) < 1e-6, 'raised ground');
console.log(`playable-props: ${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
