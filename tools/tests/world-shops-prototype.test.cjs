'use strict';
/* world-shops prototype-name seams: prototype-named ids/types must fail closed.
 * catalog('constructor') threw (POOLS['constructor'] is Object, .length 1, .map
 * undefined); priceOf/sellPrice returned undefined/NaN for prototype names;
 * typeForRecipe('constructor') returned the Object constructor (truthy), which
 * world-main.js:1561 would pass as a shop type into create() -> catalog() ->
 * throw, breaking the shop menu. sell()/owned() trusted BY_ID[id] truthiness,
 * so a poisoned inventory row could "sell" a non-item for a NaN refund.
 * Valid ids/types stay bit-identical. */
const path = require('path');
const assert = require('assert');
const PUB = path.join(__dirname, '..', '..', 'public');
const S = require(path.join(PUB, 'world-shops.js'));
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); } }

const PROTO = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', '__defineGetter__'];

function world(start) {
  const w = { sparks: start, items: {}, perks: {} };
  w.spend = (n) => { if (w.sparks < n) return false; w.sparks -= n; return true; };
  w.add = (n) => { w.sparks += n; };
  w.balance = () => w.sparks;
  w.inv = {
    get: k => w.items[k] || 0,
    add: (k, n) => { w.items[k] = (w.items[k] || 0) + n; },
    take: (k, n) => { n = n || 1; if ((w.items[k] || 0) < n) return false; w.items[k] -= n; if (!w.items[k]) delete w.items[k]; return true; },
    all: () => JSON.parse(JSON.stringify(w.items)),
    perk: k => w.perks[k], setPerk: (k, v) => { w.perks[k] = v; }
  };
  return w;
}
const DAY = '2026-10-09', KEY = 's1';
function shop(w, type, extra) {
  return S.create(Object.assign({ key: KEY, type, seed: KEY, day: DAY, storage: { getItem: () => null, setItem: () => {} }, spend: w.spend, add: w.add, balance: w.balance, inv: w.inv }, extra || {}));
}

test('catalog() never throws on prototype-named types, returns empty stock', () => {
  PROTO.forEach(t => { assert.deepStrictEqual(S.catalog(t, 'x'), [], t); });
  assert.deepStrictEqual(S.catalog('nope', 'x'), []);
});

test('catalog() valid types are deterministic and unchanged', () => {
  const a = S.catalog('forge', KEY + '|' + DAY), b = S.catalog('forge', KEY + '|' + DAY);
  assert.deepStrictEqual(a.map(x => x.id), b.map(x => x.id));
  assert.ok(a.length >= 6 && a.length <= 9, 'forge stock=' + a.length);
  a.forEach(x => assert.ok(Number.isFinite(x.price) && x.price > 0, x.id + ' price=' + x.price));
});

test('priceOf() returns 0 (never undefined) for prototype-named and unknown ids', () => {
  PROTO.forEach(id => assert.strictEqual(S.priceOf(id), 0, id));
  assert.strictEqual(S.priceOf('nope'), 0);
  assert.strictEqual(S.priceOf('radar'), 400);
  assert.strictEqual(S.priceOf('jetpack'), 1800);
});

test('sellPrice() returns a finite integer (never NaN) for prototype-named ids', () => {
  PROTO.forEach(id => { const v = S.sellPrice(id); assert.ok(Number.isInteger(v) && v === 0, id + ' sellPrice=' + v); });
  assert.strictEqual(S.sellPrice('radar'), 160);
  assert.strictEqual(S.sellPrice('jetpack'), 720);
  assert.strictEqual(S.sellPrice('seed-bean'), 3);
});

test('typeForRecipe() returns null (never a function/object) for prototype names', () => {
  PROTO.forEach(r => assert.strictEqual(S.typeForRecipe(r), null, r));
  assert.strictEqual(S.typeForRecipe(null), null);
  assert.strictEqual(S.typeForRecipe(undefined), null);
  assert.strictEqual(S.typeForRecipe('forge'), 'forge');
  assert.strictEqual(S.typeForRecipe('race-hq'), 'race-souvenirs');
  assert.strictEqual(S.typeForRecipe('farm-tower'), 'farm-market');
});

test('typeForMarker() never returns a prototype-named shop type', () => {
  assert.strictEqual(S.typeForMarker({ props: { shop_type: 'constructor' } }), null);
  assert.strictEqual(S.typeForMarker({ props: { recipe: 'toString' } }), null);
  assert.strictEqual(S.typeForMarker({ name: 'STALL_FORGE_X' }), 'forge');
  assert.strictEqual(S.typeForMarker({ name: 'BLD_GALLERY_SHOP' }), 'gallery');
});

test('create() with a prototype-named type opens an empty shop, never throws', () => {
  const w = world(999999);
  const s = shop(w, 'constructor');
  assert.deepStrictEqual(s.stock(), []);
  assert.strictEqual(s.qty('radar'), 0);
  assert.ok(!s.buy('constructor').ok);
  assert.strictEqual(w.sparks, 999999);
});

test('sell() refuses a prototype-named id and keeps sparks + inventory intact', () => {
  const w = world(100); w.items = { constructor: 1, aegis: 1 };
  const s = shop(w, 'forge');
  const before = w.sparks, r = s.sell('constructor');
  assert.ok(!r.ok, 'sell result=' + JSON.stringify(r));
  assert.strictEqual(w.sparks, before);
  assert.strictEqual(w.items.constructor, 1);
  assert.strictEqual(w.items.aegis, 1);
});

test('owned() never lists a prototype-named inventory row', () => {
  const w = world(100); w.items = { constructor: 1, toString: 2, aegis: 2 };
  const s = shop(w, 'forge');
  const o = s.owned();
  assert.deepStrictEqual(o.map(x => x.id), ['aegis']);
  assert.strictEqual(o[0].refund, 600);
  o.forEach(x => assert.ok(Number.isFinite(x.refund) && typeof x.name === 'string', x.id));
});

test('valid buy/sell path is bit-identical: price charged, qty drops, refund 40%', () => {
  const w = world(999999);
  const s = shop(w, 'forge');
  const id = S.catalog('forge', KEY + '|' + DAY)[0].id;
  const price = S.priceOf(id), q0 = s.qty(id);
  assert.ok(q0 >= 1, 'qty=' + q0);
  const b = s.buy(id);
  assert.ok(b.ok, JSON.stringify(b));
  assert.strictEqual(w.sparks, 999999 - price);
  assert.strictEqual(s.qty(id), q0 - 1);
  const sp0 = w.sparks, sell = s.sell(id);
  assert.ok(sell.ok, JSON.stringify(sell));
  assert.strictEqual(sell.refund, Math.floor(price * 0.4));
  assert.strictEqual(w.sparks, sp0 + Math.floor(price * 0.4));
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
