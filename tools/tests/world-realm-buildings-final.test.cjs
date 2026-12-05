/* world-realm-buildings-final.test.cjs — node tools/tests/world-realm-buildings-final.test.cjs
 * Finalization guards (2026-11-30): exact realm-town, realm-dress GLB-hook, landmark/citadel,
 * realm-home and sand/farm interior sizes stay furnished, lit, seated and reachable with both
 * fallback and real K12 kit furniture sizes; realm registration retries after a failed register;
 * the reef shop has a furnished plan. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
global.window = global;
const THREE = require(path.join(ROOT, 'tools/ual/node_modules/three/build/three.cjs'));
global.THREE = THREE;
const P = require(path.join(ROOT, 'public/world-interiors-v3.js'));
global.buildWorldInteriorsV3 = { pure: P };
require(path.join(ROOT, 'public/world-realm-homes.js'));
const rh = global.buildWorldRealmHomes({ THREE, scene: new THREE.Scene(), heightAt: () => 0 });
const RI = require(path.join(ROOT, 'public/world-reef-interiors.js'));

const KIT = { 'anvil-station': [2, 1.38, 1.462], 'arcade-cabinet': [0.81, 0.91, 1.9], 'bar-counter': [3.06, 1.26, 1.1], 'bed-pod': [2.2, 1.32, 1.1],
  'broadcast-desk': [2.46, 0.8, 1.31], 'casino-table': [2.4, 1.05, 0.84], 'ceiling-light': [1.2, 1.2, 0.08], 'class-desk-row': [4, 1.21, 0.762],
  'comms-console': [1.2, 0.8, 1.308], 'counter': [3.08, 0.8, 1.05], 'desk': [1.6, 1.51, 1.26], 'gallery-frame': [1.6, 0.13, 1.4],
  'grow-rack': [2, 0.7, 2.4], 'holo-shelf': [1.6, 0.6, 2], 'hydro-station': [1.6, 0.71, 1.1], 'lectern': [0.8, 0.6, 1.196], 'lift': [2.2, 2.22, 3],
  'mail-terminal': [0.7, 0.5, 1.308], 'meeting-table': [2.8, 2.62, 0.87], 'planter': [0.8, 0.82, 0.99], 'rug': [3, 2, 0.02], 'server-rack': [0.8, 1.01, 2.2],
  'shelf': [2, 0.5, 2.1], 'sofa': [2.2, 0.9, 0.8], 'stall': [2.7, 1.58, 2.4], 'stash': [1.02, 0.63, 0.9], 'terminal': [0.8, 0.6, 1.404],
  'wardrobe': [1.2, 0.62, 2.2], 'workbench': [2, 0.78, 1.75] };
const lib = { kinds: Object.keys(KIT), meta: k => ({ footprint_m: [KIT[k][0], KIT[k][1]], height_m: KIT[k][2] }) };
const SIT = { sofa: 2, bench: 2, stool: 1, chair: 1, 'bar-stool': 1 };
const WORK = new Set(['desk', 'meeting-table', 'workbench', 'anvil-station', 'counter', 'stall', 'broadcast-desk', 'class-desk-row', 'lectern', 'casino-table', 'arcade-cabinet', 'hydro-station', 'comms-console', 'grow-rack', 'terminal', 'mail-terminal']);
const STORAGE = new Set(['shelf', 'holo-shelf', 'stash', 'wardrobe', 'server-rack', 'grow-rack', 'stall']);
const HOME_LIKE = new Set(['home', 'earth-burrow', 'cave-home', 'leaf-tree-home', 'pod-home', 'forge-home', 'arctic-dome', 'sand-dome', 'sand-tower', 'sand-stepped', 'sand-courtyard']);
const REALM_STYLE = { desert: 'sand', arctic: 'ice', void: 'void', forest: 'forest', ocean: 'ocean', volcano: 'forge', darkforest: 'darkforest', meadow: 'meadow' };

let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok   ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + e.message); } }

function checkLayout(c, furn, tag) {
  assert.ok(P.RECIPES[c.recipe], `${c.id}: recipe ${c.recipe} exists`);
  if (c.style) assert.ok(P.STYLE_DEF[c.style], `${c.id}: style ${c.style} exists`);
  const L = P.makeLayout({ id: `final:${c.id}`, recipe: c.recipe, style: c.style, w: c.w, d: c.d, h: c.h, doorX: 0, solids: [] }, furn);
  const kinds = L.items.map(i => i.kind), solid = L.items.filter(i => !i.overlay), reach = P.reachability(L);
  for (let a = 0; a < solid.length; a++) {
    for (let b = a + 1; b < solid.length; b++) assert.ok(!P.rectsOverlap(solid[a].rect, solid[b].rect), `${c.id}/${tag} overlap ${solid[a].kind}x${solid[b].kind}`);
    L.walls.forEach(w => assert.ok(!P.rectsOverlap(solid[a].rect, w), `${c.id}/${tag} ${solid[a].kind} in wall`));
  }
  L.uses.forEach(u => assert.ok(reach.ok(u.x, u.z), `${c.id}/${tag} use ${u.type}/${u.kind} reachable`));
  L.npcs.forEach(n => assert.ok(reach.ok(n.x, n.z), `${c.id}/${tag} npc ${n.role}/${n.kind} reachable`));
  let sittable = 0; L.items.forEach(it => { if (SIT[it.kind]) sittable += SIT[it.kind]; });
  assert.strictEqual((L.seats || []).length, sittable, `${c.id}/${tag} seat slots match sittable furniture`);
  assert.ok(kinds.some(k => WORK.has(k)), `${c.id}/${tag} work surface`);
  assert.ok(kinds.some(k => STORAGE.has(k)), `${c.id}/${tag} storage`);
  if (c.recipe !== 'dungeon') assert.ok((L.seats || []).length >= 2, `${c.id}/${tag} seating >= 2`);
  assert.ok(L.lights.length >= 1, `${c.id}/${tag} lit`);
  assert.ok(L.decor.length >= 3, `${c.id}/${tag} dressed`);
  if (HOME_LIKE.has(c.recipe)) {
    assert.ok(kinds.includes('bed-pod'), `${c.id}/${tag} bed`);
    assert.ok(kinds.includes('stash'), `${c.id}/${tag} stash`);
    assert.ok(kinds.includes('wardrobe'), `${c.id}/${tag} wardrobe`);
    assert.ok(L.uses.some(u => u.type === 'rest' || u.type === 'respawn'), `${c.id}/${tag} rest/respawn use`);
  }
  return L;
}
function checkCase(c) { checkLayout(c, null, 'fallback'); checkLayout(c, lib, 'kit'); }

function glbJson(file) { const b = fs.readFileSync(file); const len = b.readUInt32LE(12); return JSON.parse(b.toString('utf8', 20, 20 + len)); }
function realmOfFile(f) { const m = f.match(/shaddai_dist_([^_]+)_/) || f.match(/shaddai_realm_landmarks_([^_]+)_/); return m && m[1]; }
function dressCases() {
  const files = new Set();
  for (const f of ['public/assets/world/realm-dress-v1.json', 'public/assets/world/realm-towns-v2.json']) {
    const j = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    (function walk(x) { if (!x) return; if (Array.isArray(x)) x.forEach(walk); else if (typeof x === 'object') { if (x.file) files.add(x.file.split('?')[0]); Object.values(x).forEach(walk); } })(j);
  }
  const seen = new Map();
  for (const f of [...files].sort()) {
    const p = path.join(ROOT, 'public', f); assert.ok(fs.existsSync(p), `dress file exists ${f}`);
    for (const n of glbJson(p).nodes || []) {
      const e = n.extras || {};
      if (/^hook_interior_/.test(n.name || '') && e.interior_recipe) {
        const realm = realmOfFile(f), c = { id: `${f}:${n.name}`, recipe: e.interior_recipe, w: e.interior_w || 12, d: e.interior_d || 10, h: e.interior_h || 4, style: REALM_STYLE[realm] || null };
        seen.set([c.recipe, c.w, c.d, c.h, c.style].join('|'), c);
      }
    }
  }
  return [...seen.values()];
}

test('realm-town exact KIND sizes/styles are furnished and reachable', () => {
  const KIND = { hall: ['shaddai-hall', 23, 17, 8.5], shop: ['storefront-s', 13, 11, 4.0], tower: ['office', 15, 15, 3.8], inn: ['home', 17, 13, 4.0], workshop: ['techlab', 17, 13, 6.0], apartments: ['home', 13, 13, 3.6] };
  for (const realm of ['desert', 'arctic', 'void', 'forest', 'ocean', 'volcano', 'darkforest', 'meadow', 'grid', 'suburb']) {
    const style = REALM_STYLE[realm] || null; if (style) assert.ok(P.STYLE_DEF[style], `${realm} style ${style}`);
    for (const [kind, v] of Object.entries(KIND)) checkCase({ id: `${realm}:${kind}`, recipe: realm === 'volcano' && kind === 'workshop' ? 'forge' : v[0], w: v[1], d: v[2], h: v[3], style });
  }
});

test('realm-dress GLB hook interiors are furnished and reachable at their shipped sizes', () => {
  const cases = dressCases(); assert.ok(cases.length >= 25, `unique dress hook combos ${cases.length}`);
  cases.forEach(checkCase);
});

test('landmark and citadel interiors are furnished and reachable', () => {
  [
    { id: 'landmark-int:anvil', recipe: 'forge', w: 23, d: 17, h: 6, style: null },
    { id: 'landmark-int:exchange', recipe: 'bank', w: 18, d: 14, h: 6, style: null },
    { id: 'landmark-int:hearth', recipe: 'shaddai-hall', w: 23, d: 17, h: 6, style: null },
    { id: 'citadel-throne', recipe: 'castle-hall', w: 23, d: 17, h: 8.5, style: 'void' },
    { id: 'citadel-dungeon', recipe: 'dungeon', w: 30, d: 22, h: 7, style: 'void' },
    { id: 'citadel-fort', recipe: 'castle-hall', w: 18, d: 14, h: 6, style: 'void' }
  ].forEach(checkCase);
});

test('realm homes at registration sizes keep bed/stash/wardrobe and a reachable crafter', () => {
  for (const [type, T] of Object.entries(rh.types)) {
    const c = { id: type, recipe: type, w: Math.min(T.size[0] - 2, 14), d: Math.min(T.size[1] - 2, 9), h: T.size[2], style: T.style };
    const L = checkLayout(c, null, 'fallback'); checkLayout(c, lib, 'kit');
    assert.ok(L.npcs.some(n => n.role === 'crafter') || L.uses.some(u => u.type === 'craft'), `${type} craft point present`);
  }
});

test('sand and farm recipes carry home storage at recipe sizes', () => {
  for (const r of ['sand-dome', 'sand-tower', 'sand-stepped', 'sand-courtyard', 'farm-tower']) {
    const s = P.RECIPES[r].size; checkCase({ id: r, recipe: r, w: s[0], d: s[1], h: s[2], style: P.RECIPES[r].style || null });
  }
});

test('realm interior registration retries after a failed register', () => {
  require(path.join(ROOT, 'public/world-realm-interiors.js'));
  let calls = 0;
  global.__interiorsV3 = { register: () => { calls++; if (calls === 1) throw new Error('transient'); } };
  global.__realmKitBuildings = [{ id: 'final-retry:desert:shop', realm: 'desert', kind: 'shop', x: 0, z: 0, yaw: 0, s: 1, canon: null }];
  global.__realmDressInteriors = [];
  global.WorldRealmInteriors.sync();
  assert.strictEqual(global.WorldRealmInteriors.stats().failed, 1, 'first register failed');
  global.WorldRealmInteriors.sync();
  assert.strictEqual(calls, 2, 'second sync retried');
  assert.strictEqual(global.WorldRealmInteriors.stats().registered, 1, 'retry registered');
  global.WorldRealmInteriors.sync();
  assert.strictEqual(calls, 2, 'registered building is not registered twice');
});

test('reef shop is furnished inside its shell with the door corridor clear', () => {
  const kinds = RI.plan('shop').map(p => p.kind);
  ['shelf', 'stash', 'holo-shelf', 'terminal', 'ceiling-light'].forEach(k => assert.ok(kinds.includes(k), `reef shop has ${k}`));
  assert.deepStrictEqual(RI.issues('shop'), [], RI.issues('shop').join('; '));
  const main = fs.readFileSync(path.join(ROOT, 'public/world-main.js'), 'utf8');
  assert.ok(main.includes('RI.dressShop'), 'world-main dresses reef shops');
});

test('windows and glow sit on the real designed district buildings, not stand-in towers', () => {
  const A = require(path.join(ROOT, 'public/world-building-accents.js'));
  const dist = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/world/grid-fabric-districts-v1.json'), 'utf8'));
  assert.ok(dist.items.length >= 240, 'designed district placements present: ' + dist.items.length);
  const SIZES = { 'sc-tower-spire': { x: 17, z: 17, y: 48 }, 'sc-tower-setback': { x: 20, z: 20, y: 40 }, 'sc-tower-slab': { x: 22, z: 16, y: 34 }, 'sc-civic-tower': { x: 16.6, z: 16.9, y: 48.4 }, 'sc-office': { x: 20.9, z: 20.6, y: 14.9 }, 'sc-office-mid': { x: 20.6, z: 16.6, y: 18 }, 'sc-storefront-s': { x: 17, z: 14.2, y: 8.9 }, 'sc-storefront-l': { x: 24.6, z: 17.1, y: 11.6 }, 'sc-market': { x: 29, z: 21, y: 7.2 }, 'sc-techlab': { x: 24.3, z: 17.2, y: 13.6 } };
  const keys = new Set(dist.items.map(i => i.key));
  for (const [key, size] of Object.entries(SIZES)) {
    assert.ok(keys.has(key), 'designed district places real type ' + key);
    assert.ok(fs.existsSync(path.join(ROOT, 'public/assets/models/shaddai-city', key + '.glb')), 'real GLB exists for ' + key);
    const tags = A.plan(size, key).stats.tags;
    if (key === 'sc-market') assert.ok((tags.canopy || 0) >= 1 || (tags['sign-plate'] || 0) >= 1, key + ' open market carries canopy/signage accents');
    else assert.ok((tags['window-glow'] || 0) >= 4, key + ' carries lit windows on the real building: ' + tags['window-glow']);
  }
  const clusters = fs.readFileSync(path.join(ROOT, 'public/world-clusters-v4.js'), 'utf8');
  assert.ok(clusters.includes('WorldBuildingAccents.buildPart'), 'clusters append accents to real district GLB parts');
});

test('realm towns place real per-realm buildings and the Observatory keeps its identity', () => {
  const towns = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/world/realm-towns-v2.json'), 'utf8'));
  const files = new Set();
  (function walk(x) { if (!x) return; if (Array.isArray(x)) x.forEach(walk); else if (typeof x === 'object') { if (x.file) files.add(x.file.split('?')[0]); Object.values(x).forEach(walk); } })(towns);
  for (const realm of ['desert', 'arctic', 'void', 'forest', 'ocean', 'volcano', 'darkforest', 'meadow']) {
    const own = [...files].filter(f => f.includes('shaddai_dist_' + realm + '_') || f.includes('shaddai_realm_landmarks_' + realm + '_'));
    assert.ok(own.length >= 5, realm + ' town uses its own real buildings: ' + own.length);
    own.forEach(f => assert.ok(fs.existsSync(path.join(ROOT, 'public', f)), 'realm GLB exists ' + f));
  }
  const interiors = fs.readFileSync(path.join(ROOT, 'public/world-interiors.js'), 'utf8');
  assert.ok(interiors.includes('OBSERVATORY IDENTITY'), 'observatory identity present');
  assert.ok(interiors.includes('observatory'), 'observatory prop builder present');
  assert.ok(fs.existsSync(path.join(ROOT, 'public/assets/kits/shaddai_hall_oracle_v01.glb')), 'real ORACLE hall GLB exists');
});

test('every enterable real building carries finished door and window detail', () => {
  const A = require(path.join(ROOT, 'public/world-building-accents.js'));
  const SIZES = { 'sc-tower-spire': { x: 17, z: 17, y: 48 }, 'sc-tower-setback': { x: 20, z: 20, y: 40 }, 'sc-tower-slab': { x: 22, z: 16, y: 34 }, 'sc-civic-tower': { x: 16.6, z: 16.9, y: 48.4 }, 'sc-office': { x: 20.9, z: 20.6, y: 14.9 }, 'sc-office-mid': { x: 20.6, z: 16.6, y: 18 }, 'sc-storefront-s': { x: 17, z: 14.2, y: 8.9 }, 'sc-storefront-l': { x: 24.6, z: 17.1, y: 11.6 }, 'sc-techlab': { x: 24.3, z: 17.2, y: 13.6 } };
  for (const [key, size] of Object.entries(SIZES)) {
    const tags = A.plan(size, key).stats.tags;
    assert.ok((tags['door-threshold'] || 0) >= 1, key + ' door threshold');
    if (key !== 'sc-tower-spire') assert.ok((tags['door-frame'] || 0) >= 3, key + ' door frame jambs+lintel: ' + tags['door-frame']);
    if (['sc-office', 'sc-office-mid', 'sc-storefront-s', 'sc-storefront-l', 'sc-techlab'].includes(key)) {
      assert.ok((tags['door-handle'] || 0) >= 2, key + ' door handles');
      assert.ok((tags['window-sill'] || 0) >= 2, key + ' window sills');
      assert.ok((tags['window-frame'] || 0) >= 2, key + ' window frames');
    }
  }
  global.window = global;
  require(path.join(ROOT, 'public/world-realm-dress.js'));
  const plan = global.WorldRealmDress.realmWindowPlan(14, 11, 15, 'desert', null);
  assert.ok(plan.windows.length >= 10, 'realm windows planned: ' + plan.windows.length);
  assert.ok(plan.trim.length >= 20, 'realm trim incl sills+door planned: ' + plan.trim.length);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
