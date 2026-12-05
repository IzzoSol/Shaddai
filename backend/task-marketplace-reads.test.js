'use strict';
/**
 * Task marketplace read-privacy pin (G1 money/trust,
 * 2026-11-27).
 *
 * Every write in this router acts for the verified session,
 * but the reads never got the same law: GET /tasks listed
 * every task in every state to anyone, GET /tasks/:id
 * returned a completed task's result and transactionId to
 * anonymous callers, GET /tasks/user/:userId enumerated any
 * user's tasks, and GET /tasks/agent/:agentId enumerated any
 * agent's paid work — no session required anywhere. Law
 * under test: open/bidding tasks are public marketplace
 * listings; every other state is readable only by its
 * participants (the creator and the accepted bid's bidder),
 * refusing identically to a missing task; the per-user list
 * is self-only; the per-agent list is agent-owner-only; and
 * no task view carries the payment transactionId (payment
 * facts ride the complete response's payment object).
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-reads-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-reads-test.json');
fs.writeFileSync(tasksFile, JSON.stringify({ tasks: [] }));
process.env.SHADDAI_TASKS_FILE = tasksFile;

const customAgentsFile = path.join(scratchDir, 'custom_agents.json');
fs.writeFileSync(customAgentsFile, JSON.stringify([
  { id: 'alice-agent', owner: 'alice' },
  { id: 'bob-agent', owner: 'bob' },
  { id: 'carol-agent', owner: 'carol' },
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
        if (String(name || '').toLowerCase() !== 'alpha') {
          throw new Error(`Payment provider '${name}' not found or not configured`);
        }
        return {
          charge: async (userId, amount, meta) => {
            charges.push({ userId, amount, meta });
            return { status: 'succeeded', transactionId: 'tx-read-' + charges.length };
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
let visibilityLib = null;
try {
  visibilityLib = require('./lib/task-read-visibility');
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

async function call(method, p, { user, body, spoof } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (user) {
    headers['x-test-user'] = user;
    headers['x-test-verified'] = '1';
  }
  if (spoof) headers['x-user-id'] = spoof;
  const res = await fetch(base + p, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch (e) { /* no body */ }
  return { status: res.status, json };
}
function storedTask(id) {
  return JSON.parse(fs.readFileSync(tasksFile, 'utf8')).tasks.find((t) => t.id === id);
}
async function openTask() {
  const created = await call('POST', '/tasks', { user: 'alice', body: { title: 'open', cost: 5, tools: ['fetch_price'], provider: 'alpha' } });
  assert.strictEqual(created.status, 200);
  return created.json.task.id;
}
async function completedTask() {
  const id = await openTask();
  assert.strictEqual((await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 3 } })).status, 200);
  const bidId = storedTask(id).bids[0].bidId;
  assert.strictEqual((await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } })).status, 200);
  assert.strictEqual((await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} })).status, 200);
  const done = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(done.status, 200);
  assert.ok(done.json.payment.transactionId, 'complete response carries the transactionId');
  assert.strictEqual(storedTask(id).status, 'completed');
  return id;
}

test('anonymous reads see public listings only, never a completed task or its payment facts', async () => {
  const doneId = await completedTask();
  const pubId = await openTask();

  const list = await call('GET', '/tasks');
  assert.strictEqual(list.status, 200);
  const listed = list.json.tasks.map((t) => t.id);
  assert.ok(listed.includes(pubId), 'open task is listed publicly');
  assert.ok(!listed.includes(doneId), 'completed task is not listed publicly');
  assert.ok(!JSON.stringify(list.json).includes('tx-read-'), 'no transactionId in the public list');

  const pubDetail = await call('GET', `/tasks/${pubId}`);
  assert.strictEqual(pubDetail.status, 200);

  const doneDetail = await call('GET', `/tasks/${doneId}`);
  assert.strictEqual(doneDetail.status, 404);
  assert.ok(!JSON.stringify(doneDetail.json).includes('tx-read-'));
});

test('a foreign verified user gets the same private-task refusal as anonymous', async () => {
  const doneId = await completedTask();
  const detail = await call('GET', `/tasks/${doneId}`, { user: 'carol' });
  assert.strictEqual(detail.status, 404);
  const list = await call('GET', '/tasks', { user: 'carol' });
  assert.ok(!list.json.tasks.map((t) => t.id).includes(doneId));
  const spoofed = await call('GET', `/tasks/${doneId}`, { spoof: 'alice' });
  assert.strictEqual(spoofed.status, 404);
});

test('the creator and the accepted bidder can read the completed task, without a transactionId in the view', async () => {
  const doneId = await completedTask();

  const creator = await call('GET', `/tasks/${doneId}`, { user: 'alice' });
  assert.strictEqual(creator.status, 200);
  assert.strictEqual(creator.json.task.status, 'completed');
  assert.ok(creator.json.task.result && creator.json.task.result.success, 'creator reads the result');
  assert.ok(!('transactionId' in creator.json.task), 'task view carries no transactionId');

  const bidder = await call('GET', `/tasks/${doneId}`, { user: 'bob' });
  assert.strictEqual(bidder.status, 200);
  assert.ok(!('transactionId' in bidder.json.task));

  const creatorList = await call('GET', '/tasks', { user: 'alice' });
  assert.ok(creatorList.json.tasks.map((t) => t.id).includes(doneId));
  const bidderList = await call('GET', '/tasks', { user: 'bob' });
  assert.ok(bidderList.json.tasks.map((t) => t.id).includes(doneId));
});

test('the per-user task list is self-only', async () => {
  const doneId = await completedTask();
  const pubId = await openTask();

  assert.strictEqual((await call('GET', '/tasks/user/alice')).status, 401);
  assert.strictEqual((await call('GET', '/tasks/user/alice', { spoof: 'alice' })).status, 401);
  assert.strictEqual((await call('GET', '/tasks/user/alice', { user: 'carol' })).status, 403);

  const own = await call('GET', '/tasks/user/alice', { user: 'alice' });
  assert.strictEqual(own.status, 200);
  const ids = own.json.tasks.map((t) => t.id);
  assert.ok(ids.includes(doneId) && ids.includes(pubId));
  assert.ok(!JSON.stringify(own.json).includes('tx-read-'));
});

test('the per-agent task list is agent-owner-only', async () => {
  const doneId = await completedTask();

  assert.strictEqual((await call('GET', '/tasks/agent/bob-agent')).status, 401);
  assert.strictEqual((await call('GET', '/tasks/agent/bob-agent', { user: 'carol' })).status, 404);
  assert.strictEqual((await call('GET', '/tasks/agent/bob-agent', { user: 'alice' })).status, 404);

  const own = await call('GET', '/tasks/agent/bob-agent', { user: 'bob' });
  assert.strictEqual(own.status, 200);
  assert.ok(own.json.tasks.map((t) => t.id).includes(doneId));
  assert.ok(!JSON.stringify(own.json).includes('tx-read-'));
});

test('read-visibility lib law', () => {
  assert.ok(visibilityLib, 'lib/task-read-visibility exists');
  const { isPublicTask, isTaskParticipant, canReadTask, resolveTaskRead, visibleTasks, resolveUserTaskList } = visibilityLib;
  const open = { status: 'open', createdBy: 'alice', bids: [] };
  const done = {
    status: 'completed', createdBy: 'alice', acceptedBid: 'b1',
    bids: [{ bidId: 'b1', bidderId: 'bob' }, { bidId: 'b2', bidderId: 'carol' }],
  };
  assert.strictEqual(isPublicTask(open), true);
  assert.strictEqual(isPublicTask({ status: 'bidding' }), true);
  assert.strictEqual(isPublicTask(done), false);
  assert.strictEqual(isPublicTask(null), false);
  assert.strictEqual(isTaskParticipant(done, 'alice'), true);
  assert.strictEqual(isTaskParticipant(done, 'bob'), true);
  assert.strictEqual(isTaskParticipant(done, 'carol'), false);
  assert.strictEqual(isTaskParticipant(done, ''), false);
  assert.strictEqual(canReadTask(open, ''), true);
  assert.strictEqual(canReadTask(done, ''), false);
  assert.strictEqual(canReadTask(done, 'bob'), true);
  assert.strictEqual(canReadTask(null, 'alice'), false);
  assert.strictEqual(resolveTaskRead(done, 'carol').status, 404);
  assert.strictEqual(resolveTaskRead(done, 'alice').ok, true);
  assert.deepStrictEqual(visibleTasks([open, done], '').map((t) => t.status), ['open']);
  assert.deepStrictEqual(visibleTasks([open, done], 'bob').length, 2);
  assert.deepStrictEqual(visibleTasks('nope', 'alice'), []);
  assert.strictEqual(resolveUserTaskList('', 'alice').status, 401);
  assert.strictEqual(resolveUserTaskList('carol', 'alice').status, 403);
  assert.strictEqual(resolveUserTaskList('alice', 'alice').ok, true);
});
