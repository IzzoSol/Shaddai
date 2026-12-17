const assert = require('assert');
global.window = global;
require('../../public/world-practice.js');
const U = require('../../public/world-move-upgrades.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

U._reset();
ok(U.exp('swim') === 0 && U.tier('swim') === 0, 'start at 0 exp tier 0');
let r = U.gainExp('swim', 9);
ok(r.notice === '+9 exp — Swimming' && !r.leveled, 'exp gain reads immediately');
r = U.gainExp('swim', 1);
ok(r.leveled && r.tier === 1 && /tier 1/.test(r.notice), 'crossing threshold levels with notice');
ok(global.WorldPractice.count('swim') === 10, 'swim exp feeds the practice counter');
ok(U.toNext('swim') === 20, 'exp to next tier reads 20');

r = U.gainExp('combat', 30);
ok(r.tier === 2 && U.exp('combat') === 30, 'combat exp tracked on own counter');
ok(U.gainExp('bogus', 5).exp === 0, 'unknown family ignored');
ok(U.gainExp('cooking', -4).exp === 0, 'negative exp ignored');

const all = U.list();
ok(all.length === 12, 'all 12 moves listed');
const turtleForms = all.find(r => r.move === 'Turtle Plasma Forms');
ok(turtleForms && /Plasma/.test(turtleForms.improves) && /Plasma|Top tier/.test(turtleForms.next), 'Turtle plasma forms tied to upgrade list');
const swim = U.list('swim');
ok(swim.length === 2 && swim[0].improves === 'Faster stroke (+6%)', 'swim list shows current improvement');
ok(/Stronger stroke/.test(swim[0].next) && swim[0].expToNext === 20, 'next unlock + exp to go shown');
const cook = U.list('cooking');
ok(cook[0].move === 'Cook Fish' && cook[0].tier === 0, 'cooking move listed at tier 0');
U.gainExp('fishing', 1000);
const fish = U.list('fishing')[0];
ok(fish.tier === 4 && fish.expToNext === 0 && /Top tier/.test(fish.next), 'top tier reads complete');
ok(U.THRESHOLDS.length === 5, 'proposal thresholds exposed for tuning');

console.log('world-move-upgrades: ' + n + ' passed');
