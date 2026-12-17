'use strict';
const assert = require('node:assert');
require('../../public/world-fishing.js');
require('../../public/world-fishing-rod.js');
const R = globalThis.WorldFishingRod;
let passed = 0;
function ok(name, fn) { fn(); passed++; console.log('  ok', name); }

ok('idle pose: rod visible, gentle bend, line reaches water', () => {
  const p = R.pose({ phase: 'idle' }, 1);
  assert.equal(p.visible, true); assert.ok(p.bend < 0.2); assert.ok(p.lineTo[1] < p.tip[1]);
});
ok('cast pose: swing moves the tip through the cast', () => {
  const a = R.pose({ phase: 'casting', castT: 0.1 }, 0), b = R.pose({ phase: 'casting', castT: 0.6 }, 0);
  assert.ok(Math.abs(a.tip[1] - b.tip[1]) > 0.2);
});
ok('fight pose: bend grows with tension, crank turns only while reeling', () => {
  const lo = R.pose({ phase: 'fighting', tension: 0.2, reeling: false }, 1);
  const hi = R.pose({ phase: 'fighting', tension: 1.0, reeling: true }, 1);
  assert.ok(hi.bend > lo.bend); assert.equal(lo.crank, 0); assert.ok(hi.crank > 0);
  assert.ok(hi.tip[1] < lo.tip[1]);
});
ok('hidden away from water; rod name comes from the existing rod table', () => {
  assert.equal(R.pose({ phase: 'hidden' }, 0).visible, false);
  assert.equal(R.pose({ phase: 'idle', rodTier: 2 }, 0).rodName, 'Spinning Rod');
});
ok('presentation only: pose carries no price, species, or balance fields', () => {
  const p = R.pose({ phase: 'fighting', tension: 0.5 }, 0);
  for (const k of Object.keys(p)) assert.ok(!/price|sparks|damage|hp/i.test(k), k);
});
console.log(`world-fishing-rod: ${passed} passed`);
