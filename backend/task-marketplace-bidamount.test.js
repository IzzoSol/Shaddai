'use strict';
/**
 * Task marketplace bid-amount pin (G1 money/trust, 2026-11-27).
 *
 * Bid stored `Number(bidAmount) || task.cost`: a negative amount
 * recorded and escrowed as-is, zero/non-numeric/omitted amounts
 * silently became the posted cost, and completion charged the
 * posted cost instead of the accepted bid. Law under test: a task
 * cost is a non-negative, cents-exact number; a bid states a
 * positive, cents-exact amount no greater than the posted cost
 * and invalid amounts record nothing; a stored bid whose amount
 * is not payable can neither be accepted nor paid; completion
 * charges the accepted bid amount and credits 90% of it.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Test seams: keep every real backend/data store untouched.
const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-bid-amount-2026-11-27', 'suite-data');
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
require.cache[require.resolve('./payment-providers')] = {
  exports: {
    paymentRegistry: {
      get: () => ({
        charge: async (userId, amount, meta) => {
          charges.push({ userId, amount, meta });
          return { transactionId: 'tx-bid-' + charges.length, status: 'succeeded' };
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
const {
  validateTaskCost,
  validateBidAmount,
  resolvePayableAmount,
} = require('./lib/task-bid-amount');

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
async function createTask(cost = 5, user = 'alice') {
  const r = await call('POST', '/tasks', { user, body: { title: 't', cost, tools: ['fetch_price'] } });
  assert.strictEqual(r.status, 200);
  return r.json.task.id;
}

test('invalid bid amounts refuse and record nothing', async () => {
  const invalid = [-5, 0, '5', 'abc', null, 0.001, 3.456, 6, true];
  for (const bidAmount of invalid) {
    const id = await createTask();
    const r = await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount } });
    assert.strictEqual(r.status, 400, `bidAmount ${JSON.stringify(bidAmount)}`);
    const stored = storedTask(id);
    assert.strictEqual(stored.status, 'open');
    assert.strictEqual(stored.bids.length, 0);
  }
  const id = await createTask();
  const omitted = await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent' } });
  assert.strictEqual(omitted.status, 400);
  assert.strictEqual(storedTask(id).bids.length, 0);
});

test('completion charges the accepted bid, not the posted cost', async () => {
  const id = await createTask(5);
  const bidR = await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 3 } });
  assert.strictEqual(bidR.status, 200);
  assert.strictEqual(storedTask(id).bids[0].bidAmount, 3);
  const bidId = storedTask(id).bids[0].bidId;

  const ledgerBefore = ledger.length;
  const accept = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  assert.strictEqual(accept.status, 200);
  const escrow = ledger.slice(ledgerBefore).find((tx) => tx.type === 'task_escrow');
  assert.strictEqual(escrow && escrow.amount, 3);

  const exec = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} });
  assert.strictEqual(exec.status, 200);

  const chargesBefore = charges.length;
  const complete = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(complete.status, 200);
  assert.strictEqual(charges.length, chargesBefore + 1);
  assert.strictEqual(charges[chargesBefore].amount, 3);
  assert.strictEqual(complete.json.payment.amount, 3);
  assert.strictEqual(complete.json.agentEarnings, 2.7);
  const paymentTx = ledger.find((tx) => tx.type === 'task_payment' && tx.taskId === id);
  assert.strictEqual(paymentTx && paymentTx.amount, 3);
  const earningsTx = ledger.find((tx) => tx.type === 'task_earnings' && tx.taskId === id);
  assert.strictEqual(earningsTx && earningsTx.amount, 2.7);
});

test('legacy negative stored bid cannot be accepted or escrowed', async () => {
  const id = await createTask(5);
  const tasks = readTasks();
  const task = tasks.find((t) => t.id === id);
  task.bids.push({ bidId: 'legacy-neg', agentId: 'bob-agent', bidderId: 'bob', bidAmount: -5, biddedAt: Date.now(), status: 'pending' });
  task.status = 'bidding';
  writeTasks(tasks);

  const ledgerBefore = ledger.length;
  const accept = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId: 'legacy-neg' } });
  assert.strictEqual(accept.status, 409);
  assert.strictEqual(storedTask(id).bids[0].status, 'pending');
  assert.strictEqual(ledger.slice(ledgerBefore).some((tx) => tx.type === 'task_escrow'), false);
});

test('legacy accepted negative bid cannot be paid', async () => {
  const id = await createTask(5);
  const tasks = readTasks();
  const task = tasks.find((t) => t.id === id);
  task.bids.push({ bidId: 'legacy-neg-2', agentId: 'bob-agent', bidderId: 'bob', bidAmount: -5, biddedAt: Date.now(), status: 'accepted' });
  task.acceptedBy = 'bob-agent';
  task.acceptedBid = 'legacy-neg-2';
  task.status = 'executing';
  task.result = { success: true, output: 'done', timestamp: Date.now() };
  task.executedBy = 'bob';
  writeTasks(tasks);

  const chargesBefore = charges.length;
  const complete = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(complete.status, 409);
  assert.strictEqual(charges.length, chargesBefore);
  assert.strictEqual(storedTask(id).status, 'executing');
});

test('invalid task costs refuse and record nothing', async () => {
  const before = readTasks().length;
  for (const cost of [-5, '5', 1.234, 'abc']) {
    const r = await call('POST', '/tasks', { user: 'alice', body: { title: 'bad', cost } });
    assert.strictEqual(r.status, 400, `cost ${JSON.stringify(cost)}`);
  }
  assert.strictEqual(readTasks().length, before);
});

test('bid on a zero-cost task refuses with nothing recorded', async () => {
  const id = await createTask(0);
  const r = await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 1 } });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(storedTask(id).bids.length, 0);
});

test('amount lib refuses non-finite and non-number values', () => {
  assert.strictEqual(validateBidAmount(NaN, 5).ok, false);
  assert.strictEqual(validateBidAmount(Infinity, 5).ok, false);
  assert.strictEqual(validateBidAmount([], 5).ok, false);
  assert.strictEqual(validateBidAmount(5, 5).amount, 5);
  assert.strictEqual(validateTaskCost(0).amount, 0);
  assert.strictEqual(validateTaskCost(-0.01).ok, false);
  assert.strictEqual(resolvePayableAmount({ bids: [], acceptedBid: 'missing', cost: 5 }).ok, false);
  assert.strictEqual(resolvePayableAmount({ bids: [{ bidId: 'b1', bidAmount: 2.5 }], acceptedBid: 'b1', cost: 5 }).amount, 2.5);
});
