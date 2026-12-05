'use strict';
/** sparks-pockets.test.js — two pockets, one ledger (2026-11-30). */
const fs = require('fs'); const os = require('os'); const path = require('path'); const assert = require('assert');
delete process.env.DATABASE_URL;
const { EconomyService, DevFileStore, ValidationError, InsufficientFundsError } = require('./economy-service');
let passed = 0, failed = 0;
async function test(name, fn) {
  const tmp = path.join(os.tmpdir(), `pockets-${process.pid}-${Math.random().toString(36).slice(2)}.json`);
  const svc = new EconomyService({ store: new DevFileStore(tmp) });
  try { await fn(svc); passed++; console.log('ok -', name); }
  catch (e) { failed++; console.log('FAIL -', name, '-', e.message); }
  finally { try { fs.unlinkSync(tmp); } catch (_) {} }
}
(async () => {
  await test('buy lands in Bought pocket', async (svc) => {
    await svc.buySparks('u1', 10, 'buy-1');
    const w = await svc.wallet('u1');
    assert.strictEqual(w.boughtSparks, 10); assert.strictEqual(w.earnedSparks, 0); assert.strictEqual(w.totalSparks, 10);
  });
  await test('bazaar sale: buyer pays, seller earns 95%, platform 5%', async (svc) => {
    await svc.buySparks('buyer', 20, 'b1');
    const r = await svc.settleSale({ buyerId: 'buyer', sellerId: 'seller', units: 1000, kind: 'bazaar-item', idempotencyKey: 'sale-1' });
    assert.strictEqual(r.sellerUnits, 950); assert.strictEqual(r.platformUnits, 50);
    const sw = await svc.wallet('seller'); assert.strictEqual(sw.earnedSparks, 9.5);
    const bw = await svc.wallet('buyer'); assert.strictEqual(bw.totalSparks, 10);
  });
  await test('world ticket settles 80/20', async (svc) => {
    await svc.buySparks('buyer', 10, 'b1');
    const r = await svc.settleSale({ buyerId: 'buyer', sellerId: 'creator', units: 500, kind: 'world-ticket', idempotencyKey: 't1' });
    assert.strictEqual(r.sellerUnits, 400); assert.strictEqual(r.platformUnits, 100);
  });
  await test('sale replay is idempotent', async (svc) => {
    await svc.buySparks('buyer', 20, 'b1');
    await svc.settleSale({ buyerId: 'buyer', sellerId: 'seller', units: 1000, kind: 'skill', idempotencyKey: 's1' });
    const r2 = await svc.settleSale({ buyerId: 'buyer', sellerId: 'seller', units: 1000, kind: 'skill', idempotencyKey: 's1' });
    assert.strictEqual(r2.replayed, true);
    const sw = await svc.wallet('seller'); assert.strictEqual(sw.earnedSparks, 9.5);
  });
  await test('gameplay can never mint Sparks', async (svc) => {
    await assert.rejects(() => svc.grant('u1', 100, 'gameplay:quest', 'g1'), ValidationError);
    await assert.rejects(() => svc.grant('u1', 100, 'loot:fish', 'g2'), ValidationError);
  });
  await test('spend draws Bought first, Earned preserved', async (svc) => {
    await svc.buySparks('u1', 5, 'b1');
    await svc.buySparks('buyer', 10, 'b2');
    await svc.settleSale({ buyerId: 'buyer', sellerId: 'u1', units: 500, kind: 'model', idempotencyKey: 's1' });
    await svc.spendSparks('u1', 3, 'spend:forge', 'sp1');
    const w = await svc.wallet('u1');
    assert.strictEqual(w.boughtSparks, 2); assert.strictEqual(w.earnedSparks, 4.75);
  });
  await test('held earned is not spendable; release restores', async (svc) => {
    await svc.buySparks('buyer', 10, 'b1');
    await svc.settleSale({ buyerId: 'buyer', sellerId: 'u1', units: 500, kind: 'skill', idempotencyKey: 's1' });
    await svc.holdEarned('u1', 475, 'h1');
    await assert.rejects(() => svc.spendSparks('u1', 1, 'spend:x', 'sp1'), InsufficientFundsError);
    await svc.releaseHold('u1', 475, 'h2');
    await svc.spendSparks('u1', 1, 'spend:x', 'sp2');
    const w = await svc.wallet('u1'); assert.strictEqual(w.earnedSparks, 3.75);
  });
  await test('insufficient buyer funds: no partial sale', async (svc) => {
    await svc.buySparks('buyer', 1, 'b1');
    await assert.rejects(() => svc.settleSale({ buyerId: 'buyer', sellerId: 'seller', units: 500, kind: 'skill', idempotencyKey: 's1' }), InsufficientFundsError);
    const sw = await svc.wallet('seller'); assert.strictEqual(sw.totalSparks, 0);
  });
  await test('payout is PROPOSAL and moves no money', async (svc) => {
    await svc.buySparks('buyer', 10, 'b1');
    await svc.settleSale({ buyerId: 'buyer', sellerId: 'u1', units: 500, kind: 'skill', idempotencyKey: 's1' });
    const p = await svc.payoutProposal('u1');
    assert.strictEqual(p.status, 'PROPOSAL'); assert.strictEqual(p.movedMoney, false); assert.strictEqual(p.eligibleSparks, 4.75);
    const w = await svc.wallet('u1'); assert.strictEqual(w.earnedSparks, 4.75);
  });
  await test('wallet shows World Sparks display, same everywhere', async (svc) => {
    const w = await svc.wallet('u1');
    assert.strictEqual(w.displayName, 'World Sparks'); assert.strictEqual(w.sameWalletEverywhere, true); assert.strictEqual(w.sparkUsdFixed, 1);
  });
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
