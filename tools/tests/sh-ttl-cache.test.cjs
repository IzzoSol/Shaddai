'use strict';
/* Shaddai TTL cache — harvest slice 1 tests (2026-12-07).
 * Source behaviour pinned from IzzoSol/shaddai-mcp lib/ttl-cache.js
 * (MIT, Copyright (c) 2026 SHADDAI Empire); the ported module is
 * public/js/sh-ttl-cache.js. All timing uses an injected clock —
 * no real waiting anywhere.
 * Run: node --test tools/tests/sh-ttl-cache.test.cjs
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTtlCache } = require('../../public/js/sh-ttl-cache.js');

function clockCache(ttlMs, maxEntries) {
  let clock = 0;
  const cache = createTtlCache({ ttlMs, maxEntries, now: () => clock });
  return { cache, advance: (ms) => { clock += ms; } };
}

const tick = () => new Promise((r) => setImmediate(r));

test('miss loads once, fresh hit skips the loader', async () => {
  const { cache } = clockCache(100);
  let loads = 0;
  const loader = async () => { loads++; return 'v' + loads; };
  assert.strictEqual(await cache.get('k', loader), 'v1');
  assert.strictEqual(await cache.get('k', loader), 'v1');
  assert.strictEqual(loads, 1);
  assert.deepStrictEqual(cache.stats(), { hits: 1, staleHits: 0, misses: 1, loads: 1, loadFailures: 0, size: 1 });
});

test('stale hit returns last good value and background refresh lands', async () => {
  const { cache, advance } = clockCache(100);
  let loads = 0;
  const loader = async () => { loads++; return 'v' + loads; };
  assert.strictEqual(await cache.get('k', loader), 'v1');
  advance(150); // stale
  assert.strictEqual(await cache.get('k', loader), 'v1'); // stale value stands at once
  await tick();
  assert.strictEqual(cache.peek('k').value, 'v2');
  assert.strictEqual(cache.peek('k').fresh, true);
  assert.strictEqual(await cache.get('k', loader), 'v2');
  assert.strictEqual(loads, 2);
});

test('failed refresh keeps the last good value', async () => {
  const { cache, advance } = clockCache(100);
  let loads = 0;
  const loader = async () => { loads++; return 'v' + loads; };
  assert.strictEqual(await cache.get('k', loader), 'v1');
  advance(150);
  assert.strictEqual(await cache.get('k', loader), 'v1');
  await tick();
  assert.strictEqual(cache.peek('k').value, 'v2');
  advance(150);
  const flaky = async () => { throw new Error('down'); };
  assert.strictEqual(await cache.get('k', flaky), 'v2');
  await tick();
  assert.strictEqual(cache.peek('k').value, 'v2');
  assert.strictEqual(cache.stats().loadFailures, 1);
});

test('miss loader rejection propagates and counts a load failure', async () => {
  const { cache } = clockCache(100);
  await assert.rejects(() => cache.get('k', async () => { throw new Error('down'); }), /down/);
  assert.strictEqual(cache.stats().loadFailures, 1);
  assert.strictEqual(cache.peek('k').present, false);
});

test('concurrent gets for one key deduplicate to a single load', async () => {
  const { cache } = clockCache(100);
  let loads = 0;
  const loader = async () => { await tick(); loads++; return 'v' + loads; };
  const [a, b, c] = await Promise.all([cache.get('k', loader), cache.get('k', loader), cache.get('k', loader)]);
  assert.deepStrictEqual([a, b, c], ['v1', 'v1', 'v1']);
  assert.strictEqual(loads, 1);
  assert.strictEqual(cache.stats().loads, 1);
});

test('maxEntries evicts the oldest entry first', async () => {
  const { cache } = clockCache(60000, 2);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.set('c', 3);
  assert.strictEqual(cache.peek('a').present, false);
  assert.strictEqual(cache.peek('b').value, 2);
  assert.strictEqual(cache.peek('c').value, 3);
  assert.strictEqual(cache.stats().size, 2);
});

test('set refreshes recency, invalidate and clear remove entries', async () => {
  const { cache, advance } = clockCache(100);
  cache.set('k', 'v1');
  advance(150);
  assert.strictEqual(cache.peek('k').fresh, false);
  cache.set('k', 'v2'); // re-set refreshes storedAt
  assert.strictEqual(cache.peek('k').fresh, true);
  assert.strictEqual(cache.peek('k').ageMs, 0);
  assert.strictEqual(cache.invalidate('k'), true);
  assert.strictEqual(cache.invalidate('k'), false);
  assert.strictEqual(cache.peek('k').present, false);
  cache.set('a', 1);
  cache.set('b', 2);
  cache.clear();
  assert.strictEqual(cache.stats().size, 0);
  assert.strictEqual(cache.peek('a').present, false);
});

test('invalid options fall back to the defaults (ttl 60000, max 500)', async () => {
  let clock = 0;
  const cache = createTtlCache({ ttlMs: NaN, maxEntries: -3, now: () => clock });
  let loads = 0;
  const loader = async () => { loads++; return 'v'; };
  assert.strictEqual(await cache.get('k', loader), 'v');
  clock += 59999;
  assert.strictEqual(await cache.get('k', loader), 'v'); // still fresh at 59999ms
  assert.strictEqual(loads, 1);
  clock += 2; // 60001ms — stale now
  assert.strictEqual(await cache.get('k', loader), 'v');
  await tick();
  assert.strictEqual(loads, 2);
});

test('peek reports age and freshness without loading', () => {
  const { cache, advance } = clockCache(100);
  assert.deepStrictEqual(cache.peek('missing'), { present: false });
  cache.set('k', 'v');
  assert.deepStrictEqual(cache.peek('k'), { present: true, value: 'v', ageMs: 0, fresh: true });
  advance(100);
  assert.strictEqual(cache.peek('k').fresh, false); // age == ttlMs is stale
  assert.strictEqual(cache.peek('k').ageMs, 100);
});
