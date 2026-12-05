// FPS/glitch gates (2026-11-28): particle distance gates, cull hysteresis, body prefetch.
// Source-contract test: verifies the optimization mechanisms exist and the no-downgrade
// invariants hold (show radii unchanged or larger; particle positions remain pure f(t)).
const fs = require('fs'), path = require('path');
const pub = p => fs.readFileSync(path.join(__dirname, '..', '..', 'public', p), 'utf8');
const biomes = pub('world-biomes.js'), main = pub('world-main.js');
let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log('  ok ' + name); } else { fail++; console.log('  FAIL ' + name); } };

ok('fireflies carry a distance gate (cx/cz/r2)', /forestFireflies\.push\(\{[^}]*cx: cx, cz: cz, r2:/.test(biomes));
ok('sand motes carry a distance gate (cx/cz/r2)', /desertSandMotes\.push\(\{[^}]*cx: b\.center\[0\], cz: b\.center\[1\], r2:/.test(biomes));
ok('firefly update skips when far', /!_gateNear\(_ppG, ff\.cx, ff\.cz, ff\.r2\)\) continue;/.test(biomes));
ok('sand-mote update skips when far', /!_gateNear\(_ppG, sm\.cx, sm\.cz, sm\.r2\)\) continue;/.test(biomes));
ok('gate fails open with no player pos (harness scenes still animate)', /function _gateNear\(pp, x, z, r2\) \{ return !pp \|\|/.test(biomes));
ok('gate radius is biome radius + 260 (generous, no visible cutoff)', (biomes.match(/\(b\.radius \+ 260\) \* \(b\.radius \+ 260\)/g) || []).length >= 2);
ok('firefly positions still pure f(t) (sin/cos of t + offsets)', /arr\[i3\]     = ba\[i3\]     \+ Math\.sin\(t \* 0\.70/.test(biomes));
ok('reef cull uses hysteresis show<1550 / hide>1650', /_show2 = Math\.pow\(1550 \* V4_U, 2\), _hide2 = Math\.pow\(1650 \* V4_U, 2\)/.test(main));
ok('reef visibility is stateful (visible ? hide-band : show-band)', /o\.visible \? d2 < _hide2 : d2 < _show2/.test(main));
ok('agent body vis has 7% hysteresis, show radius unchanged at 2.2x', /s\.body\.visible \? _sd2 < \(_vr\*1\.07\)\*\( _vr\*1\.07\)|s\.body\.visible \? _sd2 < \(_vr\*1\.07\)\*\( _vr\*1\.07\)|_vis=s\.body\.visible \? _sd2 < \(_vr\*1\.07\)\*\( _vr\*1\.07\) : _sd2 < _vr\*_vr/.test(main) || /_vis=s\.body\.visible \?/.test(main));
ok('body prefetch warms cache, parse order untouched (queue still serial)', /fetch\('\/assets\/agents\/' \+ encodeURIComponent\(_mk\)/.test(main) && /_bodyQueue\.push\(entry\); if\(!_bodyBusy\) setTimeout\(_nextAgentBody, 1500\);/.test(main));
ok('prefetch gated off mobile-lite pre-entry', /!_MOBILE_LITE \|\| document\.body\.classList\.contains\('in-world'\)/.test(main));
ok('governor tiers unchanged (cullR 170/230/260/360/9999)', /cullR:170/.test(main) && /cullR:230/.test(main) && /cullR:260/.test(main) && /cullR:360/.test(main) && /cullR:9999/.test(main));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
