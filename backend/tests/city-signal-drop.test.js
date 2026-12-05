/* G1 CITY SIGNAL-DROP (2026-11-24): POST /api/city/signal-drop called
 * economy-service.getInstance(), which does not exist — every call threw
 * and the catch returned { ok: true, note: 'client-side only' } while
 * deducting NOTHING. The rescue fee was a lie.
 *
 * Fix: backend/city-routes.js (extracted verbatim from
 * server-production.js, same file the prod server mounts) — verified
 * session identity only (signed-in required), the real getDefault()
 * service, honest errors (401 / 402 / 500). Never ok:true on failure.
 *
 *   node --test backend/tests/city-signal-drop.test.js < /dev/null
 *
 * SAFETY: the fixture runs on an isolated economy file under
 * ~/workspace/scratch/city-signal-drop-2026-11-24/; the real ledger is
 * never touched. JWT_SECRET is a fixed test-only value shared by the test
 * and fixture processes (auth-service otherwise mints a random ephemeral
 * secret per process, and test-minted tokens would not verify).
 */
process.env.JWT_SECRET = 'city-signal-drop-test-secret-2026-11-24';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { fork } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const jwt = require('jsonwebtoken');
const { EconomyService, DevFileStore } = require('../economy-service');

const SCRATCH = '/home/hatch/workspace/scratch/city-signal-drop-2026-11-24';
const PAYER = 'payer-2026-11-24';
const VICTIM = 'victim-2026-11-24';
const SECRET = process.env.JWT_SECRET;

function bearer(uid) {
  return 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '30d' });
}

function call(method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const h = { Connection: 'close', ...headers };
    if (data) { h['Content-Type'] = 'application/json'; h['Content-Length'] = Buffer.byteLength(data); }
    const req = http.request({ host: '127.0.0.1', port: base, path: p, method, agent: false, headers: h }, (res) => {
      let b = '';
      res.on('data', (d) => { b += d; });
      res.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(b || '{}'); } catch { parsed = {}; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function ledgerBalance(uid) {
  const svc = new EconomyService({
    store: new DevFileStore(path.join(SCRATCH, 'economy-isolated.json')),
  });
  return svc.getBalance(uid);
}

let base, child;
test.before(async () => {
  child = fork(path.join(__dirname, 'city-signal-drop-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'production', REQUIRE_AUTH: '', JWT_SECRET: SECRET },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  base = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture did not become ready; stderr: ' + err.slice(-2000))), 120000);
    child.stdout.on('data', (d) => {
      const m = String(d).match(/READY (\d+)/);
      if (m) { clearTimeout(to); resolve(Number(m[1])); }
    });
    child.on('exit', (code) => { clearTimeout(to); reject(new Error('fixture exited early with ' + code + '; stderr: ' + err.slice(-2000))); });
  });
});

test.after(async () => {
  if (child && !child.killed) child.kill('SIGKILL');
  fs.rmSync(SCRATCH, { recursive: true, force: true });
});

test('plots stay public', async () => {
  const r = await call('GET', '/api/city/plots');
  assert.equal(r.status, 200);
  assert.equal(r.body.plots.length, 30);
});

test('anonymous signal-drop is 401, never ok:true', async () => {
  const r = await call('POST', '/api/city/signal-drop', {});
  assert.equal(r.status, 401);
  assert.equal(r.body.ok, false);
});

test('forged x-user-id header is ignored in production (401)', async () => {
  const r = await call('POST', '/api/city/signal-drop', {}, { 'x-user-id': VICTIM });
  assert.equal(r.status, 401);
  assert.equal(r.body.ok, false);
  assert.equal(await ledgerBalance(VICTIM), 100);
});

test('bogus bearer is 401', async () => {
  const r = await call('POST', '/api/city/signal-drop', {}, { Authorization: 'Bearer not-a-real-token' });
  assert.equal(r.status, 401);
  assert.equal(r.body.ok, false);
});

test('signed-in drop deducts exactly 50 twice, then 402s; victim untouched', async () => {
  const auth = { Authorization: bearer(PAYER) };
  const r1 = await call('POST', '/api/city/signal-drop', {}, auth);
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  assert.equal(r1.body.ok, true);
  assert.equal(r1.body.deducted, 50);
  assert.equal(r1.body.balance, 50);
  assert.equal(await ledgerBalance(PAYER), 50);

  const r2 = await call('POST', '/api/city/signal-drop', {}, auth);
  assert.equal(r2.status, 200);
  assert.equal(r2.body.balance, 0);
  assert.equal(await ledgerBalance(PAYER), 0);

  const r3 = await call('POST', '/api/city/signal-drop', {}, auth);
  assert.equal(r3.status, 402);
  assert.equal(r3.body.ok, false);
  assert.equal(await ledgerBalance(PAYER), 0);

  // The victim's wallet was never touched by any of the above.
  assert.equal(await ledgerBalance(VICTIM), 100);
});

test('signed-in user with zero balance gets an honest 402, not ok:true', async () => {
  const broke = 'broke-2026-11-24';
  const r = await call('POST', '/api/city/signal-drop', {}, { Authorization: bearer(broke) });
  assert.equal(r.status, 402);
  assert.equal(r.body.ok, false);
  assert.equal(await ledgerBalance(broke), 0);
});
