/* G1 SEV-4 band fix — S5 subgroup (A2, appoint, W3/W4). Live-probed vulnerable
 * anon (port 8975, deployed posture) — see receipt:
 * goals/.../hidden_files/sev4-band-probe-receipt-2026-11-22.md
 *   A2    POST /api/admin/revoke anon 200 with caller-supplied by:'owner'
 *         (revoked `friend`) -> signed-in only, `by` derived from the verified
 *         session identity, body `by` ignored; master ADMIN_TOKEN header path
 *         preserved. No dashboard/server caller (census 2026-11-22).
 *   APPT  POST /api/admin/appoint anon 200 (first live probe this run) ->
 *         same gate as revoke.
 *   W3/W4 POST /api/helius/webhook anon 200, empty body + forged event, no
 *         auth at all -> authHeader compare. Helius does NOT sign payloads
 *         (Helius Webhooks FAQ, docs.helius.dev): the only auth is the
 *         optional authHeader echoed verbatim as the Authorization header.
 *         HELIUS_AUTH_HEADER env, whole-value constant-time compare,
 *         503 when unset, 401 on mismatch. The generic HMAC recipe is NOT
 *         Helius-documented and is deliberately NOT implemented (it would
 *         reject genuine Helius deliveries).
 *
 *   node --test backend/tests/sev4-band-s5-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The routers run in a CHILD process (sev4-band-s5-gating-server.js).
 * Signed-in = x-user-id header: the fixture runs NODE_ENV=test, where
 * softAuth honours that header (non-prod only; production ignores it and
 * requires a verified Bearer <redacted>).
 *
 * SAFETY: the routes read/write the REAL backend/data/admins.json (no env
 * override exists). This file captures its exact bytes before the run and
 * restores them in after() if anything changed, then asserts the md5s match
 * — the suite must leave the data dir byte-identical. All probe values are
 * BOGUS-PROBE-* — never real. The Helius forged-event dispatch target
 * (localhost:3000) is down in the fixture, so nothing executes. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['admins.json', 'custom_agents.json', 'api-keys.json'];
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
}
const ORIG_MD5 = {};
for (const f of FILES) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;

const TEST_AUTH_HEADER = 'Bearer s5-test-header';
const TEST_ADMIN_TOKEN = 's5-test-admin-token';

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'sev4-band-s5-gating-server.js'), [], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      REQUIRE_AUTH: '',
      HELIUS_AUTH_HEADER: TEST_AUTH_HEADER,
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
function readAdmins() {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, 'admins.json'), 'utf8')); }
  catch (_) { return null; }
}
function fileMd5(f) {
  const p = path.join(DATA, f);
  return fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
}

// ── admin appoint ────────────────────────────────────────────────────────────
test('APPT admin/appoint anon -> 401, admins file untouched', async () => {
  const r = await call('POST', '/api/admin/appoint', { world: 'shaddai', user: 's5-probe-user', by: 'owner' });
  assert.equal(r.status, 401);
  assert.equal(fileMd5('admins.json'), ORIG_MD5['admins.json']);
});

test('APPT admin/appoint signed-in non-owner with by:owner -> 403 (body by ignored)', async () => {
  const r = await call('POST', '/api/admin/appoint', { world: 'shaddai', user: 's5-probe-user', by: 'owner' }, as('alice'));
  assert.equal(r.status, 403);
  assert.equal(fileMd5('admins.json'), ORIG_MD5['admins.json']);
});

test('APPT admin/appoint owner -> 200, user added', async () => {
  const r = await call('POST', '/api/admin/appoint', { world: 'shaddai', user: 's5-probe-user' }, as('owner'));
  assert.equal(r.status, 200);
  assert.ok(readAdmins().worlds.shaddai.admins.includes('s5-probe-user'));
});

// ── admin revoke ─────────────────────────────────────────────────────────────
test('A2 admin/revoke anon -> 401, admins file untouched', async () => {
  const r = await call('POST', '/api/admin/revoke', { world: 'shaddai', user: 'friend', by: 'owner' });
  assert.equal(r.status, 401);
  assert.ok(readAdmins().worlds.shaddai.admins.includes('friend'), 'friend still admin');
});

test('A2 admin/revoke signed-in non-owner with by:owner -> 403 (body by ignored)', async () => {
  const r = await call('POST', '/api/admin/revoke', { world: 'shaddai', user: 'friend', by: 'owner' }, as('alice'));
  assert.equal(r.status, 403);
  assert.ok(readAdmins().worlds.shaddai.admins.includes('friend'), 'friend still admin');
});

test('A2 admin/revoke signed-in non-owner of probe user -> 403', async () => {
  const r = await call('POST', '/api/admin/revoke', { world: 'shaddai', user: 's5-probe-user' }, as('alice'));
  assert.equal(r.status, 403);
  assert.ok(readAdmins().worlds.shaddai.admins.includes('s5-probe-user'), 'probe user still admin');
});

test('A2 admin/revoke owner -> 200, user removed', async () => {
  const r = await call('POST', '/api/admin/revoke', { world: 'shaddai', user: 's5-probe-user' }, as('owner'));
  assert.equal(r.status, 200);
  assert.ok(!readAdmins().worlds.shaddai.admins.includes('s5-probe-user'));
});

// ── master ADMIN_TOKEN header path (preserved) ───────────────────────────────
test('ADMIN_TOKEN bogus header anon -> 401', async () => {
  const r = await call('POST', '/api/admin/appoint', { world: 'shaddai', user: 's5-token-user' }, { 'x-admin-token': 'bogus' });
  assert.equal(r.status, 401);
  assert.equal(fileMd5('admins.json'), ORIG_MD5['admins.json']);
});

test('ADMIN_TOKEN valid header anon -> 200 appoint + 200 revoke', async () => {
  const a = await call('POST', '/api/admin/appoint', { world: 'shaddai', user: 's5-token-user' }, { 'x-admin-token': TEST_ADMIN_TOKEN });
  assert.equal(a.status, 200);
  assert.ok(readAdmins().worlds.shaddai.admins.includes('s5-token-user'));
  const d = await call('POST', '/api/admin/revoke', { world: 'shaddai', user: 's5-token-user' }, { 'x-admin-token': TEST_ADMIN_TOKEN });
  assert.equal(d.status, 200);
  assert.ok(!readAdmins().worlds.shaddai.admins.includes('s5-token-user'));
});

// ── helius webhook ───────────────────────────────────────────────────────────
test('W3 helius/webhook no auth header -> 401', async () => {
  const r = await call('POST', '/api/helius/webhook', {});
  assert.equal(r.status, 401);
});

test('W3 helius/webhook wrong auth header -> 401', async () => {
  const r = await call('POST', '/api/helius/webhook', {}, { authorization: 'Bearer wrong' });
  assert.equal(r.status, 401);
});

test('W3 helius/webhook correct authHeader, empty body -> 200', async () => {
  const r = await call('POST', '/api/helius/webhook', {}, { authorization: TEST_AUTH_HEADER });
  assert.equal(r.status, 200);
});

test('W4 helius/webhook correct authHeader, forged event -> 200 ack (async dispatch to down localhost:3000)', async () => {
  const r = await call('POST', '/api/helius/webhook', [{ transaction: { meta: { tokenTransfers: [{ fromUserAccount: 'BOGUS1', toUserAccount: 'BOGUS2', mint: 'BOGUSMINT', tokenAmount: 1 }] } } }], { authorization: TEST_AUTH_HEADER });
  assert.equal(r.status, 200);
});

test('W3 helius auth middleware: HELIUS_AUTH_HEADER unset -> 503 (fail closed, unit)', async () => {
  const saved = process.env.HELIUS_AUTH_HEADER;
  delete process.env.HELIUS_AUTH_HEADER;
  try {
    const { heliusWebhookAuth } = require('../helius-webhook');
    let status = null;
    let nextCalled = false;
    const res = {
      status: (s) => { status = s; return res; },
      json: () => res,
    };
    heliusWebhookAuth({ headers: { authorization: TEST_AUTH_HEADER } }, res, () => { nextCalled = true; });
    assert.equal(status, 503);
    assert.equal(nextCalled, false);
  } finally {
    if (saved === undefined) delete process.env.HELIUS_AUTH_HEADER;
    else process.env.HELIUS_AUTH_HEADER = saved;
  }
});
