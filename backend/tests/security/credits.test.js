'use strict';
// Two currencies: LLM Credits (durable ledger, reserve→settle, idempotent,
// append-only) vs game Sparks. The bridge is opt-in, capped, one-way.
// Run: node --test backend/tests/security/credits.test.js
process.env.NODE_ENV = 'test';
process.env.SHADDAI_DB_PATH = ':memory:';
delete process.env.DATABASE_URL;
const test = require('node:test');
const assert = require('node:assert/strict');
const { open } = require('../../lib/db');
const { CreditLedger, InsufficientCreditsError, creditsForUsd, USD_PER_CREDIT } = require('../../lib/credits/credit-ledger');
const { createBridge } = require('../../lib/credits/bridge');
const { EconomyService, InsufficientFundsError } = require('../../economy-service');
const { SqliteEconomyStore } = require('../../lib/economy-sqlite-store');

function fresh() {
  const db = open({ file: ':memory:' });
  const ledger = new CreditLedger({ db });
  const economy = new EconomyService({ store: new SqliteEconomyStore({ db, legacyFile: null, InsufficientFundsError }) });
  return { db, ledger, economy };
}

test('1 credit = $0.001 and USD converts up (never undercharges)', () => {
  assert.equal(USD_PER_CREDIT, 0.001);
  assert.equal(creditsForUsd(0.0101), 11);
  assert.equal(creditsForUsd(0), 0);
});

test('grant/debit are idempotent and balances never go negative', async () => {
  const { ledger } = fresh();
  await ledger.grant('u1', 100, 'test_grant', 'g:1');
  const again = await ledger.grant('u1', 100, 'test_grant', 'g:1');
  assert.equal(again.replayed, true);
  assert.equal((await ledger.balance('u1')).balance, 100);
  await ledger.debit('u1', 30, 'test_debit', 'd:1');
  await ledger.debit('u1', 30, 'test_debit', 'd:1');
  assert.equal((await ledger.balance('u1')).balance, 70);
  await assert.rejects(() => ledger.debit('u1', 71, 'test_debit', 'd:2'), InsufficientCreditsError);
  await assert.rejects(() => ledger.grant('u1', -5, 'test_grant', 'g:neg'));
  await assert.rejects(() => ledger.grant('u1', 1.5, 'test_grant', 'g:frac'));
});

test('reserve → settle charges the real cost (capped at the hold); release refunds', async () => {
  const { ledger } = fresh();
  await ledger.grant('u2', 100, 'test_grant', 'g:2');
  const r = await ledger.reserve('u2', 50, 'llm_chat', 'r:1');
  let b = await ledger.balance('u2');
  assert.equal(b.available, 50, 'held credits are not spendable twice');
  await assert.rejects(() => ledger.reserve('u2', 51, 'llm_chat', 'r:2'), InsufficientCreditsError);
  const s = await ledger.settle(r.id, 80);
  assert.equal(s.charged, 50, 'never charges more than was held');
  assert.equal((await ledger.settle(r.id, 10)).replayed, true, 'settle is idempotent');
  b = await ledger.balance('u2');
  assert.equal(b.balance, 50); assert.equal(b.reserved, 0);
  const r2 = await ledger.reserve('u2', 20, 'llm_chat', 'r:3');
  await ledger.release(r2.id);
  b = await ledger.balance('u2');
  assert.equal(b.available, 50);
});

test('transaction log is append-only (UPDATE/DELETE refused by the database)', async () => {
  const { ledger, db } = fresh();
  await ledger.grant('u3', 10, 'test_grant', 'g:3');
  await assert.rejects(() => db.run('UPDATE credit_transactions SET amount = 999'));
  await assert.rejects(() => db.run('DELETE FROM credit_transactions'));
  const h = await ledger.history('u3');
  assert.equal(h.length, 1);
});

test('concurrent debits cannot overspend', async () => {
  const { ledger } = fresh();
  await ledger.grant('u4', 100, 'test_grant', 'g:4');
  const rs = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => ledger.debit('u4', 30, 'test_debit', 'c:' + i)));
  assert.equal(rs.filter((r) => r.status === 'fulfilled').length, 3);
  assert.equal((await ledger.balance('u4')).balance, 10);
});

test('game spending never touches LLM credits', async () => {
  const { ledger, economy } = fresh();
  await ledger.grant('u5', 500, 'test_grant', 'g:5');
  await economy.grant('u5', 1000, 'test', 'e:1');
  await economy.spend('u5', 400, 'vendor', 'e:2');
  assert.equal((await ledger.balance('u5')).balance, 500);
  await assert.rejects(() => economy.spend('u5', 10000, 'vendor', 'e:3'));
  assert.equal((await ledger.balance('u5')).balance, 500);
});

test('bridge is OFF by default; when on it is capped, idempotent and one-way', async () => {
  const { ledger, economy } = fresh();
  const off = createBridge({ ledger, economy, env: {} });
  await assert.rejects(() => off.convertCreditsToSparks('u6', 100, 'idem-key-1'), (e) => e.code === 'BRIDGE_DISABLED');
  await assert.rejects(() => off.claimDailyFreePlay('u6'), (e) => e.code === 'BRIDGE_DISABLED');
  assert.equal(typeof off.convertSparksToCredits, 'undefined', 'there is no Sparks → credits path');

  const on = createBridge({ ledger, economy, env: { CREDITS_TO_SPARKS_ENABLED: 'true', CREDITS_PER_SPARK: '10', CREDITS_TO_SPARKS_DAILY_MAX: '200', SPARKS_DAILY_FREE_PLAY: '5' } });
  await ledger.grant('u6', 1000, 'test_grant', 'g:6');
  const before = await economy.getBalance('u6');
  const c1 = await on.convertCreditsToSparks('u6', 100, 'idem-key-1');
  assert.equal(c1.sparks, 10);
  const c1b = await on.convertCreditsToSparks('u6', 100, 'idem-key-1');
  assert.equal(c1b.replayed, true);
  assert.equal((await ledger.balance('u6')).balance, 900, 'replay did not double-debit');
  await assert.rejects(() => on.convertCreditsToSparks('u6', 15, 'idem-key-2'), (e) => e.code === 'BAD_AMOUNT');
  await on.convertCreditsToSparks('u6', 100, 'idem-key-3');
  await assert.rejects(() => on.convertCreditsToSparks('u6', 10, 'idem-key-4'), (e) => e.code === 'BRIDGE_CAP');
  assert.ok((await economy.getBalance('u6')) > before);
  const d1 = await on.claimDailyFreePlay('u6');
  const d2 = await on.claimDailyFreePlay('u6');
  assert.equal(d1.alreadyClaimed, false); assert.equal(d2.alreadyClaimed, true);
});

test('$SPARKS token top-ups are a disabled stub (nothing on-chain)', async () => {
  const tt = require('../../lib/credits/token-topup');
  delete process.env.SPARKS_TOKEN_TOPUPS_ENABLED;
  assert.equal(tt.isEnabled(), false);
  await assert.rejects(() => tt.creditVerifiedDeposit({ ledger: {}, userId: 'u7', txid: 'x'.repeat(64) }), tt.NotImplementedError);
  await assert.rejects(() => tt.disabledVerifier.verifyDeposit(), tt.NotImplementedError);
});

test('LLM meter: 401 without identity, 402 when out of credits, settles real cost', async () => {
  const { ledger } = fresh();
  const { createLlmMeter } = require('../../lib/credits/llm-meter');
  const noDemo = { consume: () => ({ ok: false }) };
  const meter = createLlmMeter({ ledger, demo: noDemo, holdCredits: 50 });
  const run = (req) => new Promise((resolve) => {
    const handlers = {};
    const res = { statusCode: 200, locals: {}, setHeader() {}, on(ev, fn) { handlers[ev] = fn; },
      status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b, handlers, res: this }); } };
    meter({ headers: {}, ...req }, res, () => resolve({ status: 'next', handlers, res }));
  });
  assert.equal((await run({ userId: null })).status, 401);
  assert.equal((await run({ userId: 'meter1' })).status, 402);
  await ledger.grant('meter1', 100, 'test_grant', 'g:m1');
  const ok = await run({ userId: 'meter1', headers: { 'idempotency-key': 'abcdefgh1' } });
  assert.equal(ok.status, 'next');
  assert.equal((await ledger.balance('meter1')).available, 50, 'hold placed');
  ok.res.locals.llmCostUsd = 0.012;            // 12 credits
  await ok.handlers.finish();
  const b = await ledger.balance('meter1');
  assert.equal(b.balance, 88); assert.equal(b.reserved, 0);
  // ledger outage → fail closed (503), never free
  const broken = createLlmMeter({ ledger: { reserve: async () => { throw new Error('db down'); } }, demo: noDemo });
  const r = await new Promise((resolve) => broken({ userId: 'meter1', headers: {} }, { locals: {}, setHeader() {}, on() {}, status(c) { this.c = c; return this; }, json() { resolve(this.c); } }, () => resolve('next')));
  assert.equal(r, 503);
});
