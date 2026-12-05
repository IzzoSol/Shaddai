'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
let passed = 0;
function ok(name, fn) { fn(); passed++; console.log('ok ' + name); }
function storage(failKeys) {
  const map = new Map(), fail = new Set(failKeys || []);
  return {
    map, fail,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { if (fail.has(k)) throw new Error('storage full'); map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}
function load(files, store, extra) {
  const ctx = { console, Date, Math, JSON, Object, Array, Number, String, Boolean, Map, Set, Promise, setTimeout, clearTimeout, localStorage: store, document: undefined, addEventListener() {} };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  Object.assign(ctx, extra || {});
  vm.createContext(ctx);
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return ctx;
}
function sparks(balance) {
  return { bal: balance, spend(n) { if (this.bal < n) return false; this.bal -= n; return true; }, add(n) { this.bal += n; }, balance() { return this.bal; } };
}

ok('inventory normalizes old saves, refuses zero-take, and rolls back failed saves', () => {
  const store = storage();
  store.map.set('shd_inv_v1', JSON.stringify({ items: { a: 2, bad: -1, frac: 1.9 } }));
  const ctx = load(['public/world-inventory.js'], store);
  assert.equal(ctx.ShdInv.get('a'), 2);
  assert.equal(ctx.ShdInv.get('bad'), 0);
  assert.equal(ctx.ShdInv.get('frac'), 1);
  assert.equal(ctx.ShdInv.take('a', 0), false);
  assert.equal(ctx.ShdInv.get('a'), 2);
  store.fail.add('shd_inv_v1');
  assert.equal(ctx.ShdInv.add('b', 1), 0);
  assert.equal(ctx.ShdInv.get('b'), 0);
  assert.equal(ctx.ShdInv.saveOk(), false);
  assert.equal(ctx.ShdInv.lastReceipt().ok, false);
});

ok('gadget grant rolls back when the inventory mirror cannot save', () => {
  const store = storage(['shd_inv_v1']);
  const ctx = load(['public/world-inventory.js', 'public/world-gadgets.js'], store, { ShdSparks: sparks(100) });
  const r = ctx.WorldGadgets.grant('scent', 1);
  assert.equal(r.ok, false);
  assert.equal(ctx.WorldGadgets.has('scent'), false);
  assert.equal(ctx.ShdInv.get('scent'), 0);
  assert.equal(r.receipt.reason, 'inventory-mirror');
});

ok('gear forge upgrade refunds and keeps level when gear storage fails', () => {
  const store = storage();
  const ctx = load(['public/world-inventory.js', 'public/world-gear.js'], store, { ShdSparks: sparks(500) });
  assert.equal(ctx.WorldGear.buy('buckler').ok, true);
  const beforeBal = ctx.ShdSparks.balance();
  store.fail.add('shd_gear_v1');
  const r = ctx.WorldGear.upgrade('buckler');
  assert.equal(r.ok, false);
  assert.equal(r.refunded, true);
  assert.equal(ctx.ShdSparks.balance(), beforeBal);
  assert.equal(ctx.WorldGear.owned().find(x => x.id === 'buckler').level, 1);
  assert.equal(r.receipt.action, 'forge-upgrade');
});

ok('shop sell does not resurrect a gadget after a verified revoke', () => {
  const store = storage();
  const ctx = load(['public/world-rng.js', 'public/world-inventory.js', 'public/world-gadgets.js', 'public/world-shops.js'], store, { ShdSparks: sparks(5000) });
  const shop = ctx.WorldShops.create({ key: 'storage-test', type: 'techlab', seed: 'storage-test', day: '2026-11-30', storage: store, spend: (n, k, id) => ctx.ShdSparks.spend(n, k, id), add: (n, k, id) => ctx.ShdSparks.add(n, k, id), balance: () => ctx.ShdSparks.balance(), inv: ctx.ShdInv });
  const gadgetIds = new Set(ctx.WorldGadgets.CATALOG.map(x => x.id));
  const row = shop.stock().find(x => x.qty > 0 && gadgetIds.has(x.id));
  assert.ok(row, 'expected a gadget row in techlab stock');
  assert.equal(shop.buy(row.id).ok, true);
  assert.equal(ctx.ShdInv.get(row.id), 1);
  const sold = shop.sell(row.id);
  assert.equal(sold.ok, true);
  assert.equal(ctx.ShdInv.get(row.id), 0);
  const sync = ctx.WorldGadgets.syncFromInventory();
  assert.equal(sync.ok, true);
  assert.equal(ctx.ShdInv.get(row.id), 0);
  assert.equal(ctx.WorldGadgets.has(row.id), false);
});

ok('furniture store rolls back placements when storage save fails', () => {
  const store = storage();
  const ctx = load(['public/world-furniture-placement.js'], store);
  const s = ctx.WorldFurniturePlacement.createStore(store);
  const id = s.allocateId();
  assert.equal(id, 'pl-1');
  store.fail.add(ctx.WorldFurniturePlacement.STORE_KEY);
  const added = s.add('home.test', { id, itemId: 'furn-sofa', kind: 'sofa', x: 0, z: 0, q: 0, r8: 0 });
  assert.equal(added, null);
  assert.equal(s.placementsFor('home.test').length, 0);
  assert.equal(s.saveOk(), false);
});

ok('gear forge receipt carries before/after/cost for the plain armory receipt line', () => {
  const store = storage();
  const ctx = load(['public/world-inventory.js', 'public/world-gear.js'], store, { ShdSparks: sparks(5000) });
  assert.equal(ctx.WorldGear.buy('buckler').ok, true);
  const r = ctx.WorldGear.upgrade('buckler');
  assert.equal(r.ok, true);
  assert.equal(r.receipt.action, 'forge-upgrade');
  assert.equal(r.receipt.before, 1);
  assert.equal(r.receipt.after, 2);
  assert.equal(r.receipt.saveOk, true);
  assert.ok(r.receipt.cost > 0, 'receipt carries the existing catalog cost');
});

ok('storage panel data: list rows expose used/capacity/contents after deposit', () => {
  const store = storage();
  const ctx = load(['public/world-interiors-v3.js', 'public/world-furniture-placement.js'], store);
  const FP = ctx.WorldFurniturePlacement;
  const inv = { items: { 'furn-stash': 1, 'test-gem': 3 }, get(k) { return this.items[k] || 0; }, add(k, n) { this.items[k] = (this.items[k] || 0) + n; return this.items[k]; }, take(k, n) { if ((this.items[k] || 0) < n) return false; this.items[k] -= n; return true; }, all() { return Object.assign({}, this.items); } };
  const b = { id: 'home:test', recipe: 'home', w: 10, d: 8, h: 4.2, doorX: 0, solids: [], ownerId: 'u1', short: 'test', cx: 1000, cz: 2000, rot: 0 };
  const fp = FP.create({ inventory: inv, storage: store, userId: 'u1', getBuilding: id => (id === b.id ? b : null), applyPlacements: (bb, ps) => { bb.placedFurniture = ps; return true; } });
  const spot = fp.suggestSpot(b, 'furn-stash');
  const placed = fp.place(b, 'furn-stash', spot.x, spot.z, spot.q, spot.r8);
  assert.equal(placed.ok, true, placed.msg);
  const dep = fp.deposit(b, placed.placement.id, 'test-gem', 2, { playerLocal: { x: placed.placement.x, z: placed.placement.z } });
  assert.equal(dep.ok, true, dep.msg);
  const row = fp.list(b).find(p => p.id === placed.placement.id);
  assert.equal(row.storage.capacity, 24);
  assert.equal(row.storage.used, 2);
  assert.equal(row.storage.contents['test-gem'], 2);
  const wd = fp.withdraw(b, placed.placement.id, 'test-gem', 2, { playerLocal: { x: placed.placement.x, z: placed.placement.z } });
  assert.equal(wd.ok, true, wd.msg);
  assert.equal(fp.list(b).find(p => p.id === placed.placement.id).storage.used, 0);
});

console.log(passed + ' passed');
