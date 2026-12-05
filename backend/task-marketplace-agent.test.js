'use strict';
/**
 * Task marketplace agent ownership pin (G1 money/trust, 2026-11-27).
 *
 * The identity binding proved who is calling, but bid trusted a
 * caller-named agentId: any verified user could bid with another
 * user's agent (or a nonexistent one), any verified user could
 * execute the accepted task, and completion credited the named
 * agent. Law under test: bids require a registered agent owned by
 * the verified bidder (custom/imported/operative registries;
 * unknown, foreign, ownerless, house, and conflicting ids refuse
 * identically with nothing recorded); the bid stamps the verified
 * bidder server-side and accept revalidates ownership; only the
 * accepted agent's owner executes; completion pays only when the
 * stamped executor is the accepted bid's bidder. A corrupt agent
 * registry is a 503 before any write. bidderId/executedBy never
 * leave the server in a response.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Test seams: keep every real backend/data store untouched.
const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-agent-binding-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-test.json');
fs.writeFileSync(tasksFile, JSON.stringify({ tasks: [] }));
process.env.SHADDAI_TASKS_FILE = tasksFile;

const customAgentsFile = path.join(scratchDir, 'custom_agents.json');
const customSeed = [
  { id: 'alice-agent', owner: 'alice' },
  { id: 'bob-agent', owner: 'bob' },
  { id: 'legacy-agent' },
  { id: 'conflict-agent', owner: 'bob' },
];
fs.writeFileSync(customAgentsFile, JSON.stringify(customSeed));
process.env.SHADDAI_CUSTOM_AGENTS_FILE = customAgentsFile;

const importedBotsFile = path.join(scratchDir, 'imported-bots.json');
fs.writeFileSync(importedBotsFile, JSON.stringify([{ id: 'IMPORTED-BOT', ownerId: 'bob' }]));
process.env.SHADDAI_IMPORTED_BOTS_FILE = importedBotsFile;

const operativesFile = path.join(scratchDir, 'operatives.json');
fs.writeFileSync(operativesFile, JSON.stringify({
  nextTokenId: 4,
  operatives: {
    op_bob: { id: 'op_bob', owner: 'bob', agentId: 'bob-agent' },
    op_solo: { id: 'op_solo', owner: 'bob' },
    op_conflict: { id: 'op_conflict', owner: 'carol', agentId: 'conflict-agent' },
  },
}));
process.env.SHADDAI_OPERATIVES_FILE = operativesFile;

// Stub money/agent deps before the router loads them.
const charges = [];
const ledger = [];
require.cache[require.resolve('./payment-providers')] = {
  exports: {
    paymentRegistry: {
      get: () => ({
        charge: async (userId, amount, meta) => {
          charges.push({ userId, amount, meta });
          return { transactionId: 'tx-agent-' + charges.length, status: 'succeeded' };
        },
      }),
    },
  },
};
require.cache[require.resolve('./billing-service')] = {
  exports: {
    getUser: () => ({ tier: 'pro' }),
    getTier: () => ({ name: 'pro', maxTaskCost: 10000 }),
    addTransaction: (tx) => { ledger.push(tx); },
  },
};
require.cache[require.resolve('./agent-engine')] = { exports: { TOOLS: { fetch_price: { execute: async () => ({ price: 42 }) } } } };

const express = require('express');
const router = require('./task-marketplace-routes');

const app = express();
app.use(express.json());
app.use((req, res, next) => {
  if (req.headers['x-test-user']) req.userId = req.headers['x-test-user'];
  if (req.headers['x-test-verified'] === '1') req.tokenVerified = true;
  next();
});
app.use(router);

let base;
let server;
test.before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

async function call(method, p, { user, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (user) {
    headers['x-test-user'] = user;
    headers['x-test-verified'] = '1';
  }
  const res = await fetch(base + p, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch (e) { /* no body */ }
  return { status: res.status, json };
}

function readTasks() {
  return JSON.parse(fs.readFileSync(tasksFile, 'utf8')).tasks;
}
function storedTask(id) {
  return readTasks().find((t) => t.id === id);
}
async function createTask(user = 'alice') {
  const r = await call('POST', '/tasks', { user, body: { title: 't', cost: 5, tools: ['fetch_price'] } });
  assert.strictEqual(r.status, 200);
  return r.json.task.id;
}

test('foreign, unknown, ownerless, house, and conflicting agent bids refuse with nothing recorded', async () => {
  for (const agentId of ['alice-agent', 'no-such-agent', 'legacy-agent', 'SHADDAI', 'conflict-agent']) {
    const id = await createTask();
    const r = await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId, bidAmount: 5 } });
    assert.strictEqual(r.status, 404, agentId);
    assert.strictEqual(storedTask(id).status, 'open', agentId);
    assert.strictEqual(storedTask(id).bids.length, 0, agentId);
  }
  const missing = await createTask();
  const noAgent = await call('POST', `/tasks/${missing}/bid`, { user: 'bob', body: { bidAmount: 5 } });
  assert.strictEqual(noAgent.status, 400);
  assert.strictEqual(storedTask(missing).bids.length, 0);
});

test('owned agents bid across registries; operative ids canonicalize to the linked agent', async () => {
  const importedTask = await createTask();
  const imported = await call('POST', `/tasks/${importedTask}/bid`, {
    user: 'bob', body: { agentId: 'IMPORTED-BOT', bidAmount: 5 },
  });
  assert.strictEqual(imported.status, 200);
  assert.strictEqual(storedTask(importedTask).bids[0].bidderId, 'bob');
  assert.strictEqual(imported.json.bid.bidderId, undefined);

  const operativeTask = await createTask();
  const operative = await call('POST', `/tasks/${operativeTask}/bid`, {
    user: 'bob', body: { agentId: 'op_bob', bidAmount: 5 },
  });
  assert.strictEqual(operative.status, 200);
  assert.strictEqual(storedTask(operativeTask).bids[0].agentId, 'bob-agent');

  const soloTask = await createTask();
  const solo = await call('POST', `/tasks/${soloTask}/bid`, {
    user: 'bob', body: { agentId: 'op_solo', bidAmount: 5 },
  });
  assert.strictEqual(solo.status, 200);
  assert.strictEqual(storedTask(soloTask).bids[0].agentId, 'op_solo');
});

test('accept revalidates ownership: ownership lost after bid refuses with no escrow', async () => {
  const id = await createTask();
  await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 5 } });
  const bidId = storedTask(id).bids[0].bidId;
  const escrowsBefore = ledger.filter((tx) => tx.type === 'task_escrow' && tx.taskId === id).length;

  const moved = customSeed.map((a) => (a.id === 'bob-agent' ? { ...a, owner: 'carol' } : a));
  fs.writeFileSync(customAgentsFile, JSON.stringify(moved));
  const refused = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  fs.writeFileSync(customAgentsFile, JSON.stringify(customSeed));

  assert.strictEqual(refused.status, 409);
  assert.strictEqual(storedTask(id).status, 'bidding');
  assert.strictEqual(storedTask(id).acceptedBy, null);
  assert.strictEqual(ledger.filter((tx) => tx.type === 'task_escrow' && tx.taskId === id).length, escrowsBefore);

  const ok = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  assert.strictEqual(ok.status, 200);
});

test('legacy bid without a stamped bidder cannot be accepted', async () => {
  const id = await createTask();
  const db = JSON.parse(fs.readFileSync(tasksFile, 'utf8'));
  const task = db.tasks.find((t) => t.id === id);
  task.bids.push({ bidId: 'legacy-bid', agentId: 'bob-agent', bidAmount: 5, biddedAt: Date.now(), status: 'pending' });
  task.status = 'bidding';
  fs.writeFileSync(tasksFile, JSON.stringify(db));

  const r = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId: 'legacy-bid' } });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(storedTask(id).acceptedBy, null);
  assert.strictEqual(ledger.filter((tx) => tx.type === 'task_escrow' && tx.taskId === id).length, 0);
});

test('only the accepted agent owner executes; completion pays the owned agent once', async () => {
  const id = await createTask();
  await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 5 } });
  const bidId = storedTask(id).bids[0].bidId;
  await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });

  const foreign = await call('POST', `/tasks/${id}/execute`, { user: 'carol', body: {} });
  assert.strictEqual(foreign.status, 403);
  assert.strictEqual(storedTask(id).result, null);

  const owner = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} });
  assert.strictEqual(owner.status, 200);
  assert.strictEqual(storedTask(id).executedBy, 'bob');
  assert.strictEqual(owner.json.task.executedBy, undefined);
  assert.strictEqual(owner.json.task.bids[0].bidderId, undefined);

  const complete = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(complete.status, 200);
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
  assert.ok(ledger.some((tx) => tx.type === 'task_earnings' && tx.taskId === id && tx.agentId === 'bob-agent'));
});

test('a successful result with no verified executor stamp never charges', async () => {
  const id = await createTask();
  await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 5 } });
  const bidId = storedTask(id).bids[0].bidId;
  await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} });

  const db = JSON.parse(fs.readFileSync(tasksFile, 'utf8'));
  db.tasks.find((t) => t.id === id).executedBy = null;
  fs.writeFileSync(tasksFile, JSON.stringify(db));

  const r = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 0);
  assert.strictEqual(storedTask(id).status, 'executing');
});

test('corrupt agent registry is a 503 and records nothing', async () => {
  const id = await createTask();
  fs.writeFileSync(customAgentsFile, 'NOT JSON{{{');
  const r = await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 5 } });
  fs.writeFileSync(customAgentsFile, JSON.stringify(customSeed));
  assert.strictEqual(r.status, 503);
  assert.strictEqual(storedTask(id).bids.length, 0);
  assert.strictEqual(storedTask(id).status, 'open');
});
