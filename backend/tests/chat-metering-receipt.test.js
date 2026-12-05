// backend/tests/chat-metering-receipt.test.js
// Chat metering receipt (SIM/local): every chat answer carries its proof —
// tokens / latency / cost / keySource / byok. Providers are stubbed via
// require.cache; no real provider call fires and no key material exists.
// Pins: receipt fields surface from brains.agentLLM with the ACTUAL debit;
// BYOK-free follows the key that served (result.byok), not mere key
// presence; missing usage/latency stay honest; keys can never leak.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('path');

const { buildChatReceipt } = require('../lib/chat-receipt');

// --- hermetic stubs (installed before brains lazy-loads billing) ---
const debitCalls = [];
let nextResult = null;
function stubModule(rel, exportsObj) {
  const resolved = require.resolve(path.join(__dirname, '..', rel));
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: exportsObj };
}
stubModule('llm-client.js', {
  callLLM: async () => nextResult,
  getAvailableProviders: () => ['anthropic']
});
stubModule('billing-service.js', {
  recordUsage: () => {},
  debitForAction: async (userId, actionId, opts) => {
    debitCalls.push({ userId, actionId, byok: !!(opts && opts.byok) });
    return (opts && opts.byok)
      ? { ok: true, charged: 0, remaining: 1000, byok: true, action: actionId }
      : { ok: true, charged: 10, remaining: 990, action: actionId };
  },
  getCustomer: () => ({ creditsRemaining: 1000 }),
  getOrCreateCustomer: async () => ({ creditsRemaining: 1000 }),
  debit: () => ({ ok: true, balance: 990 })
});

let agentLLM;
before(() => { agentLLM = require('../brains').agentLLM; });
after(() => {
  for (const rel of ['llm-client.js', 'billing-service.js', 'brains.js']) {
    delete require.cache[require.resolve(path.join(__dirname, '..', rel))];
  }
});

const MSG = [{ role: 'user', content: 'hi' }];

test('receipt: env-key paid chat surfaces tokens/latency/cost/keySource', async () => {
  debitCalls.length = 0;
  nextResult = {
    content: 'ok', provider: 'anthropic', model: 'claude-haiku-4-5-20251001',
    keySource: 'env', byok: false,
    tokens: { input: 120, output: 30, total: 150 }, latencyMs: 842,
    attempts: [{ provider: 'anthropic', ok: true, latencyMs: 842 }]
  };
  const out = await agentLLM({ agent: 'SHADDAI', messages: MSG, user: { id: 'u-receipt' } });
  assert.ok(out.receipt, 'agentLLM returns a receipt');
  assert.deepStrictEqual(out.receipt.tokens, { input: 120, output: 30, total: 150 });
  assert.strictEqual(out.receipt.usageReported, true);
  assert.strictEqual(out.receipt.latencyMs, 842);
  assert.strictEqual(out.receipt.keySource, 'env');
  assert.strictEqual(out.receipt.byok, false);
  assert.strictEqual(out.receipt.cost.credits, 10, 'cost is the actual debit');
  assert.strictEqual(out.receipt.cost.sparks, 0.1);
  assert.strictEqual(out.receipt.cost.metered, true);
  assert.strictEqual(debitCalls.length, 1);
  assert.strictEqual(debitCalls[0].byok, false);
});

test('receipt: BYOK-served chat charges 0 and says byok', async () => {
  debitCalls.length = 0;
  nextResult = {
    content: 'ok', provider: 'anthropic', model: 'claude-haiku-4-5-20251001',
    keySource: 'byok', byok: true,
    tokens: { input: 10, output: 5, total: 15 }, latencyMs: 100, attempts: []
  };
  const out = await agentLLM({ agent: 'SHADDAI', messages: MSG, user: { id: 'u-receipt' }, byok: { anthropic: 'caller-key-present' } });
  assert.strictEqual(out.receipt.keySource, 'byok');
  assert.strictEqual(out.receipt.byok, true);
  assert.strictEqual(out.receipt.cost.credits, 0);
  assert.strictEqual(out.receipt.cost.metered, true);
  assert.strictEqual(debitCalls[0].byok, true);
});

test('receipt: supplied key that lost rotation still charges (result.byok wins)', async () => {
  debitCalls.length = 0;
  nextResult = {
    content: 'ok', provider: 'anthropic', model: 'claude-haiku-4-5-20251001',
    keySource: 'env', byok: false,
    tokens: { input: 10, output: 5, total: 15 }, latencyMs: 100, attempts: []
  };
  const out = await agentLLM({ agent: 'SHADDAI', messages: MSG, user: { id: 'u-receipt' }, byok: { anthropic: 'caller-key-present' } });
  assert.strictEqual(debitCalls[0].byok, false, 'debit follows the serving key, not key presence');
  assert.strictEqual(out.receipt.cost.credits, 10);
  assert.strictEqual(out.receipt.byok, false);
});

test('receipt builder: missing usage/latency stay honest, unmetered says so', () => {
  const r = buildChatReceipt({ provider: 'groq', model: 'm', keySource: 'env' }, { metered: false });
  assert.deepStrictEqual(r.tokens, { input: 0, output: 0, total: 0 });
  assert.strictEqual(r.usageReported, false);
  assert.strictEqual(r.latencyMs, null);
  assert.strictEqual(r.cost.credits, 0);
  assert.strictEqual(r.cost.metered, false);
});

test('receipt builder: key material can never leak through a receipt', () => {
  const r = buildChatReceipt({
    provider: 'groq', model: 'm', keySource: 'env',
    tokens: { input: 1, output: 1 }, latencyMs: 5,
    apiKey: 'SECRET-VALUE', authorization: 'Bearer SECRET-VALUE',
    attempts: [{ provider: 'groq', ok: false, latencyMs: 5, error: 'failed with SECRET-VALUE' }]
  }, { metered: true, chargedCredits: 1, action: 'fast_chat' });
  const json = JSON.stringify(r);
  assert.ok(!json.includes('SECRET-VALUE'), 'no key material in receipt JSON');
  assert.ok(!('error' in r.attempts[0]), 'attempt errors are dropped, not echoed');
  assert.strictEqual(r.cost.sparks, 0.01);
});
