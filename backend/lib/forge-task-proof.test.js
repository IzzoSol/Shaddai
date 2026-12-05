// node backend/lib/forge-task-proof.test.js
// Forge task-completion proof (2026-11-30): a forged agent runs a task end
// to end — accepted, run, result saved on the run, receipt issued — and a
// broken run fails closed with a receipt and no Sparks burned (metering off
// in this hermetic bridge; the refund path itself is covered by the bridge
// charge/refund code and credit-meter tests). Hermetic: temp dirs only.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'shd-forge-task-'));
process.env.SHADDAI_FORGE_DATA_DIR = TMP;
process.env.SHADDAI_OPERATIVES_FILE = path.join(TMP, 'ops.json');

const forge = require('./agent-forge');
const { createBridge } = require('../platform-bridge');

let pass = 0; const tests = [];
const t = (name, fn) => tests.push([name, fn]);

const forged = forge.forgeAgent({
  name: 'TaskBot', role: 'Research helper', kits: ['research'], skills: ['research'],
  owner: 'tu1', body: 'glow-figure', idempotencyKey: 'forge-task-key-0001',
});
assert(forged.ok, JSON.stringify(forged));
const agentId = forged.agent.id;

// The bridge resolves agent ownership through the operatives store; stub the
// one forged operative the forge just linked.
const operatives = {
  get: (id) => (id === agentId ? { id, owner: 'tu1', name: 'TaskBot', skills: [] } : null),
  listByOwner: () => [{ id: agentId, owner: 'tu1', name: 'TaskBot', skills: [] }],
  all: () => [{ id: agentId, owner: 'tu1', name: 'TaskBot', skills: [] }],
};

const bridge = createBridge({
  file: path.join(TMP, 'bridge.json'),
  stepMs: 1, spacingMs: 0, metering: false,
  uidOf: (req) => req.headers['x-test-user'] || '',
  operatives,
});
// A deliberately broken workflow: the step throws, so the run must fail
// closed with a receipt instead of hanging or half-completing.
bridge.registerWorkflow('test.broken', {
  version: '1', title: 'Broken test workflow', money_class: 'none',
  required_scopes: ['workflows:run'],
  build: () => [{ name: 'explode', fn: () => { throw new Error('tool exploded'); } }],
});

const express = require('express');
const app = express();
app.use('/api/bridge', bridge);
let baseUrl, server;
async function call(method, p, body, user) {
  const h = { 'Content-Type': 'application/json' }; if (user) h['x-test-user'] = user;
  const r = await fetch(baseUrl + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}
async function waitRun(runId, user) {
  for (let i = 0; i < 100; i++) {
    const r = await call('GET', '/api/bridge/runs', null, user);
    const run = (r.json.runs || []).find((x) => x.run_id === runId);
    if (run && ['succeeded', 'failed', 'cancelled', 'expired'].includes(run.status)) return run;
    await new Promise((res) => setTimeout(res, 25));
  }
  throw new Error('run never finished: ' + runId);
}

t('forged agent completes a task: accepted, run, receipt issued', async () => {
  const r = await call('POST', '/api/bridge/agents/' + agentId + '/run',
    { workflow_id: 'demo.ping', idempotency_key: 'task-proof-0001' }, 'tu1');
  assert.strictEqual(r.status, 202, JSON.stringify(r.json));
  const run = await waitRun(r.json.run.run_id, 'tu1');
  assert.strictEqual(run.status, 'succeeded');
  assert(run.receipt && run.receipt.run_id === run.run_id, 'receipt carries the run id');
  assert.strictEqual(run.receipt.status, 'succeeded');
  assert.strictEqual(run.receipt.agent_id, agentId);
});

t('replaying the same idempotency key returns the same run, not a second charge path', async () => {
  const r = await call('POST', '/api/bridge/agents/' + agentId + '/run',
    { workflow_id: 'demo.ping', idempotency_key: 'task-proof-0001' }, 'tu1');
  assert.strictEqual(r.status, 202, JSON.stringify(r.json));
  assert.strictEqual(r.json.run.replay, true);
});

t('a broken run fails closed with a receipt and no success claim', async () => {
  const r = await call('POST', '/api/bridge/agents/' + agentId + '/run',
    { workflow_id: 'test.broken', idempotency_key: 'task-proof-broken-1' }, 'tu1');
  assert.strictEqual(r.status, 202, JSON.stringify(r.json));
  const run = await waitRun(r.json.run.run_id, 'tu1');
  assert.strictEqual(run.status, 'failed');
  assert(/tool exploded/.test(run.error || ''));
  assert(run.receipt && run.receipt.status === 'failed');
});

t('another owner cannot run this agent (owner binding fails closed)', async () => {
  const r = await call('POST', '/api/bridge/agents/' + agentId + '/run',
    { workflow_id: 'demo.ping', idempotency_key: 'task-proof-stranger-1' }, 'stranger');
  assert.strictEqual(r.status, 403, JSON.stringify(r.json));
});

t('signed-out callers cannot start runs', async () => {
  const r = await call('POST', '/api/bridge/agents/' + agentId + '/run',
    { workflow_id: 'demo.ping', idempotency_key: 'task-proof-anon-1' }, null);
  assert.strictEqual(r.status, 401, JSON.stringify(r.json));
});

(async () => {
  server = app.listen(0); baseUrl = 'http://127.0.0.1:' + server.address().port;
  for (const [name, fn] of tests) { try { await fn(); pass++; console.log('  ok ', name); } catch (e) { console.log('  FAIL', name, '\n      ', e.message); process.exitCode = 1; } }
  server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`forge-task-proof: ${pass} passed, ${tests.length - pass} failed`);
})();
