'use strict';
/* Tiers locked-table guard (SIM/local, 2026-11-27).
 * Canonical: backend/lib/tiers.js. Sale tiers Free / Build $9 / Builder $19 /
 * Pro $49. Founder $250 one-time, 100 seats, Pro for the first year. Max
 * (alpha/elite) is retired legacy only: absent from TIERS, byId(), grants()
 * and checkAgainst(); present in RETIRED_TIERS and byTier() so existing
 * members keep their entitlement. This file encodes the 34 inline tier
 * assertions run at reconciliation, plus founder-seat alignment guards.
 * Run: node --test backend/tests/tiers.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const tiers = require('../lib/tiers');
const { TIERS, RETIRED_TIERS, FOUNDER, CREDIT_PACKS, byId, byTier, tierConfig, grants, checkAgainst } = tiers;

test('sale table is locked to Free/Build $9/Builder $19/Pro $49', () => {
  assert.strictEqual(TIERS.length, 4); // 1
  assert.deepStrictEqual(TIERS.map((t) => t.id), ['free', 'build', 'builder', 'pro']); // 2
  assert.strictEqual(byId('free').price, 0); // 3
  assert.strictEqual(byId('build').price, 9); // 4
  assert.strictEqual(byId('builder').price, 19); // 5
  assert.strictEqual(byId('pro').price, 49); // 6
  assert.ok(!TIERS.some((t) => t.id === 'alpha' || t.tier === 'elite')); // 7: no sale-tier Max
  assert.strictEqual(byId('pro').tier, 'pro'); // 8
});

test('founder is $250 one-time for 100 seats with Pro first year', () => {
  assert.strictEqual(FOUNDER.price, 250); // 9
  assert.strictEqual(FOUNDER.interval, 'once'); // 10
  assert.strictEqual(FOUNDER.seats, 100); // 11
  assert.strictEqual(FOUNDER.tier, 'pro'); // 12
  assert.match(FOUNDER.unlocks[0], /first year/); // 13
  assert.strictEqual(byId('founder'), FOUNDER); // 14
});

test('Max is retired legacy only with no checkout path', () => {
  assert.strictEqual(RETIRED_TIERS.length, 1); // 15
  assert.strictEqual(RETIRED_TIERS[0].id, 'alpha'); // 16
  assert.strictEqual(RETIRED_TIERS[0].tier, 'elite'); // 17
  assert.strictEqual(RETIRED_TIERS[0].price, null); // 18
  assert.strictEqual(RETIRED_TIERS[0].forSale, false); // 19
  assert.strictEqual(RETIRED_TIERS[0].checkout, false); // 20
  assert.strictEqual(RETIRED_TIERS[0].status, 'retired'); // 21
  assert.strictEqual(byId('alpha'), null); // 22
});

test('legacy entitlement lookup resolves retired Max without selling it', () => {
  assert.strictEqual(byTier('elite'), RETIRED_TIERS[0]); // 23
  assert.strictEqual(byTier('alpha'), RETIRED_TIERS[0]); // 24
  assert.strictEqual(byTier('pro').price, 49); // 25
  assert.strictEqual(byTier('nope'), null); // 26
});

test('tierConfig and grants expose no retired sale path', () => {
  const cfg = tierConfig();
  assert.ok(cfg.elite.price === null && cfg.elite.forSale === false && cfg.elite.retired === true); // 27
  assert.strictEqual(cfg.pro.forSale, true); // 28
  assert.deepStrictEqual(grants().build, { tier: 'build' }); // 29
  assert.ok(grants().builder.tier === 'builder' && grants().pro.tier === 'pro'); // 30
  assert.deepStrictEqual(grants().founder, { tier: 'pro', founder: true }); // 31
  assert.ok(grants().alpha === undefined && grants().free === undefined); // 32
  assert.ok(CREDIT_PACKS.every((c) => c.sparks === c.usd)); // 33: Sparks stay 1 per $1
});

test('checkAgainst verifies sale items only and excludes retired Max', async () => {
  const rows = await checkAgainst({});
  assert.deepStrictEqual(rows.map((r) => r.id), ['build', 'builder', 'pro', 'founder']); // 34
});

test('founder-seat fallbacks agree on 100 seats with no sale-tier Max', () => {
  const founders = require('../lib/founders');
  assert.strictEqual(founders.SEATS, 100); // 35
  assert.strictEqual(founders.status().seats, 100); // 36
  const stripeRoutes = fs.readFileSync(path.join(__dirname, '..', 'stripe-routes.js'), 'utf8');
  assert.ok(stripeRoutes.includes('seats: 100') && !stripeRoutes.includes('seats: 20')); // 37
  const manual = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'manual-pages.js'), 'utf8');
  assert.ok(manual.includes('100 SEATS') && manual.includes('One hundred seats') && !manual.includes('20 SEATS') && !manual.includes('Twenty seats')); // 38
  assert.strictEqual(FOUNDER.seats, founders.SEATS); // 39
  assert.ok(!TIERS.some((t) => /max/i.test(t.name))); // 40
});
