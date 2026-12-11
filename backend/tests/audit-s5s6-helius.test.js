/* Audit A3 — S5 + S6 (Helius), slice muse/audit-s5s6-helius.
 * S5: POST/GET /api/helius/watchers|watch|unwatch accepted ANY anonymous
 * caller (no auth at all) and the watcher count was unbounded — each watcher
 * is a live polling loop + RPC traffic + agent dispatch. Fix: requireAdminUser
 * (verified ADMIN_EMAILS login OR x-shaddai-admin master token, fails closed)
 * on all three routes + MAX_WATCHERS cap (10) in lib/helius-listener.js,
 * 429 when the cap is hit.
 * S6: the webhook already carries its fix in this base (helius-webhook.js,
 * landed b4b7037d): Helius does NOT sign payloads — the only auth is the
 * authHeader echoed verbatim as the Authorization header, compared in
 * constant time, 503 when HELIUS_AUTH_HEADER is unset, 401 on mismatch.
 * These tests re-prove S6 live (the W3/W4 cases also live in
 * sev4-band-s5-gating.test.js) so this slice's evidence is self-contained.
 * The auth-guard.js:163 public exemption is NOT removed: it only exempts the
 * webhook path from *user-session* auth (softAuth) — the route-level
 * heliusWebhookAuth middleware is the webhook's gate, and removing the
 * exemption would not add any check (no softAuth is mounted on this router).
 *
 *   node --test backend/tests/audit-s5s6-helius.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The routers run in a CHILD process (audit-s5s6-helius-server.js).
 * All probe wallets are BOGUS A3PROBE-* values — never real. Watchers poll
 * on a 30 s tick against a fake HELIUS_API_KEY, so ticks fail quietly; the
 * child is SIGKILLed in after() and every watcher created here is unwatched
 * by the cap test's own cleanup. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { fork } = require('child_process');
const path = require('path');

const TEST_AUTH_HEADER = 'Bearer a3-test-header';
const TEST_ADMIN_TOKEN = 'a3-test-admin-token';
const ADMIN = { 'x-shaddai-admin': TEST_ADMIN_TOKEN };

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'audit-s5s6-helius-server.js'), [], {
    env: {
      ...process.env,
      NODE_ENV: 'test',
      REQUIRE_AUTH: '',
      HELIUS_AUTH_HEADER: TEST_AUTH_HEADER,
      ADMIN_TOKEN: TEST_ADMIN_TOKEN,
      HELIUS_API_KEY: 'a3-fake-key',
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
async function listWatchers() {
  const r = await call('GET', '/api/helius/watchers', null, ADMIN);
  assert.equal(r.status, 200, 'admin list must be 200, got ' + r.status + ': ' + r.text);
  return r.body.watchers || [];
}

// ── S5: watcher routes require admin ─────────────────────────────────────────
test('S5 watchers list anon -> 403', async () => {
  const r = await call('GET', '/api/helius/watchers');
  assert.equal(r.status, 403);
});

test('S5 watch anon -> 403 and no watcher added', async () => {
  const before = await listWatchers();
  const r = await call('POST', '/api/helius/watch', { wallet: 'A3PROBE-ANON1' });
  assert.equal(r.status, 403);
  const after = await listWatchers();
  assert.equal(after.length, before.length);
  assert.ok(!after.some((w) => w.wallet === 'A3PROBE-ANON1'), 'anon watch must not add a watcher');
});

test('S5 unwatch anon -> 403', async () => {
  const r = await call('POST', '/api/helius/unwatch', { wallet: 'A3PROBE-ANON1' });
  assert.equal(r.status, 403);
});

test('S5 watch wrong admin header -> 403', async () => {
  const r = await call('POST', '/api/helius/watch', { wallet: 'A3PROBE-WRONG1' }, { 'x-shaddai-admin': 'bogus' });
  assert.equal(r.status, 403);
  const after = await listWatchers();
  assert.ok(!after.some((w) => w.wallet === 'A3PROBE-WRONG1'));
});

test('S5 watch admin -> 200 + listed, unwatch admin -> 200 + removed', async () => {
  const w = await call('POST', '/api/helius/watch', { wallet: 'A3PROBE-ADMIN1' }, ADMIN);
  assert.equal(w.status, 200);
  assert.equal(w.body.ok, true);
  assert.ok((await listWatchers()).some((x) => x.wallet === 'A3PROBE-ADMIN1'), 'admin-added watcher must be listed');
  const u = await call('POST', '/api/helius/unwatch', { wallet: 'A3PROBE-ADMIN1' }, ADMIN);
  assert.equal(u.status, 200);
  assert.equal(u.body.ok, true);
  assert.ok(!(await listWatchers()).some((x) => x.wallet === 'A3PROBE-ADMIN1'), 'admin-removed watcher must be gone');
});

// ── S5: watcher cap (MAX_WATCHERS = 10) ─────────────────────────────────────
test('S5 watcher cap: 10 ok, 11th -> 429, list holds 10', async () => {
  const wallets = Array.from({ length: 11 }, (_, i) => 'A3CAPWALLET' + String(i).padStart(2, '0'));
  for (let i = 0; i < 10; i++) {
    const r = await call('POST', '/api/helius/watch', { wallet: wallets[i] }, ADMIN);
    assert.equal(r.status, 200, 'watcher ' + i + ' must be 200, got ' + r.status + ': ' + r.text);
    assert.equal(r.body.ok, true);
  }
  const over = await call('POST', '/api/helius/watch', { wallet: wallets[10] }, ADMIN);
  assert.equal(over.status, 429);
  assert.equal(over.body.ok, false);
  assert.equal(over.body.limit, true);
  const listed = await listWatchers();
  assert.equal(listed.length, 10);
  assert.ok(!listed.some((w) => w.wallet === wallets[10]), '11th wallet must not be watched');
  // cleanup: remove all 10 so no polling loops survive the fixture
  for (let i = 0; i < 10; i++) {
    const r = await call('POST', '/api/helius/unwatch', { wallet: wallets[i] }, ADMIN);
    assert.equal(r.status, 200);
  }
  assert.equal((await listWatchers()).length, 0);
});

// ── S6: webhook auth header (constant-time compare, fail closed) ────────────
test('S6 webhook no auth header -> 401', async () => {
  const r = await call('POST', '/api/helius/webhook', {});
  assert.equal(r.status, 401);
});

test('S6 webhook wrong auth header -> 401', async () => {
  const r = await call('POST', '/api/helius/webhook', {}, { authorization: 'Bearer wrong' });
  assert.equal(r.status, 401);
});

test('S6 webhook correct authHeader -> 200 ack', async () => {
  const r = await call('POST', '/api/helius/webhook', {}, { authorization: TEST_AUTH_HEADER });
  assert.equal(r.status, 200);
});

test('S6 webhook unset HELIUS_AUTH_HEADER -> 503 (fail closed, unit)', async () => {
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
