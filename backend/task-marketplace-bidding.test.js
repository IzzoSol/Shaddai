'use strict';
/**
 * Task marketplace competing-bids pin (G1 money/trust, 2026-11-27).
 *
 * The first bid moved a task to bidding and the bid route then
 * refused every later bid, so no competing agent could bid before
 * acceptance. Law under test: bids are accepted while a task is
 * open or bidding and no bid has been accepted; one agent carries
 * one live bid per task; invalid amounts and foreign agents still
 * record nothing during bidding; bids after acceptance, cancel,
 * or completion refuse 409 with nothing recorded.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Test seams: keep every real backend/data store untouched.
const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-bidding-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-bidding-test.json');
fs.writeFileSync(tasksFile, JSON.stringify({ tasks: [] }));
process.env.SHADDAI_TASKS_FILE = tasksFile;

const customAgentsFile = path.join(scratchDir, 'custom_agents.json');
fs.writeFileSync(customAgentsFile, JSON.stringify([
  { id: 'alice-agent', owner: 'alice' },
  { id: 'bob-agent', owner: 'bob' },
  { id: 'bob-agent-2', owner: 'bob' },
  { id: 'carol-agent', owner: 'carol' },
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
require.cache[require.resolve('./payment-providers')] = {
  exports: {
    paymentRegistry: {
      get: () => ({
        charge: async (userId, amount, meta) => {
          charges.push({ userId, amount, meta });
          return { transactionId: 'tx-bidding-' + charges.length, status: 'succeeded' };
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
const { resolveTaskBidState } = require('./lib/task-bid-state');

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
async function createTask(cost = 5) {
  const r = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost, tools: ['fetch_price'] } });
  assert.strictEqual(r.status, 200);
  return r.json.task.id;
}
async function bid(id, user, agentId, bidAmount) {
  return call('POST', `/tasks/${id}/bid`, { user, body: { agentId, bidAmount } });
}

test('competing bids during bidding are stored and the accepted bid is paid', async () => {
  const id = await createTask(5);
  const first = await bid(id, 'bob', 'bob-agent', 4);
  assert.strictEqual(first.status, 200);
  assert.strictEqual(storedTask(id).status, 'bidding');

  const second = await bid(id, 'carol', 'carol-agent', 3);
  assert.strictEqual(second.status, 200);
  assert.strictEqual(storedTask(id).bids.length, 2);
  assert.strictEqual(second.json.bid.bidderId, undefined);
  assert.ok(second.json.task.bids.every((b) => b.bidderId === undefined));

  const carolBidId = storedTask(id).bids.find((b) => b.agentId === 'carol-agent').bidId;
  const accept = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId: carolBidId } });
  assert.strictEqual(accept.status, 200);
  assert.strictEqual(storedTask(id).acceptedBy, 'carol-agent');

  const exec = await call('POST', `/tasks/${id}/execute`, { user: 'carol', body: {} });
  assert.strictEqual(exec.status, 200);
  const complete = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(complete.status, 200);
  assert.strictEqual(complete.json.payment.amount, 3);
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
});

test('one live bid per agent: duplicate refuses, another owned agent may compete', async () => {
  const id = await createTask(5);
  assert.strictEqual((await bid(id, 'bob', 'bob-agent', 4)).status, 200);

  const duplicate = await bid(id, 'bob', 'bob-agent', 2);
  assert.strictEqual(duplicate.status, 409);
  assert.strictEqual(storedTask(id).bids.length, 1);

  const otherAgent = await bid(id, 'bob', 'bob-agent-2', 3);
  assert.strictEqual(otherAgent.status, 200);
  assert.strictEqual(storedTask(id).bids.length, 2);
});

test('invalid amount and foreign agent during bidding record nothing', async () => {
  const id = await createTask(5);
  assert.strictEqual((await bid(id, 'bob', 'bob-agent', 4)).status, 200);

  const invalid = await bid(id, 'carol', 'carol-agent', 0);
  assert.strictEqual(invalid.status, 400);
  assert.strictEqual(storedTask(id).bids.length, 1);

  const foreign = await bid(id, 'carol', 'bob-agent', 3);
  assert.strictEqual(foreign.status, 404);
  assert.strictEqual(storedTask(id).bids.length, 1);
});

test('bids after acceptance, cancel, and completion refuse 409', async () => {
  const acceptedId = await createTask(5);
  await bid(acceptedId, 'bob', 'bob-agent', 4);
  await bid(acceptedId, 'carol', 'carol-agent', 3);
  const carolBidId = storedTask(acceptedId).bids.find((b) => b.agentId === 'carol-agent').bidId;
  await call('POST', `/tasks/${acceptedId}/accept`, { user: 'alice', body: { bidId: carolBidId } });
  const afterAccept = await bid(acceptedId, 'bob', 'bob-agent-2', 2);
  assert.strictEqual(afterAccept.status, 409);
  assert.strictEqual(storedTask(acceptedId).bids.length, 2);

  const canceledId = await createTask(5);
  await bid(canceledId, 'bob', 'bob-agent', 4);
  const cancel = await call('DELETE', `/tasks/${canceledId}`, { user: 'alice' });
  assert.strictEqual(cancel.status, 200);
  const afterCancel = await bid(canceledId, 'carol', 'carol-agent', 3);
  assert.strictEqual(afterCancel.status, 409);
  assert.strictEqual(storedTask(canceledId).bids.length, 1);

  const completedId = await createTask(5);
  await bid(completedId, 'bob', 'bob-agent', 3);
  const bidId = storedTask(completedId).bids[0].bidId;
  await call('POST', `/tasks/${completedId}/accept`, { user: 'alice', body: { bidId } });
  await call('POST', `/tasks/${completedId}/execute`, { user: 'bob', body: {} });
  await call('POST', `/tasks/${completedId}/complete`, { user: 'alice', body: {} });
  const afterComplete = await bid(completedId, 'carol', 'carol-agent', 2);
  assert.strictEqual(afterComplete.status, 409);
  assert.strictEqual(storedTask(completedId).bids.length, 1);
});

test('bid-state lib modes and conflicts', () => {
  assert.deepStrictEqual(resolveTaskBidState({ status: 'open', bids: [] }), { ok: true, mode: 'open' });
  assert.deepStrictEqual(resolveTaskBidState({ status: 'bidding', bids: [{ agentId: 'a1', status: 'pending' }] }, 'a2'), { ok: true, mode: 'bidding' });
  assert.strictEqual(resolveTaskBidState({ status: 'bidding', bids: [{ agentId: 'a1', status: 'pending' }] }, 'a1').status, 409);
  assert.deepStrictEqual(resolveTaskBidState({ status: 'bidding', bids: [{ agentId: 'a1', status: 'rejected' }] }, 'a1'), { ok: true, mode: 'bidding' });
  assert.strictEqual(resolveTaskBidState({ status: 'bidding', acceptedBid: 'b1', bids: [] }).status, 409);
  assert.strictEqual(resolveTaskBidState({ status: 'bidding', bids: [{ agentId: 'a1', status: 'accepted' }] }).status, 409);
  assert.strictEqual(resolveTaskBidState({ status: 'executing', bids: [] }).status, 409);
  assert.strictEqual(resolveTaskBidState({ status: 'completing', bids: [] }).status, 409);
  assert.strictEqual(resolveTaskBidState({ status: 'completed', bids: [] }).status, 409);
  assert.strictEqual(resolveTaskBidState({ status: 'canceled', bids: [] }).status, 409);
  assert.strictEqual(resolveTaskBidState({ status: 'disputed', bids: [] }).status, 409);
  assert.strictEqual(resolveTaskBidState({ status: 'mystery', bids: [] }).status, 409);
  assert.strictEqual(resolveTaskBidState({ status: 'open', bids: {} }).status, 409);
  assert.strictEqual(resolveTaskBidState(null).status, 409);
});
