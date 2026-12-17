/* world-shop-apparel-equip.test.cjs — lane J (2026-12-16): store apparel -> equip path.
 * world-shops.js sells 5 apparel SKUs; world-wearables.js SHOP_MAP reconciles each to
 * the closest existing garment. Buy (Sparks -> ShdInv) then equip must work end to end;
 * unowned equip must refuse. Host wiring (script tag order, build/update, equip button)
 * is asserted statically against the shipped files — no browser claim. */
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const PUB = path.join(__dirname, '..', '..', 'public');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.message || e)); } }

const _store = {};
globalThis.localStorage = { getItem: k => (k in _store ? _store[k] : null), setItem: (k, v) => { _store[k] = String(v); } };
const inv = { items: {}, get: k => inv.items[k] || 0, add: (k, n) => { inv.items[k] = (inv.items[k] || 0) + n; },
  take: (k, n) => { n = n || 1; if ((inv.items[k] || 0) < n) return false; inv.items[k] -= n; return true; },
  all: () => JSON.parse(JSON.stringify(inv.items)), perk: () => undefined, setPerk: () => {} };
globalThis.ShdInv = inv;
eval(fs.readFileSync(path.join(PUB, 'world-clothing-fit.js'), 'utf8'));
eval(fs.readFileSync(path.join(PUB, 'world-wearables.js'), 'utf8'));
const W = globalThis.WorldWearables;
const Shops = require(path.join(PUB, 'world-shops.js'));

/* apparel ids straight from the shop source of truth */
const shopSrc = fs.readFileSync(path.join(PUB, 'world-shops.js'), 'utf8');
const apparelIds = [...shopSrc.matchAll(/it\('([^']+)',\s*'[^']+',\s*\d+,\s*'apparel'/g)].map(m => m[1]);

test('shop sells exactly 5 apparel SKUs', () => assert.strictEqual(apparelIds.length, 5, apparelIds.join(',')));
test('every apparel id reconciles to a catalog garment', () => {
  apparelIds.forEach(id => {
    const sw = W.shopWearable(id);
    assert(sw, id + ' unmapped');
    assert(W.CATALOG.some(c => c.id === sw.id && c.slot === sw.slot), id + ' -> ' + sw.id + ' not in catalog/slot');
  });
});
test('SHOP_MAP has no extra/stale entries', () => assert.deepStrictEqual(Object.keys(W.SHOP_MAP).sort(), apparelIds.slice().sort()));
test('no prices invented in wearables catalog', () => assert(W.CATALOG.every(c => !('price' in c) && !('sparks' in c))));
test('shopWearable refuses non-apparel/unknown', () => {
  assert.strictEqual(W.shopWearable('radar'), null);
  assert.strictEqual(W.shopWearable('nope'), null);
  assert.strictEqual(W.shopWearable(null), null);
});

W._reset();
test('equip unowned apparel refused (all 5)', () => apparelIds.forEach(id => assert.strictEqual(W.equip(id).ok, false, id)));
test('owned() false before buy, true after inventory add', () => {
  assert.strictEqual(W.owned('sf-flux-scarf'), false);
  inv.add('sf-flux-scarf', 1);
  assert.strictEqual(W.owned('sf-flux-scarf'), true);
});
test('equip owned apparel sets mapped garment in slot', () => {
  const r = W.equip('sf-flux-scarf');
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(W.equipped().neck, 'flowing-scarf');
  assert.strictEqual(r.receipt.wears, 'flowing-scarf');
});
test('all 5 apparel equip to their mapped slots', () => {
  apparelIds.forEach(id => { if (!inv.get(id)) inv.add(id, 1); const r = W.equip(id); assert.strictEqual(r.ok, true, id + ': ' + r.msg); });
  const eq = W.equipped();
  apparelIds.forEach(id => { const sw = W.shopWearable(id); assert.strictEqual(eq[sw.slot], sw.id, id); });
});
test('unequip clears the slot', () => {
  assert.strictEqual(W.unequip('neck').ok, true);
  assert.strictEqual(W.equipped().neck, undefined);
});

/* end to end: real shop buy (Sparks spend -> ShdInv.add) then equip */
test('buy apparel in a real shop, then equip it', () => {
  W._reset();
  let shop = null, target = null;
  for (let i = 0; i < 200 && !target; i++) {
    const w = { sparks: 10000 };
    const s = Shops.create({ key: 'lane-j-' + i, type: 'storefront', seed: 'lane-j-' + i, day: '2026-12-16',
      storage: { getItem: () => null, setItem: () => {} },
      spend: n => { if (w.sparks < n) return false; w.sparks -= n; return true; },
      add: n => { w.sparks += n; }, balance: () => w.sparks, inv });
    const hit = s.stock().filter(x => x.kind === 'apparel')[0];
    if (hit) { shop = s; target = hit; }
  }
  assert(target, 'no apparel stocked in 200 seeds');
  const before = inv.get(target.id);
  const r = shop.buy(target.id);
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(inv.get(target.id), before + 1);
  const e = W.equip(target.id);
  assert.strictEqual(e.ok, true, e.msg);
  assert.strictEqual(W.equipped()[W.shopWearable(target.id).slot], W.shopWearable(target.id).id);
});

/* host wiring, static against shipped files */
const html = fs.readFileSync(path.join(PUB, 'SHADDAI-WORLD-3D.html'), 'utf8');
const main = fs.readFileSync(path.join(PUB, 'world-main.js'), 'utf8');
test('HTML loads wearables after clothing-fit seam', () => {
  const a = html.indexOf('/world-clothing-fit.js'), b = html.indexOf('/world-wearables.js');
  assert(a >= 0 && b > a, 'clothing-fit@' + a + ' wearables@' + b);
});
test('world-main builds + updates wearables (gear-wear pattern)', () => {
  assert(main.includes('window.__wearables = window.WorldWearables.build('));
  assert(main.includes('window.__wearables.update(dt)'));
});
test('world-main equip-on-owned: buy auto-equip + Equip button', () => {
  assert(main.includes('data-wequip'));
  assert(main.includes('window.WorldWearables.equip(bid)'));
});

/* sell-back unequip (lane L, 2026-12-16): selling worn apparel must take it off,
   unless another ownership source for the same garment remains. */
function mkShop(addFn) {
  const w = { sparks: 0 };
  return Shops.create({ key: 'lane-l-' + Math.random(), type: 'storefront', seed: 'lane-l', day: '2026-12-16',
    storage: { getItem: () => null, setItem: () => {} },
    spend: () => false, add: addFn || (n => { w.sparks += n; }), balance: () => w.sparks, inv });
}
test('revoke unknown id refused, not-worn revoke ok', () => {
  assert.strictEqual(W.revoke('nope').ok, false);
  W._reset();
  const r = W.revoke('sf-flux-scarf');
  assert.strictEqual(r.ok, true); assert.strictEqual(r.receipt.unequipped, null);
});
test('sell last worn copy unequips it', () => {
  W._reset(); inv.items['sf-flux-scarf'] = 1; delete inv.items['flowing-scarf'];
  assert.strictEqual(W.equip('sf-flux-scarf').ok, true);
  const r = mkShop().sell('sf-flux-scarf');
  assert.strictEqual(r.ok, true, r.msg);
  assert.strictEqual(r.refund, Math.floor(90 * Shops.SELL_PCT));
  assert.strictEqual(inv.get('sf-flux-scarf'), 0);
  assert.strictEqual(W.equipped().neck, undefined);
});
test('sell one of two copies keeps it worn', () => {
  W._reset(); inv.items['sf-flux-scarf'] = 2; delete inv.items['flowing-scarf'];
  assert.strictEqual(W.equip('sf-flux-scarf').ok, true);
  assert.strictEqual(mkShop().sell('sf-flux-scarf').ok, true);
  assert.strictEqual(inv.get('sf-flux-scarf'), 1);
  assert.strictEqual(W.equipped().neck, 'flowing-scarf');
});
test('sell shop scarf while owning catalog garment keeps it worn', () => {
  W._reset(); inv.items['sf-flux-scarf'] = 1; inv.items['flowing-scarf'] = 1;
  assert.strictEqual(W.equip('sf-flux-scarf').ok, true);
  assert.strictEqual(mkShop().sell('sf-flux-scarf').ok, true);
  assert.strictEqual(W.equipped().neck, 'flowing-scarf');
  delete inv.items['flowing-scarf'];
});
test('refund failure rolls sale back and restores equip', () => {
  W._reset(); inv.items['sf-flux-scarf'] = 1; delete inv.items['flowing-scarf'];
  assert.strictEqual(W.equip('sf-flux-scarf').ok, true);
  const r = mkShop(() => { throw new Error('sparks offline'); }).sell('sf-flux-scarf');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(inv.get('sf-flux-scarf'), 1, 'item returned');
  assert.strictEqual(W.equipped().neck, 'flowing-scarf', 'equip restored');
});
test('successful sell leaves no stale equip-restore for a later buy', () => {
  W._reset(); inv.items['sf-flux-scarf'] = 1; delete inv.items['flowing-scarf'];
  assert.strictEqual(W.equip('sf-flux-scarf').ok, true);
  const shop = mkShop();
  assert.strictEqual(shop.sell('sf-flux-scarf').ok, true);
  assert.strictEqual(W.equipped().neck, undefined);
  inv.add('sf-flux-scarf', 1); /* re-acquired outside buy auto-equip */
  assert.strictEqual(W.equipped().neck, undefined, 'no phantom re-equip');
});

console.log('world-shop-apparel-equip: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
