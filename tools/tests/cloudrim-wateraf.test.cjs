// Lane2 polish: cloud silver-lining (opt-in, default off) + water anisotropy governor hook.
// Pure helpers only — no GPU. Run: node tools/tests/cloudrim-wateraf.test.cjs
'use strict';
const assert = require('assert');
const sky = require('../../public/world-sky-v4.js');
// cloudEdge: rim peaks at the cloud border, zero for clear / solid overcast, fail-safe on junk
assert.strictEqual(sky.cloudEdge(0), 0);
assert.strictEqual(sky.cloudEdge(1), 0);
assert.strictEqual(sky.cloudEdge(0.5), 1);
assert.ok(Math.abs(sky.cloudEdge(0.25) - 0.75) < 1e-12);
assert.strictEqual(sky.cloudEdge(NaN), 0);
assert.strictEqual(sky.cloudEdge(2), 0); // clamped to solid
// ?cloudrim parsing: absent = null (off), =1 = on at default strength, other = strength, clamped
assert.strictEqual(sky.parseUrlOverrides('?time=0.5').cloudRim, null);
assert.strictEqual(sky.parseUrlOverrides('?cloudrim=1').cloudRim, 0.35);
assert.strictEqual(sky.parseUrlOverrides('?cloudrim=0').cloudRim, 0);
assert.strictEqual(sky.parseUrlOverrides('?cloudrim=0.5').cloudRim, 0.5);
assert.strictEqual(sky.parseUrlOverrides('?cloudrim=9').cloudRim, 1);
// water: stub the browser globals the module touches at load
global.window = {};
require('../../public/world-water.js');
const af = global.window.buildWorldWater.anisotropyForQuality;
assert.strictEqual(typeof af, 'function');
// MEDIUM/HIGH/ULTRA = historic fixed min(8, GPU cap); POTATO/LOW step down; cap always wins
assert.strictEqual(af('MEDIUM', 16), 8);
assert.strictEqual(af('MEDIUM', 4), 4);
assert.strictEqual(af('HIGH', 16), 8);
assert.strictEqual(af('ULTRA', 2), 2);
assert.strictEqual(af('POTATO', 16), 2);
assert.strictEqual(af('LOW', 16), 4);
assert.strictEqual(af('LOW', 2), 2);
assert.strictEqual(af('bogus', 16), 8);   // unknown tier reads MEDIUM, as qualityProfile does
assert.strictEqual(af(null, NaN), 8);     // junk cap falls back to the historic ceiling
assert.strictEqual(global.window.buildWorldWater.qualityProfile('POTATO').aniso, 2);
console.log('cloudrim-wateraf: all assertions passed');
