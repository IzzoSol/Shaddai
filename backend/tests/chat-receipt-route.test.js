// backend/tests/chat-receipt-route.test.js
// Chat metering receipt at the HTTP surface: POST /api/llm/chat returns the
// receipt (tokens/latency/cost/keySource/byok) next to the answer. The agent
// lane carries the brains-built receipt with the real debit; the direct lane
// is unmetered and its receipt says metered:false. Providers stubbed via
// require.cache — no real provider call fires.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const express = require('express');
const request = require('supertest');
const { buildChatReceipt } = require('../lib/chat-receipt');

const calls = { agentLLM: [], callLLM: [] };
let agentFails = false;
function stubModule(rel, exportsObj) {
  const resolved = require.resolve(path.join(__dirname, '..', rel));
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: exportsObj };
}
stubModule('brains.js', {
  agentLLM: async (args) => {
    calls.agentLLM.push(args);
    if (agentFails) throw new Error('provider down');
    const result = {
      content: 'ok', provider: 'anthropic', model: 'claude-haiku-4-5-20251001',
      keySource: 'env', byok: false,
      tokens: { input: 120, output: 30, total: 150 }, latencyMs: 842, attempts: []
    };
    return { ...result, brainId: 'claude-haiku', agent: 'SHADDAI',
      receipt: buildChatReceipt(result, { metered: true, chargedCredits: 10, action: 'strong_chat', remaining: 990 }) };
  }
});
stubModule('llm-client.js', {
  callLLM: async (messages, options) => {
    calls.callLLM.push({ messages, options });
    return {
      content: 'ok', provider: 'groq', model: 'openai/gpt-oss-20b',
      keySource: 'byok', byok: true,
      tokens: { input: 40, output: 8, total: 48 }, latencyMs: 210,
      attempts: [{ provider: 'groq', ok: true, latencyMs: 210 }]
    };
  },
  getAvailableProviders: () => ['groq']
});

let app;
before(() => {
  const { softAuth } = require('../auth-guard');
  app = express();
  app.use('/api/llm', softAuth, require('../llm-proxy-routes'));
});
after(() => {
  for (const rel of ['brains.js', 'llm-client.js']) {
    delete require.cache[require.resolve(path.join(__dirname, '..', rel))];
  }
});

const MSG = [{ role: 'user', content: 'hi' }];

test('route: agent chat surfaces the metered receipt', async () => {
  agentFails = false;
  const res = await request(app).post('/api/llm/chat')
    .set('x-user-id', 'u-receipt-route')
    .send({ messages: MSG, agent: 'SHADDAI' });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.content, 'ok');
  assert.ok(res.body.receipt, 'receipt present on the chat response');
  assert.deepStrictEqual(res.body.receipt.tokens, { input: 120, output: 30, total: 150 });
  assert.strictEqual(res.body.receipt.latencyMs, 842);
  assert.strictEqual(res.body.receipt.keySource, 'env');
  assert.strictEqual(res.body.receipt.byok, false);
  assert.strictEqual(res.body.receipt.cost.credits, 10);
  assert.strictEqual(res.body.receipt.cost.metered, true);
  assert.strictEqual(res.body.brain, 'claude-haiku');
});

test('route: direct chat receipt is honest about being unmetered', async () => {
  const res = await request(app).post('/api/llm/chat')
    .set('x-user-id', 'u-receipt-route')
    .send({ messages: MSG });
  assert.strictEqual(res.status, 200);
  assert.ok(res.body.receipt, 'receipt present on the direct lane');
  assert.deepStrictEqual(res.body.receipt.tokens, { input: 40, output: 8, total: 48 });
  assert.strictEqual(res.body.receipt.latencyMs, 210);
  assert.strictEqual(res.body.receipt.keySource, 'byok');
  assert.strictEqual(res.body.receipt.byok, true);
  assert.strictEqual(res.body.receipt.cost.credits, 0);
  assert.strictEqual(res.body.receipt.cost.metered, false, 'unmetered lane never claims a charge');
});

test('route: provider failure returns an error with no receipt', async () => {
  agentFails = true;
  const res = await request(app).post('/api/llm/chat')
    .set('x-user-id', 'u-receipt-route')
    .send({ messages: MSG, agent: 'SHADDAI' });
  assert.strictEqual(res.status, 500);
  assert.strictEqual(res.body.ok, false);
  assert.ok(!('receipt' in res.body), 'no receipt on a failed call');
  agentFails = false;
});
