'use strict';
/**
 * Task marketplace deadline pin (G1 money/trust, 2026-11-27).
 *
 * Create recorded any deadline it was handed — past, garbage,
 * or string — and no later step ever read it: an expired task
 * could still be bid on, accepted (escrow noted), executed,
 * and paid long after the moment the creator said the work
 * was due. Law under test: a stated deadline must be a future
 * epoch-ms number or nothing is recorded (omitted keeps the
 * 7-day default); bid, fresh accept, and execute refuse once
 * the recorded deadline has passed, recording nothing; a
 * fresh completion pays only work executed before the
 * deadline, while timely work completed late still pays; and
 * resuming an already-charged completion is never blocked by
 * the deadline, because that money already moved.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-deadline-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-deadline-test.json');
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
        if (String(name || '').toLowerCase() !== 'alpha') {
          throw new Error(`Payment provider '${name}' not found or not configured`);
        }
        return {
          charge: async (userId, amount, meta) => {
            charges.push({ userId, amount, meta });
            return { status: 'succeeded', transactionId: 'tx-deadline-' + charges.length };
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
let deadlineLib = null;
try {
  deadlineLib = require('./lib/task-deadline');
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
function readTasks() {
  return JSON.parse(fs.readFileSync(tasksFile, 'utf8')).tasks;
}
function storedTask(id) {
  return readTasks().find((t) => t.id === id);
}
function mutateTask(id, fn) {
  const tasks = readTasks();
  fn(tasks.find((t) => t.id === id));
  fs.writeFileSync(tasksFile, JSON.stringify({ tasks }));
}
function escrows(id) {
  return ledger.filter((tx) => tx.type === 'task_escrow' && tx.taskId === id).length;
}
function chargesFor(id) {
  return charges.filter((c) => c.meta.taskId === id).length;
}
async function openTask(body = {}) {
  const created = await call('POST', '/tasks', { user: 'alice', body: { title: 'timed', cost: 5, tools: ['fetch_price'], provider: 'alpha', ...body } });
  assert.strictEqual(created.status, 200);
  return created.json.task.id;
}
async function bidTask(id) {
  assert.strictEqual((await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 3 } })).status, 200);
  return storedTask(id).bids[0].bidId;
}
async function executedTask() {
  const id = await openTask();
  const bidId = await bidTask(id);
  assert.strictEqual((await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } })).status, 200);
  assert.strictEqual((await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} })).status, 200);
  return id;
}

test('create records only a future numeric deadline, defaulting when omitted', async () => {
  const before = readTasks().length;
  const past = await call('POST', '/tasks', { user: 'alice', body: { title: 'late', cost: 5, provider: 'alpha', deadline: Date.now() - 1000 } });
  assert.strictEqual(past.status, 400);
  const garbage = await call('POST', '/tasks', { user: 'alice', body: { title: 'late', cost: 5, provider: 'alpha', deadline: 'tomorrow' } });
  assert.strictEqual(garbage.status, 400);
  const numericString = await call('POST', '/tasks', { user: 'alice', body: { title: 'late', cost: 5, provider: 'alpha', deadline: String(Date.now() + 3600000) } });
  assert.strictEqual(numericString.status, 400);
  assert.strictEqual(readTasks().length, before, 'refused deadlines record nothing');

  const future = Date.now() + 3600000;
  const id = await openTask({ deadline: future });
  assert.strictEqual(storedTask(id).deadline, future);

  const defaulted = await openTask();
  const stored = storedTask(defaulted).deadline;
  assert.ok(stored > Date.now() && stored <= Date.now() + 7 * 24 * 3600 * 1000 + 60000, 'omitted deadline keeps the 7-day default');
});

test('a bid after the deadline refuses and records nothing', async () => {
  const id = await openTask();
  mutateTask(id, (t) => { t.deadline = Date.now() - 1000; });
  const r = await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 3 } });
  assert.strictEqual(r.status, 409);
  assert.deepStrictEqual(storedTask(id).bids, []);
  assert.strictEqual(storedTask(id).status, 'open');

  const timely = await openTask();
  await bidTask(timely);
});

test('a fresh accept after the deadline refuses with no escrow noted', async () => {
  const id = await openTask();
  const bidId = await bidTask(id);
  mutateTask(id, (t) => { t.deadline = Date.now() - 1000; });
  const r = await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(storedTask(id).status, 'bidding');
  assert.strictEqual(storedTask(id).acceptedBid, null);
  assert.strictEqual(escrows(id), 0);

  const timely = await openTask();
  const timelyBid = await bidTask(timely);
  assert.strictEqual((await call('POST', `/tasks/${timely}/accept`, { user: 'alice', body: { bidId: timelyBid } })).status, 200);
  assert.strictEqual(escrows(timely), 1);
});

test('execute after the deadline records no result', async () => {
  const id = await openTask();
  const bidId = await bidTask(id);
  assert.strictEqual((await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } })).status, 200);
  mutateTask(id, (t) => { t.deadline = Date.now() - 1000; });
  const r = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(storedTask(id).result, null);
  assert.strictEqual(storedTask(id).executedBy, null);
});

test('completion pays timely work completed late, and never pays late work', async () => {
  const lateWork = await executedTask();
  mutateTask(lateWork, (t) => {
    t.deadline = Date.now() - 5000;
    t.result.timestamp = Date.now() - 1000;
  });
  const refused = await call('POST', `/tasks/${lateWork}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(refused.status, 409);
  assert.strictEqual(chargesFor(lateWork), 0);
  assert.strictEqual(ledger.some((tx) => tx.type === 'task_payment' && tx.taskId === lateWork), false);
  assert.strictEqual(storedTask(lateWork).status, 'executing');

  const timelyWork = await executedTask();
  mutateTask(timelyWork, (t) => {
    t.result.timestamp = Date.now() - 10000;
    t.deadline = Date.now() - 5000;
  });
  const paid = await call('POST', `/tasks/${timelyWork}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(paid.status, 200);
  assert.strictEqual(chargesFor(timelyWork), 1);
  assert.strictEqual(storedTask(timelyWork).status, 'completed');
});

test('resuming an already-charged completion is never blocked by the deadline', async () => {
  const id = await executedTask();
  mutateTask(id, (t) => {
    t.status = 'completing';
    t.transactionId = 'tx-seed-resume';
    t.chargeStatus = 'succeeded';
    t.chargeProvider = 'alpha';
    t.deadline = Date.now() - 5000;
    t.result.timestamp = Date.now() - 1000;
  });
  const r = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(chargesFor(id), 0, 'resume never charges again');
  assert.strictEqual(storedTask(id).status, 'completed');
});

test('deadline lib law', () => {
  assert.ok(deadlineLib, 'lib/task-deadline exists');
  const { validateTaskDeadline, resolveTaskDeadline, resolveTaskCompletionTimeliness, DEFAULT_DEADLINE_MS } = deadlineLib;
  const now = 1000000;
  assert.strictEqual(validateTaskDeadline(undefined, now).deadline, now + DEFAULT_DEADLINE_MS);
  assert.strictEqual(validateTaskDeadline(null, now).deadline, now + DEFAULT_DEADLINE_MS);
  assert.strictEqual(validateTaskDeadline(now + 5, now).deadline, now + 5);
  assert.strictEqual(validateTaskDeadline(now, now).status, 400);
  assert.strictEqual(validateTaskDeadline(now - 1, now).status, 400);
  assert.strictEqual(validateTaskDeadline('later', now).status, 400);
  assert.strictEqual(validateTaskDeadline(NaN, now).status, 400);

  assert.strictEqual(resolveTaskDeadline({ deadline: now + 5 }, now).ok, true);
  assert.strictEqual(resolveTaskDeadline({ deadline: now }, now).status, 409);
  assert.strictEqual(resolveTaskDeadline({ deadline: now - 1 }, now).status, 409);
  assert.strictEqual(resolveTaskDeadline({}, now).status, 409);
  assert.strictEqual(resolveTaskDeadline({ deadline: 'x' }, now).status, 409);
  assert.strictEqual(resolveTaskDeadline(null, now).status, 409);

  assert.strictEqual(resolveTaskCompletionTimeliness({ deadline: now, result: { timestamp: now - 1 } }).ok, true);
  assert.strictEqual(resolveTaskCompletionTimeliness({ deadline: now, result: { timestamp: now } }).status, 409);
  assert.strictEqual(resolveTaskCompletionTimeliness({ deadline: now, result: {} }).status, 409);
  assert.strictEqual(resolveTaskCompletionTimeliness({ result: { timestamp: now - 1 } }).status, 409);
  assert.strictEqual(resolveTaskCompletionTimeliness(null).status, 409);
});
