'use strict';
/**
 * Task marketplace charge-settlement pin (G1 money/trust,
 * 2026-11-27).
 *
 * Completion treated any non-throwing provider charge as paid:
 * it wrote the payment + earnings ledger notes and marked the
 * task completed. Every real provider returns a non-final
 * status first (PayBox 'pending' with a redirect, Robinhood
 * 'pending_authorization', Cash App 'pending' unless COMPLETED),
 * so an unapproved charge still completed the task and credited
 * earnings. Law under test: only a settled charge (settled
 * status + recorded transactionId) writes notes and completes;
 * a failed-status charge releases the claim with 402 and no
 * notes; a pending/unknown charge keeps the 'completing' claim
 * with 409 and no notes, and a later complete resumes only when
 * the recorded (or provider-refreshed) status is settled —
 * never by charging again.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-charge-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-charge-test.json');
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
const statusChecks = [];
const ledger = [];
let nextCharge = { status: 'succeeded', withId: true };
let providerStatus = 'pending';
function noteKey(tx) {
  return [tx.type, tx.taskId, tx.providerTxId || '', tx.agentId || '', tx.bidId || ''].join('|');
}
require.cache[require.resolve('./payment-providers')] = {
  exports: {
    paymentRegistry: {
      get: () => ({
        charge: async (userId, amount, meta) => {
          charges.push({ userId, amount, meta });
          const out = { status: nextCharge.status };
          if (nextCharge.withId) out.transactionId = 'tx-charge-' + charges.length;
          return out;
        },
        getStatus: async (transactionId) => {
          statusChecks.push(transactionId);
          // Mirrors providers whose status report omits the id:
          // the recorded id must carry the settlement.
          return { status: providerStatus };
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
      if (!ledger.some((e) => noteKey(e) === noteKey(tx))) ledger.push(tx);
    },
  },
};
require.cache[require.resolve('./agent-engine')] = { exports: { TOOLS: { fetch_price: { execute: async () => ({ price: 42 }) } } } };

const express = require('express');
const router = require('./task-marketplace-routes');
let classifyChargeResult = null;
let resolveResumeCharge = null;
try {
  ({ classifyChargeResult, resolveResumeCharge } = require('./lib/task-charge-state'));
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

test('pending charge records no notes and does not complete; provider-confirmed retry finishes without re-charging', async () => {
  const id = await executedTask();
  nextCharge = { status: 'pending', withId: true };
  providerStatus = 'pending';
  const first = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(first.status, 409);
  assert.ok(first.json.transactionId);
  assert.strictEqual(storedTask(id).status, 'completing');
  assert.strictEqual(storedTask(id).transactionId, first.json.transactionId);
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
  assert.strictEqual(notesFor(id, 'task_payment').length, 0);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 0);

  const stillPending = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(stillPending.status, 409);
  assert.strictEqual(storedTask(id).status, 'completing');
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
  assert.strictEqual(notesFor(id, 'task_payment').length, 0);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 0);

  providerStatus = 'completed';
  const retry = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(retry.status, 200);
  assert.strictEqual(retry.json.payment.transactionId, first.json.transactionId);
  assert.strictEqual(retry.json.payment.amount, 3);
  assert.strictEqual(storedTask(id).status, 'completed');
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
  assert.ok(statusChecks.includes(first.json.transactionId));
  assert.strictEqual(notesFor(id, 'task_payment').length, 1);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 1);
  assert.strictEqual(notesFor(id, 'task_earnings')[0].amount, 2.7);
});

test('failed-status charge releases the claim with 402 and no notes; settled retry completes', async () => {
  const id = await executedTask();
  nextCharge = { status: 'declined', withId: true };
  const first = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(first.status, 402);
  assert.strictEqual(storedTask(id).status, 'executing');
  assert.strictEqual(notesFor(id, 'task_payment').length, 0);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 0);

  nextCharge = { status: 'succeeded', withId: true };
  const retry = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(retry.status, 200);
  assert.strictEqual(storedTask(id).status, 'completed');
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 2);
  assert.strictEqual(notesFor(id, 'task_payment').length, 1);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 1);
});

test('settled status without a transactionId never completes or records notes', async () => {
  const id = await executedTask();
  nextCharge = { status: 'succeeded', withId: false };
  const first = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(first.status, 409);
  assert.strictEqual(storedTask(id).status, 'completing');
  assert.strictEqual(notesFor(id, 'task_payment').length, 0);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 0);
  const retry = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(retry.status, 409);
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
});

test('charge-state lib classification', () => {
  assert.ok(classifyChargeResult, 'lib/task-charge-state exists');
  assert.deepStrictEqual(
    classifyChargeResult({ status: 'succeeded', transactionId: 'tx-1' }),
    { kind: 'settled', status: 'succeeded', transactionId: 'tx-1' },
  );
  assert.strictEqual(classifyChargeResult({ status: 'COMPLETED', transactionId: 'tx-1' }).kind, 'settled');
  assert.strictEqual(classifyChargeResult({ status: 'confirmed', transactionId: 'tx-1' }).kind, 'settled');
  assert.strictEqual(classifyChargeResult({ status: 'pending', transactionId: 'tx-1' }).kind, 'pending');
  assert.strictEqual(classifyChargeResult({ status: 'pending_authorization', transactionId: 'tx-1' }).kind, 'pending');
  assert.strictEqual(classifyChargeResult({ status: 'declined', transactionId: 'tx-1' }).kind, 'failed');
  assert.strictEqual(classifyChargeResult({ status: 'failed', transactionId: 'tx-1' }).kind, 'failed');
  assert.strictEqual(classifyChargeResult({ status: 'succeeded' }).kind, 'pending');
  assert.strictEqual(classifyChargeResult({ status: 'succeeded', transactionId: '' }).kind, 'pending');
  assert.strictEqual(classifyChargeResult(null).kind, 'pending');
  assert.strictEqual(classifyChargeResult({}).kind, 'pending');
  assert.deepStrictEqual(
    resolveResumeCharge({ chargeStatus: 'succeeded' }),
    { ok: true, kind: 'settled', status: 'succeeded' },
  );
  assert.strictEqual(resolveResumeCharge({ chargeStatus: 'pending' }).status, 409);
  assert.strictEqual(resolveResumeCharge({ chargeStatus: 'declined' }).status, 409);
  assert.strictEqual(resolveResumeCharge({}).status, 409);
});
