const assert = require('assert');
global.window = global;
require('../../public/world-practice.js');
const U = require('../../public/world-move-upgrades.js');
const P = global.WorldPractice;
let n = 0; const ok = (c, m) => { assert(c, m); n++; };

U._reset();
// thresholds stay PROPOSAL [0,10,30,75,150] in both modules
ok(JSON.stringify(P.THRESHOLDS) === '[0,10,30,75,150]', 'practice thresholds PROPOSAL unchanged');
ok(JSON.stringify(U.THRESHOLDS) === '[0,10,30,75,150]', 'exp thresholds PROPOSAL unchanged');
// forge seam: completed forge upgrades feed practice, exp reads the same count
let r = P.record('forging', 9);
ok(!r.improved && U.exp('forging') === 9 && U.tier('forging') === 0, 'forge exp tracks practice below tier 1');
r = P.record('forging', 1);
ok(r.improved && /Forging improved/.test(r.notice), 'forge tier-up notice reads plainly');
ok(U.exp('forging') === P.count('forging') && U.tier('forging') === 1, 'exp and practice agree at tier 1');
// upgrade read reflects the forge tier
const forge = U.list('forging')[0];
ok(forge.move === 'Forge Upgrade' && forge.improves === 'Steady hands', 'forge upgrade row shows current gain');
ok(/Cleaner forge read/.test(forge.next) && forge.expToNext === 20, 'forge next tier + exp to go shown');
// gainExp forging routes through practice with no double count
const g = U.gainExp('forging', 5);
ok(g.exp === 15 && P.count('forging') === 15, 'gainExp forging single-counts via practice');
// plain reads: practice panel + upgrade list name the forge source, no Sparks minted
const el1 = { innerHTML: '' }; P.render(el1);
ok(/forge upgrades done/.test(el1.innerHTML) && /never costs or pays Sparks/.test(el1.innerHTML), 'practice panel plain read names forge source');
const el2 = { innerHTML: '' }; U.render(el2);
ok(/Exp from forge upgrades done/.test(el2.innerHTML), 'upgrade list names forge exp source');
ok(/Exp never costs or pays Sparks/.test(el2.innerHTML) && /proposal/.test(el2.innerHTML), 'upgrade list keeps Sparks + PROPOSAL reads');
ok(/Steady hands/.test(el2.innerHTML) && /You get now:/.test(el2.innerHTML), 'upgrade list shows what you get now');

console.log('world-finish-loop-items-forging-exp: ' + n + ' passed');
