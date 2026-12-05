'use strict';
/**
 * Task marketplace execution pin (G1 money/trust, 2026-11-27).
 *
 * Execute recorded `success: true` with the output string
 * "Executed tools: ..." without invoking any tool — the
 * agent-engine call was a commented-out TODO — and completion
 * then charged the creator and credited the agent for work
 * that never ran. Law under test: a successful result is
 * recorded only when every tool the task names actually ran
 * through the engine registry and returned; an unknown tool,
 * an empty tool list, or malformed tool params refuse before
 * anything is recorded; a tool that throws records a failed
 * result with no executor stamp, so completion can never pay
 * for it.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-execute-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-execute-test.json');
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
            return { status: 'succeeded', transactionId: 'tx-execute-' + charges.length };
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

const toolCalls = [];
require.cache[require.resolve('./agent-engine')] = {
  exports: {
    TOOLS: {
      fetch_price: {
        execute: async (params) => {
          toolCalls.push({ tool: 'fetch_price', params });
          return { price: 42, symbol: params && params.symbol };
        },
      },
      explode: {
        execute: async () => {
          toolCalls.push({ tool: 'explode', params: {} });
          throw new Error('tool blew up');
        },
      },
    },
  },
};

const express = require('express');
const router = require('./task-marketplace-routes');
let executionLib = null;
try {
  executionLib = require('./lib/task-execution');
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
function chargesFor(id) {
  return charges.filter((c) => c.meta.taskId === id).length;
}
async function acceptedTask(body = {}) {
  const created = await call('POST', '/tasks', { user: 'alice', body: { title: 'run it', cost: 5, tools: ['fetch_price'], provider: 'alpha', ...body } });
  assert.strictEqual(created.status, 200);
  const id = created.json.task.id;
  assert.strictEqual((await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 3 } })).status, 200);
  const bidId = storedTask(id).bids[0].bidId;
  assert.strictEqual((await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } })).status, 200);
  return id;
}

test('execute runs the named engine tool and records its real output', async () => {
  const id = await acceptedTask();
  const before = toolCalls.length;
  const r = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: { toolParams: { fetch_price: { symbol: 'SOL' } } } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(toolCalls.length, before + 1, 'the named tool actually ran');
  assert.deepStrictEqual(toolCalls[toolCalls.length - 1], { tool: 'fetch_price', params: { symbol: 'SOL' } });
  const stored = storedTask(id);
  assert.strictEqual(stored.result.success, true);
  assert.deepStrictEqual(stored.result.toolOutputs, { fetch_price: { price: 42, symbol: 'SOL' } });
  assert.strictEqual(stored.executedBy, 'bob');
});

// Create now refuses unexecutable tool lists (tools law,
// 2026-11-27), so the execute-time refusals are exercised on
// legacy stored records: a valid accepted task whose stored
// tool list is rewritten the way a pre-law record could read.
function rewriteStoredTools(id, tools) {
  const db = JSON.parse(fs.readFileSync(tasksFile, 'utf8'));
  db.tasks.find((t) => t.id === id).tools = tools;
  fs.writeFileSync(tasksFile, JSON.stringify(db));
}

test('execute with an unknown tool refuses and records nothing', async () => {
  const id = await acceptedTask();
  rewriteStoredTools(id, ['no_such_tool']);
  const r = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} });
  assert.strictEqual(r.status, 422);
  const stored = storedTask(id);
  assert.strictEqual(stored.result, null);
  assert.strictEqual(stored.executedBy, null);
  assert.strictEqual(stored.status, 'executing');
});

test('execute with no tools named refuses and records nothing', async () => {
  const id = await acceptedTask();
  rewriteStoredTools(id, []);
  const r = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} });
  assert.strictEqual(r.status, 422);
  assert.strictEqual(storedTask(id).result, null);
  assert.strictEqual(storedTask(id).executedBy, null);
});

test('malformed tool params refuse before any tool runs', async () => {
  const id = await acceptedTask();
  const before = toolCalls.length;
  const bad = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: { toolParams: ['fetch_price'] } });
  assert.strictEqual(bad.status, 400);
  const badEntry = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: { toolParams: { fetch_price: 'SOL' } } });
  assert.strictEqual(badEntry.status, 400);
  assert.strictEqual(toolCalls.length, before, 'no tool ran on refused params');
  assert.strictEqual(storedTask(id).result, null);
});

test('a tool that throws records failure and completion never charges', async () => {
  const id = await acceptedTask({ tools: ['explode'] });
  const r = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: {} });
  assert.strictEqual(r.status, 200);
  const stored = storedTask(id);
  assert.strictEqual(stored.result.success, false);
  assert.strictEqual(stored.result.failedTool, 'explode');
  assert.strictEqual(stored.executedBy, null);
  const done = await call('POST', `/tasks/${id}/complete`, { user: 'alice', body: {} });
  assert.notStrictEqual(done.status, 200);
  assert.strictEqual(chargesFor(id), 0, 'failed work is never charged');
  assert.strictEqual(storedTask(id).status, 'executing');
});

test('execution lib fails closed without an engine registry', async () => {
  assert.ok(executionLib, 'lib/task-execution exists');
  const plan = executionLib.planTaskExecution({ tools: ['fetch_price'] }, null);
  assert.strictEqual(plan.ok, false);
  assert.strictEqual(plan.status, 503);
  const badParams = executionLib.validateToolParams({ fetch_price: 'SOL' }, ['fetch_price']);
  assert.strictEqual(badParams.ok, false);
  assert.strictEqual(badParams.status, 400);
});
