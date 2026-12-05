'use strict';
/**
 * Task marketplace create-time tools contract pin (G1
 * money/trust, 2026-11-27).
 *
 * Create stored any `tools` value verbatim (`Array.isArray ?
 * tools : []`): unknown tool names, empty lists, duplicates,
 * and non-string entries were all recorded behind 200, so a
 * task that could never execute could still collect bids, be
 * accepted, and record an escrow note — money committed to
 * work the engine cannot run, discovered only at execute.
 * Create also had no way for the creator to state the tool
 * parameters that define the work: execute took toolParams
 * from the executor's body, so the agent chose the inputs it
 * was paid to run.
 *
 * Law under test: create records a task only when it names
 * at least one tool the engine registry can run (malformed
 * lists 400, unknown tools 422, no registry 503 — nothing
 * recorded); creator-supplied toolParams are validated and
 * stored, and execute runs the creator's stored params, not
 * the executor's. Tasks without stored params keep the
 * legacy executor-params path. Stored params never appear
 * in a public task view.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');

const scratchDir = path.join(os.homedir(), 'workspace', 'scratch', 'task-tools-2026-11-27', 'suite-data');
fs.mkdirSync(scratchDir, { recursive: true });
const tasksFile = path.join(scratchDir, 'tasks-tools-test.json');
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

require.cache[require.resolve('./payment-providers')] = {
  exports: {
    paymentRegistry: {
      get: (name) => {
        if (String(name || '').toLowerCase() !== 'alpha') {
          throw new Error(`Payment provider '${name}' not found or not configured`);
        }
        return {
          charge: async () => ({ status: 'succeeded', transactionId: 'tx-tools-1' }),
        };
      },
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
    },
  },
};

const express = require('express');
const router = require('./task-marketplace-routes');
let contractLib = null;
try {
  contractLib = require('./lib/task-tools-contract');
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
async function acceptedTask(body = {}) {
  const created = await call('POST', '/tasks', { user: 'alice', body: { title: 'run it', cost: 5, tools: ['fetch_price'], provider: 'alpha', ...body } });
  assert.strictEqual(created.status, 200);
  const id = created.json.task.id;
  assert.strictEqual((await call('POST', `/tasks/${id}/bid`, { user: 'bob', body: { agentId: 'bob-agent', bidAmount: 3 } })).status, 200);
  const bidId = storedTask(id).bids[0].bidId;
  assert.strictEqual((await call('POST', `/tasks/${id}/accept`, { user: 'alice', body: { bidId } })).status, 200);
  return id;
}

test('create refuses an unknown tool and records nothing', async () => {
  const before = readTasks().length;
  const r = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, tools: ['no_such_tool'], provider: 'alpha' } });
  assert.strictEqual(r.status, 422);
  assert.strictEqual(readTasks().length, before, 'unexecutable task is never recorded');
});

test('create refuses malformed tool lists and records nothing', async () => {
  const before = readTasks().length;
  for (const tools of [[], 'fetch_price', [42], [''], ['fetch_price', 'fetch_price']]) {
    const r = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, tools, provider: 'alpha' } });
    assert.strictEqual(r.status, 400, `tools=${JSON.stringify(tools)} refuses 400`);
  }
  const omitted = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, provider: 'alpha' } });
  assert.strictEqual(omitted.status, 400, 'omitted tools refuses 400');
  assert.strictEqual(readTasks().length, before, 'no malformed task is recorded');
});

test('create refuses malformed creator toolParams and records nothing', async () => {
  const before = readTasks().length;
  const bad = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, tools: ['fetch_price'], toolParams: ['fetch_price'], provider: 'alpha' } });
  assert.strictEqual(bad.status, 400);
  const badEntry = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, tools: ['fetch_price'], toolParams: { fetch_price: 'SOL' }, provider: 'alpha' } });
  assert.strictEqual(badEntry.status, 400);
  assert.strictEqual(readTasks().length, before);
});

test('execute runs the creator-stored params, not the executor body params', async () => {
  const id = await acceptedTask({ toolParams: { fetch_price: { symbol: 'BTC' } } });
  assert.deepStrictEqual(storedTask(id).toolParams, { fetch_price: { symbol: 'BTC' } });
  const before = toolCalls.length;
  const r = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: { toolParams: { fetch_price: { symbol: 'DOGE' } } } });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(toolCalls.length, before + 1);
  assert.deepStrictEqual(toolCalls[toolCalls.length - 1], { tool: 'fetch_price', params: { symbol: 'BTC' } }, 'the work the creator specified is the work that ran');
  assert.deepStrictEqual(storedTask(id).result.toolOutputs, { fetch_price: { price: 42, symbol: 'BTC' } });
});

test('tasks without stored params keep the executor-params path', async () => {
  const id = await acceptedTask();
  assert.strictEqual(storedTask(id).toolParams, null);
  const r = await call('POST', `/tasks/${id}/execute`, { user: 'bob', body: { toolParams: { fetch_price: { symbol: 'SOL' } } } });
  assert.strictEqual(r.status, 200);
  assert.deepStrictEqual(storedTask(id).result.toolOutputs, { fetch_price: { price: 42, symbol: 'SOL' } });
});

test('stored params never appear in a public task view', async () => {
  const created = await call('POST', '/tasks', { user: 'alice', body: { title: 't', cost: 5, tools: ['fetch_price'], toolParams: { fetch_price: { symbol: 'BTC' } }, provider: 'alpha' } });
  assert.strictEqual(created.status, 200);
  assert.strictEqual(created.json.task.toolParams, undefined, 'create response carries no params');
  const view = await call('GET', `/tasks/${created.json.task.id}`, {});
  assert.strictEqual(view.status, 200);
  assert.strictEqual(view.json.task.toolParams, undefined, 'public view carries no params');
});

test('contract lib fails closed without an engine registry', async () => {
  assert.ok(contractLib, 'lib/task-tools-contract exists');
  const noRegistry = contractLib.validateTaskTools(['fetch_price'], null);
  assert.strictEqual(noRegistry.ok, false);
  assert.strictEqual(noRegistry.status, 503);
  const unknown = contractLib.validateTaskTools(['nope'], { fetch_price: { execute: async () => ({}) } });
  assert.strictEqual(unknown.ok, false);
  assert.strictEqual(unknown.status, 422);
  const good = contractLib.validateTaskTools(['fetch_price'], { fetch_price: { execute: async () => ({}) } });
  assert.strictEqual(good.ok, true);
  assert.deepStrictEqual(good.tools, ['fetch_price']);
});
