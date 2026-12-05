'use strict';
/* world-shops finite seams: persisted stock qty + owned counts + balance must fail closed
 * on bad numbers. Valid paths (integer qty 0..5, integer owned counts, finite balance)
 * stay bit-identical. */
const path = require('path');
const assert = require('assert');
const PUB = path.join(__dirname, '..', '..', 'public');
const S = require(path.join(PUB, 'world-shops.js'));
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e)); } }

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
function firstItemId(type) { return S.catalog(type, KEY + '|' + DAY)[0].id; }
function shopWithRawQty(w, type, rawJson) {
  const m = {}; m['shd_shop_v1:' + KEY] = rawJson;
  const storage = { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } };
  return S.create({ key: KEY, type, seed: KEY, day: DAY, storage, spend: w.spend, add: w.add, balance: w.balance, inv: w.inv });
}
function buysUntilRefused(s, id, cap) { let n = 0; while (n < cap && s.buy(id).ok) n++; return n; }

test('persisted Infinity qty (1e999) cannot stock forever', () => {
  const w = world(999999), id = firstItemId('forge');
  const s = shopWithRawQty(w, 'forge', '{"day":"' + DAY + '","qty":{"' + id + '":1e999}}');
  assert.ok(Number.isInteger(s.qty(id)) && s.qty(id) >= 0 && s.qty(id) <= 5, 'qty=' + s.qty(id));
  const n = buysUntilRefused(s, id, 10);
  assert.ok(n <= 5, 'buys=' + n);
  assert.strictEqual(s.qty(id), 0);
});

test('persisted fractional qty cannot sell an extra unit', () => {
  const w = world(999999), id = firstItemId('forge');
  const s = shopWithRawQty(w, 'forge', '{"day":"' + DAY + '","qty":{"' + id + '":2.5}}');
  assert.ok(Number.isInteger(s.qty(id)), 'qty=' + s.qty(id));
  const n = buysUntilRefused(s, id, 10);
  assert.ok(n <= 2, 'buys=' + n);
});

test('persisted string qty cannot be bought through', () => {
  const w = world(999999), id = firstItemId('forge');
  const s = shopWithRawQty(w, 'forge', '{"day":"' + DAY + '","qty":{"' + id + '":"abc"}}');
  assert.ok(Number.isInteger(s.qty(id)), 'qty=' + s.qty(id));
  const q0 = s.qty(id), n = buysUntilRefused(s, id, 10);
  assert.strictEqual(n, q0);
});

test('qty() of an unknown id never reports a tampered value', () => {
  const w = world(999999);
  const s = shopWithRawQty(w, 'forge', '{"day":"' + DAY + '","qty":{"nope":1e999}}');
  assert.strictEqual(s.qty('nope'), 0);
  s.stock().forEach(x => assert.ok(Number.isInteger(x.qty) && x.qty >= 0 && x.qty <= 5, x.id + ' qty=' + x.qty));
});

test('valid persisted qty is bit-identical: 5 allows exactly 5, 0 stays sold out', () => {
  const w = world(999999), id = firstItemId('forge');
  const s5 = shopWithRawQty(w, 'forge', '{"day":"' + DAY + '","qty":{"' + id + '":5}}');
  assert.strictEqual(s5.qty(id), 5);
  assert.strictEqual(buysUntilRefused(s5, id, 10), 5);
  const w0 = world(999999);
  const s0 = shopWithRawQty(w0, 'forge', '{"day":"' + DAY + '","qty":{"' + id + '":0}}');
  assert.strictEqual(s0.qty(id), 0);
  assert.ok(!s0.buy(id).ok);
});

test('owned() never lists non-integer or infinite counts', () => {
  const w = world(100);
  const s = shopWithRawQty(w, 'forge', '{"day":"' + DAY + '","qty":{}}');
  w.items = { buckler: Infinity, tower: 0.5, aegis: 2 };
  w.inv.all = () => ({ buckler: Infinity, tower: 0.5, aegis: 2 });
  const o = s.owned();
  o.forEach(x => assert.ok(Number.isInteger(x.count) && x.count > 0, x.id + ' count=' + x.count));
  assert.deepStrictEqual(o.map(x => x.id), ['aegis']);
});

test('balance() reads 0 on a non-finite balance and buy stays refused', () => {
  const w = world(100), id = firstItemId('forge');
  const s = S.create({ key: KEY, type: 'forge', seed: KEY, day: DAY, storage: { getItem: () => null, setItem: () => {} }, spend: w.spend, add: w.add, balance: () => NaN, inv: w.inv });
  assert.strictEqual(s.balance(), 0);
  const before = w.sparks;
  assert.ok(!s.buy(id).ok);
  assert.strictEqual(w.sparks, before);
});

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
