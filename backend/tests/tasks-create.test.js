'use strict';
/**
 * backend/tests/tasks-create.test.js
 *
 * /tasks/create carried the same Broken #1 class the scheduler fix closed:
 * its background executor POSTed straight to the dead local Python agent
 * servers (localhost:8000-8008/chat, model tinyllama) with no fallback, so
 * every queued background task failed on the hosted deployment — and on
 * failure it wrote NO receipt, so the task vanished from history entirely.
 *
 * Cover: create → done via the Ollama fallback leg (stubbed), receipt
 * owner-stamped with backend + model; both legs dead → status failed AND a
 * receipt is still written with the error.
 *
 * Runs against a scratch data dir under os.tmpdir() (SHADDAI_DATA_DIR):
 * the router's DATA_DIR override (api-proxy-routes.js) redirects
 * active_tasks.json, task_receipts.json and scheduled_jobs.json there,
 * so the REAL backend/data files are never touched — no backup/restore,
 * and the suite stays green when the /home disk quota is exhausted (G3
 * test-hygiene fix 2 of 6, 2026-11-23). Run with NODE_PATH pointing at a
 * node_modules with express+axios
 * (e.g. ~/workspace/scratch/g1p345/node_modules).
 */
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { describe, test, before, after } = require('node:test');

let DATA_DIR = path.join(__dirname, '..', 'data');
let TASKS_FILE = path.join(DATA_DIR, 'active_tasks.json');
let RECEIPTS_FILE = path.join(DATA_DIR, 'task_receipts.json');
let JOBS_FILE = path.join(DATA_DIR, 'scheduled_jobs.json');
let tmpDataDir = null; // scratch dir under os.tmpdir(), created in before()
let stub = null;
let stubUrl = null;
let stubCalls = [];
let app = null;
let server = null;
let baseUrl = null;
let router = null;

function readTasks() { try { return JSON.parse(fs.readFileSync(TASKS_FILE, 'utf8')); } catch { return []; } }
function readReceipts() { try { return JSON.parse(fs.readFileSync(RECEIPTS_FILE, 'utf8')); } catch { return []; } }
async function waitFor(fn, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 200));
  }
}
async function createTask(agent, prompt) {
  const res = await fetch(`${baseUrl}/api/tasks/create`, {
    method: 'POST',
    headers: { 'x-user-id': 'u1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ agent, payload: { prompt } }),
  });
  assert.strictEqual(res.status, 200, 'create returns 200');
  const body = await res.json();
  assert.strictEqual(body.success, true);
  assert.ok(body.task_id);
  return body.task_id;
}

before(async () => {
  // Scratch data dir on /tmp (outside the /home disk quota): the router
  // reads SHADDAI_DATA_DIR at require time, so set it BEFORE requiring
  // the router below, and point this file's paths at the same dir.
  tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shaddai-test-data-'));
  process.env.SHADDAI_DATA_DIR = tmpDataDir;
  DATA_DIR = tmpDataDir;
  TASKS_FILE = path.join(DATA_DIR, 'active_tasks.json');
  RECEIPTS_FILE = path.join(DATA_DIR, 'task_receipts.json');
  JOBS_FILE = path.join(DATA_DIR, 'scheduled_jobs.json');

  // Stub Ollama leg: echoes the prompt back so we can prove the task ran there.
  stub = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let parsed = {};
      try { parsed = JSON.parse(body); } catch {}
      stubCalls.push({ url: req.url, model: parsed.model, prompt: parsed.messages?.[0]?.content || '' });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: { content: `STUB-OLLAMA[${parsed.messages?.[0]?.content || ''}]` } }));
    });
  });
  await new Promise((r) => stub.listen(0, '127.0.0.1', r));
  stubUrl = `http://127.0.0.1:${stub.address().port}`;

  fs.writeFileSync(TASKS_FILE, JSON.stringify([], null, 2));
  fs.writeFileSync(RECEIPTS_FILE, JSON.stringify([], null, 2));
  fs.writeFileSync(JOBS_FILE, JSON.stringify([], null, 2)); // timer has nothing to fire

  process.env.REQUIRE_AUTH = 'true';
  process.env.OLLAMA_API_URL = stubUrl;
  delete process.env.OLLAMA_MODEL; // default llama3.2:1b must reach the stub

  router = require('../api-proxy-routes');
  try { router._scheduledJobs.stopTimer(); } catch {}
  const express = require('express');
  app = express();
  app.use(express.json());
  app.use('/api', router);
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  try { router._scheduledJobs.stopTimer(); } catch {}
  if (server) await new Promise((r) => server.close(r));
  if (stub) await new Promise((r) => stub.close(r));
  delete process.env.REQUIRE_AUTH;
  delete process.env.OLLAMA_API_URL;
  // Nothing real was touched (all writes went to the scratch dir); drop
  // the env override and remove the scratch dir.
  delete process.env.SHADDAI_DATA_DIR;
  if (tmpDataDir) fs.rmSync(tmpDataDir, { recursive: true, force: true });
});

describe('/api/tasks/create fallback', () => {
  test('dead agent server falls back to stub Ollama; task done, receipt owner-stamped', async () => {
    stubCalls = [];
    const taskId = await createTask('zerox', 'tasks-create probe one');
    const task = await waitFor(() => readTasks().find((t) => t.task_id === taskId && t.status === 'done'));
    assert.match(task.result, /STUB-OLLAMA\[tasks-create probe one\]/, 'result came from the Ollama leg');
    assert.strictEqual(task.backend, 'ollama');
    assert.ok(task.completed, 'completed stamped');
    assert.strictEqual(stubCalls.length, 1);
    assert.strictEqual(stubCalls[0].model, 'llama3.2:1b');
    const receipt = readReceipts().find((r) => r.task_id === taskId);
    assert.ok(receipt, 'receipt written');
    assert.strictEqual(receipt.owner, 'u1', 'receipt is owner-stamped');
    assert.strictEqual(receipt.backend, 'ollama');
    assert.strictEqual(receipt.model, 'llama3.2:1b');
    assert.match(receipt.result, /STUB-OLLAMA\[tasks-create probe one\]/);
    const status = await (await fetch(`${baseUrl}/api/tasks/${taskId}/status`, { headers: { 'x-user-id': 'u1' } })).json();
    assert.strictEqual(status.status, 'done');
  });

  test('both legs dead: task fails AND a receipt with the error is still written', async () => {
    // Kill the Ollama stub so both legs are dead (agent server was never up).
    await new Promise((r) => stub.close(r));
    const taskId = await createTask('oracle', 'tasks-create probe two');
    const task = await waitFor(() => readTasks().find((t) => t.task_id === taskId && t.status === 'failed'));
    assert.ok(task.error, 'error recorded on the task');
    assert.match(task.error, /ollama/, 'error names the Ollama leg');
    assert.ok(task.completed, 'completed stamped even on failure');
    const receipt = readReceipts().find((r) => r.task_id === taskId);
    assert.ok(receipt, 'receipt written even on failure (old code wrote none)');
    assert.strictEqual(receipt.owner, 'u1');
    assert.match(receipt.result, /\[Error:/);
  });
});
