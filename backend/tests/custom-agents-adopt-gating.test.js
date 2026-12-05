/* G1 SEV-4 adoption residual regression: POST /api/agents/custom/:id/adopt.
 * Pre-fix, a signed-out-created ('local') agent was orphaned: anon -> 401 and
 * any signed-in user -> 403 on PUT/DELETE, with no adopt route at all
 * (live-proven on port 8975, receipt sev4-band-probe-receipt-2026-11-22.md).
 * node --test backend/tests/custom-agents-adopt-gating.test.js < /dev/null
 * (node:test — jest/supertest are not installed in this worktree.)
 * Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * Rules under test:
 *   adopt — signed-in only (anon -> 401); unknown id -> 404; owner exactly
 *   'local' -> 200, owner re-stamped to the caller's uid; ANY other owner
 *   (another user's, the caller's own, or ownerless legacy) -> 403.
 *   After adoption the existing strict PUT/DELETE apply to the adopter, so
 *   DELETE-after-adopt -> 200. A second user adopting an already-adopted
 *   record -> 403. Other owners' records stay 403 on adopt/PUT/DELETE.
 *
 * The router runs in a CHILD process (custom-agents-gating-server.js):
 * requiring api-proxy-routes in-process leaves a never-settling promise
 * behind that makes `node --test` report the file as cancelled even when
 * every test passes.
 *
 * SAFETY: the router reads/writes the REAL backend/data/custom_agents.json
 * (no env override exists). This file captures its exact bytes before the
 * run and restores them in after() if anything changed, then asserts the
 * md5 matches — the suite must leave the file byte-identical. NOTE: booting
 * the router also rewrites two other tracked runtime files
 * (backend/data/demo-limit.json day rollover, backend/data/webhooks.json
 * retry counters); that is inherent to booting api-proxy-routes, not to
 * this test — restore them with `git checkout --` if a run dirties them. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const FILE = path.join(__dirname, '..', 'data', 'custom_agents.json');
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG_BYTES = fs.readFileSync(FILE);
const ORIG_MD5 = md5(ORIG_BYTES);

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'custom-agents-gating-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 30000);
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
  // Restore the real file byte-for-byte if the run changed it at all.
  if (!fs.readFileSync(FILE).equals(ORIG_BYTES)) fs.writeFileSync(FILE, ORIG_BYTES);
  assert.equal(md5(fs.readFileSync(FILE)), ORIG_MD5, 'custom_agents.json must be byte-identical after the run');
});

// Raw http: agent:false + Connection: close, so every request socket ends
// deterministically.
function call(method, url, body, uid) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const headers = { 'Content-Type': 'application/json', 'Connection': 'close' };
    if (uid) headers['x-user-id'] = uid;
    const u = new URL(base + url);
    const req = http.request(
      { host: u.hostname, port: Number(u.port), path: u.pathname, method, agent: false, headers },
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

async function seedLocalAgent(name) {
  const created = await call('POST', '/api/agents/custom', { name, systemPrompt: 'orphan-prompt' });
  assert.equal(created.status, 200);
  assert.equal(created.body.agent.owner, 'local');
  return created.body.agent.id;
}
async function seedVictimAgent(name) {
  const created = await call('POST', '/api/agents/custom', { name, systemPrompt: 'victim-secret-prompt' }, 'victim');
  assert.equal(created.status, 200);
  assert.equal(created.body.agent.owner, 'victim');
  return created.body.agent.id;
}
async function ownerOf(id, uid) {
  const mine = await call('GET', '/api/agents/custom', null, uid);
  const rec = (mine.body.agents || []).find((a) => a.id === id);
  return rec ? rec.owner : null;
}
async function removeAs(id, uid) {
  const del = await call('DELETE', '/api/agents/custom/' + encodeURIComponent(id), null, uid);
  assert.equal(del.status, 200, 'cleanup DELETE as owner must succeed');
  assert.equal(del.body.removed, 1);
}
// A 'local' record cannot be DELETE'd directly; adopt it first, then delete.
async function removeLocalAs(id, uid) {
  const adopted = await call('POST', '/api/agents/custom/' + encodeURIComponent(id) + '/adopt', null, uid);
  assert.equal(adopted.status, 200, 'cleanup adopt must succeed');
  await removeAs(id, uid);
}

test('adopt happy path: anon-created local agent re-stamps to the adopter', async () => {
  const id = await seedLocalAgent('ADOPT_HAPPY');
  try {
    const r = await call('POST', '/api/agents/custom/' + id + '/adopt', null, 'alice');
    assert.equal(r.status, 200);
    assert.equal(r.body.success, true);
    assert.equal(r.body.agent.owner, 'alice');
    assert.equal(r.body.agent.id, id);
    assert.equal(await ownerOf(id, 'alice'), 'alice');
  } finally { await removeAs(id, 'alice'); }
});

test('adopt non-local (other owner) -> 403 and the record is untouched', async () => {
  const id = await seedVictimAgent('ADOPT_VICTIM');
  try {
    const r = await call('POST', '/api/agents/custom/' + id + '/adopt', null, 'alice');
    assert.equal(r.status, 403);
    assert.equal(await ownerOf(id, 'victim'), 'victim');
  } finally { await removeAs(id, 'victim'); }
});

test('adopt anon -> 401 and the record stays local', async () => {
  const id = await seedLocalAgent('ADOPT_ANON');
  try {
    const r = await call('POST', '/api/agents/custom/' + id + '/adopt');
    assert.equal(r.status, 401);
    // Still 'local': nobody lists it, and adopting as alice proves it.
    const adopted = await call('POST', '/api/agents/custom/' + id + '/adopt', null, 'alice');
    assert.equal(adopted.status, 200);
    assert.equal(adopted.body.agent.owner, 'alice');
  } finally { await removeAs(id, 'alice'); }
});

test('delete-after-adopt works: adopter can DELETE the adopted record', async () => {
  const id = await seedLocalAgent('ADOPT_DEL');
  const adopted = await call('POST', '/api/agents/custom/' + id + '/adopt', null, 'alice');
  assert.equal(adopted.status, 200);
  const del = await call('DELETE', '/api/agents/custom/' + id, null, 'alice');
  assert.equal(del.status, 200);
  assert.equal(del.body.removed, 1);
  assert.equal(await ownerOf(id, 'alice'), null);
});

test('other-owner records still 403 on adopt, PUT and DELETE', async () => {
  const id = await seedVictimAgent('ADOPT_OTHER');
  try {
    assert.equal((await call('POST', '/api/agents/custom/' + id + '/adopt', null, 'alice')).status, 403);
    assert.equal((await call('PUT', '/api/agents/custom/' + id, { systemPrompt: 'PWNED' }, 'alice')).status, 403);
    assert.equal((await call('DELETE', '/api/agents/custom/' + id, null, 'alice')).status, 403);
    assert.equal(await ownerOf(id, 'victim'), 'victim');
  } finally { await removeAs(id, 'victim'); }
});

test('second-user adopt of an already-adopted record -> 403', async () => {
  const id = await seedLocalAgent('ADOPT_SECOND');
  try {
    const first = await call('POST', '/api/agents/custom/' + id + '/adopt', null, 'alice');
    assert.equal(first.status, 200);
    const second = await call('POST', '/api/agents/custom/' + id + '/adopt', null, 'bob');
    assert.equal(second.status, 403);
    assert.equal(await ownerOf(id, 'alice'), 'alice');
  } finally { await removeAs(id, 'alice'); }
});

test('adopt unknown id -> 404', async () => {
  const r = await call('POST', '/api/agents/custom/agent_does_not_exist/adopt', null, 'alice');
  assert.equal(r.status, 404);
});
