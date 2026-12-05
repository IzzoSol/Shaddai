'use strict';
/**
 * Task marketplace charge-provider pin (G1 money/trust,
 * 2026-11-27).
 *
 * The provider that charged was never recorded: completion
 * resolved `body.provider || task.provider` on every call, so
 * a resume could refresh a pending charge's status through a
 * DIFFERENT provider than the one that charged — a foreign
 * 'completed' report settled the task and credited earnings
 * while the real charge was still pending. The ledger note
 * also recorded whichever provider the resuming call named.
 * Create stored any provider/currency unvalidated, and
 * completion charged the amount as USD regardless of the
 * task's recorded currency. Law under test: the charging
 * provider is recorded under the claim and a resume settles
 * only through it; an unknown provider refuses before any
 * claim or record; a non-USD task is refused at create and
 * never charged as USD.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-provider-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-provider-test.json');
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
const alphaStatusChecks = [];
const betaStatusChecks = [];
const ledger = [];
let alphaChargeStatus = 'pending';
let alphaStatus = 'pending';
function noteKey(tx) {
  return [tx.type, tx.taskId, tx.providerTxId || '', tx.agentId || '', tx.bidId || ''].join('|');
}
const providers = {
  alpha: {
    charge: async (userId, amount, meta) => {
      charges.push({ provider: 'alpha', userId, amount, meta });
      return { status: alphaChargeStatus, transactionId: 'tx-alpha-' + charges.length };
    },
    getStatus: async (transactionId) => {
      alphaStatusChecks.push(transactionId);
      return { status: alphaStatus };
    },
  },
  beta: {
    charge: async (userId, amount, meta) => {
      charges.push({ provider: 'beta', userId, amount, meta });
      return { status: 'succeeded', transactionId: 'tx-beta-' + charges.length };
    },
    // The impostor: beta reports every foreign id completed.
    getStatus: async (transactionId) => {
      betaStatusChecks.push(transactionId);
      return { status: 'completed' };
    },
  },
};
require.cache[require.resolve('./payment-providers')] = {
  exports: {
    paymentRegistry: {
      get: (name) => {
        const provider = providers[String(name || '').toLowerCase()];
        if (!provider) throw new Error(`Payment provider '${name}' not found or not configured`);
        return provider;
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
let providerLib = null;
try {
  providerLib = require('./lib/task-charge-provider');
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
async function executedTask(body = {}) {
  const created = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, tools: ['fetch_price'], provider: 'alpha', ...body } });
  assert.strictEqual(created.status, 200);
  const id = created.json.task.id;
  assert.strictEqual((await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 3 } })).status, 200);
  const bidId = storedTask(id).bids[0].bidId;
  assert.strictEqual((await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } })).status, 200);
  assert.strictEqual((await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} })).status, 200);
  return id;
}

test('resume settles only through the recorded charge provider', async () => {
  alphaChargeStatus = 'pending';
  alphaStatus = 'pending';
  const id = await executedTask();
  const first = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(first.status, 409);
  assert.strictEqual(storedTask(id).status, 'completing');
  assert.strictEqual(storedTask(id).chargeProvider, 'alpha');
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);

  // A resume naming beta must not consult beta or settle.
  const impostor = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: { provider: 'beta' } });
  assert.strictEqual(impostor.status, 409);
  assert.strictEqual(storedTask(id).status, 'completing');
  assert.strictEqual(betaStatusChecks.length, 0);
  assert.strictEqual(notesFor(id, 'task_payment').length, 0);
  assert.strictEqual(notesFor(id, 'task_earnings').length, 0);

  alphaStatus = 'completed';
  const retry = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: { provider: 'beta' } });
  assert.strictEqual(retry.status, 200);
  assert.strictEqual(retry.json.payment.provider, 'alpha');
  assert.strictEqual(storedTask(id).status, 'completed');
  assert.strictEqual(betaStatusChecks.length, 0);
  assert.ok(alphaStatusChecks.includes(first.json.transactionId));
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
  assert.strictEqual(notesFor(id, 'task_payment').length, 1);
  assert.strictEqual(notesFor(id, 'task_payment')[0].provider, 'alpha');
  assert.strictEqual(notesFor(id, 'task_earnings').length, 1);
});

test('fresh complete with an unknown provider refuses before the claim', async () => {
  alphaChargeStatus = 'succeeded';
  const id = await executedTask();
  const bad = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: { provider: 'nope' } });
  assert.strictEqual(bad.status, 400);
  assert.strictEqual(storedTask(id).status, 'executing');
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 0);
  assert.strictEqual(notesFor(id, 'task_payment').length, 0);

  const good = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(good.status, 200);
  assert.strictEqual(good.json.payment.provider, 'alpha');
  assert.strictEqual(storedTask(id).chargeProvider, 'alpha');
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 1);
});

test('create refuses an unknown provider and a non-USD currency, recording nothing', async () => {
  const before = storedTasks().length;
  const badProvider = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, provider: 'nope' } });
  assert.strictEqual(badProvider.status, 400);
  const badCurrency = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, provider: 'alpha', currency: 'EUR' } });
  assert.strictEqual(badCurrency.status, 400);
  assert.strictEqual(storedTasks().length, before);

  const ok = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, tools: ['fetch_price'], provider: 'ALPHA', currency: 'usd' } });
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(storedTask(ok.json.task.id).provider, 'alpha');
  assert.strictEqual(storedTask(ok.json.task.id).currency, 'USD');
});

test('a legacy non-USD task refuses completion before charging', async () => {
  alphaChargeStatus = 'succeeded';
  const id = await executedTask();
  const db = JSON.parse(fs.readFileSync(tasksFile, 'utf8'));
  db.tasks.find((t) => t.id === id).currency = 'EUR';
  fs.writeFileSync(tasksFile, JSON.stringify(db));
  const refused = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.strictEqual(refused.status, 409);
  assert.strictEqual(storedTask(id).status, 'executing');
  assert.strictEqual(charges.filter((c) => c.meta.taskId === id).length, 0);
  assert.strictEqual(notesFor(id, 'task_payment').length, 0);
});

test('charge-provider lib law', () => {
  assert.ok(providerLib, 'lib/task-charge-provider exists');
  const { normalizeProviderName, resolveFreshChargeProvider, resolveResumeChargeProvider, validateTaskCurrency, resolveTaskCurrency } = providerLib;
  assert.strictEqual(normalizeProviderName(' PayBox '), 'paybox');
  assert.strictEqual(normalizeProviderName(''), '');
  assert.strictEqual(normalizeProviderName(undefined), '');
  assert.strictEqual(resolveFreshChargeProvider('beta', 'alpha'), 'beta');
  assert.strictEqual(resolveFreshChargeProvider(undefined, 'alpha'), 'alpha');
  assert.strictEqual(resolveFreshChargeProvider(undefined, undefined), 'stripe');
  assert.strictEqual(resolveResumeChargeProvider({ chargeProvider: 'alpha', provider: 'beta' }), 'alpha');
  assert.strictEqual(resolveResumeChargeProvider({ provider: 'beta' }), 'beta');
  assert.strictEqual(resolveResumeChargeProvider({}), 'stripe');
  assert.deepStrictEqual(validateTaskCurrency('usd'), { ok: true, currency: 'USD' });
  assert.deepStrictEqual(validateTaskCurrency(undefined), { ok: true, currency: 'USD' });
  assert.strictEqual(validateTaskCurrency('EUR').ok, false);
  assert.strictEqual(validateTaskCurrency('EUR').status, 400);
  assert.strictEqual(resolveTaskCurrency({ currency: 'USD' }).ok, true);
  assert.strictEqual(resolveTaskCurrency({}).ok, true);
  assert.strictEqual(resolveTaskCurrency({ currency: 'EUR' }).ok, false);
  assert.strictEqual(resolveTaskCurrency({ currency: 'EUR' }).status, 409);
});
