/* world-furniture-seats.test.cjs — node tools/tests/world-furniture-seats.test.cjs
 * Furniture completeness guards (2026-11-28): every recipe lays out clean with BOTH the fallback sizes and the
 * real kit sizes (measured from shaddai_furniture_kit_v01.glb), every placed seat is player-sittable
 * (world-sit kinds), every use/NPC point is reachable, wall pieces carry a mount height. */
'use strict';
const path = require('path');
const assert = require('assert');
const ROOT = path.resolve(__dirname, '..', '..');
const P = require(path.join(ROOT, 'public/world-interiors-v3.js'));

const KIT = { 'anvil-station': [2, 1.38, 1.462], 'arcade-cabinet': [0.81, 0.91, 1.9], 'bar-counter': [3.06, 1.26, 1.1], 'bed-pod': [2.2, 1.32, 1.1],
  'broadcast-desk': [2.46, 0.8, 1.31], 'casino-table': [2.4, 1.05, 0.84], 'ceiling-light': [1.2, 1.2, 0.08], 'class-desk-row': [4, 1.21, 0.762],
  'comms-console': [1.2, 0.8, 1.308], 'counter': [3.08, 0.8, 1.05], 'desk': [1.6, 1.51, 1.26], 'gallery-frame': [1.6, 0.13, 1.4],
  'grow-rack': [2, 0.7, 2.4], 'holo-shelf': [1.6, 0.6, 2], 'hydro-station': [1.6, 0.71, 1.1], 'lectern': [0.8, 0.6, 1.196], 'lift': [2.2, 2.22, 3],
  'mail-terminal': [0.7, 0.5, 1.308], 'meeting-table': [2.8, 2.62, 0.87], 'planter': [0.8, 0.82, 0.99], 'rug': [3, 2, 0.02], 'server-rack': [0.8, 1.01, 2.2],
  'shelf': [2, 0.5, 2.1], 'sofa': [2.2, 0.9, 0.8], 'stall': [2.7, 1.58, 2.4], 'stash': [1.02, 0.63, 0.9], 'terminal': [0.8, 0.6, 1.404],
  'wardrobe': [1.2, 0.62, 2.2], 'workbench': [2, 0.78, 1.75] };
const lib = { kinds: Object.keys(KIT), meta: k => ({ footprint_m: [KIT[k][0], KIT[k][1]], height_m: KIT[k][2] }) };
const SIZES = { 'storefront-s': [16, 12, 6.4], 'storefront-l': [24, 16, 9.6], 'office': [20, 20, 12.8], 'office-mid': [20, 16, 16], 'market': [28, 20, 7.2],
  'techlab': [20, 16, 9.6], 'civic-tower': [16, 16, 48.4], 'home': [10, 8, 4], 'arcade': [20, 16, 8], 'gallery': [24, 16, 8], 'broadcast': [20, 16, 8],
  'studio': [12, 10, 5], 'deed-office': [28, 16, 8], 'campus': [36, 24, 10], 'bank': [20, 16, 8], 'forge': [20, 16, 8], 'shaddai-hall': [24, 18, 9],
  'dungeon': [20, 16, 8], 'castle-hall': [24, 18, 10], 'sand-dome': [14, 9, 5.5], 'sand-tower': [12, 12, 12], 'sand-stepped': [13, 10, 7],
  'sand-courtyard': [20, 18, 6], 'farm-tower': [18, 18, 40] };
const SIT = { sofa: 2, bench: 2, stool: 1, chair: 1, 'bar-stool': 1 };   // world-sit.js SEATS

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }
const lay = (r, furn) => P.makeLayout({ id: 'seats:' + r, recipe: r, w: SIZES[r][0], d: SIZES[r][1], h: SIZES[r][2], doorX: 0, solids: [] }, furn);

test('every recipe: no overlaps, uses + NPC slots reachable (fallback AND real kit sizes)', () => {
  for (const r of Object.keys(SIZES)) for (const [tag, furn] of [['fallback', null], ['kit', lib]]) {
    const L = lay(r, furn), reach = P.reachability(L), solid = L.items.filter(i => !i.overlay);
    for (let a = 0; a < solid.length; a++) {
      for (let c = a + 1; c < solid.length; c++) assert.ok(!P.rectsOverlap(solid[a].rect, solid[c].rect), r + '/' + tag + ' overlap ' + solid[a].kind + 'x' + solid[c].kind);
      L.walls.forEach(w => assert.ok(!P.rectsOverlap(solid[a].rect, w), r + '/' + tag + ' ' + solid[a].kind + ' in wall'));
    }
    L.uses.forEach(u => assert.ok(reach.ok(u.x, u.z), r + '/' + tag + ' use ' + u.type + '/' + u.kind + ' unreachable'));
    L.npcs.forEach(n => assert.ok(reach.ok(n.x, n.z), r + '/' + tag + ' npc ' + n.role + '/' + n.kind + ' unreachable'));
  }
});

test('every placed seat is player-sittable and clear of other colliders', () => {
  for (const r of Object.keys(SIZES)) for (const furn of [null, lib]) {
    const L = lay(r, furn);
    let sittable = 0; L.items.forEach(it => { if (SIT[it.kind]) sittable += SIT[it.kind]; });
    assert.strictEqual((L.seats || []).length, sittable, r + ': L.seats ' + (L.seats || []).length + ' vs sittable ' + sittable);
    (L.seats || []).forEach(s => {
      assert.ok(SIT[s.kind], r + ' seat kind ' + s.kind + ' not sittable');
      L.items.forEach(it => { if (it.col && it.kind !== s.kind) assert.ok(!(Math.abs(s.x - it.col.x) < it.col.hx && Math.abs(s.z - it.col.z) < it.col.hz), r + ' seat inside ' + it.kind + ' collider'); });
    });
  }
});

test('social rooms have seats: hall, castle-hall, arcade, home, office, gallery', () => {
  ['shaddai-hall', 'castle-hall', 'arcade', 'home', 'office', 'gallery'].forEach(r => {
    assert.ok((lay(r, null).seats || []).length >= 2, r + ' fallback seats');
    assert.ok((lay(r, lib).seats || []).length >= 2, r + ' kit seats');
  });
});

test('furniture completeness: work + storage everywhere; seating except dungeon; beds in homes', () => {
  const WORK = new Set(['desk', 'meeting-table', 'workbench', 'anvil-station', 'counter', 'stall', 'broadcast-desk', 'class-desk-row', 'lectern', 'casino-table', 'arcade-cabinet', 'hydro-station', 'comms-console', 'grow-rack', 'terminal', 'mail-terminal']);
  const STORAGE = new Set(['shelf', 'holo-shelf', 'stash', 'wardrobe', 'server-rack', 'grow-rack', 'stall']);
  const BED_RECIPES = new Set(['home', 'sand-dome', 'sand-tower', 'sand-stepped', 'sand-courtyard', 'farm-tower']);
  for (const r of Object.keys(SIZES)) for (const [tag, furn] of [['fallback', null], ['kit', lib]]) {
    const L = lay(r, furn), kinds = L.items.map(i => i.kind);
    assert.ok(kinds.some(k => WORK.has(k)), r + '/' + tag + ' has a work surface');
    assert.ok(kinds.some(k => STORAGE.has(k)), r + '/' + tag + ' has storage');
    if (r !== 'dungeon') assert.ok((L.seats || []).length >= 2, r + '/' + tag + ' has sittable seating');
    if (BED_RECIPES.has(r)) assert.ok(kinds.includes('bed-pod'), r + '/' + tag + ' has a bed/rest pod');
  }
});

test('kit-size regressions stay fixed: office desks + meeting table, castle council tables, storefront clerk', () => {
  const off = lay('office', lib);
  assert.strictEqual(off.items.filter(i => i.kind === 'desk').length, 8, 'office desks with kit sizes');
  assert.ok(off.items.some(i => i.kind === 'meeting-table'), 'office meeting table with kit sizes');
  assert.strictEqual(lay('castle-hall', lib).items.filter(i => i.kind === 'meeting-table').length, 2, 'castle council tables with kit sizes');
  assert.ok(lay('storefront-s', lib).npcs.some(n => n.role === 'clerk'), 'storefront clerk with kit sizes');
});

test('wall pieces hang: gallery frames carry a mount height and stay under the ceiling', () => {
  ['gallery', 'castle-hall'].forEach(r => lay(r, null).items.filter(i => i.kind === 'gallery-frame').forEach(it => {
    assert.ok(it.mountY > 0, r + ' frame mountY ' + it.mountY);
    assert.ok(it.mountY + it.h <= lay(r, null).ceil, r + ' frame top under ceiling');
  }));
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
