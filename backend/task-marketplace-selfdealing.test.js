'use strict';
/**
 * Task marketplace self-dealing pin (G1 money/trust,
 * 2026-11-27).
 *
 * Nothing stopped a task's creator from bidding on their own
 * task with their own agent, accepting their own bid,
 * executing it, and completing it — the completion charged
 * the creator and credited their own agent's earnings,
 * fabricating a paid completion and an earnings record no
 * second party ever stood behind. Law under test: the
 * creator cannot bid on their own task; a stored self-bid
 * (legacy) cannot be accepted or escrowed; a legacy
 * self-accepted task cannot execute or be paid. A different
 * bidder's normal flow still completes and pays.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-selfdealing-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-selfdealing-test.json');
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

const charges = [];
const ledger = [];
function noteKey(tx) {
  return [tx.type, tx.taskId, tx.providerTxId || '', tx.agentId || '', tx.bidId || ''].join('|');
}
require.cache[require.resolve('./payment-providers')] = {
  exports: {
    paymentRegistry: {
      get: (name) => {
        if (String(name || '').toLowerCase() !== 'alpha') throw new Error(`Payment provider '${name}' not found or not configured`);
        return {
          charge: async (userId, amount, meta) => {
            charges.push({ userId, amount, meta });
            return { status: 'succeeded', transactionId: 'tx-' + charges.length };
          },
        };
      },
    },
  },
};
require.cache[require.resolve('./billing-service')] = {
  exports: {
    getUser: () => ({ tier: 'pro' }),
    getTier: () => ({ name: 'pro', maxTaskCost: 10000 }),
    addTransaction: (tx) => {
      if (!ledger.some((e) => noteKey(e) === noteKey(tx))) ledger.push(tx);
    },
  },
};
require.cache[require.resolve('./agent-engine')] = { exports: { TOOLS: { fetch_price: { execute: async () => ({ price: 42 }) } } } };

const express = require('express');
const router = require('./task-marketplace-routes');
let selfLib = null;
try {
  selfLib = require('./lib/task-self-dealing');
} catch (e) { /* pre-fix: lib does not exist yet */ }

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
function storedTasks() {
  return JSON.parse(fs.readFileSync(tasksFile, 'utf8')).tasks;
}
function storedTask(id) {
  return storedTasks().find((t) => t.id === id);
}
function notesFor(id, type) {
  return ledger.filter((e) => e.taskId === id && e.type === type);
}
function rewriteTask(id, mutate) {
  const db = JSON.parse(fs.readFileSync(tasksFile, 'utf8'));
  mutate(db.tasks.find((t) => t.id === id));
  fs.writeFileSync(tasksFile, JSON.stringify(db));
}
async function createdTask() {
  const created = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, tools: ['fetch_price'], provider: 'alpha' } });
  assert.strictEqual(created.status, 200);
  return created.json.task.id;
}

test('the creator cannot bid on their own task', async () => {
  const id = await createdTask();
  const selfBid = await call('POST', `/tasks/${id}/bid`, { user: 'alice', body: { agentId: 'alice-agent', bidAmount: 3 } });
  assert.strictEqual(selfBid.status, 409);
  assert.strictEqual(storedTask(id).bids.length, 0);
  assert.strictEqual(storedTask(id).status, 'open');

  // A different bidder still bids normally.
  const bobBid = await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 3 } });
  assert.strictEqual(bobBid.status, 200);
  assert.strictEqual(storedTask(id).bids.length, 1);
});

test('a stored self-bid cannot be accepted or escrowed', async () => {
  const id = await createdTask();
  rewriteTask(id, (t) => {
    t.status = 'bidding';
    t.bids = [{ bidId: 'legacy-self-bid', agentId: 'alice-agent', bidderId: 'alice', bidAmount: 3, biddedAt: Date.now(), status: 'pending' }];
  });
  const accept = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId: 'legacy-self-bid' } });
  assert.strictEqual(accept.status, 409);
  assert.strictEqual(storedTask(id).status, 'bidding');
  assert.strictEqual(storedTask(id).acceptedBid, null);
  assert.strictEqual(notesFor(id, 'task_escrow').length, 0);
});

test('a legacy self-accepted task cannot execute or be paid', async () => {
  const id = await createdTask();
  rewriteTask(id, (t) => {
    t.status = 'executing';
    t.bids = [{ bidId: 'legacy-self-bid', agentId: 'alice-agent', bidderId: 'alice', bidAmount: 3, biddedAt: Date.now(), status: 'accepted' }];
    t.acceptedBy = 'alice-agent';
    t.acceptedBid = 'legacy-self-bid';
    t.escrowRecorded = true;
  });
  const exec = await call('POST', `/tasks/${id}/execute`, { user: 'alice', body: {} });
  assert.strictEqual(exec.status, 409);
  assert.strictEqual(storedTask(id).result, null);

  rewriteTask(id, (t) => {
    t.result = { success: true, output: 'legacy', timestamp: Date.now() };
    t.executedBy = 'alice';
  });
  const complete = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(complete.status, 409);
  assert.strictEqual(storedTask(id).status, 'executing');
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 0);
  assert.strictEqual(notesFor(id, 'task_payment').length, 0);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 0);
});

test('a different bidder still completes and is paid', async () => {
  const id = await createdTask();
  assert.strictEqual((await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 3 } })).status, 200);
  const bidId = storedTask(id).bids[0].bidId;
  assert.strictEqual((await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } })).status, 200);
  assert.strictEqual((await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} })).status, 200);
  const complete = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(complete.status, 200);
  assert.strictEqual(storedTask(id).status, 'completed');
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 1);
  assert.strictEqual(notesFor(id, 'task_earnings')[0].agentId, 'bob-agent');
});

test('self-dealing lib law', () => {
  assert.ok(selfLib, 'lib/task-self-dealing exists');
  const { resolveTaskBidderEligibility, resolveTaskSelfDealing } = selfLib;
  assert.strictEqual(resolveTaskBidderEligibility({ createdBy: 'alice' }, 'bob').ok, true);
  const self = resolveTaskBidderEligibility({ createdBy: 'alice' }, 'alice');
  assert.strictEqual(self.ok, false);
  assert.strictEqual(self.status, 409);
  assert.strictEqual(resolveTaskBidderEligibility(null, 'alice').ok, false);
  assert.strictEqual(resolveTaskBidderEligibility({ createdBy: 'alice' }, '').ok, false);
  assert.strictEqual(resolveTaskSelfDealing({ createdBy: 'alice', acceptedBid: 'b1', bids: [{ bidId: 'b1', bidderId: 'bob' }] }).ok, true);
  const legacy = resolveTaskSelfDealing({ createdBy: 'alice', acceptedBid: 'b1', bids: [{ bidId: 'b1', bidderId: 'alice' }] });
  assert.strictEqual(legacy.ok, false);
  assert.strictEqual(legacy.status, 409);
  assert.strictEqual(resolveTaskSelfDealing({ createdBy: 'alice', bids: [{ bidId: 'b1', bidderId: 'alice' }] }, 'b1').ok, false);
  assert.strictEqual(resolveTaskSelfDealing({ createdBy: 'alice', bids: [] }).ok, true);
});
