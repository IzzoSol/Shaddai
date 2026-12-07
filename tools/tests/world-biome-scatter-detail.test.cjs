// world-biome-scatter-detail tests (2026-12-05, terrain detail pass).
// Pure placement/seating helpers from public/world-biome-scatter.js: determinism,
// coverage of every scatter species, bounded offsets/scales, and the slope/water
// seating gate (detail never floats on cliffs or sits in water).
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..');
require(path.join(ROOT, 'public', 'world-biome-scatter.js'));
const S = globalThis.WorldBiomeScatter;
const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'assets', 'world', 'biome-scatter-v1.json'), 'utf8'));

let passed = 0, failed = 0;
function test(name, fn) {
  try { const r = fn(); passed++; console.log('  ok  ' + name + (r ? '  — ' + r : '')); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

test('helpers are exported', () => {
  assert(S && S.DETAIL && S.detailFor && S.fillFor && S.detailSeat && S.hash2, 'missing exports');
  return 'DETAIL/detailFor/fillFor/detailSeat/hash2';
});

test('every scatter species has a detail mapping', () => {
  const species = [...new Set(data.items.map((e) => e[0]))];
  const missing = species.filter((sp) => !S.DETAIL[sp]);
  assert.deepStrictEqual(missing, [], 'unmapped: ' + missing.join(','));
  return species.length + ' species mapped';
});

test('detail species are real prototypes in the source', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public', 'world-biome-scatter.js'), 'utf8');
  const used = new Set();
  Object.values(S.DETAIL).forEach((d) => d.list.forEach((s) => used.add(s)));
  const missing = [...used].filter((s) => !src.includes('P.' + s + ' ='));
  assert.deepStrictEqual(missing, [], 'no prototype: ' + missing.join(','));
  return used.size + ' detail species';
});

test('detailFor is deterministic', () => {
  const a = S.detailFor('pine', 1234.5, -987.6, 0);
  const b = S.detailFor('pine', 1234.5, -987.6, 0);
  assert.deepStrictEqual(a, b);
  return JSON.stringify(a);
});

test('detailFor offsets and scales stay bounded', () => {
  let kept = 0, total = 0;
  data.items.forEach((e) => {
    for (let i = 0; i < 2; i++) {
      total++;
      const d = S.detailFor(e[0], e[1], e[2], i);
      if (!d) continue;
      kept++;
      const rad = Math.hypot(d.dx, d.dz);
      assert(rad >= 1.5 && rad <= 9.0, 'offset ' + rad);
      assert(d.scale >= 0.65 && d.scale <= 1.7, 'scale ' + d.scale);
      assert(S.DETAIL[e[0]].list.includes(d.species), 'species not in map');
    }
  });
  const rate = kept / total;
  assert(rate > 0.2 && rate < 0.85, 'keep rate ' + rate.toFixed(2));
  return kept + '/' + total + ' kept (' + rate.toFixed(2) + ')';
});

test('fillFor stays inside its chunk', () => {
  let kept = 0;
  for (let i = 0; i < 24; i++) {
    const f = S.fillFor(3, -2, i, 'pebble');
    if (!f) continue;
    kept++;
    assert(f.dx >= 0 && f.dx <= 1200 && f.dz >= 0 && f.dz <= 1200, 'outside chunk');
  }
  assert(kept > 0, 'no fill kept');
  return kept + '/24 kept';
});

test('detailSeat rejects water and cliffs, seats gentle land', () => {
  const PM = 7 / 1.8;
  assert.strictEqual(S.detailSeat(() => 1 * PM, 0, 0, false), null, 'seated in water');
  assert.strictEqual(S.detailSeat((x) => 10 * PM + x * 2, 0, 0, false), null, 'seated on cliff');
  assert.strictEqual(S.detailSeat(() => NaN, 0, 0, false), null, 'seated on NaN');
  const y = S.detailSeat(() => 10 * PM, 0, 0, false);
  assert(y !== null && Math.abs(y - (10 * PM - 0.08 * PM)) < 1e-9, 'bad seat ' + y);
  const shore = S.detailSeat(() => 1.2 * PM, 0, 0, true);
  assert(shore !== null, 'shore stone rejected at shoreline');
  return 'water/cliff/NaN rejected, land + shore seated';
});

test('detail generation is bounded (perf budget)', () => {
  let count = 0;
  data.items.forEach((e) => { for (let i = 0; i < 2; i++) if (S.detailFor(e[0], e[1], e[2], i)) count++; });
  assert(count > 5000, 'too sparse: ' + count);
  assert(count < 26000, 'over budget: ' + count);
  return count + ' derived detail instances (pre-seating)';
});

test('forest pass: fallen logs join the tree undergrowth lists', () => {
  ['pine', 'broad', 'giant', 'cypress', 'snag'].forEach((sp) => assert(S.DETAIL[sp].list.includes('log'), sp + ' missing log'));
  return 'log in 5 tree lists';
});

test('contact occlusion: every species and detail kind has a shadow radius (water/snow-mound zero)', () => {
  const species = [...new Set(data.items.map((e) => e[0]))];
  species.forEach((sp) => assert(sp in S.SHADOW_R, sp + ' shadow radius missing'));
  Object.values(S.DETAIL).forEach((cfg) => cfg.list.forEach((sp2) => assert(sp2 in S.SHADOW_R, sp2 + ' shadow radius missing')));
  assert.strictEqual(S.SHADOW_R.lily, 0, 'lilies float on water: no ground shadow');
  assert.strictEqual(S.SHADOW_R.drift, 0, 'snow drifts are ground themselves: no shadow disc');
  assert(S.SHADOW_R.giant > S.SHADOW_R.pine && S.SHADOW_R.pine > S.SHADOW_R.shrub, 'shadow size follows canopy size');
  return species.length + ' species + detail kinds covered';
});

test('shortfall fixes: slope-tolerant kinds seat embedded on steeper ground, strict kinds still rejected', () => {
  const PM = 7 / 1.8;
  const slope15 = (x) => 10 * PM + x * 1.5;
  assert.strictEqual(S.detailSeat(slope15, 0, 0, false), null, 'strict gate seated slope 1.5');
  const s = S.detailSeatN(slope15, 0, 0, false, S.SLOPE_OK.snowrock);
  assert(s && s.slope > 1.4 && s.slope < 1.6, 'snowrock not seated on slope 1.5');
  assert(s.y < 10 * PM - 0.08 * PM, 'slope seat not embedded deeper: ' + s.y);
  assert(s.ny > 0.4 && s.ny < 0.75, 'normal not tilted: ny=' + s.ny);
  assert.strictEqual(S.detailSeat((x) => 10 * PM + x * 2.2, 0, 0, false, S.SLOPE_OK.snowrock), null, 'seated past slope limit');
  return 'slope 1.5 seats embedded+tilted for tolerant kinds, 2.2 rejected';
});

test('shortfall fixes: fill variety covers desert/arctic/void centres with real prototypes', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public', 'world-biome-scatter.js'), 'utf8');
  ['hoodoo', 'snowpine', 'crystal'].forEach((dom) => {
    assert(S.FILL[dom] && S.FILL[dom].length >= 3, dom + ' fill list too thin');
    S.FILL[dom].forEach((sp) => {
      assert(src.includes('P.' + sp + ' ='), 'no prototype for fill ' + sp);
      assert(sp in S.SHADOW_R, sp + ' shadow radius missing');
    });
  });
  assert(S.FILL.hoodoo.includes('bone') && S.FILL.snowpine.includes('snowrock') && S.FILL.crystal.includes('voidrock'), 'centre-fill kinds missing');
  return 'desert bone / arctic snowrock / void voidrock in fill lists';
});

test('organic contact edges: alpha is bounded, centred, and angularly irregular (no stamped circles)', () => {
  assert.strictEqual(S.contactAlpha(0, 0), 1, 'centre not full');
  assert.strictEqual(S.contactAlpha(1.3, 0), 0, 'outside disc not empty');
  assert.strictEqual(S.contactAlpha(NaN, 0), 0, 'NaN not empty');
  for (let i = -20; i <= 20; i++) for (let j = -20; j <= 20; j++) {
    const a = S.contactAlpha(i / 16, j / 16);
    assert(a >= 0 && a <= 1, 'alpha out of range ' + a);
  }
  const ring = [0, 0.7, 1.4, 2.1, 2.8, 3.5, 4.2, 4.9, 5.6].map((t) => S.contactAlpha(Math.cos(t) * 0.72, Math.sin(t) * 0.72));
  assert(new Set(ring.map((v) => v.toFixed(3))).size >= 5, 'same-radius alpha is circular: ' + ring.join(','));
  return 'centre 1, outside 0, ring varies across angles';
});

test('organic contact edges: per-instance shape is deterministic and bounded', () => {
  const a = S.contactShape(2564.7, 1058.4);
  const b = S.contactShape(2564.7, 1058.4);
  assert.deepStrictEqual(a, b, 'shape not deterministic');
  data.items.forEach((e) => {
    const s = S.contactShape(e[1], e[2]);
    assert(s.rot >= 0 && s.rot < Math.PI * 2, 'rot ' + s.rot);
    assert(s.sx >= 0.84 && s.sx <= 1.16 && s.sz >= 0.84 && s.sz <= 1.16, 'ellipse ' + s.sx + '/' + s.sz);
  });
  const shapes = new Set(data.items.slice(0, 500).map((e) => { const s = S.contactShape(e[1], e[2]); return s.sx.toFixed(2) + '/' + s.sz.toFixed(2); }));
  assert(shapes.size > 20, 'shapes repeat too much: ' + shapes.size);
  return shapes.size + ' distinct ellipses in first 500 items';
});

test('forest litter: tree species only, wider than the contact shadow', () => {
  const trees = ['pine', 'snowpine', 'broad', 'giant', 'cypress', 'snag'];
  assert.deepStrictEqual(Object.keys(S.LITTER_R).sort(), trees.slice().sort(), 'litter species drifted');
  trees.forEach((sp) => assert(S.LITTER_R[sp] > S.SHADOW_R[sp], sp + ' litter not wider than shadow'));
  const count = data.items.filter((e) => S.LITTER_R[e[0]]).length;
  assert(count > 1000, 'litter coverage too thin: ' + count);
  return count + ' litter discs under tree species';
});

console.log('\nworld-biome-scatter-detail: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
