/* G1 SEV-5(b) fix — subgroup (i) admin reads.
 * Live-probed vulnerable anon (port 8975, deployed posture) — see receipt:
 * goals/.../hidden_files/sev5-probe-receipt-2026-11-22.md §5/§8
 *   GET /api/admin/check   anon 200 (owner/isOwner/isAdmin for any user)
 *   GET /api/admin/list   anon 200 (owner:"owner", admins:["friend"])
 *   GET /api/admin/whoami anon 200 {ok:true,isAdmin:false}
 * Fix: check/list behind _requireAdminReader (master x-admin-token, or a
 * signed-in session whose identity is owner/admin of the queried world;
 * anon 401, signed-in non-admin 403); whoami behind _requireSignedIn (any
 * verified session may ask about itself; anon 401). No dashboard/server
 * caller for check/list (census 2026-11-22); whoami is called by
 * public/admin-panel.js + public/index.html with auth headers, so signed-in
 * flows keep working.
 *
 *   node --test backend/tests/sev5-band-admin-reads-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The router runs in a CHILD process (sev5-band-admin-reads-gating-server.js).
 * Signed-in = x-user-id header: the fixture runs NODE_ENV=test, where
 * softAuth honours that header (non-prod only; production ignores it and
 * requires a verified Bearer <redacted>).
 *
 * SAFETY: the routes read the REAL backend/data/admins.json (no env override
 * exists). This file captures its exact bytes before the run and restores them
 * in after() if anything changed, then asserts the md5 matches — the suite
 * must leave the data dir byte-identical. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['admins.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const f of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;

const TEST_ADMIN_TOKEN = 'sev5-test-admin-token';

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'sev5-band-admin-reads-gating-server.js'), [], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      REQUIRE_AUTH: '',
      ADMIN_TOKEN: TEST_ADMIN_TOKEN,
    },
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
  await new Promise((r) => setTimeout(r, 500));
  for (const f of FILES) {
    const p = path.join(DATA, f);
    if (ORIG[f] === null) { try { fs.unlinkSync(p); } catch (_) {} }
    else if (!fs.existsSync(p) || !fs.readFileSync(p).equals(ORIG[f])) fs.writeFileSync(p, ORIG[f]);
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

// ── admin/check ──────────────────────────────────────────────────────────────
test('CHECK admin/check anon -> 401', async () => {
  const r = await call('GET', '/api/admin/check?world=shaddai&user=friend');
  assert.equal(r.status, 401);
});

test('CHECK admin/check signed-in non-admin -> 403', async () => {
  const r = await call('GET', '/api/admin/check?world=shaddai&user=friend', null, as('alice'));
  assert.equal(r.status, 403);
});

test('CHECK admin/check owner -> 200, owner + membership correct', async () => {
  const r = await call('GET', '/api/admin/check?world=shaddai&user=friend', null, as('owner'));
  assert.equal(r.status, 200);
  assert.equal(r.body.owner, 'owner');
  assert.equal(r.body.isAdmin, true);
  assert.equal(r.body.canManage, true);
});

test('CHECK admin/check admin (friend) -> 200', async () => {
  const r = await call('GET', '/api/admin/check?world=shaddai&user=alice', null, as('friend'));
  assert.equal(r.status, 200);
  assert.equal(r.body.isAdmin, false);
});

// ── admin/list ───────────────────────────────────────────────────────────────
test('LIST admin/list anon -> 401', async () => {
  const r = await call('GET', '/api/admin/list?world=shaddai');
  assert.equal(r.status, 401);
});

test('LIST admin/list signed-in non-admin -> 403', async () => {
  const r = await call('GET', '/api/admin/list?world=shaddai', null, as('alice'));
  assert.equal(r.status, 403);
});

test('LIST admin/list owner -> 200, admins revealed', async () => {
  const r = await call('GET', '/api/admin/list?world=shaddai', null, as('owner'));
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.admins, ['friend']);
});

test('LIST admin/list master token anon -> 200', async () => {
  const r = await call('GET', '/api/admin/list?world=shaddai', null, { 'x-admin-token': TEST_ADMIN_TOKEN });
  assert.equal(r.status, 200);
});

test('LIST admin/list bogus master token anon -> 401', async () => {
  const r = await call('GET', '/api/admin/list?world=shaddai', null, { 'x-admin-token': 'bogus' });
  assert.equal(r.status, 401);
});

// ── admin/whoami ─────────────────────────────────────────────────────────────
test('WHOAMI admin/whoami anon -> 401', async () => {
  const r = await call('GET', '/api/admin/whoami');
  assert.equal(r.status, 401);
});

test('WHOAMI admin/whoami signed-in non-admin -> 200 isAdmin:false', async () => {
  const r = await call('GET', '/api/admin/whoami', null, as('alice'));
  assert.equal(r.status, 200);
  assert.equal(r.body.isAdmin, false);
});

test('WHOAMI admin/whoami master token anon -> 200 isAdmin:true', async () => {
  const r = await call('GET', '/api/admin/whoami', null, { 'x-shaddai-admin': TEST_ADMIN_TOKEN });
  assert.equal(r.status, 200);
  assert.equal(r.body.isAdmin, true);
});
