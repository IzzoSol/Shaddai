'use strict';
/**
 * Auction store durability (Release Gate G1 money/trust, 2026-11-27).
 * Store units + persist-rollback planner + HTTP over the real
 * dashboard-patches router: a corrupt store fails closed with no
 * money moved, and concurrent bids serialize to exactly one hold.
 * Stores isolated via SHADDAI_AUCTIONS_FILE + ECONOMY_FILE.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpTag = 'auction-store-test-' + process.pid;
process.env.SHADDAI_AUCTIONS_FILE = path.join(os.tmpdir(), tmpTag + '-auctions.json');
process.env.ECONOMY_FILE = path.join(os.tmpdir(), tmpTag + '-economy.json');
delete process.env.NODE_ENV;
for (const f of [process.env.SHADDAI_AUCTIONS_FILE, process.env.ECONOMY_FILE]) {
  try { fs.unlinkSync(f); } catch (e) {}
}

const store = require('../lib/auction-store');
const { planPersistRollback } = require('../lib/auction-bid-binding');

// ── Pure: store load/persist ──

test('store: missing file seeds', () => {
  const f = path.join(os.tmpdir(), tmpTag + '-missing.json');
  try { fs.unlinkSync(f); } catch (e) {}
  const r = store.loadAuctions(f, () => [{ slot: 9 }]);
  assert.equal(r.ok, true); assert.equal(r.seeded, true);
  assert.deepEqual(r.auctions, [{ slot: 9 }]);
});

test('store: corrupt file fails closed, never seeds', () => {
  const f = path.join(os.tmpdir(), tmpTag + '-corrupt.json');
  fs.writeFileSync(f, '{corrupt json');
  const r = store.loadAuctions(f, () => [{ slot: 9 }]);
  assert.equal(r.ok, false);
  assert.equal(fs.readFileSync(f, 'utf8'), '{corrupt json');
});

test('store: non-array file fails closed', () => {
  const f = path.join(os.tmpdir(), tmpTag + '-shape.json');
  fs.writeFileSync(f, JSON.stringify({ active: [], history: [] }));
  assert.equal(store.loadAuctions(f, () => []).ok, false);
});

test('store: persist round-trips atomically', () => {
  const f = path.join(os.tmpdir(), tmpTag + '-roundtrip.json');
  const data = [{ slot: 1, highBid: 200, hold: { userId: 'bob', amount: 200, key: 'k' } }];
  assert.equal(store.persistAuctions(f, data), true);
  const r = store.loadAuctions(f, () => []);
  assert.equal(r.ok, true); assert.deepEqual(r.auctions, data);
});

test('store: persist reports failure instead of swallowing it', () => {
  const blocker = path.join(os.tmpdir(), tmpTag + '-blocker');
  fs.writeFileSync(blocker, 'not a directory');
  assert.equal(store.persistAuctions(path.join(blocker, 'auctions.json'), []), false);
});

test('store: runExclusive serializes per key', async () => {
  const order = [];
  const slow = store.runExclusive('slot:1', async () => {
    await new Promise(r => setTimeout(r, 30)); order.push('slow');
  });
  const fast = store.runExclusive('slot:1', async () => { order.push('fast'); });
  await Promise.all([slow, fast]);
  assert.deepEqual(order, ['slow', 'fast']);
});

// ── Pure: persist-rollback planner ──

test('rollback: outbid plan grants debit back and re-holds previous', () => {
  const ops = planPersistRollback(1, 'bob', 200, 150, { debit: 200, refund: { userId: 'alice', amount: 150 } });
  assert.deepEqual(ops, [
    { kind: 'grant', userId: 'bob', amount: 200, reason: 'auction_bid_rollback', key: 'auction-rollback:1:bob:200:150' },
    { kind: 'spend', userId: 'alice', amount: 150, reason: 'auction_bid_rehold', key: 'auction-rehold:1:alice:150:200' },
  ]);
});

test('rollback: self-raise plan only grants the difference back', () => {
  const ops = planPersistRollback(1, 'bob', 250, 200, { debit: 50, refund: null });
  assert.deepEqual(ops, [
    { kind: 'grant', userId: 'bob', amount: 50, reason: 'auction_bid_rollback', key: 'auction-rollback:1:bob:250:200' },
  ]);
});

test('rollback: no money moved means no compensation', () => {
  assert.deepEqual(planPersistRollback(1, 'bob', 200, 0, { debit: 0, refund: null }), []);
});

// ── Source pin: compensation wiring present in the router ──

test('router: persist failure compensates and fails closed', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'dashboard-patches.js'), 'utf8');
  assert.match(src, /auctionStore\.persistAuctions\(AUCTION_FILE, auctions\)/);
  assert.match(src, /planPersistRollback\(a\.slot, uid, amt, prevHighBid, plan\)/);
  assert.match(src, /auction store unavailable/);
  assert.match(src, /runExclusive\('auction:' \+ slotNum/);
});

// ── HTTP: real router + real ledger ──

const express = require('express');
const router = require('../dashboard-patches');
const { getDefault: getEconomy, unitsToSparks } = require('../economy-service');

function seedAuctions() {
  fs.writeFileSync(process.env.SHADDAI_AUCTIONS_FILE, JSON.stringify([
    { slot: 1, startPrice: 120, endsAt: Date.now() + 3600e3, highBid: 150, highBidder: 'alice', hold: { userId: 'alice', amount: 150, key: 'seed-hold' } },
  ], null, 2));
}
async function balanceSparks(userId) {
  return unitsToSparks(await getEconomy().getBalance(userId));
}

let server, base;
test.before(async () => {
  seedAuctions();
  await getEconomy().grantSparks('alice', 850, 'test_grant', 'store-test-grant-alice');
  await getEconomy().grantSparks('bob', 1000, 'test_grant', 'store-test-grant-bob');
  const app = express();
  app.use('/api', router);
  server = app.listen(0, '127.0.0.1');
  await new Promise(r => server.on('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server && server.close());

async function bid(amount, userId) {
  const res = await fetch(base + '/api/auction/bid', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
    body: JSON.stringify({ slot: 1, amount }),
  });
  return { status: res.status, body: await res.json() };
}

test('http: corrupt store fails closed with no money moved', async () => {
  fs.writeFileSync(process.env.SHADDAI_AUCTIONS_FILE, '{corrupt json');
  const g = await fetch(base + '/api/auction');
  assert.equal(g.status, 503);
  const r = await bid(200, 'bob');
  assert.equal(r.status, 503); assert.equal(r.body.ok, false);
  assert.equal(await balanceSparks('bob'), 1000);
  assert.equal(await balanceSparks('alice'), 850);
  assert.equal(fs.readFileSync(process.env.SHADDAI_AUCTIONS_FILE, 'utf8'), '{corrupt json');
});

test('http: restored store outbids and refunds exactly', async () => {
  seedAuctions();
  const r = await bid(200, 'bob');
  assert.equal(r.status, 200); assert.equal(r.body.ok, true);
  assert.equal(await balanceSparks('alice'), 1000);
  assert.equal(await balanceSparks('bob'), 800);
});

test('http: concurrent bids land exactly one hold', async () => {
  await getEconomy().grantSparks('carol', 1000, 'test_grant', 'store-test-grant-carol');
  const [r1, r2] = await Promise.all([bid(300, 'alice'), bid(300, 'carol')]);
  assert.equal([r1, r2].filter(r => r.body.ok === true).length, 1);
  const rec = JSON.parse(fs.readFileSync(process.env.SHADDAI_AUCTIONS_FILE, 'utf8')).find(a => a.slot === 1);
  const winner = rec.hold.userId;
  const loser = winner === 'alice' ? 'carol' : 'alice';
  assert.equal(await balanceSparks(winner), 700);
  assert.equal(await balanceSparks(loser), 1000);
  assert.equal(await balanceSparks('bob'), 1000);
});
