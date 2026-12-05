'use strict';
/**
 * backend/tests/council-fallback.test.js
 *
 * Council-run route (POST /api/council/analyze, provider 'ollama-agents'):
 * it POSTed every analyst + the SHADDAI verdict to the dead local Python
 * agent servers (localhost:8000-8008) with no fallback, so on the hosted
 * deployment every council run degraded to '[ERROR] connect ECONNREFUSED'
 * perspectives and a '[SHADDAI OFFLINE — manual review required]' verdict
 * — the same dead-localhost class as the scheduler defect (Broken #1).
 *
 * Cover: dead agent servers fall back to the Ollama leg (stubbed, via
 * OLLAMA_API_URL), the agent system prompt survives onto the Ollama leg,
 * provider 'ollama' now routes through _councilCallLLM to the
 * env-configured Ollama URL (it used to hardcode localhost:11434 and
 * ignore OLLAMA_API_URL), and both-legs-dead still fails honestly (no
 * hang, no fake success).
 *
 * Runs against a scratch data dir under os.tmpdir() (SHADDAI_DATA_DIR):
 * the router's DATA_DIR override (api-proxy-routes.js) redirects
 * council_analyses.json + task_receipts.json there, so the REAL
 * backend/data files are never touched — no backup/restore, and the suite
 * stays green when the /home disk quota is exhausted (G3 test-hygiene
 * fix 2 of 6, 2026-11-23). Run with NODE_PATH pointing at a
 * node_modules with express+axios (e.g. ~/workspace/shaddai-repo/node_modules).
 */
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { describe, test, before, after } = require('node:test');

let DATA_DIR = path.join(__dirname, '..', 'data');
let COUNCIL_FILE = path.join(DATA_DIR, 'council_analyses.json');
let RECEIPTS_FILE = path.join(DATA_DIR, 'task_receipts.json');
let tmpDataDir = null; // scratch dir under os.tmpdir(), created in before()
let stub = null;
let stubUrl = null;
let stubCalls = [];
let app = null;
let server = null;
let baseUrl = null;
let router = null;

function readCouncil() { return JSON.parse(fs.readFileSync(COUNCIL_FILE, 'utf8')); }
async function waitFor(fn, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 200));
  }
}
async function postAnalyze(body) {
  const res = await fetch(`${baseUrl}/api/council/analyze`, {
    method: 'POST',
    headers: { 'x-user-id': 'u1', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.strictEqual(res.status, 200);
  return res.json();
}
async function pollRun(runId) {
  return waitFor(async () => {
    const res = await fetch(`${baseUrl}/api/council/run/${runId}`, { headers: { 'x-user-id': 'u1' } });
    // 404 is the race, not a failure: the handler answers the POST before
    // it creates the run entry (quote fetch first), so poll again.
    if (res.status === 404) return null;
    assert.strictEqual(res.status, 200);
    const { run } = await res.json();
    return run.status === 'complete' ? run : null;
  });
}

before(async () => {
  // Scratch data dir on /tmp (outside the /home disk quota): the router
  // reads SHADDAI_DATA_DIR at require time, so set it BEFORE requiring
  // the router below, and point this file's paths at the same dir.
  tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shaddai-test-data-'));
  process.env.SHADDAI_DATA_DIR = tmpDataDir;
  DATA_DIR = tmpDataDir;
  COUNCIL_FILE = path.join(DATA_DIR, 'council_analyses.json');
  RECEIPTS_FILE = path.join(DATA_DIR, 'task_receipts.json');
  fs.writeFileSync(COUNCIL_FILE, JSON.stringify([], null, 2));
  fs.writeFileSync(RECEIPTS_FILE, JSON.stringify([], null, 2));

  // Stub Ollama leg: echoes system + user content so we can prove which
  // leg ran and that the agent persona survived the fallback.
  stub = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let parsed = {};
      try { parsed = JSON.parse(body); } catch {}
      const msgs = parsed.messages || [];
      const system = (msgs.find((m) => m.role === 'system') || {}).content || '';
      const user = (msgs.find((m) => m.role === 'user') || {}).content || '';
      stubCalls.push({ url: req.url, model: parsed.model, system, user });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: { content: `STUB-OLLAMA[sys:${system.slice(0, 40)}|user:${user.slice(0, 60)}]` } }));
    });
  });
  await new Promise((r) => stub.listen(0, '127.0.0.1', r));
  stubUrl = `http://127.0.0.1:${stub.address().port}`;

  process.env.REQUIRE_AUTH = 'true';
  process.env.OLLAMA_API_URL = stubUrl;
  delete process.env.OLLAMA_MODEL; // default llama3.2:1b must reach the stub

  router = require('../api-proxy-routes');
  router._scheduledJobs.stopTimer(); // no 60 s tick during tests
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
  if (server) {
    // Undici keep-alive sockets from fetch() hold server.close() open
    // forever; destroy them first or the process never exits.
    try { server.closeAllConnections(); } catch {}
    await new Promise((r) => server.close(r));
  }
  if (stub && stub.listening) {
    try { stub.closeAllConnections(); } catch {}
    await new Promise((r) => stub.close(r));
  }
  delete process.env.REQUIRE_AUTH;
  delete process.env.OLLAMA_API_URL;
  // Nothing real was touched (all writes went to the scratch dir); drop
  // the env override and remove the scratch dir.
  delete process.env.SHADDAI_DATA_DIR;
  if (tmpDataDir) fs.rmSync(tmpDataDir, { recursive: true, force: true });
});

describe('council fallback to the Ollama leg', () => {
  test('dead agent servers fall back to stub Ollama: 4 real perspectives + verdict', async () => {
    stubCalls = [];
    const { run_id } = await postAnalyze({ ticker: 'NVDA', provider: 'ollama-agents', model: 'tinyllama' });
    assert.ok(run_id, 'run_id returned');
    const run = await pollRun(run_id);
    assert.strictEqual(run.status, 'complete');
    assert.strictEqual(run.perspectives.length, 4);
    for (const p of run.perspectives) {
      assert.ok(p.response, `${p.agent} has a response`);
      assert.ok(!p.error, `${p.agent} did not error`);
      assert.doesNotMatch(p.response, /^\[ERROR\]/, `${p.agent} is not an error placeholder`);
      assert.match(p.response, /STUB-OLLAMA\[/, `${p.agent} ran on the Ollama leg`);
    }
    assert.ok(run.verdict, 'verdict present');
    assert.match(run.verdict, /STUB-OLLAMA\[/, 'verdict ran on the Ollama leg');
    assert.doesNotMatch(run.verdict, /SHADDAI OFFLINE/, 'verdict is not the offline placeholder');
    // 4 analysts + 1 verdict, all on the default Ollama model, personas kept.
    assert.strictEqual(stubCalls.length, 5);
    for (const c of stubCalls) {
      assert.strictEqual(c.model, 'llama3.2:1b');
      assert.ok(c.system.length > 0, 'agent system prompt reaches the Ollama leg');
      assert.match(c.user, /NVDA/, 'analysis is about the requested ticker');
    }
    const names = run.perspectives.map((p) => p.agent);
    assert.deepStrictEqual(names, ['ORACLE', 'ZEROX', 'NEXUS', 'PIKADON']);
  });

  test("provider 'ollama' routes through _councilCallLLM to OLLAMA_API_URL", async () => {
    // _councilCallLLM's 'ollama' branch used to hardcode localhost:11434
    // and ignore OLLAMA_API_URL, so this run errored on every leg even
    // with a live Ollama URL configured. After the fix it posts to the
    // env-configured URL — the stub here — and returns real perspectives.
    const beforeCount = stubCalls.length;
    const { run_id } = await postAnalyze({ ticker: 'SOL', provider: 'ollama', model: 'tinyllama' });
    const run = await pollRun(run_id);
    assert.strictEqual(run.status, 'complete');
    assert.strictEqual(run.perspectives.length, 4);
    for (const p of run.perspectives) {
      assert.ok(!p.error, `${p.agent} did not error via _councilCallLLM`);
      assert.doesNotMatch(p.response, /^\[ERROR\]/, `${p.agent} is not an error placeholder`);
      assert.match(p.response, /STUB-OLLAMA\[/, `${p.agent} ran on the env-configured Ollama leg`);
    }
    assert.match(run.verdict, /STUB-OLLAMA\[/, 'verdict ran on the env-configured Ollama leg');
    assert.doesNotMatch(run.verdict, /SHADDAI OFFLINE/, 'verdict is not the offline placeholder');
    // 4 analysts + 1 verdict, all on the requested model, personas kept.
    assert.strictEqual(stubCalls.length, beforeCount + 5);
    for (const c of stubCalls.slice(beforeCount)) {
      assert.strictEqual(c.model, 'tinyllama');
      assert.ok(c.system.length > 0, 'agent system prompt reaches the Ollama leg');
      assert.match(c.user, /SOL/, 'analysis is about the requested ticker');
    }
  });
});

describe('both legs dead fails honestly', () => {
  test('ollama-agents with the Ollama leg also dead: [ERROR] perspectives + offline verdict, no hang', async () => {
    // LAST test: closes the stub, so no later test can use it.
    try { stub.closeAllConnections(); } catch {}
    await new Promise((r) => stub.close(r));
    const { run_id } = await postAnalyze({ ticker: 'BTC', provider: 'ollama-agents', model: 'tinyllama' });
    const run = await pollRun(run_id);
    assert.strictEqual(run.status, 'complete');
    assert.strictEqual(run.perspectives.length, 4);
    for (const p of run.perspectives) {
      assert.strictEqual(p.error, true, `${p.agent} errored honestly`);
      assert.match(p.response, /^\[ERROR\]/);
    }
    assert.strictEqual(run.verdict, '[SHADDAI OFFLINE — manual review required]');
  });
});
