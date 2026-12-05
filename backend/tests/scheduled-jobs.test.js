'use strict';
/**
 * backend/tests/scheduled-jobs.test.js
 *
 * Scheduler defect (WORKFLOW_INVENTORY.md Broken #1): the scheduled-job
 * executor POSTed every step to the dead local Python agent servers
 * (localhost:8000-8008) with no fallback, and no timer ever checked
 * triggers — the one stored job sat at lastRun null, runCount 0.
 *
 * Cover: due logic, step fallback to the Ollama leg (stubbed), the manual
 * run route end to end, the 60 s tick firing due owned jobs only, and
 * ownerless legacy jobs never firing.
 *
 * Runs against a scratch data dir under os.tmpdir() (SHADDAI_DATA_DIR):
 * the router's DATA_DIR override (api-proxy-routes.js) redirects
 * scheduled_jobs.json, task_receipts.json and customers.json there, so
 * the REAL backend/data files are never touched — no backup/restore, and
 * the suite stays green when the /home disk quota is exhausted (G3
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
let JOBS_FILE = path.join(DATA_DIR, 'scheduled_jobs.json');
let RECEIPTS_FILE = path.join(DATA_DIR, 'task_receipts.json');
let CUSTOMERS_FILE = path.join(DATA_DIR, 'customers.json');
let tmpDataDir = null; // scratch dir under os.tmpdir(), created in before()
let stub = null;
let stubUrl = null;
let stubCalls = [];
let app = null;
let server = null;
let baseUrl = null;
let router = null;

const NOW = Date.now();
const isoAgo = (ms) => new Date(NOW - ms).toISOString();
const HOUR = 3600000;
const DAY = 86400000;

function readJobs() { return JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8')); }
function readReceipts() { try { return JSON.parse(fs.readFileSync(RECEIPTS_FILE, 'utf8')); } catch { return []; } }
async function waitFor(fn, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error('timed out waiting for condition');
    await new Promise((r) => setTimeout(r, 200));
  }
}

before(async () => {
  // Scratch data dir on /tmp (outside the /home disk quota): the router
  // reads SHADDAI_DATA_DIR at require time, so set it BEFORE requiring
  // the router below, and point this file's paths at the same dir.
  tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shaddai-test-data-'));
  process.env.SHADDAI_DATA_DIR = tmpDataDir;
  DATA_DIR = tmpDataDir;
  JOBS_FILE = path.join(DATA_DIR, 'scheduled_jobs.json');
  RECEIPTS_FILE = path.join(DATA_DIR, 'task_receipts.json');
  CUSTOMERS_FILE = path.join(DATA_DIR, 'customers.json');
  // Seed a Pro customer for the sync-gate tests (tier 'pro' carries the
  // 'scheduling' flag in lib/tiers.js). Minimal record: no email /
  // stripeCustomerId, so the at-rest decrypt pass is a no-op. An unknown
  // userId reads as 'free' (tierOfUser fallback), so no free seed needed.
  // Seeded into the scratch dir, not the real data dir.
  const customers = {};
  customers.u_sync_pro = { tier: 'pro' };
  fs.writeFileSync(CUSTOMERS_FILE, JSON.stringify(customers, null, 2));

  // Stub Ollama leg: echoes the prompt back so we can prove the step ran there.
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

  // Seed jobs BEFORE requiring the router (it loads them at require time).
  const seed = [
    { id: 'job_test', userId: 'u1', name: 'Test Job', trigger: 'hourly', steps: [
      { agent: 'zerox', prompt: 'stub prompt one' },
      { agent: 'oracle', prompt: 'stub prompt two {step1}' },
    ], output: 'inbox', enabled: true, created: new Date().toISOString(), lastRun: null, runCount: 0 },
    { id: 'job_legacy', name: 'Weekly Security Audit', trigger: 'weekly', steps: [
      { agent: 'pikadon', prompt: 'legacy prompt' },
    ], output: 'inbox', enabled: true, created: '2026-07-03T00:00:00.000Z', lastRun: null, runCount: 0 },
    { id: 'job_tick', userId: 'u1', name: 'Tick Job', trigger: 'hourly', steps: [
      { agent: 'turtle', prompt: 'tick prompt' },
    ], output: 'inbox', enabled: true, created: new Date().toISOString(), lastRun: null, runCount: 0 },
  ];
  fs.writeFileSync(JOBS_FILE, JSON.stringify(seed, null, 2));
  fs.writeFileSync(RECEIPTS_FILE, JSON.stringify([], null, 2));

  process.env.REQUIRE_AUTH = 'true';
  process.env.OLLAMA_API_URL = stubUrl;
  delete process.env.OLLAMA_MODEL; // default llama3.2:1b must reach the stub

  router = require('../api-proxy-routes');
  router._scheduledJobs.stopTimer(); // drive the tick manually in tests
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

describe('scheduled-job due logic', () => {
  test('never-run owned job is due; disabled / ownerless / fresh are not', () => {
    const due = router._scheduledJobs.due;
    assert.strictEqual(due({ userId: 'u1', trigger: 'hourly' }, NOW), true);
    assert.strictEqual(due({ userId: 'u1', trigger: 'hourly', enabled: false }, NOW), false);
    assert.strictEqual(due({ trigger: 'hourly' }, NOW), false, 'ownerless legacy job never fires on the timer');
    assert.strictEqual(due({ userId: 'u1', trigger: 'hourly', lastRun: isoAgo(30 * 60000) }, NOW), false);
    assert.strictEqual(due({ userId: 'u1', trigger: 'hourly', lastRun: isoAgo(61 * 60000) }, NOW), true);
    assert.strictEqual(due({ userId: 'u1', trigger: 'daily', lastRun: isoAgo(23 * HOUR) }, NOW), false);
    assert.strictEqual(due({ userId: 'u1', trigger: 'daily', lastRun: isoAgo(25 * HOUR) }, NOW), true);
    assert.strictEqual(due({ userId: 'u1', trigger: 'bogus', lastRun: isoAgo(23 * HOUR) }, NOW), false, 'unknown trigger defaults to daily');
    assert.strictEqual(due({ userId: 'u1', trigger: 'bogus', lastRun: isoAgo(25 * HOUR) }, NOW), true);
    assert.strictEqual(due({ userId: 'u1', trigger: 'hourly', lastRun: 'not-a-date' }, NOW), true);
  });
});

describe('scheduled-step fallback to the Ollama leg', () => {
  test('dead agent server falls back to stub Ollama with the default model', async () => {
    stubCalls = [];
    const out = await router._scheduledJobs.runStep('zerox', 'hello fallback');
    assert.strictEqual(out.backend, 'ollama');
    assert.match(out.text, /STUB-OLLAMA\[hello fallback\]/);
    assert.strictEqual(stubCalls.length, 1);
    assert.strictEqual(stubCalls[0].model, 'llama3.2:1b');
  });
});

describe('manual run route', () => {
  test('owner run returns 200, receipt carries real stub text, runCount stamps', async () => {
    const res = await fetch(`${baseUrl}/api/jobs/scheduled/job_test/run`, {
      method: 'POST', headers: { 'x-user-id': 'u1', 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.success, true);
    const receipt = await waitFor(() => readReceipts().find((r) => r.task_id === body.task_id));
    assert.match(receipt.result, /STUB-OLLAMA\[stub prompt one\]/, 'step 1 ran on the Ollama leg');
    assert.match(receipt.result, /STUB-OLLAMA\[stub prompt two STUB-OLLAMA\[stub prompt one\]\]/, 'step 2 got {step1} substitution');
    assert.strictEqual(receipt.owner, 'u1', 'receipt is owner-stamped');
    assert.deepStrictEqual(receipt.backends, ['ollama', 'ollama']);
    const job = readJobs().find((j) => j.id === 'job_test');
    assert.ok(job.lastRun, 'lastRun stamped');
    assert.strictEqual(job.runCount, 1);
  });

  test('non-owner run is 404 (does not confirm the job exists for them)', async () => {
    const res = await fetch(`${baseUrl}/api/jobs/scheduled/job_test/run`, {
      method: 'POST', headers: { 'x-user-id': 'u2', 'Content-Type': 'application/json' }, body: '{}',
    });
    assert.strictEqual(res.status, 404);
  });
});

describe('60 s tick', () => {
  test('tick fires the due owned job and never the ownerless legacy job', async () => {
    await router._scheduledJobs.tick(Date.now());
    const tickReceipt = readReceipts().find((r) => r.task === '[SCHEDULED] Tick Job');
    assert.ok(tickReceipt, 'tick job receipt written');
    assert.match(tickReceipt.result, /STUB-OLLAMA\[tick prompt\]/);
    const jobs = readJobs();
    const tickJob = jobs.find((j) => j.id === 'job_tick');
    assert.ok(tickJob.lastRun, 'tick job lastRun stamped');
    assert.strictEqual(tickJob.runCount, 1);
    const legacy = jobs.find((j) => j.id === 'job_legacy');
    assert.strictEqual(legacy.lastRun, null, 'legacy ownerless job untouched by the tick');
    assert.strictEqual(legacy.runCount, 0);
    assert.strictEqual(readReceipts().find((r) => r.task === '[SCHEDULED] Weekly Security Audit'), undefined);
  });

  test('timer start/stop hooks work', () => {
    const t = router._scheduledJobs.startTimer();
    assert.ok(t, 'timer starts');
    router._scheduledJobs.stopTimer();
    const t2 = router._scheduledJobs.startTimer();
    assert.ok(t2, 'timer restarts after stop');
    router._scheduledJobs.stopTimer();
  });
});

describe('POST /api/jobs/scheduled — synced job fires on the server timer', () => {
  // The POST contract itself (gate, create, lastRun, list, delete) lives in
  // the canonical suite backend/tests/job-server-sync.test.js (8/8). This
  // one test is the piece that suite cannot cover without the Ollama stub
  // this file already runs: a synced job fires on the server 60 s timer,
  // and a fresh sync (lastRun inside its interval) does not re-fire.
  const PRO = 'u_sync_pro';
  const postJob = (uid, body) => fetch(`${baseUrl}/api/jobs/scheduled`, {
    method: 'POST',
    headers: { ...(uid ? { 'x-user-id': uid } : {}), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  test('server tick fires the synced due job with real stub text; fresh sync does not refire', async () => {
    const fresh = await postJob(PRO, {
      name: 'Sync Chain', trigger: 'daily',
      steps: [{ agent: 'zerox', prompt: 'sync prompt' }],
      output: 'inbox', lastRun: isoAgo(1 * HOUR),
    });
    assert.strictEqual(fresh.status, 200);
    const res = await postJob(PRO, {
      name: 'Synced Due Job', trigger: 'daily',
      steps: [{ agent: 'turtle', prompt: 'synced tick prompt' }],
      lastRun: isoAgo(25 * HOUR),
    });
    assert.strictEqual(res.status, 200);
    await router._scheduledJobs.tick(Date.now());
    const dueReceipt = readReceipts().find((r) => r.task === '[SCHEDULED] Synced Due Job');
    assert.ok(dueReceipt, 'synced due job receipt written by the server tick');
    assert.match(dueReceipt.result, /STUB-OLLAMA\[synced tick prompt\]/);
    const jobs = readJobs();
    const dueJob = jobs.find((j) => j.name === 'Synced Due Job');
    assert.strictEqual(dueJob.runCount, 1);
    assert.ok(dueJob.lastRun, 'synced job lastRun stamped');
    const freshJob = jobs.find((j) => j.name === 'Sync Chain');
    assert.strictEqual(freshJob.runCount, 0, 'fresh sync (lastRun 1h ago, daily) did not refire');
    assert.strictEqual(readReceipts().find((r) => r.task === '[SCHEDULED] Sync Chain'), undefined);
  });
});
