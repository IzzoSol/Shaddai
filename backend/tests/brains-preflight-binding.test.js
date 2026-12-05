// backend/tests/brains-preflight-binding.test.js
// Brains preflight binding (SIM/local): paid platform spend in
// brains.agentLLM debits BEFORE the provider call and fails closed —
// insufficient credits 402 and meter-down 503 both stop before any LLM
// spend; free lanes and guests are never gated; the exact upfront debit
// is refunded when the call fails or a free lane / caller key serves.
// Providers and billing are stubbed via require.cache; no real provider
// call fires and no key material exists.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('path');

const binding = require('../lib/brains-preflight-binding');

// --- hermetic stubs (installed before brains lazy-loads billing) ---
let balance = 1000;
let debitMode = 'ok'; // ok | blocked | throw
let llmCalls = 0;
let nextResult = null;
let throwNext = false;
const debitCalls = [];
const creditCalls = [];

function stubModule(rel, exportsObj) {
  const resolved = require.resolve(path.join(__dirname, '..', rel));
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: exportsObj };
}
stubModule('llm-client.js', {
  callLLM: async () => {
    llmCalls++;
    if (throwNext) { throwNext = false; throw new Error('provider down'); }
    return nextResult;
  },
  getAvailableProviders: () => ['anthropic', 'ollama']
});
stubModule('key-pool.js', {
  envKeys: () => ['stub-key'],
  providersWithKeys: () => [],
  stats: () => ({})
});
stubModule('billing-service.js', {
  recordUsage: () => {},
  debitForAction: async (userId, actionId, opts) => {
    debitCalls.push({ userId, actionId, byok: !!(opts && opts.byok) });
    if (debitMode === 'throw') throw new Error('meter down');
    if (opts && opts.byok) return { ok: true, charged: 0, remaining: balance, byok: true, action: actionId };
    const cost = actionId === 'fast_chat' ? 1 : 10;
    if (debitMode === 'blocked' || balance < cost) {
      return { ok: false, blocked: true, needed: cost, remaining: balance, reason: 'insufficient_credits', action: actionId };
    }
    balance -= cost;
    return { ok: true, charged: cost, remaining: balance, action: actionId };
  },
  getCustomer: () => ({ creditsRemaining: balance }),
  getOrCreateCustomer: async () => ({ creditsRemaining: balance }),
  debit: (u, amt) => { balance -= amt; return { ok: true, balance, shortfall: 0 }; },
  credit: (u, amt) => { balance += amt; creditCalls.push(amt); return balance; }
});

let agentLLM;
before(() => { agentLLM = require('../brains').agentLLM; });
after(() => {
  for (const rel of ['llm-client.js', 'key-pool.js', 'billing-service.js', 'credit-meter.js', 'brains.js']) {
    try { delete require.cache[require.resolve(path.join(__dirname, '..', rel))]; } catch (_) {}
  }
});

const MSG = [{ role: 'user', content: 'hi' }];
const PAID_USER = { id: 'u-paid', tier: 'elite', brainOverride: 'claude-haiku' };
function reset(mode = 'ok', bal = 1000) {
  debitMode = mode; balance = bal; llmCalls = 0; throwNext = false;
  debitCalls.length = 0; creditCalls.length = 0;
  nextResult = { content: 'ok', provider: 'anthropic', model: 'claude-haiku-4-5-20251001', byok: false, tokens: { input: 5, output: 5 }, latencyMs: 10 };
}

test('pure: preflight required only for billable + paid + no BYOK', () => {
  assert.strictEqual(binding.decidePreflight({ userId: 'u1', provider: 'anthropic', byokPresent: false }).required, true);
  assert.strictEqual(binding.decidePreflight({ userId: 'anon', provider: 'anthropic', byokPresent: false }).required, false);
  assert.strictEqual(binding.decidePreflight({ userId: 'u1', provider: 'groq', byokPresent: false }).required, false);
  assert.strictEqual(binding.decidePreflight({ userId: 'u1', provider: 'anthropic', byokPresent: true }).required, false);
  assert.strictEqual(binding.isBillableIdentity('guest'), false);
  assert.strictEqual(binding.isBillableIdentity('u1'), true);
});

test('pure: debit evaluation fails closed on every non-ok shape', () => {
  assert.strictEqual(binding.evaluateDebit(null).status, 503);
  assert.strictEqual(binding.evaluateDebit({ ok: false, metering_error: true }).status, 503);
  assert.strictEqual(binding.evaluateDebit({ ok: false, blocked: true, needed: 10, remaining: 0 }).status, 402);
  assert.strictEqual(binding.evaluateDebit({ ok: true, charged: 10 }).allow, true);
  assert.strictEqual(binding.needsRefund({ upfrontCharged: 10, result: { provider: 'groq', byok: false } }), true);
  assert.strictEqual(binding.needsRefund({ upfrontCharged: 10, result: { provider: 'anthropic', byok: false } }), false);
});

test('insufficient credits: 402 before any provider spend', async () => {
  reset('blocked', 0);
  await assert.rejects(
    agentLLM({ agent: 'SHADDAI', messages: MSG, user: PAID_USER }),
    (e) => e.status === 402 && e.code === 'insufficient_credits' && e.needed === 10
  );
  assert.strictEqual(llmCalls, 0, 'provider never called');
});

test('meter down: 503 before any provider spend', async () => {
  reset('throw');
  await assert.rejects(
    agentLLM({ agent: 'SHADDAI', messages: MSG, user: PAID_USER }),
    (e) => e.status === 503 && e.code === 'METER_UNAVAILABLE'
  );
  assert.strictEqual(llmCalls, 0, 'provider never called');
});

test('sufficient: served, debited exactly once upfront', async () => {
  reset('ok');
  const out = await agentLLM({ agent: 'SHADDAI', messages: MSG, user: PAID_USER });
  assert.strictEqual(out.content, 'ok');
  assert.strictEqual(llmCalls, 1);
  assert.strictEqual(debitCalls.length, 1, 'single debit (upfront, no post-call double)');
  assert.strictEqual(balance, 990);
  assert.strictEqual(out.receipt.cost.credits, 10);
  assert.strictEqual(out.receipt.cost.metered, true);
});

test('provider failure: exact upfront debit refunded, error propagates', async () => {
  reset('ok');
  throwNext = true;
  await assert.rejects(agentLLM({ agent: 'SHADDAI', messages: MSG, user: PAID_USER }), /provider down/);
  assert.strictEqual(balance, 1000, 'balance restored');
  assert.deepStrictEqual(creditCalls, [10], 'exact refund');
});

test('paid routed, free lane served: upfront debit refunded', async () => {
  reset('ok');
  nextResult = { content: 'ok', provider: 'groq', model: 'm', byok: false, tokens: { input: 5, output: 5 }, latencyMs: 10 };
  const out = await agentLLM({ agent: 'SHADDAI', messages: MSG, user: PAID_USER });
  assert.strictEqual(out.content, 'ok');
  assert.deepStrictEqual(creditCalls, [10], 'upfront strong_chat debit returned in full');
  // Net charge equals what actually left the balance (tree free-lane law
  // may re-debit post-call; the refunded upfront charge is never double-kept).
  assert.strictEqual(out.receipt.cost.credits, 1000 - balance, 'receipt matches net debit');
});

test('BYOK served: charged 0', async () => {
  reset('ok');
  nextResult = { content: 'ok', provider: 'anthropic', model: 'm', byok: true, tokens: { input: 5, output: 5 }, latencyMs: 10 };
  const out = await agentLLM({ agent: 'SHADDAI', messages: MSG, user: PAID_USER, byok: { anthropic: 'caller-key' } });
  assert.strictEqual(balance, 1000);
  assert.strictEqual(out.receipt.cost.credits, 0);
});

test('guest paid lane: served with no billable debit, receipt honest', async () => {
  reset('ok');
  const out = await agentLLM({ agent: 'SHADDAI', messages: MSG, user: { brainOverride: 'claude-haiku' } });
  assert.strictEqual(out.content, 'ok');
  assert.strictEqual(debitCalls.length, 0, 'no anon-bucket debit');
  assert.strictEqual(out.receipt.cost.metered, false);
});

test('broke user on free lane: never gated', async () => {
  reset('blocked', 0);
  nextResult = { content: 'ok', provider: 'ollama', model: 'llama3.2:1b', byok: false, tokens: { input: 5, output: 5 }, latencyMs: 10 };
  const out = await agentLLM({ agent: 'SHADDAI', messages: MSG, user: { id: 'u-broke', brainOverride: 'ollama-local' } });
  assert.strictEqual(out.content, 'ok');
  assert.strictEqual(llmCalls, 1);
});
