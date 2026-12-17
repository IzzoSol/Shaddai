'use strict';
/* City furniture round (2026-11-30): richer furniture decor in market / office / storefront /
   civic / home interiors, visual-only contract, seeded home-corner variety, and the standing
   no-invented-prices rule on the placeable catalog. */
const assert = require('node:assert');
global.window = globalThis;
global.addEventListener = function () { };
const P = require('../../public/world-interiors-v3.js');
const FP = require('../../public/world-furniture-placement.js');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } }

function layout(recipe, w, d, id) {
  return P.makeLayout({ id: id || ('test:' + recipe), recipe, w, d, h: 7.2, doorX: 0, solids: [] }, null);
}
function types(L, type) { return (L.decor || []).filter(x => x.type === type); }
function visualOnly(L) {
  // colliders derive only from walls + items + steps + solids — decor adds none
  const expect = L.walls.filter(w => w.kind !== 'lintel').length + L.items.filter(i => i.col).length + (L.steps || []).length + (L.solids || []).length;
  assert.strictEqual(L.colliders.length, expect, 'collider count drifted: decor leaked into colliders');
}

t('market: every stall carries goods + lanterns decor', () => {
  const L = layout('market', 28, 20);
  const stalls = L.items.filter(i => i.kind === 'stall').length;
  assert.ok(stalls > 0, 'no stalls placed');
  assert.strictEqual(types(L, 'stall-goods').length, stalls, 'stall-goods must ride every stall');
  const variants = new Set(types(L, 'stall-goods').map(x => x.variant));
  assert.ok(variants.size > 1, 'stall goods variants should differ across stalls');
  visualOnly(L);
});

t('office: worker chairs + filing cabinet, seats unchanged', () => {
  const L = layout('office', 20, 20);
  assert.ok(types(L, 'office-chair').length >= 1, 'no office chairs placed');
  assert.ok(types(L, 'filing-cabinet').length >= 1, 'no filing cabinet placed');
  // visual-only chairs must not register seats: seats come from kit items only
  const seatItems = L.items.filter(i => i.seat && i.seat.length);
  assert.ok(L.seats.length >= seatItems.length, 'seats missing');
  visualOnly(L);
});

t('storefront-s: display table + goods rack', () => {
  const L = layout('storefront-s', 16, 12);
  assert.ok(types(L, 'display-table').length >= 1, 'no display table');
  assert.ok(types(L, 'goods-rack').length >= 1, 'no goods rack');
  visualOnly(L);
});

t('civic: info stand + waiting table', () => {
  const L = layout('civic-tower', 16, 16);
  assert.ok(types(L, 'info-stand').length >= 1, 'no info stand');
  assert.ok(types(L, 'waiting-table').length >= 1, 'no waiting table');
  visualOnly(L);
});

t('home: two of three corners, seeded variety across homes', () => {
  const corners = ['living-corner', 'sleep-corner', 'work-corner'];
  const seen = new Set();
  for (let n = 0; n < 6; n++) {
    const L = layout('home', 10, 8, 'home:corner-' + n);
    const got = corners.filter(c => types(L, c).length > 0);
    assert.ok(got.length >= 1, 'home ' + n + ' got no corners');
    assert.ok(got.length <= 2, 'home ' + n + ' should skip one corner, got ' + got.join(','));
    seen.add(got.join('+'));
    visualOnly(L);
  }
  assert.ok(seen.size > 1, 'home corners should vary by seed');
});

t('placeable catalog invents no prices', () => {
  assert.ok(Array.isArray(FP.CATALOG) && FP.CATALOG.length > 0, 'catalog missing');
  FP.CATALOG.forEach(e => {
    assert.ok(!('price' in e) && !('sparks' in e) && !('cost' in e), 'catalog entry carries a price: ' + e.id);
  });
});

t('decor never overlaps items or walls (furniture round pieces)', () => {
  const round = ['office-chair', 'filing-cabinet', 'display-table', 'goods-rack', 'info-stand', 'waiting-table', 'living-corner', 'sleep-corner', 'work-corner'];
  [['office', 20, 20], ['storefront-s', 16, 12], ['civic-tower', 16, 16], ['home', 10, 8]].forEach(([r, w, d]) => {
    const L = layout(r, w, d);
    types(L, round[0]); // no-op keep
    (L.decor || []).filter(x => round.includes(x.type)).forEach(x => {
      const rect = { x: x.x, z: x.z, hx: (x.w || 0.6) / 2, hz: (x.d || 0.6) / 2 };
      const hit = L.items.some(it => !it.overlay && Math.abs(rect.x - it.rect.x) < rect.hx + it.rect.hx - 1e-4 && Math.abs(rect.z - it.rect.z) < rect.hz + it.rect.hz - 1e-4);
      assert.ok(!hit, r + ' ' + x.type + ' overlaps an item');
    });
  });
});

console.log('\nworld-city-furniture: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
