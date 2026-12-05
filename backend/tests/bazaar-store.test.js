// backend/tests/bazaar-store.test.js
// G1 trust pin (2026-11-27): bazaar-routes loaded bazaar.json with a
// catch-all fallback to { listings: [], orders: [] } and wrote with
// errors swallowed — a corrupt store silently reseeded (the next
// list-item write wiped every listing and order behind a 200), a
// buy could charge against a reseeded empty store, and a failed
// write still claimed the listing/sale/order recorded. Fix:
// lib/bazaar-store fails closed (missing file = empty store;
// corrupt/wrong-shape = 503 before any recording or charging;
// atomic persist reporting failure), and every route surfaces
// load/persist failure instead of claiming success.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { loadBazaar, persistBazaar, emptyBazaar } = require('../lib/bazaar-store');
const ROUTES = fs.readFileSync(path.join(__dirname, '..', 'bazaar-routes.js'), 'utf8');

function tmpFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bazaar-store-'));
  return path.join(dir, 'bazaar.json');
}

test('missing file is an empty store (first boot)', () => {
  const r = loadBazaar(tmpFile());
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.data, { listings: [], orders: [] });
  assert.deepStrictEqual(emptyBazaar(), { listings: [], orders: [] });
});

test('corrupt or wrong-shaped store fails closed, never reseeds', () => {
  const f = tmpFile();
  fs.writeFileSync(f, '{not json');
  assert.strictEqual(loadBazaar(f).ok, false);
  fs.writeFileSync(f, JSON.stringify(['array']));
  assert.strictEqual(loadBazaar(f).ok, false);
  fs.writeFileSync(f, JSON.stringify({ listings: 'nope', orders: [] }));
  assert.strictEqual(loadBazaar(f).ok, false);
  fs.writeFileSync(f, JSON.stringify({ listings: [], orders: 42 }));
  assert.strictEqual(loadBazaar(f).ok, false);
});

test('valid store loads; absent fields default to empty arrays', () => {
  const f = tmpFile();
  fs.writeFileSync(f, JSON.stringify({ listings: [{ id: 'bz_1' }] }));
  const r = loadBazaar(f);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.listings.length, 1);
  assert.deepStrictEqual(r.data.orders, []);
});

test('persist round-trips atomically and reports failure', () => {
  const f = tmpFile();
  assert.strictEqual(persistBazaar(f, { listings: [{ id: 'bz_9' }], orders: [] }), true);
  const r = loadBazaar(f);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.listings[0].id, 'bz_9');
  // A directory where the file should be makes rename fail.
  const dirAsFile = path.join(path.dirname(f), 'adir');
  fs.mkdirSync(dirAsFile);
  assert.strictEqual(persistBazaar(dirAsFile, { listings: [], orders: [] }), false);
});

test('routes fail closed: no catch-all reseed, guards before charge', () => {
  assert.ok(ROUTES.includes("require('./lib/bazaar-store')"));
  assert.ok(!ROUTES.includes("catch (e) { return { listings: [], orders: [] }; }"));
  assert.ok(!ROUTES.includes("if (!_cache) _cache = { listings: [], orders: [] }"));
  const guardAt = ROUTES.indexOf('bazaarUnavailable');
  const chargeAt = ROUTES.indexOf("fetch(base + '/api/x402/charge'");
  assert.ok(guardAt > 0 && chargeAt > guardAt, 'load guard precedes the buy charge');
  assert.ok(ROUTES.includes('if (!write(db))'), 'write failures are surfaced, not swallowed');
  // Every route that dereferences read() guards the null store first
  // (list, list-item, buy, delete, order-external), and every bazaar.json
  // write site checks the persist result before claiming success.
  const count = (s) => ROUTES.split(s).length - 1;
  assert.ok(count('if (!db) return bazaarUnavailable(res)') >= 5, 'all read() routes fail closed on load failure');
  assert.ok(count('if (!write(db))') >= 4, 'all write(db) sites surface persist failure');
  // The buy handler's own guard sits between the handler start and its charge.
  const buyAt = ROUTES.indexOf("router.post('/api/bazaar/buy'");
  const buyGuardAt = ROUTES.indexOf('if (!db) return bazaarUnavailable(res)', buyAt);
  assert.ok(buyAt > 0 && buyGuardAt > buyAt && buyGuardAt < chargeAt, 'buy guard precedes buy charge');
  // A post-charge persist failure is reported as charged-but-not-recorded.
  assert.ok(ROUTES.includes('charged, but sale was not recorded'), 'buy write failure is honest about the charge');
  // Store-unavailable purchases surface 503, not a misleading 404.
  assert.ok(ROUTES.includes('desc.unavailable ? 503'), 'unavailable store maps to 503 in purchase');
});
