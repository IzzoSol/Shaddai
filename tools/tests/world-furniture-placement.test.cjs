'use strict';
/* Placeable purchased furniture (2026-11-28): owned-home gate, transactional place/pickup,
   persistence across store reload, layout seat + collider registration, WorldSit seat use. */
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
global.window = globalThis; // world modules attach to window at load
global.addEventListener = function () { };
const P = require('../../public/world-interiors-v3.js');
const FP = require('../../public/world-furniture-placement.js');
const Sit = require('../../public/world-sit.js');

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('PASS', name); } catch (e) { fail++; console.log('FAIL', name, '-', e.message); } }

function storageStub() {
  const mem = {};
  return { mem, getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
}
function invStub(items) {
  return {
    items: Object.assign({}, items),
    get(k) { return this.items[k] || 0; },
    add(k, n) { this.items[k] = (this.items[k] || 0) + n; return this.items[k]; },
    take(k, n) { if ((this.items[k] || 0) < n) return false; this.items[k] -= n; return true; },
    all() { return Object.assign({}, this.items); }
  };
}
function homeBuilding(ownerId) {
  return { id: 'home:test', recipe: 'home', w: 10, d: 8, h: 4.2, doorX: 0, solids: [], ownerId, short: 'test', cx: 1000, cz: 2000, rot: 0 };
}
function makePlacement(b, inv, storage, userId) {
  return FP.create({
    P, inventory: inv, storage, userId,
    getBuilding: id => (id === b.id ? b : null),
    applyPlacements: (bb, ps) => { bb.placedFurniture = ps; bb._placedRevision = (bb._placedRevision || 0) + 1; return true; }
  });
}

const storage = storageStub();
const inv = invStub({ 'furn-sofa': 1, 'gl-holo-frame': 1 });
const b = homeBuilding('u1');
const fp = makePlacement(b, inv, storage, 'u1');
let sofaPlacement = null;

t('catalog: gallery shop frames are buyable wall pieces; core furniture has no invented price path', () => {
  const frame = FP.CATALOG.find(e => e.id === 'gl-holo-frame');
  assert.ok(frame && frame.kind === 'gallery-frame' && frame.surface === 'wall' && frame.source === 'gallery-shop');
  const sofa = FP.CATALOG.find(e => e.id === 'furn-sofa');
  assert.ok(sofa && sofa.source === 'proposal', 'core furniture acquisition stays PROPOSAL until Israel sets SKUs/prices');
});

t('walls/furniture r2 decor present, visual-only for colliders/uses', () => {
  const L = P.makeLayout(homeBuilding('u1'), null);
  const types = L.decor.map(d => d.type);
  assert.ok(types.includes('wall-art'), 'wall art slot');
  assert.ok(types.includes('window-treatment'), 'window treatment slot');
  assert.ok(types.includes('lamp'), 'lamp dressing');
  assert.ok(types.includes('tabletop-props'), 'tabletop props');
  const expected = L.walls.filter(w => w.kind !== 'lintel').length + L.items.filter(i => i.col).length + L.solids.length + (L.steps || []).length;
  assert.strictEqual(L.colliders.length, expected, 'decor adds no colliders beyond kit items');
  assert.strictEqual(L.uses.length, 4, 'home uses preserved');
});

t('non-owned home cannot place and consumes nothing', () => {
  const other = homeBuilding('someone-else');
  const fpOther = makePlacement(other, inv, storageStub(), 'u1');
  const r = fpOther.place(other, 'furn-sofa', -3, 0.5, 0);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(inv.get('furn-sofa'), 1);
});

t('blocked placement does not consume inventory', () => {
  const r = fp.place(b, 'furn-sofa', 0, -1.6, 0); // overlaps the recipe sofa
  assert.strictEqual(r.ok, false);
  assert.strictEqual(inv.get('furn-sofa'), 1);
  assert.strictEqual(fp.list(b).length, 0);
});

t('seat-blocked placement is refused before consuming', () => {
  const r = fp.place(b, 'furn-sofa', 0, -3, 2); // facing the back wall: no reachable seat approach
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.msg, 'Seat would be blocked');
  assert.strictEqual(inv.get('furn-sofa'), 1);
});

t('place consumes exactly one owned piece and persists across store reload', () => {
  const r = fp.place(b, 'furn-sofa', -3, 0.5, 0);
  assert.strictEqual(r.ok, true, r.msg);
  sofaPlacement = r.placement;
  assert.strictEqual(inv.get('furn-sofa'), 0);
  assert.ok(storage.mem[FP.STORE_KEY], 'placement written to the save namespace key');
  const reloaded = FP.createStore(storage);
  assert.deepStrictEqual(reloaded.placementsFor(b.id), [sofaPlacement]);
  const fp2 = makePlacement(b, inv, storage, 'u1');
  assert.strictEqual(fp2.list(b).length, 1);
});

t('placed sofa registers layout seats and a collider', () => {
  const L = P.makeLayout(b, null);
  assert.strictEqual(L.placed.length, 1);
  assert.strictEqual(L.placedRejected.length, 0);
  assert.strictEqual(L.seats.length, 4, 'recipe sofa 2 + placed sofa 2');
  assert.ok(L.colliders.some(c => c.kind === 'furn:sofa' && c.x === -3 && c.z === 0.5), 'placed sofa collider present');
  const item = L.items.find(i => i.placed && i.placementId === sofaPlacement.id);
  assert.ok(item && item.col, 'placed item is solid');
});

t('WorldSit derives the placed seat and sitting works', () => {
  const player = { x: 0, z: 0 };
  global.__interiorsV3 = { isInside: () => true, current: () => b, layoutOf: () => P.makeLayout(b, null), layoutRevision: () => b._placedRevision || 0 };
  global.__w3dDebug = { playerPos: player };
  const sit = global.WorldSit;
  const seats = sit.seats();
  const placedSeat = seats.find(s => s.placementId === sofaPlacement.id);
  assert.ok(placedSeat, 'WorldSit sees the placed seat');
  player.x = placedSeat.x + placedSeat.fx * 0.5 * P.U;
  player.z = placedSeat.z + placedSeat.fz * 0.5 * P.U;
  assert.strictEqual(sit.sitNearest(), true, 'sit succeeds');
  assert.strictEqual(sit.isSeated(), true);
  sit.stand();
});

t('wall frame places on the back wall and pickup returns it', () => {
  const r = fp.place(b, 'gl-holo-frame', 0, 0, 0);
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(r.placement.z, -3.72, 'normalized onto the back wall');
  assert.strictEqual(inv.get('gl-holo-frame'), 0);
  const back = fp.pickup(b, r.placement.id, { playerLocal: { x: 0, z: -2 } });
  assert.strictEqual(back.ok, true, back.msg);
  assert.strictEqual(inv.get('gl-holo-frame'), 1);
});

t('pickup requires proximity, then returns exactly one item', () => {
  const far = fp.pickup(b, sofaPlacement.id, { playerLocal: { x: 4, z: 3 } });
  assert.strictEqual(far.ok, false);
  assert.strictEqual(inv.get('furn-sofa'), 0);
  const near = fp.pickup(b, sofaPlacement.id, { playerLocal: { x: -3, z: 0.5 } });
  assert.strictEqual(near.ok, true, near.msg);
  assert.strictEqual(inv.get('furn-sofa'), 1);
  assert.strictEqual(fp.list(b).length, 0);
  const again = fp.pickup(b, sofaPlacement.id, { playerLocal: { x: -3, z: 0.5 } });
  assert.strictEqual(again.ok, false);
  assert.strictEqual(inv.get('furn-sofa'), 1, 'no duplicate return');
  const L = P.makeLayout(b, null);
  assert.strictEqual(L.seats.length, 2, 'placed seats gone after pickup');
});

t('save system syncs the furniture namespace', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../public/world-saves.js'), 'utf8');
  assert.ok(src.includes("furniture: 'shd_furniture_placements_v1'"), 'furniture namespace present');
  assert.ok(src.includes("'furniture'"), 'furniture in NS_KEYS');
});

t('r3: grid snap, wall-flush assist, and panel snap normalize candidates', () => {
  const b2 = homeBuilding('u1');
  const sofaE = FP.CATALOG.find(e => e.id === 'furn-sofa');
  const frameE = FP.CATALOG.find(e => e.id === 'gl-holo-frame');
  const g = FP.normalizeCandidate(sofaE, b2, 0.13, 0.37, 0, P, null, 0);
  assert.strictEqual(g.x, 0.25); assert.strictEqual(g.z, 0.25); assert.strictEqual(g.snapped, 'grid');
  const w = FP.normalizeCandidate(sofaE, b2, 0, -3.55, 0, P, null, 0);   // back edge near back wall (inner z0=-3.8)
  assert.strictEqual(w.snapped, 'wall');
  assert.ok(Math.abs((w.z - 0.45) - (-3.8 + 0.02)) < 1e-6, 'flush to back wall');
  const p = FP.normalizeCandidate(frameE, b2, 1.0, 0, 0, P, null, 0);   // near the 1.25 panel centre on the back wall
  assert.strictEqual(p.snapped, 'panel');
  assert.ok(Math.abs(p.x - 1.25) < 1e-6 || Math.abs(p.x + 1.25) < 1e-6 || Math.abs(p.x - 3.75) < 1e-6 || Math.abs(p.x + 3.75) < 1e-6, 'snapped to a panel centre: ' + p.x);
});

t('r3: 45° placement accepted, seats register, persists r8', () => {
  const st = storageStub(); const iv = invStub({ 'furn-sofa': 1 });
  const b3 = homeBuilding('u1'); const fp3 = makePlacement(b3, iv, st, 'u1');
  let r = null;
  outer: for (const r8 of [1, 3, 5, 7]) for (const spot of [[3.0, 1.75], [2.75, 1.75], [-2.2, 0.2], [3.0, 2.25], [-3.0, 1.0]]) { r = fp3.place(b3, 'furn-sofa', spot[0], spot[1], 0, r8); if (r.ok) break outer; }
  assert.strictEqual(r.ok, true, r.msg);   // 45° step
  assert.strictEqual(r.placement.r8 % 2, 1, 'odd r8 = 45° heading');
  const L = P.makeLayout(b3, null);
  assert.strictEqual(L.placed.length, 1);
  assert.strictEqual(L.placed[0].r8, r.placement.r8);
  assert.strictEqual(L.seats.length, 4, 'two recipe seats + two placed-sofa seats at 45°');
  const fp3b = makePlacement(b3, iv, st, 'u1');
  assert.strictEqual(fp3b.list(b3)[0].r8, r.placement.r8, 'r8 persists across store reload');
});

t('r3: realm deed homes (v3-registered, ownerId) are covered by placement', () => {
  require('../../public/world-realm-homes.js');   // realm home recipes inject into interiors-v3 at build time in live boot
  globalThis.__realmHomesDefineStyles(P);
  const st = storageStub(); const iv = invStub({ 'furn-sofa': 1 });
  const rb = { id: 'realmhome:earth:1', recipe: 'earth-burrow', w: 12, d: 8, h: 4.2, doorX: 0, solids: [], ownerId: 'u1', cx: 0, cz: 0, rot: 0 };
  const fpr = makePlacement(rb, iv, st, 'u1');
  assert.strictEqual(fpr.isOwnedHome(rb), true, 'realm home ownership proof via ownerId');
  let v = null;
  for (const spot of [[-3, 0.5], [3, 1.5], [-4, 1.5], [4, -0.5], [0, 2]]) { v = fpr.validate(rb, 'furn-sofa', spot[0], spot[1], 0, 0); if (v.ok) break; }
  assert.strictEqual(v.ok, true, v.msg);
});

t('r3: walls/furniture decor deeper, still visual-only', () => {
  const L = P.makeLayout(homeBuilding('u1'), null);
  const types = L.decor.map(d => d.type);
  assert.ok(types.includes('wall-sconce'), 'wall sconces present');
  assert.ok(types.includes('bedding'), 'bedding on bed-pod');
  assert.ok(types.includes('dining-set'), 'dining set in home');
  assert.ok(L.decor.some(d => d.type === 'wall-art' && d.variant != null), 'art variants assigned');
  assert.ok(L.decor.some(d => d.type === 'tabletop-props' && d.variant != null), 'tabletop variants assigned');
  const expected = L.walls.filter(w => w.kind !== 'lintel').length + L.items.filter(i => i.col).length + L.solids.length + (L.steps || []).length;
  assert.strictEqual(L.colliders.length, expected, 'r3 decor adds no colliders');
  assert.strictEqual(L.uses.length, 4, 'home uses preserved');
});

t('storage seam: placed stash holds real inventory counts and refuses pickup until emptied', () => {
  const st = storageStub(); const iv = invStub({ 'furn-stash': 1, 'test-gem': 3, 'test-wood': 30 });
  const bs = homeBuilding('u1'); const fps = makePlacement(bs, iv, st, 'u1');
  const spot = fps.suggestSpot(bs, 'furn-stash');
  assert.ok(spot, 'stash spot suggested');
  const placed = fps.place(bs, 'furn-stash', spot.x, spot.z, spot.q, spot.r8);
  assert.strictEqual(placed.ok, true, placed.msg);
  const pid = placed.placement.id;
  assert.strictEqual(FP.CONTAINER_CAPACITY.stash, 24);
  assert.strictEqual(fps.containers(bs).length, 1);
  const far = fps.deposit(bs, pid, 'test-gem', 2, { playerLocal: { x: 4, z: 3 } });
  assert.strictEqual(far.ok, false, 'deposit requires proximity when player position is supplied');
  assert.strictEqual(iv.get('test-gem'), 3);
  const dep = fps.deposit(bs, pid, 'test-gem', 2, { playerLocal: { x: placed.placement.x, z: placed.placement.z } });
  assert.strictEqual(dep.ok, true, dep.msg);
  assert.strictEqual(iv.get('test-gem'), 1);
  assert.strictEqual(dep.storage.used, 2);
  assert.strictEqual(dep.storage.contents['test-gem'], 2);
  const full = fps.deposit(bs, pid, 'test-wood', 23, { playerLocal: { x: placed.placement.x, z: placed.placement.z } });
  assert.strictEqual(full.ok, false, 'capacity blocks overflow');
  assert.strictEqual(iv.get('test-wood'), 30, 'overflow consumes nothing');
  const blockedPickup = fps.pickup(bs, pid, { playerLocal: { x: placed.placement.x, z: placed.placement.z } });
  assert.strictEqual(blockedPickup.ok, false);
  assert.strictEqual(blockedPickup.msg, 'Empty storage before pickup');
  const reloaded = makePlacement(bs, iv, st, 'u1');
  assert.strictEqual(reloaded.list(bs).find(p => p.id === pid).storage.contents['test-gem'], 2, 'contents persist across store reload');
  const wd = fps.withdraw(bs, pid, 'test-gem', 2, { playerLocal: { x: placed.placement.x, z: placed.placement.z } });
  assert.strictEqual(wd.ok, true, wd.msg);
  assert.strictEqual(iv.get('test-gem'), 3);
  assert.strictEqual(wd.storage.used, 0);
  const back = fps.pickup(bs, pid, { playerLocal: { x: placed.placement.x, z: placed.placement.z } });
  assert.strictEqual(back.ok, true, back.msg);
  assert.strictEqual(iv.get('furn-stash'), 1);
});

t('homes-detail 2026-11-30: high-end kinds get lived-in accent groupings like their core forms', () => {
  const sofaKinds = FP.accentSpotsFor('he-city-sofa', 0, 0, 0, [2.4, 1.0]).map(s => s.kind);
  assert.ok(sofaKinds.includes('rug') && sofaKinds.includes('gallery-frame') && sofaKinds.includes('planter'), 'he sofa accents: ' + sofaKinds.join(','));
  const bedKinds = FP.accentSpotsFor('he-void-bed', 0, 0, 0, [2.3, 1.5]).map(s => s.kind);
  assert.ok(bedKinds.includes('rug') && bedKinds.includes('stash'), 'he bed accents: ' + bedKinds.join(','));
  const tableKinds = FP.accentSpotsFor('he-desert-table', 0, 0, 0, [1.9, 1.0]).map(s => s.kind);
  assert.ok(tableKinds.includes('rug') && tableKinds.includes('planter'), 'he table accents: ' + tableKinds.join(','));
  const shelfKinds = FP.accentSpotsFor('he-forest-shelf', 0, 0, 0, [2.0, 0.5]).map(s => s.kind);
  assert.ok(shelfKinds.includes('rug') && shelfKinds.includes('planter'), 'he shelf accents: ' + shelfKinds.join(','));
});

t('finite: bad coords and bad player positions fail closed, valid paths unchanged', () => {
  const st = storageStub(); const iv = invStub({ 'furn-sofa': 1, 'gl-holo-frame': 1, 'furn-stash': 1, 'test-gem': 2 });
  const bf = homeBuilding('u1'); const fpf = makePlacement(bf, iv, st, 'u1');
  assert.strictEqual(fpf.validate(bf, 'furn-sofa', NaN, NaN, 0, 0).ok, false, 'NaN spot refused, not normalized to room centre');
  assert.strictEqual(fpf.validate(bf, 'furn-sofa', Infinity, 0.5, 0, 0).ok, false, 'Infinity spot refused');
  assert.strictEqual(fpf.validate(bf, 'gl-holo-frame', NaN, 0, 0, 0).ok, false, 'NaN wall frame refused, not panel-snapped to centre');
  const bad = fpf.place(bf, 'furn-sofa', NaN, NaN, 0, 0);
  assert.strictEqual(bad.ok, false); assert.strictEqual(iv.get('furn-sofa'), 1, 'bad place consumes nothing'); assert.strictEqual(fpf.list(bf).length, 0);
  const good = fpf.place(bf, 'furn-sofa', -3, 0.5, 0, 0);
  assert.strictEqual(good.ok, true, good.msg); assert.strictEqual(iv.get('furn-sofa'), 0);
  assert.strictEqual(fpf.pickup(bf, good.placement.id, { playerLocal: { x: NaN, z: NaN } }).ok, false, 'NaN player position cannot pick up remotely');
  assert.strictEqual(fpf.pickup(bf, good.placement.id, { playerLocal: { x: Infinity, z: 0.5 } }).ok, false, 'Infinity player position cannot pick up');
  assert.strictEqual(fpf.list(bf).length, 1, 'piece stays placed after refused pickups');
  assert.strictEqual(fpf.pickup(bf, good.placement.id, { playerLocal: { x: -3, z: 0.5 } }).ok, true, 'near pickup still works');
  const spot = fpf.suggestSpot(bf, 'furn-stash'); const stash = fpf.place(bf, 'furn-stash', spot.x, spot.z, spot.q, spot.r8);
  assert.strictEqual(stash.ok, true, stash.msg);
  assert.strictEqual(fpf.deposit(bf, stash.placement.id, 'test-gem', 1, { playerLocal: { x: NaN, z: 0 } }).ok, false, 'NaN player position cannot deposit remotely');
  assert.strictEqual(iv.get('test-gem'), 2, 'refused deposit consumes nothing');
  assert.strictEqual(fpf.deposit(bf, stash.placement.id, 'test-gem', 1, { playerLocal: { x: stash.placement.x, z: stash.placement.z } }).ok, true, 'near deposit still works');
  assert.strictEqual(fpf.withdraw(bf, stash.placement.id, 'test-gem', 1, { playerLocal: { x: 0, z: NaN } }).ok, false, 'NaN player position cannot withdraw remotely');
  const store = FP.createStore(storageStub());
  store.setPlacements(bf.id, [{ id: 'pl-huge', itemId: 'furn-sofa', kind: 'sofa', x: 1e308, z: 0, q: 0, r8: 0 }]);
  assert.strictEqual(store.placementsFor(bf.id).length, 0, 'huge coords that overflow rounding are refused, never persisted as Infinity');
  const n = FP.normalizeCandidate(FP.CATALOG.find(e => e.id === 'furn-sofa'), bf, NaN, 0.5, 0, P, null, 0);
  assert.ok(!isFinite(n.x), 'normalize keeps bad coords non-finite instead of laundering to 0');
});

t('persisted state: corrupt placements, contents, and seq fail closed', () => {
  const st = storageStub();
  st.mem[FP.STORE_KEY] = JSON.stringify({
    version: 1,
    seq: 4294967297,
    homes: {
      'home:test': [
        { id: 'pl-1', itemId: 'furn-stash', kind: 'stash', x: 0, z: 0, q: 0, r8: 0 },
        { id: 'pl-1', itemId: 'furn-stash', kind: 'stash', x: 1, z: 0, q: 0, r8: 0 },
        { id: 'pl-2', itemId: 'furn-sofa', kind: 'stash', x: '2', z: true, q: 'bad', r8: '3' },
        { id: 'pl-3', itemId: 'unknown', kind: 'mystery', x: null, z: 0, q: 0, r8: 0 },
        { id: 'pl-4', itemId: 'furn-sofa', kind: 'sofa', x: 2, z: 0, q: 0, r8: 0 }
      ]
    },
    containers: { 'home:test': { 'pl-1': { gem: 999, wood: 2 }, 'pl-4': { gem: 5 } } }
  });
  const store = FP.createStore(st);
  assert.deepStrictEqual(store.placementsFor('home:test').map(p => p.id), ['pl-1', 'pl-4'], 'duplicates, mismatched kinds, coerced coords, and unknown items drop');
  assert.deepStrictEqual(store.contentsFor('home:test', 'pl-1'), { wood: 2 }, 'over-capacity contents drop instead of minting stored items');
  assert.deepStrictEqual(store.contentsFor('home:test', 'pl-4'), {}, 'non-storage placements keep no contents');
  assert.strictEqual(store.allocateId(), 'pl-4294967298', 'seq past 32-bit range cannot truncate into an existing placement id');
  assert.strictEqual(store.add('home:test', { id: 'pl-4', itemId: 'furn-sofa', kind: 'sofa', x: 0, z: 0, q: 0, r8: 0 }), null, 'duplicate placement ids cannot enter through add');
  store.setContents('home:test', 'pl-1', { gem: 2, inf: Infinity, str: '3', bool: true, arr: [4], frac: 1.5, huge: 1e308 });
  assert.deepStrictEqual(store.contentsFor('home:test', 'pl-1'), { gem: 2 }, 'only strict positive integer counts within capacity persist');
});

console.log(`\n${pass}/${pass + fail} PASS`);
process.exit(fail ? 1 : 0);
