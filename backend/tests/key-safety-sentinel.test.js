/* KEY-SAFETY sentinel regression — product proof pass workstream 1, 2026-11-22.
 * Builds on sev3-keys-gating (commit 0052144). Live-probed with sentinel
 * values (see ~/workspace/product-proof-2026-11-22/KEY_SAFETY_RECEIPT.md):
 *   GAP 1 (fixed here): POST /api/byok/set had NO auth gate — anon could
 *     overwrite the shared tier:provider entry in byok-keys.json. Now
 *     requireSignedIn, same predicate as /social/keys. Its log line also
 *     printed first4…last4 of the key — now logs no key material at all.
 *   GAP 2 (fixed here): POST /api/user-apis and DELETE /api/user-apis/:id
 *     were anonymous — anon could store a credential and delete ANY caller's
 *     API. Mutations now requireSignedIn; GET list stays masked ('***').
 *   GAP 3 (fixed here): a vault custom bundle secret supplied WITHOUT a
 *     password was stored PLAINTEXT in api-vault.json. registerCustom now
 *     refuses a secret without a password (secrets are only stored
 *     AES-256-GCM-encrypted). Secret-free bundles are unaffected.
 *   Sentinel rule: the full sentinel string may appear ONLY in the owner's
 *     legitimate password-gated reveal response — never in server logs,
 *     error responses, another user's responses, or anonymous responses,
 *     and never plaintext in api-vault.json.
 * Fixture: sev3-keys-gating-server.js (real routers, child process).
 * Data files are snapshotted and restored byte-identical, like sev3.
 * All key material here is SENTINEL-* — never a real secret. */
// Dual-harness (same pattern as paybox-agent-wallets / lint-coverage):
// under Jest, register with the Jest globals — requiring node:test there
// runs the suite outside Jest, which then false-fails "must contain at
// least one test" (0 total). Under plain node / node --test, node:test
// registers and runs the suite itself. Fixture fork + vault crypto can
// take >5s, so Jest gets an explicit 120s timeout per hook/test.
let test;
if (typeof globalThis.describe !== 'undefined' && typeof globalThis.test !== 'undefined' && typeof globalThis.expect !== 'undefined') {
  const jestTest = globalThis.test;
  test = (name, fn) => jestTest(name, fn, 120000);
  test.before = (fn) => globalThis.beforeAll(fn, 120000);
  test.after = (fn) => globalThis.afterAll(fn, 120000);
} else {
  test = require('node:test');
}
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['social-keys.json', 'api-vault.json', 'user-keys.json', 'api-keys.json',
  'custom_agents.json', 'demo-limit.json', 'webhooks.json', 'byok-keys.json', 'user_apis.json'];
const S1 = 'SENTINEL-KEY-DO-NOT-LEAK-7391';
const S2 = 'SENTINEL-NOPW-DO-NOT-LEAK-7392';
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const ORIG = {}; const ORIG_MD5 = {};
for (const f of FILES) {
  const p = path.join(DATA, f);
  ORIG[f] = fs.existsSync(p) ? fs.readFileSync(p) : null;
  ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;
}

let base, child, serverOut = '';
test.before(async () => {
  child = fork(path.join(__dirname, 'sev3-keys-gating-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'test', REQUIRE_AUTH: '' },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; serverOut += d; });
  const port = await new Promise((resolve, reject) => {
    const to = setTimeout(() => reject(new Error('fixture not ready; stderr: ' + err.slice(-2000))), 60000);
    child.stdout.on('data', (d) => {
      serverOut += d;
      const m = String(d).match(/READY (\d+)/);
      if (m) { clearTimeout(to); resolve(Number(m[1])); }
    });
    child.on('exit', (code) => { clearTimeout(to); reject(new Error('fixture exited ' + code)); });
  });
  base = 'http://127.0.0.1:' + port;
});
test.after(async () => {
  if (child && !child.killed) child.kill('SIGKILL');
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
    const headers = { 'Content-Type': 'application/json', Connection: 'close' };
    if (data) headers['Content-Length'] = Buffer.byteLength(data);
    if (uid) headers['x-user-id'] = uid;
    const u = new URL(base + url);
    const req = http.request({ host: u.hostname, port: Number(u.port), path: u.pathname + u.search, method, agent: false, headers }, (res) => {
      let chunks = '';
      res.on('data', (c) => { chunks += c; });
      res.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(chunks || '{}'); } catch { parsed = {}; }
        resolve({ status: res.statusCode, body: parsed, raw: chunks });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
const readRaw = (f) => { try { return fs.readFileSync(path.join(DATA, f), 'utf8'); } catch (_) { return ''; } };

test('byok/set anon -> 401 and no byok-keys.json is created', async () => {
  const r = await call('POST', '/api/byok/set', { provider: 'groq', key: S1 });
  assert.equal(r.status, 401);
  assert.equal(fs.existsSync(path.join(DATA, 'byok-keys.json')), false);
});

test('byok/set signed-in -> 200; server log contains no key material', async () => {
  const r = await call('POST', '/api/byok/set', { provider: 'groq', key: S1 }, 'alice');
  assert.equal(r.status, 200);
  assert.ok(!serverOut.includes(S1), 'full key must never appear in server output');
  assert.ok(!serverOut.includes('SENT...7391'), 'masked first4…last4 must no longer be logged');
  const st = await call('GET', '/api/byok/status', null, 'alice');
  assert.equal(st.body.groq, true);
  // Per-user BYOK (2026-12-16): bob/anon must not see alice's key status.
  const stBob = await call('GET', '/api/byok/status', null, 'bob');
  assert.equal(stBob.body.groq, false, 'byok status is per-user');
  const stAnon = await call('GET', '/api/byok/status');
  assert.equal(stAnon.status, 401, 'byok status requires sign-in');
  assert.ok(!st.raw.includes(S1), 'status must never echo a key value');
});

test('user-apis anon create -> 401; anon delete -> 401 and the entry survives', async () => {
  const anonCreate = await call('POST', '/api/user-apis', { name: 'anon-api', url: 'https://example.com', authType: 'bearer', authValue: S1 });
  assert.equal(anonCreate.status, 401);
  const created = await call('POST', '/api/user-apis', { name: 'sentinel-api', url: 'https://example.com', authType: 'bearer', authValue: S1 }, 'alice');
  assert.equal(created.status, 200);
  const id = created.body.api.id;
  assert.ok(id);
  assert.ok(!created.raw.includes(S1), 'create response must mask the credential');
  const anonDel = await call('DELETE', '/api/user-apis/' + encodeURIComponent(id));
  assert.equal(anonDel.status, 401);
  // Owner-scoped (2026-12-16): bob must NOT see alice's entry at all, and
  // bob deleting it must 404; alice's own list proves it survived.
  const listBob = await call('GET', '/api/user-apis', null, 'bob');
  assert.ok(!(listBob.body.apis || []).some((a) => a.id === id), 'bob must not list alice user-api');
  const bobDel = await call('DELETE', '/api/user-apis/' + encodeURIComponent(id), null, 'bob');
  assert.equal(bobDel.status, 404, 'bob cannot delete alice user-api');
  const list = await call('GET', '/api/user-apis', null, 'alice');
  assert.ok((list.body.apis || []).some((a) => a.id === id), 'entry must survive anon+bob delete attempts');
  assert.ok(!list.raw.includes(S1), 'list must never echo a credential (masked ***)');
  const ownerDel = await call('DELETE', '/api/user-apis/' + encodeURIComponent(id), null, 'alice');
  assert.equal(ownerDel.status, 200);
});

test('vault/custom secret WITHOUT password -> 400 and nothing is stored plaintext', async () => {
  const r = await call('POST', '/api/vault/custom', { name: 'nopw-bundle', baseUrl: 'https://93.184.215.14' /* example.com public IP: SSRF guard DNS-resolves the name to a private IP in this env */, customApiKey: S2, services: [{ id: 'svc1', name: 's1', method: 'GET', url: '/x' }] }, 'alice');
  assert.equal(r.status, 400);
  assert.ok(!readRaw('api-vault.json').includes(S2), 'no-password secret must never sit plaintext in api-vault.json');
  const list = await call('GET', '/api/vault/custom?user=alice', null, 'alice');
  assert.ok(!(list.body.bundles || []).some((b) => b.name === 'nopw-bundle'), 'rejected bundle must not be registered');
});

test('vault/custom secret WITH password -> 200 and api-vault.json holds no plaintext sentinel', async () => {
  const r = await call('POST', '/api/vault/custom', { password: 'ALICE-PW', name: 'pw-bundle', baseUrl: 'https://93.184.215.14' /* example.com public IP: SSRF guard DNS-resolves the name to a private IP in this env */, customApiKey: S1, services: [{ id: 'svc1', name: 's1', method: 'GET', url: '/x' }] }, 'alice');
  assert.equal(r.status, 200);
  assert.ok(r.body.id);
  assert.ok(!readRaw('api-vault.json').includes(S1), 'password-supplied secret must be ciphertext at rest');
  const del = await call('DELETE', '/api/vault/custom?id=' + encodeURIComponent(r.body.id), null, 'alice');
  assert.equal(del.body.removed, true);
});

test('sentinel appears only in the owner legit reveal — never for bob, anon, or error paths', async () => {
  const set = await call('POST', '/api/vault/key', { password: 'ALICE-PW', provider: 'openai', key: S1 }, 'alice');
  assert.equal(set.status, 200);
  const legit = await call('POST', '/api/vault/key/reveal', { password: 'ALICE-PW', provider: 'openai' }, 'alice');
  assert.equal(legit.status, 200);
  assert.ok(legit.raw.includes(S1), 'owner reveal with the correct password is the one allowed surface');
  for (const [name, p] of [
    ['bob reveal with alice password', call('POST', '/api/vault/key/reveal', { password: 'ALICE-PW', provider: 'openai' }, 'bob')],
    ['anon reveal', call('POST', '/api/vault/key/reveal', { password: 'ALICE-PW', provider: 'openai' })],
    ['owner reveal wrong password', call('POST', '/api/vault/key/reveal', { password: 'WRONG-PW', provider: 'openai' }, 'alice')],
    ['bob catalog', call('GET', '/api/keys/catalog', null, 'bob')],
    ['anon custom list for alice', call('GET', '/api/vault/custom?user=alice')],
    ['anon mine', call('GET', '/api/vault/mine')],
  ]) {
    const r = await p;
    assert.ok(!r.raw.includes(S1), name + ' must not contain the sentinel');
  }
  assert.ok(!serverOut.includes(S1), 'server output must never contain the sentinel');
  const del = await call('DELETE', '/api/vault/key', { password: 'ALICE-PW', provider: 'openai' }, 'alice');
  assert.equal(del.status, 200);
});
