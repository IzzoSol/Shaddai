'use strict';
/**
 * Task marketplace accept-state pin (G1 money/trust, 2026-11-27).
 *
 * Accept had no state or idempotency guard: the same bid could be
 * accepted repeatedly (duplicate escrow notes), a different bid
 * could replace an accepted one, and accepting again after
 * completion resurrected the task to executing so it could be
 * executed and charged a second time. Law under test: a new
 * acceptance only before any bid is accepted; re-presenting the
 * accepted bid is idempotent once its escrow is recorded and
 * retries only the escrow note while it is missing; completed,
 * completing, and other non-accepting states refuse 409 with
 * nothing recorded and no escrow noted.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Test seams: keep every real backend/data store untouched.
const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-accept-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-test.json');
fs.writeFileSync(tasksFile, JSON.stringify({ tasks: [] }));
process.env.SHADDAI_TASKS_FILE = tasksFile;

const customAgentsFile = path.join(scratchDir, 'custom_agents.json');
fs.writeFileSync(customAgentsFile, JSON.stringify([
  { id: 'alice-agent', owner: 'alice' },
  { id: 'bob-agent', owner: 'bob' },
]));
process.env.SHADDAI_CUSTOM_AGENTS_FILE = customAgentsFile;

const importedBotsFile = path.join(scratchDir, 'imported-bots.json');
fs.writeFileSync(importedBotsFile, JSON.stringify([]));
process.env.SHADDAI_IMPORTED_BOTS_FILE = importedBotsFile;

const operativesFile = path.join(scratchDir, 'operatives.json');
fs.writeFileSync(operativesFile, JSON.stringify({ nextTokenId: 1, operatives: {} }));
process.env.SHADDAI_OPERATIVES_FILE = operativesFile;

// Stub money/agent deps before the router loads them.
const charges = [];
const ledger = [];
let escrowShouldFail = false;
require.cache[require.resolve('./payment-providers')] = {
  exports: {
    paymentRegistry: {
      get: () => ({
        charge: async (userId, amount, meta) => {
          charges.push({ userId, amount, meta });
          return { transactionId: 'tx-accept-' + charges.length, status: 'succeeded' };
        },
      }),
    },
  },
};
require.cache[require.resolve('./billing-service')] = {
  exports: {
    getUser: () => ({ tier: 'pro' }),
    getTier: () => ({ name: 'pro', maxTaskCost: 10000 }),
    addTransaction: (tx) => {
      if (escrowShouldFail && tx.type === 'task_escrow') throw new Error('ledger down');
      ledger.push(tx);
    },
  },
};
require.cache[require.resolve('./agent-engine')] = { exports: { TOOLS: { fetch_price: { execute: async () => ({ price: 42 }) } } } };

const express = require('express');
const router = require('./task-marketplace-routes');
const { resolveTaskAcceptState } = require('./lib/task-accept-binding');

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
function writeTasks(tasks) {
  fs.writeFileSync(tasksFile, JSON.stringify({ tasks }));
}
function escrows(id) {
  return ledger.filter((tx) => tx.type === 'task_escrow' && tx.taskId === id).length;
}
async function createTask(cost = 5) {
  const r = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost, tools: ['fetch_price'] } });
  assert.strictEqual(r.status, 200);
  return r.json.task.id;
}
async function bidTask(id, bidAmount = 3) {
  const r = await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount } });
  assert.strictEqual(r.status, 200);
  return storedTask(id).bids[0].bidId;
}

test('repeat accept of the same bid is idempotent: one escrow note', async () => {
  const id = await createTask();
  const bidId = await bidTask(id);
  const first = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  assert.strictEqual(first.status, 200);
  assert.strictEqual(escrows(id), 1);
  assert.strictEqual(storedTask(id).escrowRecorded, true);
  assert.strictEqual(first.json.task.escrowRecorded, undefined);

  const second = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  assert.strictEqual(second.status, 200);
  assert.strictEqual(second.json.idempotent, true);
  assert.strictEqual(escrows(id), 1);
  assert.strictEqual(storedTask(id).status, 'executing');
  assert.strictEqual(storedTask(id).acceptedBid, bidId);
});

test('accept after completion refuses and cannot resurrect a second charge', async () => {
  const id = await createTask();
  const bidId = await bidTask(id);
  await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} });
  const complete = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(complete.status, 200);
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);

  const reaccept = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  assert.strictEqual(reaccept.status, 409);
  assert.strictEqual(storedTask(id).status, 'completed');
  assert.strictEqual(escrows(id), 1);

  const exec = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} });
  assert.strictEqual(exec.status, 400);
  const secondComplete = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(secondComplete.status, 409);
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
});

test('a different bid cannot replace an accepted bid', async () => {
  const id = await createTask();
  const bidId = await bidTask(id);
  const tasks = readTasks();
  tasks.find((t) => t.id === id).bids.push({
    bidId: 'second-bid', agentId: 'alice-agent', bidderId: 'alice', bidAmount: 4, biddedAt: Date.now(), status: 'pending',
  });
  writeTasks(tasks);

  await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  const second = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId: 'second-bid' } });
  assert.strictEqual(second.status, 409);
  assert.strictEqual(storedTask(id).acceptedBid, bidId);
  assert.strictEqual(storedTask(id).acceptedBy, 'bob-agent');
  assert.strictEqual(escrows(id), 1);
});

test('escrow ledger failure retries the escrow note only, exactly once', async () => {
  const id = await createTask();
  const bidId = await bidTask(id);
  escrowShouldFail = true;
  const failed = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  escrowShouldFail = false;
  assert.strictEqual(failed.status, 503);
  assert.strictEqual(storedTask(id).status, 'executing');
  assert.strictEqual(storedTask(id).escrowRecorded, false);
  assert.strictEqual(escrows(id), 0);

  const retry = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  assert.strictEqual(retry.status, 200);
  assert.strictEqual(escrows(id), 1);
  assert.strictEqual(storedTask(id).escrowRecorded, true);

  const again = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.json.idempotent, true);
  assert.strictEqual(escrows(id), 1);
});

test('accept on a completing task refuses with no escrow and no charge', async () => {
  const id = await createTask();
  const bidId = await bidTask(id);
  await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  const tasks = readTasks();
  tasks.find((t) => t.id === id).status = 'completing';
  writeTasks(tasks);

  const chargesBefore = charges.length;
  const r = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(storedTask(id).status, 'completing');
  assert.strictEqual(escrows(id), 1);
  assert.strictEqual(charges.length, chargesBefore);
});

test('accept-state lib modes and conflicts', () => {
  assert.deepStrictEqual(resolveTaskAcceptState({ status: 'bidding', acceptedBid: null }, 'b1'), { ok: true, mode: 'accept' });
  assert.deepStrictEqual(resolveTaskAcceptState({ status: 'open', acceptedBid: null }, 'b1'), { ok: true, mode: 'accept' });
  assert.deepStrictEqual(resolveTaskAcceptState({ status: 'executing', acceptedBid: 'b1', escrowRecorded: true }, 'b1'), { ok: true, mode: 'already-accepted' });
  assert.deepStrictEqual(resolveTaskAcceptState({ status: 'executing', acceptedBid: 'b1', escrowRecorded: false }, 'b1'), { ok: true, mode: 'retry-escrow' });
  assert.strictEqual(resolveTaskAcceptState({ status: 'executing', acceptedBid: 'b1', escrowRecorded: true }, 'b2').status, 409);
  assert.strictEqual(resolveTaskAcceptState({ status: 'completed', acceptedBid: 'b1', escrowRecorded: true }, 'b1').status, 409);
  assert.strictEqual(resolveTaskAcceptState({ status: 'completing', acceptedBid: 'b1', escrowRecorded: true }, 'b1').status, 409);
  assert.strictEqual(resolveTaskAcceptState({ status: 'canceled', acceptedBid: null }, 'b1').status, 409);
  assert.strictEqual(resolveTaskAcceptState({ status: 'executing', acceptedBid: null }, 'b1').status, 409);
  assert.strictEqual(resolveTaskAcceptState(null, 'b1').status, 409);
});
