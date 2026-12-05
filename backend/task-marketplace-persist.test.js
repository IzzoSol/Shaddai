'use strict';
/**
 * Task marketplace persist honesty pin (G1 money/trust, 2026-11-27).
 *
 * The router loaded tasks.json with a catch-all fallback to an
 * empty store and swallowed write failures: a corrupt store
 * silently reseeded behind 200 (then got overwritten), a failed
 * write still claimed the change recorded, complete charged
 * before persisting completion, and a repeat complete charged
 * the creator a second time.
 *
 * Law under test: missing file = empty store; corrupt or
 * wrongly-shaped store = 503 with nothing recorded or charged;
 * failed persist = 503, never a false 200; complete claims
 * 'completing' before charging so payment is exactly-once —
 * completed refuses 409, an unrecorded charge refuses 409 with
 * its transactionId surfaced, and a failed charge releases the
 * claim for retry. Store: lib/task-store (atomic tmp + rename).
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Test seam: keep the real backend/data/tasks.json untouched.
const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-persist-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-test.json');
fs.writeFileSync(tasksFile, JSON.stringify({ tasks: [] }));
process.env.SHADDAI_TASKS_FILE = tasksFile;
// Agent ownership fixtures: bot-1 belongs to bob, who bids and
// executes alice's tasks (the creator cannot bid on her own
// task — self-dealing law, 2026-11-27); the other registries
// stay empty.
const customAgentsFile = path.join(scratchDir, 'custom_agents.json');
fs.writeFileSync(customAgentsFile, JSON.stringify([{ id: 'bot-1', owner: 'bob' }]));
process.env.SHADDAI_CUSTOM_AGENTS_FILE = customAgentsFile;
const importedBotsFile = path.join(scratchDir, 'imported-bots.json');
fs.writeFileSync(importedBotsFile, JSON.stringify([]));
process.env.SHADDAI_IMPORTED_BOTS_FILE = importedBotsFile;
const operativesFile = path.join(scratchDir, 'operatives.json');
fs.writeFileSync(operativesFile, JSON.stringify({ nextTokenId: 1, operatives: {} }));
process.env.SHADDAI_OPERATIVES_FILE = operativesFile;

// Stub money/agent deps before the router loads them.
const charges = [];
let chargeHook = null;
let chargeShouldFail = false;
require.cache[require.resolve('./payment-providers')] = {
  exports: {
    paymentRegistry: {
      get: () => ({
        charge: async (userId, amount, meta) => {
          if (chargeShouldFail) throw new Error('card declined');
          charges.push({ userId, amount, meta });
          if (chargeHook) chargeHook();
          return { transactionId: 'tx-persist-' + charges.length, status: 'succeeded' };
        },
      }),
    },
  },
};
require.cache[require.resolve('./billing-service')] = {
  exports: {
    getUser: () => ({ tier: 'pro' }),
    getTier: () => ({ name: 'pro', maxTaskCost: 10000 }),
    addTransaction: () => {},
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

async function call(method, p, body, user = 'alice') {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', 'x-test-user': user, 'x-test-verified': '1' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch (e) { /* no body */ }
  return { status: res.status, json };
}

function readTasks() {
  return JSON.parse(fs.readFileSync(tasksFile, 'utf8')).tasks;
}

async function executedTask(cost) {
  const c = await call('POST', '/tasks', { title: 't', cost, tools: ['fetch_price'] });
  assert.strictEqual(c.status, 200);
  const id = c.json.task.id;
  await call('POST', `/tasks/${id}/bid`, { agentId: 'bot-1', bidAmount: cost }, 'bob');
  const bidId = readTasks().find((t) => t.id === id).bids[0].bidId;
  await call('POST', `/tasks/${id}/accept`, { bidId });
  await call('POST', `/tasks/${id}/execute`, {}, 'bob');
  return id;
}

test('complete charges once; repeat complete is 409 with no second charge', async () => {
  const id = await executedTask(5);
  const first = await call('POST', `/tasks/${id}/complete`, {});
  assert.strictEqual(first.status, 200);
  assert.strictEqual(charges.length, 1);
  const second = await call('POST', `/tasks/${id}/complete`, {});
  assert.strictEqual(second.status, 409);
  assert.strictEqual(second.json.transactionId, 'tx-persist-1');
  assert.strictEqual(charges.length, 1);
});

test('failed charge releases the claim; retry succeeds with one charge', async () => {
  const id = await executedTask(6);
  chargeShouldFail = true;
  const failed = await call('POST', `/tasks/${id}/complete`, {});
  chargeShouldFail = false;
  assert.strictEqual(failed.status, 402);
  assert.strictEqual(readTasks().find((t) => t.id === id).status, 'executing');
  const retry = await call('POST', `/tasks/${id}/complete`, {});
  assert.strictEqual(retry.status, 200);
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
});

test('charge recorded nowhere (persist fails) surfaces 503 + tx id and blocks re-charge', async () => {
  const id = await executedTask(7);
  const before = charges.length;
  chargeHook = () => { try { fs.chmodSync(scratchDir, 0o555); } catch (e) { /* surfaced by asserts */ } };
  const r = await call('POST', `/tasks/${id}/complete`, {});
  chargeHook = null;
  fs.chmodSync(scratchDir, 0o755);
  assert.strictEqual(r.status, 503);
  assert.ok(r.json.transactionId, 'transactionId surfaced for reconciliation');
  assert.strictEqual(readTasks().find((t) => t.id === id).status, 'completing');
  const retry = await call('POST', `/tasks/${id}/complete`, {});
  assert.strictEqual(retry.status, 409);
  assert.strictEqual(charges.length, before + 1);
});

test('corrupt store: create and list 503, file untouched', async () => {
  fs.writeFileSync(tasksFile, 'NOT JSON{{{');
  const create = await call('POST', '/tasks', { title: 'x', cost: 1, tools: ['fetch_price'] });
  assert.strictEqual(create.status, 503);
  assert.strictEqual(fs.readFileSync(tasksFile, 'utf8'), 'NOT JSON{{{');
  const list = await call('GET', '/tasks');
  assert.strictEqual(list.status, 503);
});

test('wrongly-shaped store (tasks not an array) is 503, not an empty reseed', async () => {
  fs.writeFileSync(tasksFile, JSON.stringify({ tasks: 'nope' }));
  const create = await call('POST', '/tasks', { title: 'x', cost: 1, tools: ['fetch_price'] });
  assert.strictEqual(create.status, 503);
  assert.strictEqual(fs.readFileSync(tasksFile, 'utf8'), JSON.stringify({ tasks: 'nope' }));
});

test('write failure: create 503 and nothing persisted', async () => {
  fs.writeFileSync(tasksFile, JSON.stringify({ tasks: [] }));
  fs.chmodSync(scratchDir, 0o555);
  const r = await call('POST', '/tasks', { title: 'y', cost: 1, tools: ['fetch_price'] });
  fs.chmodSync(scratchDir, 0o755);
  assert.strictEqual(r.status, 503);
  assert.strictEqual(readTasks().length, 0);
});

test('missing store file is an empty store (first boot), create records', async () => {
  fs.rmSync(tasksFile, { force: true });
  const list = await call('GET', '/tasks');
  assert.strictEqual(list.status, 200);
  assert.strictEqual(list.json.total, 0);
  const create = await call('POST', '/tasks', { title: 'first', cost: 1, tools: ['fetch_price'] });
  assert.strictEqual(create.status, 200);
  assert.strictEqual(readTasks().length, 1);
});
