const assert = require('assert');
const P = require('../../public/world-practice.js');
global.window = global; require('../../public/world-fishing.js'); const F = global.WorldFishing;
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

P._reset();
ok(P.tier('swim') === 0 && P.effects('swim').speedMult === 1, 'start tier 0, no boost');
let r = P.record('swim', 9);
ok(!r.improved && P.tier('swim') === 0, 'below threshold no tier');
r = P.record('swim', 1);
ok(r.improved && r.tier === 1 && /Swimming improved/.test(r.notice), 'crossing threshold improves with notice');
ok(Math.abs(P.effects('swim').speedMult - 1.06) < 1e-9, 'tier1 swim +6%');
P.record('swim', 1000);
ok(P.tier('swim') === 4 && P.effects('swim').speedMult <= 1.24, 'bounded at tier 4 / +24%');
ok(P.record('bogus', 5).tier === 0 && P.count('bogus') === 0, 'unknown kind ignored');
ok(P.record('fishing', -3).tier === 0 && P.count('fishing') === 0, 'negative amounts ignored');

// fishing practice: steadier tension, same outcomes machinery
const rng = () => 0.5;
const a = F.createFight('grunt', 1, 1, rng, 0), b = F.createFight('grunt', 1, 1, rng, 4);
let sa, sb;
for (let i = 0; i < 30; i++) { sa = a.step(0.1, true); sb = b.step(0.1, true); }
ok(Math.abs(sb.tension - 0.45) <= Math.abs(sa.tension - 0.45) + 1e-9, 'practiced tension moves no farther than unpracticed');
const c = F.createFight('grunt', 1, 1, rng); // no practice arg = old behavior
ok(c.state().state === 'fighting', 'default practice tier keeps old path');

P._reset();
ok(P.effects('forging').read === '', 'forging read empty at tier 0');
P.record('forging', 10);
ok(/Steady hands/.test(P.effects('forging').read), 'forging steady read at tier 1');

console.log('world-practice: ' + n + ' passed');
