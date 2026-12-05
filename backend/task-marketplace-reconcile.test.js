'use strict';
/**
 * Task marketplace completion-reconciliation pin (G1 money/trust,
 * 2026-11-27).
 *
 * Completion previously persisted 'completed' before writing its
 * ledger notes: if a note write failed after the charge, the
 * handler returned 500 with the task already completed, a retry
 * refused 409, and the payment/earnings notes were lost forever
 * while the charge stood. Law under test: a charged task records
 * its transactionId under the 'completing' claim before any ledger
 * note, note failures surface 503 with the task left resumable,
 * and re-presenting complete on a charged 'completing' task
 * finishes recording without charging again (notes are idempotent
 * in the real ledger). A 'completing' task with no recorded
 * transactionId still refuses 409: its charge outcome is unknown
 * and it is never auto-recharged.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-reconcile-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-reconcile-test.json');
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
let failNoteTypes = new Set();
function noteKey(tx) {
  return [tx.type, tx.taskId, tx.providerTxId || '', tx.agentId || '', tx.bidId || ''].join('|');
}
require.cache[require.resolve('./payment-providers')] = {
  exports: {
    paymentRegistry: {
      get: () => ({
        charge: async (userId, amount, meta) => {
          charges.push({ userId, amount, meta });
          return { transactionId: 'tx-reconcile-' + charges.length, status: 'succeeded' };
        },
      }),
    },
  },
};
require.cache[require.resolve('./billing-service')] = {
  exports: {
    getUser: () => ({ tier: 'pro' }),
    getTier: () => ({ name: 'pro', maxTaskCost: 10000 }),
    // Mirrors the real ledger-note law: idempotent per
    // (type, taskId, providerTxId/agentId/bidId).
    addTransaction: (tx) => {
      if (failNoteTypes.has(tx.type)) throw new Error('ledger unavailable');
      if (!ledger.some((e) => noteKey(e) === noteKey(tx))) ledger.push(tx);
    },
  },
};
require.cache[require.resolve('./agent-engine')] = { exports: { TOOLS: { fetch_price: { execute: async () => ({ price: 42 }) } } } };

const express = require('express');
const router = require('./task-marketplace-routes');
let resolveTaskCompleteState = null;
try {
  ({ resolveTaskCompleteState } = require('./lib/task-complete-state'));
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
function storedTask(id) {
  return JSON.parse(fs.readFileSync(tasksFile, 'utf8')).tasks.find((t) => t.id === id);
}
function notesFor(id, type) {
  return ledger.filter((e) => e.taskId === id && e.type === type);
}
async function executedTask() {
  const created = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, tools: ['fetch_price'] } });
  assert.strictEqual(created.status, 200);
  const id = created.json.task.id;
  assert.strictEqual((await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 3 } })).status, 200);
  const bidId = storedTask(id).bids[0].bidId;
  assert.strictEqual((await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } })).status, 200);
  assert.strictEqual((await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} })).status, 200);
  return id;
}

test('payment-note failure after charge leaves a resumable claim; retry finishes without re-charging', async () => {
  const id = await executedTask();
  failNoteTypes = new Set(['task_payment']);
  const first = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(first.status, 503);
  assert.ok(first.json.transactionId);
  assert.strictEqual(storedTask(id).status, 'completing');
  assert.strictEqual(storedTask(id).transactionId, first.json.transactionId);
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
  assert.strictEqual(notesFor(id, 'task_payment').length, 0);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 0);

  failNoteTypes = new Set();
  const retry = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(retry.status, 200);
  assert.strictEqual(retry.json.payment.transactionId, first.json.transactionId);
  assert.strictEqual(retry.json.payment.amount, 3);
  assert.strictEqual(storedTask(id).status, 'completed');
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
  assert.strictEqual(notesFor(id, 'task_payment').length, 1);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 1);
  assert.strictEqual(notesFor(id, 'task_earnings')[0].amount, 2.7);
});

test('earnings-note failure after charge resumes without duplicating the payment note', async () => {
  const id = await executedTask();
  failNoteTypes = new Set(['task_earnings']);
  const first = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(first.status, 503);
  assert.strictEqual(storedTask(id).status, 'completing');
  assert.strictEqual(notesFor(id, 'task_payment').length, 1);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 0);

  failNoteTypes = new Set();
  const retry = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(retry.status, 200);
  assert.strictEqual(storedTask(id).status, 'completed');
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
  assert.strictEqual(notesFor(id, 'task_payment').length, 1);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 1);
});

test('completing with no recorded transaction refuses 409 and never charges', async () => {
  const id = await executedTask();
  const db = JSON.parse(fs.readFileSync(tasksFile, 'utf8'));
  db.tasks.find((t) => t.id === id).status = 'completing';
  fs.writeFileSync(tasksFile, JSON.stringify(db));
  const r = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(r.status, 409);
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 0);
  assert.strictEqual(storedTask(id).status, 'completing');
});

test('completed task refuses 409 and never charges again', async () => {
  const id = await executedTask();
  failNoteTypes = new Set();
  assert.strictEqual((await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} })).status, 200);
  const again = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(again.status, 409);
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
});

test('complete-state lib modes', () => {
  assert.ok(resolveTaskCompleteState, 'lib/task-complete-state exists');
  assert.deepStrictEqual(resolveTaskCompleteState({ status: 'executing' }), { ok: true, mode: 'fresh' });
  assert.deepStrictEqual(
    resolveTaskCompleteState({ status: 'completing', transactionId: 'tx-1' }),
    { ok: true, mode: 'resume', transactionId: 'tx-1' },
  );
  assert.strictEqual(resolveTaskCompleteState({ status: 'completing', transactionId: null }).status, 409);
  assert.strictEqual(resolveTaskCompleteState({ status: 'completing' }).status, 409);
  assert.strictEqual(resolveTaskCompleteState({ status: 'completed', transactionId: 'tx-1' }).status, 409);
  assert.strictEqual(resolveTaskCompleteState({ status: 'completing', transactionId: '' }).status, 409);
  assert.strictEqual(resolveTaskCompleteState(null).status, 409);
});
