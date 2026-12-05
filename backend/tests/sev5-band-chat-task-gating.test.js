/* G1 SEV-5(b) fix — subgroup (ii) chat/task acceptors.
 * Live-probed vulnerable anon (port 8975, deployed posture) — see receipt:
 * goals/.../hidden_files/sev5-probe-receipt-2026-11-22.md §5/§8
 *   POST /api/aura/chat      anon 200 {"ok":true,"cached":false}
 *   POST /api/aura/task      anon 200 {"ok":true,"cached":false}
 *   POST /api/council/analyze anon 200, created run council_<ts> (persisted)
 *   GET  /api/council/runs  anon 200 (full run list)
 * Fix: all four behind _requireSignedIn (verified session, never anon
 * 'local'). The dashboard calls them through the AUTH SHIM (index.html),
 * which attaches the token when signed in — signed-in flows keep working;
 * signed-out dashboard use 401s (recorded deviation, SEV-4 precedent).
 * Adjacent fix, same file/class: POST /api/aura/record let anon plant cache
 * entries under the shared 'local' scope — same gate. Council runs are a
 * shared global list (no owner field): any signed-in user sees all runs;
 * recorded as a limitation, not a hole at this band.
 *
 *   node --test backend/tests/sev5-band-chat-task-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The routers run in a CHILD process (sev5-band-chat-task-gating-server.js).
 * Signed-in = x-user-id header: the fixture runs NODE_ENV=test, where
 * softAuth honours that header (non-prod only; production ignores it and
 * requires a verified Bearer <redacted>).
 *
 * SAFETY: the routes read/write the REAL backend/data files (no env override
 * exists): aura-audit.jsonl (one line per route() call), aura-cache.json,
 * aura-stats.json, council_analyses.json, task_receipts.json. This file
 * captures each file's exact bytes (or absence) before the run and restores
 * them in after() if anything changed, then asserts the md5s match — the
 * suite must leave the data dir byte-identical. All probe values are
 * BOGUS-PROBE-* — never real. The council analyze background loop keeps
 * writing for ~1-2s after its 200 (agent ports down, fast ECONNREFUSED);
 * after() waits, restores twice, then asserts. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['aura-audit.jsonl', 'aura-cache.json', 'aura-stats.json',
  'council_analyses.json', 'task_receipts.json', 'custom_agents.json', 'api-keys.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const f of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;

function restore() {
  for (const f of FILES) {
    const p = path.join(DATA, f);
    if (ORIG[f] === null) { try { fs.unlinkSync(p); } catch (_) {} }
    else fs.writeFileSync(p, ORIG[f]);
  }
}

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'sev5-band-chat-task-gating-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 120000);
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
  await new Promise((r) => setTimeout(r, 3000)); // let the council background loop finish its fast-failing calls
  restore();
  await new Promise((r) => setTimeout(r, 1000));
  restore();
  for (const f of FILES) {
    const p = path.join(DATA, f);
    const now = fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
    assert.equal(now, ORIG_MD5[f], f + ' must be byte-identical after the run');
  }
});

function call(method, url, body, extraHeaders) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const headers = { 'Content-Type': 'application/json', 'Connection': 'close', ...(extraHeaders || {}) };
    if (data) headers['Content-Length'] = Buffer.byteLength(data);
    const u = new URL(base + url);
    const req = http.request(
      { host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, agent: false, headers },
      (res) => {
        let chunks = '';
        res.on('data', (c) => { chunks += c; });
        res.on('end', () => {
          let parsed = {};
          try { parsed = JSON.parse(chunks || '{}'); } catch { parsed = {}; }
          resolve({ status: res.statusCode, body: parsed, text: chunks });
        });
      });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const as = (uid) => ({ 'x-user-id': uid });
const BOGUS_MSG = [{ role: 'user', content: 'sev5-bogus-probe-message' }];

// ── aura/chat ────────────────────────────────────────────────────────────────
test('CHAT aura/chat anon -> 401', async () => {
  const r = await call('POST', '/api/aura/chat', { messages: BOGUS_MSG });
  assert.equal(r.status, 401);
});

test('CHAT aura/chat signed-in -> 200 cached:false (bogus prompt, no hit)', async () => {
  const r = await call('POST', '/api/aura/chat', { messages: BOGUS_MSG }, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.cached, false);
});

// ── aura/task ────────────────────────────────────────────────────────────────
test('TASK aura/task anon -> 401', async () => {
  const r = await call('POST', '/api/aura/task', { task: 'sev5-bogus-probe-task' });
  assert.equal(r.status, 401);
});

test('TASK aura/task signed-in -> 200 cached:false', async () => {
  const r = await call('POST', '/api/aura/task', { task: 'sev5-bogus-probe-task' }, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.cached, false);
});

// ── aura/record (adjacent) ───────────────────────────────────────────────────
test('RECORD aura/record anon -> 401 (no planting under shared local scope)', async () => {
  const r = await call('POST', '/api/aura/record', { prompt: 'sev5-bogus-probe', answer: 'sev5-bogus-answer' });
  assert.equal(r.status, 401);
});

// ── council/analyze ──────────────────────────────────────────────────────────
test('COUNCIL council/analyze anon -> 401, no run persisted', async () => {
  const before = fs.readFileSync(path.join(DATA, 'council_analyses.json'), 'utf8');
  const r = await call('POST', '/api/council/analyze', { ticker: 'NVDA', provider: 'ollama-agents', model: 'tinyllama' });
  assert.equal(r.status, 401);
  assert.equal(fs.readFileSync(path.join(DATA, 'council_analyses.json'), 'utf8'), before);
});

test('COUNCIL council/analyze signed-in -> 200 with run_id (bogus ticker, agents down)', async () => {
  const r = await call('POST', '/api/council/analyze', { ticker: 'NVDA', provider: 'ollama-agents', model: 'tinyllama' }, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.success, true);
  assert.match(r.body.run_id, /^council_/);
});

// ── council/runs ─────────────────────────────────────────────────────────────
test('RUNS council/runs anon -> 401', async () => {
  const r = await call('GET', '/api/council/runs');
  assert.equal(r.status, 401);
});

test('RUNS council/runs signed-in -> 200', async () => {
  const r = await call('GET', '/api/council/runs', null, as('alice'));
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.runs));
});
