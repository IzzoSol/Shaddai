/* G1 TRADE-SETTLEMENT (2026-11-24): POST /api/collectibles/trade used to
 * check buyer_credits only against the BODY number — any signed-in caller
 * could take any listed collectible for free by asserting a big number, and
 * no wallet was ever debited (G1 same-shape follow-up residual, "needs
 * paybox"). The trade now settles against the billing-service credits
 * ledger (the in-tree wallet for internal credits; paybox is the separate
 * on-chain USDC intent system and does not hold these credits):
 *   - stated buyer_credits < price        -> 400, no debit, no transfer
 *   - real balance < price                 -> 402, no debit, no transfer
 *   - balance >= price                     -> 200, buyer debited the full
 *     price, seller credited the 90% proceeds, 10% platform fee recorded
 *     in the trade record (no platform billing account exists yet).
 *   - missing buyer -> free-tier record first (500 monthly credits, the
 *     same rule credit-meter.js applies); never goes negative.
 * This suite proves the fix:
 *   funded buyer buys (balances move exactly); poor buyer 402s with the
 *   balance untouched; a buyer asserting 9999 credits with a 20 balance
 *   402s (the old code returned 200); a fresh uid gets the free tier and
 *   buys; a legacy-string seller is paid via a ghost record; underpayment
 *   and missing buyer_credits still 400; anon still 401.
 *
 *   node --test backend/tests/g1-trade-settlement.test.js < /dev/null
 *
 * SAFETY: NODE_ENV=production so softAuth ignores the raw x-user-id header
 * (the deployed posture); REQUIRE_AUTH unset (= deployed false posture).
 * JWT_SECRET is a fixed test-only value; test-minted tokens verify here.
 * SHADDAI_DATA_DIR points billing's customers/ledger/usage JSON at scratch,
 * so the real billing store is never touched. The hardcoded-path files
 * (collectibles, collectible-trades) are snapshotted before the run and
 * restored in after(), then md5-asserted byte-identical.
 * All probe ids carry the 2026-11-24-g1trade tag — never a real user. */
process.env.NODE_ENV = 'production';
delete process.env.REQUIRE_AUTH;
process.env.JWT_SECRET = 'test-only-g1trade-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const BACKEND = path.join(__dirname, '..');
const DATA = path.join(BACKEND, 'data');
const SCRATCH = '/home/hatch/workspace/scratch/g1-trade-settlement-2026-11-24';
const SECRET = process.env.JWT_SECRET;

const BUYER = 'buyer-2026-11-24-g1trade';
const POOR = 'poor-2026-11-24-g1trade';
const FRESH = 'fresh-2026-11-24-g1trade';
const SELLER = 'seller-2026-11-24-g1trade';
const LEGACY = 'legacy-seller-2026-11-24-g1trade';
const TAG = '2026-11-24-g1trade';

// Billing store goes to scratch via the env override (read at require time).
fs.mkdirSync(SCRATCH, { recursive: true });
process.env.SHADDAI_DATA_DIR = path.join(SCRATCH, 'data');
fs.mkdirSync(process.env.SHADDAI_DATA_DIR, { recursive: true });
// A previous run of this suite leaves billing files in the scratch dir;
// billing-service loads them at require time, so start from an empty store
// — otherwise balances from the last run make the assertions drift.
for (const f of ['customers.json', 'ledger.json', 'usage.json']) {
  try { fs.unlinkSync(path.join(process.env.SHADDAI_DATA_DIR, f)); } catch (_) {}
}

// Hardcoded-path files the routes under test read/write (NOT DATA_DIR).
const HARDCODED = [
  path.join(DATA, 'collectibles.json'),
  path.join(DATA, 'collectible-trades.json'),
];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const SNAP = {};
function snap(p) { SNAP[p] = fs.existsSync(p) ? fs.readFileSync(p) : null; }
function restore(p) {
  if (SNAP[p] === null) { try { fs.unlinkSync(p); } catch (_) {} }
  else fs.writeFileSync(p, SNAP[p]);
}
for (const p of HARDCODED) snap(p);

const app = express();
app.use(express.json());
app.use('/api', require('../api-proxy-routes'));
// billing-service is required lazily by execute_trade, so it reads
// SHADDAI_DATA_DIR (already set above) at first trade.
const billing = require('../billing-service');

function auth(uid) {
  return { Authorization: 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '30d' }) };
}
function readJSON(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return fallback; }
}
function writeJSON(p, v) { fs.writeFileSync(p, JSON.stringify(v, null, 2)); }
function balance(uid) {
  const c = billing.getCustomer(uid);
  return c ? c.creditsRemaining : null;
}
// Set a deterministic balance regardless of prior runs (billing files persist
// in scratch): create the free-tier record if missing, then top up / draw
// down to the target.
async function setBalance(uid, target) {
  await billing.getOrCreateCustomer(uid);
  const cur = balance(uid);
  if (cur < target) billing.credit(uid, target - cur, 'test-setup:' + TAG);
  else if (cur > target) billing.debit(uid, cur - target, 'test-setup:' + TAG);
  assert.equal(balance(uid), target, 'setup balance for ' + uid);
}
function item(id) {
  return readJSON(HARDCODED[0], []).find((c) => Number(c.id) === Number(id)) || null;
}
function tradeFor(id) {
  return readJSON(HARDCODED[1], []).find((t) => Number(t.collectibleId) === Number(id)) || null;
}

test('seed: listed fixtures + deterministic billing balances', async () => {
  const list = readJSON(HARDCODED[0], []);
  const kept = list.filter((c) => ![920001, 920002, 920003, 920004, 920005, 920006].includes(Number(c.id)));
  kept.push(
    { id: 920001, name: 'settle-funded-' + TAG, rarity: 'rare', owner: SELLER, listing: { priceCredits: 50, listedAt: new Date().toISOString() } },
    { id: 920002, name: 'settle-legacy-' + TAG, rarity: 'rare', owner: LEGACY, listing: { priceCredits: 50, listedAt: new Date().toISOString() } },
    { id: 920003, name: 'settle-poor-' + TAG, rarity: 'rare', owner: SELLER, listing: { priceCredits: 50, listedAt: new Date().toISOString() } },
    { id: 920004, name: 'settle-fresh-' + TAG, rarity: 'rare', owner: SELLER, listing: { priceCredits: 50, listedAt: new Date().toISOString() } },
    { id: 920005, name: 'settle-underpay-' + TAG, rarity: 'rare', owner: SELLER, listing: { priceCredits: 50, listedAt: new Date().toISOString() } },
    { id: 920006, name: 'settle-nocredits-' + TAG, rarity: 'rare', owner: SELLER, listing: { priceCredits: 50, listedAt: new Date().toISOString() } },
  );
  writeJSON(HARDCODED[0], kept);
  assert.equal(readJSON(HARDCODED[0], []).filter((c) => [920001, 920002, 920003, 920004, 920005, 920006].includes(Number(c.id))).length, 6);
  await setBalance(BUYER, 500);
  await setBalance(POOR, 20);
  await setBalance(SELLER, 0);
  assert.equal(balance(FRESH), null, 'fresh uid has no billing record yet');
  assert.equal(balance(LEGACY), null, 'legacy seller has no billing record yet');
});

test('trade: anon is 401, ownership + balances untouched', async () => {
  const r = await request(app).post('/api/collectibles/trade')
    .send({ collectible_id: 920001, buyer_credits: 50 });
  assert.equal(r.status, 401);
  assert.equal(item(920001).owner, SELLER);
  assert.equal(balance(BUYER), 500);
});

test('trade: funded buyer buys — debited 50, seller credited 45, fee 5 recorded', async () => {
  const r = await request(app).post('/api/collectibles/trade')
    .set(auth(BUYER)).send({ collectible_id: 920001, buyer_credits: 50 });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(item(920001).owner, BUYER);
  assert.equal(item(920001).listing, undefined);
  assert.equal(balance(BUYER), 450, 'buyer debited the full price');
  assert.equal(balance(SELLER), 45, 'seller credited the 90% proceeds');
  const rec = tradeFor(920001);
  assert.ok(rec, 'trade record persisted');
  assert.equal(rec.price, 50);
  assert.equal(rec.platformFee, 5);
  assert.equal(rec.sellerProceeds, 45);
  assert.equal(rec.buyer, BUYER);
  assert.equal(rec.seller, SELLER);
});

test('trade: poor buyer (balance 20) asserting 9999 credits -> 402, nothing moves', async () => {
  // The old code returned 200 here: it only compared the body number.
  const r = await request(app).post('/api/collectibles/trade')
    .set(auth(POOR)).send({ collectible_id: 920003, buyer_credits: 9999 });
  assert.equal(r.status, 402);
  assert.match(String(r.body.data && r.body.data.message), /Insufficient balance/);
  assert.equal(item(920003).owner, SELLER, 'ownership unchanged');
  assert.equal(item(920003).listing.priceCredits, 50, 'still listed');
  assert.equal(tradeFor(920003), null, 'no trade record');
  assert.equal(balance(POOR), 20, 'no debit on a failed trade');
  assert.equal(balance(SELLER), 45, 'seller untouched by the failed trade');
});

test('trade: fresh uid gets the free tier (500) and buys', async () => {
  const r = await request(app).post('/api/collectibles/trade')
    .set(auth(FRESH)).send({ collectible_id: 920004, buyer_credits: 50 });
  assert.equal(r.status, 200);
  assert.equal(item(920004).owner, FRESH);
  assert.equal(balance(FRESH), 450, 'free-tier 500 minus the 50 price');
  assert.equal(balance(SELLER), 90, 'seller proceeds accumulate (45 + 45)');
});

test('trade: legacy-string seller is paid via a ghost record', async () => {
  await setBalance(BUYER, 500);
  const r = await request(app).post('/api/collectibles/trade')
    .set(auth(BUYER)).send({ collectible_id: 920002, buyer_credits: 50 });
  assert.equal(r.status, 200);
  assert.equal(item(920002).owner, BUYER);
  assert.equal(balance(BUYER), 450);
  // Ghost record starts with the 500 free-tier allocation (same rule as a
  // fresh buyer), then +45 proceeds = 545. The 45 is the seller's pay.
  assert.equal(balance(LEGACY), 545, 'legacy seller: 500 free tier + 45 proceeds');
  assert.equal(tradeFor(920002).seller, LEGACY);
});

test('trade: underpayment (buyer_credits 10 < price 50) still 400, no debit', async () => {
  const before = balance(BUYER);
  const r = await request(app).post('/api/collectibles/trade')
    .set(auth(BUYER)).send({ collectible_id: 920005, buyer_credits: 10 });
  assert.equal(r.status, 400);
  assert.match(String(r.body.data && r.body.data.message), /Insufficient credits/);
  assert.equal(item(920005).owner, SELLER);
  assert.equal(balance(BUYER), before, 'no debit on underpayment');
  assert.equal(tradeFor(920005), null);
});

test('trade: missing buyer_credits still 400 (client contract unchanged)', async () => {
  const r = await request(app).post('/api/collectibles/trade')
    .set(auth(BUYER)).send({ collectible_id: 920006 });
  assert.equal(r.status, 400);
  assert.equal(item(920006).owner, SELLER);
  assert.equal(tradeFor(920006), null);
});

test.after(() => {
  for (const p of HARDCODED) restore(p);
  for (const p of HARDCODED) {
    const now = fs.existsSync(p) ? fs.readFileSync(p) : null;
    assert.equal(now === null ? null : md5(now), SNAP[p] === null ? null : md5(SNAP[p]), p + ' byte-identical after run');
  }
});
