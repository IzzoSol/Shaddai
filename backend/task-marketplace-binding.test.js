'use strict';
/**
 * Task marketplace identity pin (G1 money/trust, 2026-11-27).
 *
 * task-marketplace-routes.js resolved the acting user as
 * `req.user?.id || req.headers['x-user-id'] || 'anon'`, so any
 * anonymous caller could name any user in a raw header and act as
 * them: post tasks against their tier, accept bids (escrow ledger),
 * complete tasks (paymentRegistry.charge against the named user),
 * and cancel their tasks. Bid/execute had no identity check at all.
 * The router is currently unmounted (mount hazard): binding it now
 * means a future mount cannot resurrect the spoof.
 *
 * Law under test: every write acts for the VERIFIED session only
 * (softAuth tokenVerified/isAuthenticated; 'local'/'anon'/guest
 * sentinels refused; x-user-id never read). Creator-only actions
 * compare against the verified id. Reads stay public.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Test seam: keep the real backend/data/tasks.json untouched.
const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-marketplace-2026-11-27');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-test.json');
fs.writeFileSync(tasksFile, JSON.stringify({ tasks: [] }));
process.env.SHADDAI_TASKS_FILE = tasksFile;
// Agent ownership fixtures: bot-1 belongs to bob (the bidder/executor
// in this suite); the other registries stay empty.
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
const ledger = [];
require.cache[require.resolve('./payment-providers')] = {
  exports: {
    paymentRegistry: {
      get: () => ({
        charge: async (userId, amount, meta) => {
          charges.push({ userId, amount, meta });
          return { transactionId: 'tx-test-1', status: 'succeeded' };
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
// Simulate softAuth outcomes only: x-test-user sets req.userId,
// x-test-verified=1 marks the bearer verified. The router must
// never read x-user-id; tests send it as the spoof attempt.
app.use((req, res, next) => {
  const u = req.headers['x-test-user'];
  if (u) req.userId = u;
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

async function call(method, p, { user, verified, spoof, body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (user) headers['x-test-user'] = user;
  if (verified) headers['x-test-verified'] = '1';
  if (spoof) headers['x-user-id'] = spoof;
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

let taskId;

test('anon with spoofed x-user-id cannot create a task', async () => {
  const r = await call('POST', '/tasks', { spoof: 'victim', body: { title: 't', cost: 5 } });
  assert.strictEqual(r.status, 401);
  assert.strictEqual(readTasks().length, 0);
});

test('sentinel local identity cannot create a task', async () => {
  const r = await call('POST', '/tasks', { user: 'local', body: { title: 't', cost: 5 } });
  assert.strictEqual(r.status, 401);
  assert.strictEqual(readTasks().length, 0);
});

test('verified alice creates; spoofed header ignored', async () => {
  const r = await call('POST', '/tasks', {
    user: 'alice', verified: true, spoof: 'victim',
    body: { title: 'Fetch prices', cost: 5, tools: ['fetch_price'] },
  });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.task.createdBy, 'alice');
  taskId = r.json.task.id;
});

test('anon bid refused; verified bid accepted', async () => {
  const anon = await call('POST', `/tasks/${taskId}/bid`, { body: { agentId: 'bot-1', bidAmount: 5 } });
  assert.strictEqual(anon.status, 401);
  const ok = await call('POST', `/tasks/${taskId}/bid`, {
    user: 'bob', verified: true, body: { agentId: 'bot-1', bidAmount: 5 },
  });
  assert.strictEqual(ok.status, 200);
});

test('accept: anon 401, foreign verified 403, creator 200', async () => {
  const bidId = readTasks()[0].bids[0].bidId;
  const anon = await call('POST', `/tasks/${taskId}/accept`, { spoof: 'alice', body: { bidId } });
  assert.strictEqual(anon.status, 401);
  const foreign = await call('POST', `/tasks/${taskId}/accept`, {
    user: 'bob', verified: true, spoof: 'alice', body: { bidId },
  });
  assert.strictEqual(foreign.status, 403);
  const ok = await call('POST', `/tasks/${taskId}/accept`, {
    user: 'alice', verified: true, body: { bidId },
  });
  assert.strictEqual(ok.status, 200);
  assert.ok(ledger.some((tx) => tx.type === 'task_escrow' && tx.userId === 'alice'));
});

test('execute: anon 401, verified 200', async () => {
  const anon = await call('POST', `/tasks/${taskId}/execute`, {});
  assert.strictEqual(anon.status, 401);
  const ok = await call('POST', `/tasks/${taskId}/execute`, { user: 'bob', verified: true });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.json.result.success, true);
});

test('complete: foreign spoof 403 with no charge; creator charges self once', async () => {
  const foreign = await call('POST', `/tasks/${taskId}/complete`, {
    user: 'bob', verified: true, spoof: 'alice', body: {},
  });
  assert.strictEqual(foreign.status, 403);
  assert.strictEqual(charges.length, 0);
  const ok = await call('POST', `/tasks/${taskId}/complete`, {
    user: 'alice', verified: true, body: {},
  });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(charges.length, 1);
  assert.strictEqual(charges[0].userId, 'alice');
});

test('delete: foreign spoof 403; creator cancels own open task', async () => {
  const created = await call('POST', '/tasks', {
    user: 'alice', verified: true, body: { title: 'second', cost: 1, tools: ['fetch_price'] },
  });
  const id2 = created.json.task.id;
  const foreign = await call('DELETE', `/tasks/${id2}`, {
    user: 'bob', verified: true, spoof: 'alice',
  });
  assert.strictEqual(foreign.status, 403);
  const ok = await call('DELETE', `/tasks/${id2}`, { user: 'alice', verified: true });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.json.task.status, 'canceled');
});

test('public list read stays open', async () => {
  const r = await call('GET', '/tasks', {});
  assert.strictEqual(r.status, 200);
  assert.ok(Array.isArray(r.json.tasks));
});
