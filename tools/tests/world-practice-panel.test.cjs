const assert = require('assert');
global.window = global;
const P = require('../../public/world-practice.js');
require('../../public/world-move-upgrades.js');
const Panel = require('../../public/world-practice-panel.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

P._reset(); global.WorldMoveUpgrades._reset();
let r = Panel.rows();
ok(r.practice.length === 3, 'three practice families');
ok(r.moves.length === 3, 'three move families read-only');
ok(r.practice[0].tierName === 'Just starting' && r.practice[0].nextAt === 10 && r.practice[0].toNext === 10, 'tier 0 names next tier at 10');
ok(r.practice[0].pct === 0 && !r.practice[0].top, 'tier 0 bar empty');

P.record('swim', 40); // tier 2 (30..75), 35 to tier 3 at 75
r = Panel.rows();
const swim = r.practice[0];
ok(swim.count === 40 && swim.tier === 2, 'rows read live counter');
ok(swim.tierName === 'Strong swimmer' && swim.nextName === 'Smooth and fast', 'plain tier names');
ok(swim.nextAt === 75 && swim.toNext === 35, 'next tier at 75, 35 to go');
ok(swim.pct === Math.round((40 - 30) / 45 * 100), 'bar pct matches span');
ok(/Swim speed \+12%/.test(swim.gives), 'effect read wired');

P.record('fishing', 500);
r = Panel.rows();
ok(r.practice[1].top && r.practice[1].nextAt === null && r.practice[1].pct === 100, 'top tier full bar, no next');

global.WorldMoveUpgrades.gainExp('cooking', 12);
r = Panel.rows();
const cook = r.moves[1];
ok(cook.kind === 'cooking' && cook.tier === 1 && cook.nextAt === 30, 'move rows wired read-only');

ok(JSON.stringify(P.THRESHOLDS) === '[0,10,30,75,150]', 'panel changed no thresholds');
ok(Panel.tierName('bogus', 99) === 'Master swimmer', 'tier name clamps safely');
ok(typeof Panel.open === 'function' && Panel.isOpen() === false, 'panel API present, closed in Node');

console.log('world-practice-panel: ' + n + ' passed');
