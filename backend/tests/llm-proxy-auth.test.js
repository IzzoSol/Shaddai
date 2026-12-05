// backend/tests/llm-proxy-auth.test.js
// G1(iii) pin (2026-11-25): POST /api/llm/chat is the dashboard's main chat
// path and spends platform provider keys, but the mount carried NO auth and
// the handler never read the caller identity:
//   - agent lane called brains.agentLLM WITHOUT a user, so meterUserId was
//     always 'anon' — signed-in paid usage skipped the credit pre-flight and
//     debit entirely (platform ate the cost), and anonymous callers reached
//     the llm-client fallback chain (incl. paid providers) unmetered.
//   - no-agent lane called llm-client.callLLM directly with body options
//     passed through — an anonymous caller could force a paid provider
//     first via options.provider, with no metering at all.
// Fix contract (same identity contract as the /api/clipper proxy gate and
// /api/router/chat): softAuth on the mount; the verified identity is passed
// to agentLLM so paid pre-flight/debit bind to the real user; anonymous
// callers keep the agent lane (guest demo, G7 free-tier classes) but the
// unmetered no-agent lane requires a signed-in identity; body options can
// no longer force provider/model on the no-agent lane.
// Providers are stubbed via require.cache — no real provider call fires.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');

// --- hermetic provider stubs (installed before the router lazy-loads) ---
const calls = { agentLLM: [], callLLM: [] };
function stubModule(rel, exportsObj) {
  const resolved = require.resolve(path.join(__dirname, '..', rel));
  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: exportsObj };
}
stubModule('brains.js', {
  agentLLM: async (args) => { calls.agentLLM.push(args); return { content: 'ok', provider: 'groq', model: 'm' }; }
});
stubModule('llm-client.js', {
  callLLM: async (messages, options) => { calls.callLLM.push({ messages, options }); return { content: 'ok', provider: 'groq', model: 'm' }; },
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

test('G1: anonymous no-agent chat is refused 401 before any provider call', async () => {
  calls.callLLM.length = 0;
  const res = await request(app).post('/api/llm/chat').send({ messages: MSG });
  assert.strictEqual(res.status, 401);
  assert.strictEqual(calls.callLLM.length, 0, 'llm-client.callLLM must not run for anonymous callers');
});

test('G1: anonymous agent chat still serves (guest demo) with no billable identity', async () => {
  calls.agentLLM.length = 0;
  const res = await request(app).post('/api/llm/chat').send({ messages: MSG, agent: 'SHADDAI' });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(calls.agentLLM.length, 1);
  const user = calls.agentLLM[0].user || {};
  assert.ok(!user.id && !user.userId, 'anonymous caller carries no billable user id');
});

test('G1: signed-in agent chat binds the verified identity for metering', async () => {
  calls.agentLLM.length = 0;
  const res = await request(app).post('/api/llm/chat')
    .set('x-user-id', 'u-llm-test')
    .send({ messages: MSG, agent: 'SHADDAI' });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(calls.agentLLM.length, 1);
  const user = calls.agentLLM[0].user || {};
  assert.strictEqual(user.id || user.userId, 'u-llm-test', 'agentLLM receives the softAuth identity');
});

test('G1: signed-in no-agent chat cannot force provider/model via body options', async () => {
  calls.callLLM.length = 0;
  const res = await request(app).post('/api/llm/chat')
    .set('x-user-id', 'u-llm-test')
    .send({ messages: MSG, options: { provider: 'anthropic', model: 'paid-model', temperature: 0.5 } });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(calls.callLLM.length, 1);
  const opts = calls.callLLM[0].options || {};
  assert.ok(!('provider' in opts), 'body options.provider must be stripped');
  assert.ok(!('model' in opts), 'body options.model must be stripped');
  assert.strictEqual(opts.temperature, 0.5, 'benign options pass through');
});

test('G1: production mount for /api/llm includes softAuth', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server-production.js'), 'utf8');
  const i = src.indexOf("app.use('/api/llm'");
  assert.ok(i >= 0, '/api/llm mount exists');
  const line = src.slice(i, src.indexOf('\n', i));
  assert.match(line, /softAuth/, 'softAuth middleware on the /api/llm mount');
});
