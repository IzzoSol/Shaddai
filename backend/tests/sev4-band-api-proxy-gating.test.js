/* G1 SEV-4 band fix — api-proxy subgroup (A3, A4, A4d, A6, A28, A29 + adjacent
 * workflows DELETE). Live-probed vulnerable anon (port 8975, deployed posture)
 * — see receipt: goals/.../hidden_files/sev4-band-probe-receipt-2026-11-22.md
 *   A3  POST /api/session/create   anon 200 (minted session as 'victim'/'pro')
 *       -> signed-in only; userId forced to the verified identity; tier is
 *       never caller-set (new sessions start 'free'; upgrade is the separate
 *       billing flow). No dashboard caller (caller census 2026-11-22).
 *   A4  POST /api/webhooks         anon 200 (registered a webhook) -> signed-in
 *       only, webhook stamped owner=uid. A4d DELETE /api/webhooks/:id anon 200
 *       -> signed-in + owner-only (ownerless pre-fix entries stay deletable
 *       by any signed-in user so legacy webhooks are not orphaned).
 *   A6  POST /api/webhook/trigger  anon 200 (bogus secret also 200 — the body
 *       `secret` was never checked) -> signed-in OR a body secret matching a
 *       registered webhook's `secret` (constant-time compare). Dashboard Test
 *       Ping signed-out now 401s (recorded deviation); signed-in ping works.
 *   A28 POST /api/workflows/create anon 200 (persisted a workflow) -> signed-in
 *       only, workflow stamped owner/createdBy=uid. Adjacent DELETE
 *       /api/workflows/:id was anon-delete-any (live-proven this run, anon 200
 *       deleting a real id) -> same gate + ownership rule as webhooks delete.
 *   A29 POST /api/tasks/create     anon 200 (queued a task for BOGUSAGENT) ->
 *       signed-in only, task stamped owner=uid. Dashboard Content Studio calls
 *       it with no explicit auth header, but the AUTH SHIM attaches the token
 *       when signed in, so signed-in flows keep working.
 *
 *   node --test backend/tests/sev4-band-api-proxy-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The router runs in a CHILD process (sev4-band-api-proxy-gating-server.js).
 * Signed-in = x-user-id header: the fixture runs NODE_ENV=test, where
 * softAuth honours that header (non-prod only; production ignores it and
 * requires a verified Bearer <redacted>).
 *
 * SAFETY: the router reads/writes the REAL backend/data files (no env
 * override exists): sessions.json, webhooks.json, webhook_log.json,
 * workflows.json, active_tasks.json, task_receipts.json (+ demo-limit.json,
 * custom_agents.json untouched). This file captures each file's exact bytes
 * (or absence) before the run and restores them in after() if anything
 * changed, then asserts the md5s match — the suite must leave the data dir
 * byte-identical. All probe values are BOGUS-PROBE-* — never real. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['sessions.json', 'webhooks.json', 'webhook_log.json', 'workflows.json',
  'active_tasks.json', 'task_receipts.json', 'demo-limit.json', 'custom_agents.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const f of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'sev4-band-api-proxy-gating-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 60000);
    child.stdout.on('data', (d) => {
      const m = String(d).match(/READY (\d+)/);
      if (m) { clearTimeout(to); resolve(Number(m[1])); }
    });
    child.on('exit', (code) => { clearTimeout(to); reject(new Error('fixture exited early with ' + code + '; stderr: ' + err.slice(-2000))); });
  });
  base = 'http://127.0.0.1:' + port;
});
test.after(async () => {
  if (child && !child.killed) child.kill('SIGKILL');
  // Give the tasks/create background setImmediate a moment to finish its
  // (failing) agent-port POST before we restore, so it cannot rewrite the
  // file after the restore.
  await new Promise((r) => setTimeout(r, 500));
  for (const f of FILES) {
    const p = path.join(DATA, f);
    if (ORIG[f] === null) { try { fs.unlinkSync(p); } catch (_) {} }
    else if (!fs.existsSync(p) || !fs.readFileSync(p).equals(ORIG[f])) fs.writeFileSync(p, ORIG[f]);
    const now = fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
    assert.equal(now, ORIG_MD5[f], f + ' must be byte-identical after the run');
  }
});

function call(method, url, body, uid) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const headers = { 'Content-Type': 'application/json', 'Connection': 'close' };
    if (data) headers['Content-Length'] = Buffer.byteLength(data);
    if (uid) headers['x-user-id'] = uid;
    const u = new URL(base + url);
    const req = http.request(
      { host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, agent: false, headers },
      (res) => {
        let chunks = '';
        res.on('data', (c) => { chunks += c; });
        res.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(chunks || '{}'); } catch { parsed = {}; }
          resolve({ status: res.statusCode, body: parsed });
        });
      });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
function readStore(f) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8')); }
  catch (_) { return null; }
}
function fileMd5(f) {
  const p = path.join(DATA, f);
  return fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
}

test('A3 session/create anon -> 401, sessions file untouched', async () => {
  const r = await call('POST', '/api/session/create', { userId: 'victim', displayName: 'SEV4-PROBE', tier: 'pro' });
  assert.equal(r.status, 401);
  assert.equal(fileMd5('sessions.json'), ORIG_MD5['sessions.json']);
});

test('A3 session/create signed-in -> 200 as own uid, tier forced free', async () => {
  const r = await call('POST', '/api/session/create', { userId: 'victim', displayName: 'SEV4-PROBE', tier: 'pro' }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.session.userId, 'alice');
  assert.equal(r.body.session.tier, 'free');
  assert.equal(r.body.session.displayName, 'SEV4-PROBE');
});

test('A4 webhooks POST anon -> 401, webhooks file untouched', async () => {
  const r = await call('POST', '/api/webhooks', { url: 'https://example.invalid/sev4-hook', events: ['*'], name: 'SEV4-PROBE' });
  assert.equal(r.status, 401);
  assert.equal(fileMd5('webhooks.json'), ORIG_MD5['webhooks.json']);
});

test('A4 webhooks POST signed-in -> 200, owner stamped', async () => {
  const r = await call('POST', '/api/webhooks', { url: 'https://example.invalid/sev4-hook', events: ['*'], name: 'SEV4-PROBE' }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.webhook.owner, 'alice');
  const file = readStore('webhooks.json') || [];
  assert.ok(file.some((w) => w.name === 'SEV4-PROBE' && w.owner === 'alice'));
});

test('A4d webhooks DELETE anon -> 401, bob -> 403, owner -> 200', async () => {
  const created = await call('POST', '/api/webhooks', { url: 'https://example.invalid/sev4-hook-del', events: ['*'], name: 'SEV4-PROBE-DEL' }, 'alice');
  assert.equal(created.status, 200);
  const id = created.body.webhook.id;
  const anon = await call('DELETE', '/api/webhooks/' + id);
  assert.equal(anon.status, 401);
  const bob = await call('DELETE', '/api/webhooks/' + id, undefined, 'bob');
  assert.equal(bob.status, 403);
  assert.ok((readStore('webhooks.json') || []).some((w) => w.id === id), 'webhook must survive anon + bob deletes');
  const owner = await call('DELETE', '/api/webhooks/' + id, undefined, 'alice');
  assert.equal(owner.status, 200);
  assert.ok(!(readStore('webhooks.json') || []).some((w) => w.id === id), 'owner delete removes it');
});

test('A6 webhook/trigger anon no secret -> 401, bogus secret -> 401, log untouched', async () => {
  const r1 = await call('POST', '/api/webhook/trigger', { workflow: 'bogus-workflow', data: { x: 1 } });
  assert.equal(r1.status, 401);
  const r2 = await call('POST', '/api/webhook/trigger', { workflow: 'bogus-workflow', secret: 'wrong-secret', data: { x: 1 } });
  assert.equal(r2.status, 401);
  assert.equal(fileMd5('webhook_log.json'), ORIG_MD5['webhook_log.json']);
});

test('A6 webhook/trigger anon with a registered webhook secret -> 200', async () => {
  const created = await call('POST', '/api/webhooks', { url: 'https://example.invalid/sev4-hook-secret', events: ['*'], name: 'SEV4-PROBE-SECRET', secret: 's2-probe-secret' }, 'alice');
  assert.equal(created.status, 200);
  const r = await call('POST', '/api/webhook/trigger', { workflow: 'bogus-workflow', secret: 's2-probe-secret', data: { x: 1 } });
  assert.equal(r.status, 200);
  const log = readStore('webhook_log.json') || [];
  assert.ok(log.some((e) => e.workflow === 'bogus-workflow'));
});

test('A6 webhook/trigger signed-in, no secret -> 200', async () => {
  const r = await call('POST', '/api/webhook/trigger', { workflow: 'bogus-workflow', trigger: 'test', data: {} }, 'alice');
  assert.equal(r.status, 200);
});

test('A28 workflows/create anon -> 401, workflows file untouched', async () => {
  const r = await call('POST', '/api/workflows/create', { name: 'SEV4 PROBE WF', steps: [{ agent: 'shaddai', task: 'bogus' }] });
  assert.equal(r.status, 401);
  assert.equal(fileMd5('workflows.json'), ORIG_MD5['workflows.json']);
});

test('A28 workflows/create signed-in -> 200, owner stamped; DELETE anon 401, bob 403, owner 200', async () => {
  const r = await call('POST', '/api/workflows/create', { name: 'SEV4 PROBE WF', steps: [{ agent: 'shaddai', task: 'bogus' }] }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.workflow.owner, 'alice');
  const id = r.body.workflow.id;
  assert.ok((readStore('workflows.json') || []).some((w) => w.id === id && w.owner === 'alice'));
  assert.equal((await call('DELETE', '/api/workflows/' + id)).status, 401);
  assert.equal((await call('DELETE', '/api/workflows/' + id, undefined, 'bob')).status, 403);
  assert.ok((readStore('workflows.json') || []).some((w) => w.id === id), 'workflow must survive anon + bob deletes');
  assert.equal((await call('DELETE', '/api/workflows/' + id, undefined, 'alice')).status, 200);
  assert.ok(!(readStore('workflows.json') || []).some((w) => w.id === id), 'owner delete removes it');
});

test('A29 tasks/create anon -> 401, tasks file untouched', async () => {
  const r = await call('POST', '/api/tasks/create', { agent: 'bogusagent', task_type: 'generic', payload: { prompt: 'SEV4-PROBE' } });
  assert.equal(r.status, 401);
  assert.equal(fileMd5('active_tasks.json'), ORIG_MD5['active_tasks.json']);
});

test('A29 tasks/create signed-in -> 200, owner stamped', async () => {
  const r = await call('POST', '/api/tasks/create', { agent: 'bogusagent', task_type: 'generic', payload: { prompt: 'SEV4-PROBE' } }, 'alice');
  assert.equal(r.status, 200);
  assert.ok(r.body.task_id);
  const tasks = readStore('active_tasks.json') || [];
  assert.ok(tasks.some((t) => t.task_id === r.body.task_id && t.owner === 'alice'));
});
