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
const { CreditLedger, InsufficientCreditsError, CapExceededError, microsForUsd, LEGACY_CURRENCY } = require('../../lib/credits/credit-ledger');
const cc = require('../../lib/credits/config');
const { createBridge } = require('../../lib/credits/bridge');
const { EconomyService, InsufficientFundsError } = require('../../economy-service');
const { SqliteEconomyStore } = require('../../lib/economy-sqlite-store');

function fresh() {
  const db = open({ file: ':memory:' });
  const ledger = new CreditLedger({ db });
  const economy = new EconomyService({ store: new SqliteEconomyStore({ db, legacyFile: null, InsufficientFundsError }) });
  return { db, ledger, economy };
}

test('1 Spark = USD_PER_SPARK (default $1), stored as integer micro-Sparks; USD converts up', () => {
  assert.equal(cc.USD_PER_SPARK, 1);
  assert.equal(cc.MICROS_PER_SPARK, 1_000_000);
  assert.equal(microsForUsd(1), 1_000_000);
  assert.equal(microsForUsd(0.0000781), 79, 'fractions of a micro round UP');
  assert.equal(microsForUsd(0), 0);
  assert.equal(cc.formatSparks(12_340_000), '12.34');
  assert.equal(cc.formatSparks(1_234), '0.0012');
  assert.equal(cc.formatSparks(500_000), '0.50');
  assert.equal(cc.formatSparks(0), '0.00');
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

  const M = cc.MICROS_PER_SPARK;
  const on = createBridge({ ledger, economy, env: { CREDITS_TO_SPARKS_ENABLED: 'true', CREDITS_TO_SPARKS_DAILY_MAX_SPARKS: '20', SPARKS_DAILY_FREE_PLAY: '5' } });
  await ledger.grant('u6', 100 * M, 'test_grant', 'g:6');
  const before = await economy.getBalance('u6');
  const c1 = await on.convertCreditsToSparks('u6', 10 * M, 'idem-key-1');
  assert.equal(c1.sparks, 10, '1 paid Spark → 1 game Spark by default');
  const c1b = await on.convertCreditsToSparks('u6', 10 * M, 'idem-key-1');
  assert.equal(c1b.replayed, true);
  assert.equal((await ledger.balance('u6')).balance, 90 * M, 'replay did not double-debit');
  await assert.rejects(() => on.convertCreditsToSparks('u6', M + 5, 'idem-key-2'), (e) => e.code === 'BAD_AMOUNT');
  await on.convertCreditsToSparks('u6', 10 * M, 'idem-key-3');
  await assert.rejects(() => on.convertCreditsToSparks('u6', M, 'idem-key-4'), (e) => e.code === 'BRIDGE_CAP');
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

function harness(meter) {
  return (req) => new Promise((resolve) => {
    const handlers = {}; const headers = {};
    const res = { statusCode: 200, locals: {}, writableFinished: true, setHeader(k, v) { headers[k] = v; }, on(ev, fn) { handlers[ev] = fn; },
      status(c) { this.statusCode = c; return this; }, json(b) { resolve({ status: this.statusCode, body: b, handlers, res: this, headers }); } };
    meter({ headers: {}, body: {}, ...req }, res, () => resolve({ status: 'next', handlers, res, headers }));
  });
}
const M = cc.MICROS_PER_SPARK;
process.env.LLM_PRICE_MARKUP = '1.25';
process.env.LLM_PRICES_JSON = JSON.stringify({ 'test-model': { in: 1, out: 2 } });   // $1 / $2 per 1M tokens
process.env.LLM_ESTIMATE_MODEL = 'test-model';
const noDemo = { consume: () => ({ ok: false }) };

test('LLM meter: quote first, hold, settle real tokens × margin, receipt written', async () => {
  const { ledger } = fresh();
  const { createLlmMeter } = require('../../lib/credits/llm-meter');
  const run = harness(createLlmMeter({ ledger, demo: noDemo }));
  assert.equal((await run({ userId: null })).status, 401);
  assert.equal((await run({ userId: 'meter1' })).status, 402);
  await ledger.grant('meter1', 1 * M, 'test_grant', 'g:m1');
  const body = { messages: [{ role: 'user', content: 'x'.repeat(400) }], options: { maxTokens: 1000 }, agent: 'QUILL' };
  const ok = await run({ userId: 'meter1', headers: { 'idempotency-key': 'abcdefgh1' }, body });
  assert.equal(ok.status, 'next');
  assert.ok(ok.headers['X-Spark-Estimate'], 'estimate shown before the run');
  const held = M - (await ledger.balance('meter1')).available;
  assert.ok(held > 0, 'hold placed');
  ok.res.locals.llmUsage = { provider: 'groq', model: 'test-model', inputTokens: 1000, outputTokens: 500 };
  await ok.handlers.finish();
  // (1000×1 + 500×2)/1e6 = $0.002 × 1.25 = $0.0025 = 2,500 micros
  const b = await ledger.balance('meter1');
  assert.equal(b.balance, M - 2500); assert.equal(b.reserved, 0);
  const rc = await ledger.runs('meter1');
  assert.equal(rc.length, 1); assert.equal(rc[0].status, 'settled'); assert.equal(rc[0].chargedMicros, 2500); assert.equal(rc[0].agent, 'QUILL');
  assert.equal(rc[0].inputTokens, 1000);
});

test('LLM meter: failed run charges nothing and still leaves a receipt', async () => {
  const { ledger } = fresh();
  const { createLlmMeter } = require('../../lib/credits/llm-meter');
  const run = harness(createLlmMeter({ ledger, demo: noDemo }));
  await ledger.grant('f1', M, 'test_grant', 'g:f1');
  const r = await run({ userId: 'f1', headers: { 'idempotency-key': 'fail-key-1' } });
  r.res.statusCode = 502;
  await r.handlers.finish();
  assert.equal((await ledger.balance('f1')).balance, M);
  const rc = await ledger.runs('f1');
  assert.equal(rc[0].status, 'failed'); assert.equal(rc[0].chargedMicros, 0);
});

test('LLM meter: caller cap refuses before the run; per-user and per-agent caps; kill switch', async () => {
  const { ledger } = fresh();
  const { createLlmMeter } = require('../../lib/credits/llm-meter');
  const run = harness(createLlmMeter({ ledger, demo: noDemo }));
  await ledger.grant('c1', 10 * M, 'test_grant', 'g:c1');
  const capped = await run({ userId: 'c1', headers: { 'x-max-sparks': '0.000001' }, body: { messages: [{ content: 'hello there' }] } });
  assert.equal(capped.status, 402); assert.equal((await ledger.balance('c1')).reserved, 0);
  process.env.LLM_AGENT_DAILY_CAP_USD = '0.0015';
  const a1 = await run({ userId: 'c1', headers: { 'idempotency-key': 'cap-key-1' }, body: { agent: 'ZEROX', messages: [{ content: 'hi' }], options: { maxTokens: 400 } } });
  assert.equal(a1.status, 'next');
  const a2 = await run({ userId: 'c1', headers: { 'idempotency-key': 'cap-key-2' }, body: { agent: 'ZEROX', messages: [{ content: 'hi' }], options: { maxTokens: 400 } } });
  assert.equal(a2.status, 429, 'agent daily cap counts live holds');
  delete process.env.LLM_AGENT_DAILY_CAP_USD;
  await ledger.setFlag('llm_kill_switch', 'on');
  assert.equal((await run({ userId: 'c1', headers: { 'idempotency-key': 'cap-key-3' } })).status, 503);
  await ledger.setFlag('llm_kill_switch', 'off');
  assert.equal((await run({ userId: 'c1', headers: { 'idempotency-key': 'cap-key-4' } })).status, 'next');
});

test('LLM meter: BYOK runs cost 0 for the model (receipt mode byok), even with no balance', async () => {
  const { ledger } = fresh();
  const { createLlmMeter } = require('../../lib/credits/llm-meter');
  const run = harness(createLlmMeter({ ledger, demo: noDemo, detectByok: async () => true }));
  const r = await run({ userId: 'b1' });
  assert.equal(r.status, 'next');
  r.res.locals.llmUsage = { provider: 'openai', model: 'test-model', inputTokens: 5000, outputTokens: 5000 };
  r.handlers.finish();
  await new Promise((x) => setTimeout(x, 20));
  assert.equal((await ledger.balance('b1')).balance, 0);
  const rc = await ledger.runs('b1');
  assert.equal(rc[0].mode, 'byok'); assert.equal(rc[0].chargedMicros, 0);
});

test('LLM meter: ledger outage fails closed (503), never free', async () => {
  const { createLlmMeter } = require('../../lib/credits/llm-meter');
  const broken = createLlmMeter({ ledger: { killSwitchOn: async () => false, reserve: async () => { throw new Error('db down'); } }, demo: noDemo });
  const r = await harness(broken)({ userId: 'meter1' });
  assert.equal(r.status, 503);
});

test('legacy LLM-credit balances migrate once to micro-Sparks at equal dollar value', async () => {
  const { ledger, db } = fresh();
  const old = new CreditLedger({ db, currency: LEGACY_CURRENCY });
  await old.grant('m1', 2500, 'stripe_purchase', 'old:1');          // 2,500 × $0.001 = $2.50
  const r = await ledger.migrateLegacy('m1');
  assert.equal(r.migrated, 2_500_000);
  assert.equal((await ledger.balance('m1')).balance, 2_500_000);
  assert.equal((await old.balance('m1')).balance, 0);
  assert.equal((await ledger.migrateLegacy('m1')).migrated, 0, 'idempotent');
  assert.equal((await ledger.balance('m1')).sparks, '2.50');
});
