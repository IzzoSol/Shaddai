'use strict';
/**
 * Auction bid binding + Sparks hold (G1(iii), 2026-11-26).
 * Pure binding/hold-plan cases + HTTP over the real
 * dashboard-patches router with the real softAuth (non-prod
 * x-user-id identity, same posture the local stack runs) and the
 * real EconomyService on a throwaway store. Stores isolated via
 * SHADDAI_AUCTIONS_FILE + ECONOMY_FILE.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpTag = 'auction-bid-binding-test-' + process.pid;
process.env.SHADDAI_AUCTIONS_FILE = path.join(os.tmpdir(), tmpTag + '-auctions.json');
process.env.ECONOMY_FILE = path.join(os.tmpdir(), tmpTag + '-economy.json');
delete process.env.NODE_ENV;
for (const f of [process.env.SHADDAI_AUCTIONS_FILE, process.env.ECONOMY_FILE]) {
  try { fs.unlinkSync(f); } catch (e) {}
}

const { resolveAuctionBidder, planBidHold, activeHold, publicAuction } = require('../lib/auction-bid-binding');

const req = (userId, extra) => ({ userId, headers: {}, ...(extra || {}) });

// ── Pure: bidder binding ──

test('pure: anonymous local sentinel is not a bidder', () => {
  const r = resolveAuctionBidder(req('local'));
  assert.equal(r.ok, false); assert.equal(r.status, 401);
});

test('pure: guest ids are not bidders', () => {
  assert.equal(resolveAuctionBidder(req('guest:abc', { isAuthenticated: true })).ok, false);
  assert.equal(resolveAuctionBidder(req('guest-1', { tokenVerified: true })).ok, false);
});

test('pure: unverified named id is not a bidder', () => {
  assert.equal(resolveAuctionBidder(req('alice')).ok, false);
});

test('pure: verified session is a bidder', () => {
  const r = resolveAuctionBidder(req('alice', { isAuthenticated: true }));
  assert.equal(r.ok, true); assert.equal(r.userId, 'alice');
});

// ── Pure: hold plan ──

test('pure: first bid debits the full amount, no refund', () => {
  assert.deepEqual(planBidHold('alice', 150, { highBid: 0, highBidder: null }), { debit: 150, refund: null });
});

test('pure: outbidding a held bid refunds the previous holder', () => {
  const a = { highBid: 150, highBidder: 'alice', hold: { userId: 'alice', amount: 150, key: 'k' } };
  assert.deepEqual(planBidHold('bob', 200, a), { debit: 200, refund: { userId: 'alice', amount: 150 } });
});

test('pure: raising your own bid debits only the difference', () => {
  const a = { highBid: 200, highBidder: 'bob', hold: { userId: 'bob', amount: 200, key: 'k' } };
  assert.deepEqual(planBidHold('bob', 250, a), { debit: 50, refund: null });
});

test('pure: outbidding a legacy unbacked bid refunds nothing (no mint)', () => {
  const a = { highBid: 500, highBidder: 'probe-user' };
  assert.deepEqual(planBidHold('alice', 501, a), { debit: 501, refund: null });
});

test('pure: a sentinel hold is not refundable', () => {
  const a = { highBid: 121, highBidder: 'local', hold: { userId: 'local', amount: 121, key: 'k' } };
  assert.equal(activeHold(a), null);
  assert.deepEqual(planBidHold('alice', 122, a), { debit: 122, refund: null });
});

test('pure: public view strips the hold', () => {
  const view = publicAuction({ slot: 1, highBid: 150, highBidder: 'alice', hold: { userId: 'alice', amount: 150, key: 'k' } });
  assert.equal(view.hold, undefined);
  assert.equal(view.highBidder, 'alice');
});

// ── HTTP: real router + real ledger ──

const express = require('express');
const router = require('../dashboard-patches');
const { getDefault: getEconomy, unitsToSparks } = require('../economy-service');

function seedAuctions() {
  fs.writeFileSync(process.env.SHADDAI_AUCTIONS_FILE, JSON.stringify([
    { slot: 0, startPrice: 100, endsAt: Date.now() + 3600e3, highBid: 500, highBidder: 'probe-user' },
    { slot: 1, startPrice: 120, endsAt: Date.now() + 3600e3, highBid: 0, highBidder: null },
  ], null, 2));
}
function readAuctions() {
  return JSON.parse(fs.readFileSync(process.env.SHADDAI_AUCTIONS_FILE, 'utf8'));
}
async function balanceSparks(userId) {
  return unitsToSparks(await getEconomy().getBalance(userId));
}

let server, base;
test.before(async () => {
  seedAuctions();
  const app = express();
  app.use('/api', router);
  server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.on('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server && server.close());

async function bid(body, userId) {
  const headers = { 'Content-Type': 'application/json' };
  if (userId) headers['x-user-id'] = userId;
  const res = await fetch(base + '/api/auction/bid', { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test('http: anonymous bid is 401 and persists nothing', async () => {
  const r = await bid({ slot: 1, amount: 121 });
  assert.equal(r.status, 401); assert.equal(r.body.ok, false);
  assert.equal(readAuctions().find(a => a.slot === 1).highBid, 0);
});

test('http: caller-named body uid does not bid', async () => {
  const r = await bid({ uid: 'alice', slot: 1, amount: 121 });
  assert.equal(r.status, 401);
  assert.equal(readAuctions().find(a => a.slot === 1).highBidder, null);
});

test('http: guest session is 401', async () => {
  const r = await bid({ slot: 1, amount: 121 }, 'guest:abc');
  assert.equal(r.status, 401);
});

test('http: bid without Sparks balance is 402 and persists nothing', async () => {
  const r = await bid({ slot: 1, amount: 150 }, 'alice');
  assert.equal(r.status, 402); assert.equal(r.body.ok, false);
  assert.equal(readAuctions().find(a => a.slot === 1).highBid, 0);
});

test('http: funded bid holds Sparks and wins', async () => {
  await getEconomy().grantSparks('alice', 1000, 'test_grant', 'test-grant-alice-1');
  const r = await bid({ slot: 1, amount: 150 }, 'alice');
  assert.equal(r.status, 200); assert.equal(r.body.ok, true); assert.equal(r.body.held, 150);
  assert.equal(await balanceSparks('alice'), 850);
  const a = readAuctions().find(x => x.slot === 1);
  assert.equal(a.highBidder, 'alice'); assert.equal(a.hold.amount, 150);
});

test('http: outbid refunds the previous holder in full', async () => {
  await getEconomy().grantSparks('bob', 1000, 'test_grant', 'test-grant-bob-1');
  const r = await bid({ slot: 1, amount: 200 }, 'bob');
  assert.equal(r.body.ok, true);
  assert.equal(await balanceSparks('alice'), 1000);
  assert.equal(await balanceSparks('bob'), 800);
});

test('http: self-raise debits only the difference', async () => {
  const r = await bid({ slot: 1, amount: 250 }, 'bob');
  assert.equal(r.body.ok, true);
  assert.equal(await balanceSparks('bob'), 750);
});

test('http: outbidding a legacy unbacked bid mints no refund', async () => {
  const r = await bid({ slot: 0, amount: 501 }, 'alice');
  assert.equal(r.body.ok, true);
  assert.equal(await balanceSparks('probe-user'), 0);
  assert.equal(await balanceSparks('alice'), 499);
});

test('http: public auction list never exposes holds', async () => {
  const res = await fetch(base + '/api/auction');
  const d = await res.json();
  assert.equal(d.ok, true);
  for (const a of d.auctions) assert.equal(a.hold, undefined);
});
