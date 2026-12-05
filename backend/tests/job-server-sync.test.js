'use strict';
/**
 * backend/tests/job-server-sync.test.js
 *
 * Builder-chain server sync (follow-up to the scheduler-defect fix,
 * WORKFLOW_INVENTORY.md Broken #1): the client now POSTs builder chains to
 * POST /api/jobs/scheduled so they fire server-side when the dashboard is
 * closed. This suite covers the server half of that contract:
 *
 *   - the Pro gate on creation (free -> 403 UPGRADE_REQUIRED, anon -> 401),
 *   - a Pro create stores the job owner-scoped with trigger/steps/lastRun,
 *   - an optional lastRun is honoured when parseable (Save & Run chains
 *     must not re-fire the minute they sync) and ignored when garbage,
 *   - validation (missing steps -> 400), owner-scoped list, and delete
 *     (non-owner 404, owner 200 and the job is gone).
 *
 * Runs against a scratch data dir under os.tmpdir() (SHADDAI_DATA_DIR):
 * the router's DATA_DIR override (api-proxy-routes.js) redirects
 * scheduled_jobs.json, task_receipts.json and customers.json there, so
 * the REAL backend/data files are never touched — no backup/restore, and
 * the suite stays green when the /home disk quota is exhausted (G3
 * test-hygiene fix 2 of 6, 2026-11-23). Run with NODE_PATH pointing at a
 * node_modules with express+axios
 * (e.g. ~/workspace/scratch/g1p345/node_modules).
 *
 * GATE RESTORED (2026-11-23, finish-shaddai run): this tree's POST
 * /jobs/scheduled now enforces the stack's G6 Pro gate
 * (backend/lib/entitlements.js copied verbatim from the stack), so the
 * free-user 403 test below applies here exactly as in the stack.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { describe, test, before, after } = require('node:test');

let DATA_DIR = path.join(__dirname, '..', 'data');
let JOBS_FILE = path.join(DATA_DIR, 'scheduled_jobs.json');
let RECEIPTS_FILE = path.join(DATA_DIR, 'task_receipts.json');
let CUSTOMERS_FILE = path.join(DATA_DIR, 'customers.json');
let tmpDataDir = null; // scratch dir under os.tmpdir(), created in before()
let app = null;
let server = null;
let baseUrl = null;
let router = null;

const PRO = 'uc_pro_funded'; // seeded pro test user in customers.json
const FREE = 'uc_free'; // seeded free test user in customers.json

function readJobs() { return JSON.parse(fs.readFileSync(JOBS_FILE, 'utf8')); }

async function postJob(userId, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (userId) headers['x-user-id'] = userId;
  const res = await fetch(`${baseUrl}/api/jobs/scheduled`, {
    method: 'POST', headers, body: JSON.stringify(body),
  });
  return { res, body: await res.json().catch(() => ({})) };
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
  // Seed the two fixture users the suite's gate tests need (tier 'pro'
  // carries 'scheduling' in lib/tiers.js; unknown ids read as 'free').
  // Minimal records: no email / stripeCustomerId, so the at-rest decrypt
  // pass is a no-op. Seeded into the scratch dir, not the real data dir.
  const customers = {};
  customers.uc_pro_funded = { tier: 'pro' };
  customers.uc_free = { tier: 'free' };
  fs.writeFileSync(CUSTOMERS_FILE, JSON.stringify(customers, null, 2));

  // Seed an empty jobs file BEFORE requiring the router (it loads at require time).
  fs.writeFileSync(JOBS_FILE, JSON.stringify([], null, 2));
  fs.writeFileSync(RECEIPTS_FILE, JSON.stringify([], null, 2));

  process.env.REQUIRE_AUTH = 'true';

  router = require('../api-proxy-routes');
  router._scheduledJobs.stopTimer(); // no background firing during tests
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
  delete process.env.REQUIRE_AUTH;
  // Nothing real was touched (all writes went to the scratch dir); drop
  // the env override and remove the scratch dir.
  delete process.env.SHADDAI_DATA_DIR;
  if (tmpDataDir) fs.rmSync(tmpDataDir, { recursive: true, force: true });
});

const STEPS = [
  { agent: 'zerox', prompt: 'sync test one' },
  { agent: 'oracle', prompt: 'sync test two {step1}' },
];

describe('POST /api/jobs/scheduled — creation gate', () => {
  test('free user is 403 UPGRADE_REQUIRED and nothing is stored', async () => {
    const { res, body } = await postJob(FREE, { name: 'Free Try', trigger: 'daily', steps: STEPS, output: 'inbox' });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(body.code, 'UPGRADE_REQUIRED');
    assert.strictEqual(body.feature, 'scheduling');
    assert.strictEqual(readJobs().length, 0, 'gated create stores nothing');
  });

  test('anonymous caller is 401', async () => {
    const { res } = await postJob(null, { name: 'Anon Try', trigger: 'daily', steps: STEPS, output: 'inbox' });
    assert.strictEqual(res.status, 401);
    assert.strictEqual(readJobs().length, 0);
  });

  test('missing steps is 400 for a Pro user', async () => {
    const { res } = await postJob(PRO, { name: 'No Steps', trigger: 'daily', steps: [], output: 'inbox' });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(readJobs().length, 0);
  });
});

describe('POST /api/jobs/scheduled — Pro create stores owner-scoped job', () => {
  let createdId = null;

  test('pro create returns 200 with an owner-scoped job, lastRun null by default', async () => {
    const { res, body } = await postJob(PRO, { name: 'Sync Job', trigger: 'daily', steps: STEPS, output: 'inbox' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(body.success, true);
    assert.ok(body.job.id.startsWith('job_'), 'server id assigned');
    assert.strictEqual(body.job.userId, PRO);
    assert.strictEqual(body.job.trigger, 'daily');
    assert.deepStrictEqual(body.job.steps, STEPS, 'steps stored verbatim');
    assert.strictEqual(body.job.lastRun, null, 'no lastRun supplied -> null (due immediately)');
    assert.strictEqual(body.job.runCount, 0);
    createdId = body.job.id;
    const stored = readJobs().find((j) => j.id === createdId);
    assert.ok(stored, 'job persisted to scheduled_jobs.json');
  });

  test('a supplied parseable lastRun is honoured (Save & Run no-refire)', async () => {
    const stamp = new Date().toISOString();
    const { res, body } = await postJob(PRO, { name: 'SaveRun Job', trigger: 'daily', steps: STEPS, output: 'inbox', lastRun: stamp });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(body.job.lastRun, stamp);
    assert.strictEqual(readJobs().find((j) => j.id === body.job.id).lastRun, stamp);
  });

  test('a garbage lastRun is ignored (null, due immediately)', async () => {
    const { res, body } = await postJob(PRO, { name: 'Bad Date Job', trigger: 'daily', steps: STEPS, output: 'inbox', lastRun: 'not-a-date' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(body.job.lastRun, null);
  });

  test('list is owner-scoped: pro sees own jobs, free sees none of them', async () => {
    const mine = await (await fetch(`${baseUrl}/api/jobs/scheduled`, { headers: { 'x-user-id': PRO } })).json();
    assert.strictEqual(mine.count, 3);
    assert.ok(mine.jobs.every((j) => j.userId === PRO));
    const theirs = await (await fetch(`${baseUrl}/api/jobs/scheduled`, { headers: { 'x-user-id': FREE } })).json();
    assert.strictEqual(theirs.count, 0, 'free user sees none of the pro jobs');
  });

  test('delete as non-owner is 404 and the job survives; delete as owner removes it', async () => {
    const no = await fetch(`${baseUrl}/api/jobs/scheduled/${createdId}`, { method: 'DELETE', headers: { 'x-user-id': FREE } });
    assert.strictEqual(no.status, 404);
    assert.ok(readJobs().find((j) => j.id === createdId), 'non-owner delete changed nothing');
    const yes = await fetch(`${baseUrl}/api/jobs/scheduled/${createdId}`, { method: 'DELETE', headers: { 'x-user-id': PRO } });
    assert.strictEqual(yes.status, 200);
    assert.strictEqual(readJobs().find((j) => j.id === createdId), undefined, 'owner delete removed the job');
  });
});
