'use strict';
// RUN-METER (2026-12-04, rewired): usage objects settle through PR #4's
// micro-Sparks ledger — authorize reserves a hold, settle charges the real
// token cost capped at the hold, failure/BYOK charge 0, kill switch closes
// paid lanes, receipt per run (micros + Sparks). In-memory ledger.
process.env.NODE_ENV = 'test';
process.env.SHADDAI_DB_PATH = ':memory:';
delete process.env.DATABASE_URL;
const assert = require('node:assert');
const { open } = require('../lib/db');
const { CreditLedger, _setDefaultForTests } = require('../lib/credits/credit-ledger');
const cfg = require('../lib/credits/config');
const pricing = require('../lib/credits/pricing');
_setDefaultForTests(new CreditLedger({ db: open({ file: ':memory:' }) }));
const ledger = require('../lib/credits/credit-ledger').getDefault();
const rm = require('../lib/run-meter');
const cm = require('../credit-meter');

const U = 'u-runmeter-test';
let pass = 0, fail = 0;
function t(name, fn) {
  return Promise.resolve().then(fn).then(() => { pass++; console.log('PASS ' + name); })
    .catch((e) => { fail++; console.log('FAIL ' + name + ' — ' + e.message); });
}

(async () => {
  await ledger.grant(U, cfg.sparksToMicros(5), 'test_grant', 'g:runmeter');
  const start = (await ledger.balance(U)).balance;
  const hold = rm.holdMicrosFor('strong_chat');

  await t('authorize reserves a hold, shows estimate, debits nothing', async () => {
    const a = await rm.authorizeRun({ userId: U, provider: 'groq', byok: false });
    assert.strictEqual(a.allowed, true);
    assert.strictEqual(a.estimatedMicros, hold);
    assert.strictEqual(a.estimatedCredits, cm.getActionCost('strong_chat'));
    assert.ok(a.reservationId);
    const b = await ledger.balance(U);
    assert.strictEqual(b.balance, start);
    assert.strictEqual(b.reserved, hold);
    await ledger.release(a.reservationId);
  });

  await t('successful run settles real token cost capped at hold + receipt', async () => {
    const a = await rm.authorizeRun({ userId: U, provider: 'groq', byok: false });
    const r = await rm.settleRun({ userId: U, agent: 'ZEROX', provider: 'groq', model: 'test', usage: { inputTokens: 100, outputTokens: 50 }, byok: false, ok: true, estimatedCredits: a.estimatedCredits, reservationId: a.reservationId });
    const expected = Math.min(hold, cfg.microsForUsd(pricing.providerCostUsd({ provider: 'groq', model: 'test', inputTokens: 100, outputTokens: 50 }) * cfg.guards().marginMultiplier));
    assert.strictEqual(r.chargedMicros, expected);
    assert.strictEqual(r.chargedSparks, cfg.formatSparks(expected));
    assert.strictEqual(r.tokens, 150);
    const b = await ledger.balance(U);
    assert.strictEqual(b.balance, start - expected);
    assert.strictEqual(b.reserved, 0);
  });

  await t('failed run releases the hold and charges 0', async () => {
    const before = (await ledger.balance(U)).balance;
    const a = await rm.authorizeRun({ userId: U, provider: 'groq', byok: false });
    const r = await rm.settleRun({ userId: U, agent: 'ZEROX', provider: 'none', model: 'none', usage: {}, byok: false, ok: false, reservationId: a.reservationId });
    assert.strictEqual(r.chargedMicros, 0);
    const b = await ledger.balance(U);
    assert.strictEqual(b.balance, before);
    assert.strictEqual(b.reserved, 0);
  });

  await t('BYOK run charges 0 (provider bills the user)', async () => {
    const before = (await ledger.balance(U)).balance;
    const a = await rm.authorizeRun({ userId: U, provider: 'anthropic', byok: true });
    assert.strictEqual(a.allowed, true);
    assert.strictEqual(a.estimatedMicros, 0);
    const r = await rm.settleRun({ userId: U, agent: 'ZEROX', provider: 'anthropic', model: 'test', usage: { inputTokens: 10, outputTokens: 10 }, byok: true, ok: true });
    assert.strictEqual(r.chargedMicros, 0);
    assert.strictEqual((await ledger.balance(U)).balance, before);
  });

  await t('local ollama lane costs 0 by pricing law', async () => {
    const before = (await ledger.balance(U)).balance;
    const a = await rm.authorizeRun({ userId: U, provider: 'ollama', byok: false });
    const r = await rm.settleRun({ userId: U, agent: 'ZEROX', provider: 'ollama', model: 'llama', usage: { inputTokens: 5, outputTokens: 5 }, byok: false, ok: true, reservationId: a.reservationId });
    assert.strictEqual(r.action, 'fast_chat');
    assert.strictEqual(r.chargedMicros, 0);
    assert.strictEqual((await ledger.balance(U)).balance, before);
  });

  await t('kill switch closes paid lanes in authorize', async () => {
    const a = await rm.authorizeRun({ userId: U, provider: 'groq', byok: false, env: { SHADDAI_PAID_LANES_OFF: '1' } });
    assert.strictEqual(a.allowed, false);
    assert.match(a.reason, /kill switch/);
  });

  await t('insufficient balance refuses authorize (fail closed)', async () => {
    const a = await rm.authorizeRun({ userId: 'u-runmeter-broke', provider: 'groq', byok: false });
    assert.strictEqual(a.allowed, false);
    assert.strictEqual(a.reason, 'insufficient_credits');
  });

  await t('guest identity is honestly unmetered', async () => {
    const r = await rm.settleRun({ userId: 'guest', agent: 'ZEROX', provider: 'groq', model: 'test', usage: { inputTokens: 1, outputTokens: 1 }, byok: false, ok: true });
    assert.strictEqual(r.metered, false);
    assert.strictEqual(r.chargedMicros, 0);
  });

  console.log(`run-meter: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
