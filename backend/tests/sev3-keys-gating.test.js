/* G1 SEV-3 secrets/keys regression: the 9 census routes in the "secrets/keys"
 * band, live-probed unauthenticated + signed-in on port 8975 in DEPLOYED
 * posture (NODE_ENV=production, REQUIRE_AUTH unset) — see receipt:
 * goals/.../hidden_files/sev3-keys-probe-receipt-2026-11-22.md
 *   VULNERABLE (fixed here): POST /api/social/keys, POST /api/vault/key,
 *   POST /api/vault/custom, DELETE /api/vault/custom, POST /api/keys/set.
 *   HOLD (no change): POST /api/v1/keys (public free-key mint by design),
 *   POST /api/v1/keys/:id/revoke (admin gate fails closed in production),
 *   POST /api/vault/key/reveal + DELETE /api/vault/key (password-gated).
 *
 *   node --test backend/tests/sev3-keys-gating.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * Rules under test:
 *   social/keys + keys/set — strict requireSignedIn (same predicate as the
 *   forge): anon -> 401; signed-in caller -> 200. The stores have no owner
 *   and no password, so owner-scoping cannot close them; the dashboard BYOK
 *   panel works signed-in (AUTH SHIM attaches the token). GET /catalog stays
 *   public (booleans only, no secret values).
 *   vault/key — strict requireSignedIn AND an overwrite requires the CURRENT
 *   vault password: anon -> 401 (create or overwrite); owner overwrite with
 *   a wrong password -> 401 and the entry survives; owner overwrite with the
 *   right password -> 200; another signed-in user writes only their own
 *   namespace (their set never touches the first owner's entry).
 *   vault/custom — verified session only (2026-11-26 binding supersedes
 *   the local-bucket law): anon -> 401 (the shared 'local' bucket never
 *   owns a bundle); a signed-in caller naming another user -> 403; a
 *   signed-in caller stores under their own uid. DELETE anon -> 401;
 *   cross-owner delete -> removed:false and the bundle survives; owner
 *   delete -> removed:true and the bundle is gone (removeCustom persists).
 *   vault/key/reveal + DELETE /key — unchanged behaviour, regression cover:
 *   wrong password -> 401; right password -> 200 / removed:true.
 *   v1/keys mint — unchanged by design: anon mint -> 200 (the caller mints
 *   their OWN free key; throttled 5/hr/IP). Revoke is NOT tested here: in
 *   this fixture NODE_ENV=test the admin gate is dev-open, while in deployed
 *   production posture it live-proved 401 without ADMIN_TOKEN; the route is
 *   unchanged, so the probe result stands.
 *
 * The router runs in a CHILD process (sev3-keys-gating-server.js): requiring
 * api-proxy-routes in-process leaves a never-settling promise behind that
 * makes `node --test` report the file as cancelled even when every test
 * passes.
 *
 * SAFETY: the routers read/write the REAL backend/data files (no env
 * override exists): social-keys.json, api-vault.json, user-keys.json,
 * api-keys.json (+ custom_agents.json, untouched by these routes, snapshotted
 * anyway). This file captures each file's exact bytes (or absence) before the
 * run and restores them in after() if anything changed, then asserts the
 * md5s match — the suite must leave the data dir byte-identical. NOTE:
 * booting the router also rewrites two other tracked runtime files
 * (backend/data/demo-limit.json day rollover, backend/data/webhooks.json
 * retry counters); those are snapshotted and restored the same way.
 * All key material in this file is BOGUS-PROBE-* — never a real secret. */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { fork } = require('child_process');

const DATA = path.join(__dirname, '..', 'data');
const FILES = ['social-keys.json', 'api-vault.json', 'user-keys.json', 'api-keys.json',
  'custom_agents.json', 'demo-limit.json', 'webhooks.json'];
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
  child = fork(path.join(__dirname, 'sev3-keys-gating-server.js'), [], {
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
  for (const f of FILES) {
    const p = path.join(DATA, f);
    if (ORIG[f] === null) { try { fs.unlinkSync(p); } catch (_) {} }
    else if (!fs.existsSync(p) || !fs.readFileSync(p).equals(ORIG[f])) fs.writeFileSync(p, ORIG[f]);
    const now = fs.existsSync(p) ? md5(fs.readFileSync(p)) : null;
    assert.equal(now, ORIG_MD5[f], f + ' must be byte-identical after the run');
  }
});

// Raw http: agent:false + Connection: close, so every request socket ends
// deterministically. Query strings are preserved (DELETE /custom?id= needs one).
// Content-Length is set explicitly: without it Node sends chunked bodies,
// which this Express setup does not parse on DELETE (chunked DELETE -> 400
// "provider and password required" — a harness artifact, not a product bug;
// curl/fetch send Content-Length and parse fine).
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
async function listCustomAs(user) {
  const r = await call('GET', '/api/vault/custom?user=' + encodeURIComponent(user), null, user);
  assert.equal(r.status, 200);
  return r.body.bundles || [];
}

test('social/keys anon -> 401 and the file is untouched', async () => {
  const r = await call('POST', '/api/social/keys', { provider: 'telegram', keys: { botToken: 'BOGUS-PROBE-TOKEN' } });
  assert.equal(r.status, 401);
  assert.equal(readStore('social-keys.json'), null, 'no social-keys.json may be created by an anon call');
});

test('social/keys anon with empty body -> 401 (gate runs before validation)', async () => {
  const r = await call('POST', '/api/social/keys', {});
  assert.equal(r.status, 401);
});

test('social/keys signed-in -> 200 and the key lands in the file; bad body -> 400', async () => {
  const bad = await call('POST', '/api/social/keys', {}, 'alice');
  assert.equal(bad.status, 400);
  const r = await call('POST', '/api/social/keys', { provider: 'telegram', keys: { botToken: 'BOGUS-PROBE-TOKEN-12345', chatId: '999999' } }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  const file = readStore('social-keys.json');
  assert.equal(file.telegram.botToken, 'BOGUS-PROBE-TOKEN-12345');
});

test('keys/set anon -> 401 and the file is untouched', async () => {
  const r = await call('POST', '/api/keys/set', { env: 'OPENAI_API_KEY', value: 'BOGUS-PROBE-ENV-KEY' });
  assert.equal(r.status, 401);
  assert.equal(readStore('user-keys.json'), null, 'no user-keys.json may be created by an anon call');
});

test('keys/set signed-in -> 200; unknown env -> 400; catalog shows connected', async () => {
  const bad = await call('POST', '/api/keys/set', { env: 'BOGUS_ENV', value: 'x' }, 'alice');
  assert.equal(bad.status, 400);
  const r = await call('POST', '/api/keys/set', { env: 'OPENAI_API_KEY', value: 'BOGUS-PROBE-ENV-KEY' }, 'alice');
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.connected, true);
  const cat = await call('GET', '/api/keys/catalog', null, 'alice');
  const row = (cat.body.providers || []).find((p) => p.env === 'OPENAI_API_KEY');
  assert.ok(row && row.connected, 'catalog must show OPENAI_API_KEY connected after the set');
});

test('keys/set signed-in empty value clears the key', async () => {
  const set = await call('POST', '/api/keys/set', { env: 'GROQ_API_KEY', value: 'BOGUS-PROBE-GROQ' }, 'alice');
  assert.equal(set.status, 200);
  const clear = await call('POST', '/api/keys/set', { env: 'GROQ_API_KEY', value: '' }, 'alice');
  assert.equal(clear.status, 200);
  assert.equal(clear.body.connected, false);
});

test('vault/key anon -> 401 even with a complete body', async () => {
  const r = await call('POST', '/api/vault/key', { password: 'PROBE-PW-1', provider: 'openai', key: 'BOGUS-PROBE-VAULT-KEY' });
  assert.equal(r.status, 401);
  assert.equal((readStore('api-vault.json') || {})['local:openai'], undefined, 'no local:openai entry may be created by an anon call');
});

test('vault/key owner create + reveal round-trip; wrong password -> 401', async () => {
  const set = await call('POST', '/api/vault/key', { password: 'ALICE-PW', provider: 'openai', key: 'BOGUS-PROBE-ALICE-KEY' }, 'alice');
  assert.equal(set.status, 200);
  const wrong = await call('POST', '/api/vault/key/reveal', { password: 'WRONG-PW', provider: 'openai' }, 'alice');
  assert.equal(wrong.status, 401);
  const rev = await call('POST', '/api/vault/key/reveal', { password: 'ALICE-PW', provider: 'openai' }, 'alice');
  assert.equal(rev.status, 200);
  assert.equal(rev.body.ok, true);
  assert.equal(typeof rev.body.key, 'string');
});

test('vault/key overwrite needs the CURRENT password; entry survives a wrong one', async () => {
  const set = await call('POST', '/api/vault/key', { password: 'PW-1', provider: 'gemini', key: 'BOGUS-PROBE-GEMINI-1' }, 'alice');
  assert.equal(set.status, 200);
  const bad = await call('POST', '/api/vault/key', { password: 'WRONG-PW', provider: 'gemini', key: 'BOGUS-PROBE-OVERWRITE' }, 'alice');
  assert.equal(bad.status, 401);
  const stillThere = await call('POST', '/api/vault/key/reveal', { password: 'PW-1', provider: 'gemini' }, 'alice');
  assert.equal(stillThere.status, 200, 'the original entry must survive a wrong-password overwrite');
  const ok = await call('POST', '/api/vault/key', { password: 'PW-1', provider: 'gemini', key: 'BOGUS-PROBE-GEMINI-2' }, 'alice');
  assert.equal(ok.status, 200);
  const rev = await call('POST', '/api/vault/key/reveal', { password: 'PW-1', provider: 'gemini' }, 'alice');
  assert.equal(rev.status, 200);
});

test('vault/key another signed-in user writes only their own namespace', async () => {
  // alice owns groq under PW-A; bob setting the same provider must not touch it.
  const set = await call('POST', '/api/vault/key', { password: 'PW-A', provider: 'groq', key: 'BOGUS-PROBE-ALICE-GROQ' }, 'alice');
  assert.equal(set.status, 200);
  const bob = await call('POST', '/api/vault/key', { password: 'PW-B', provider: 'groq', key: 'BOGUS-PROBE-BOB-GROQ' }, 'bob');
  assert.equal(bob.status, 200, 'bob may store his own groq key');
  const aliceStill = await call('POST', '/api/vault/key/reveal', { password: 'PW-A', provider: 'groq' }, 'alice');
  assert.equal(aliceStill.status, 200, "bob's set must not touch alice's entry");
  const bobReveal = await call('POST', '/api/vault/key/reveal', { password: 'PW-A', provider: 'groq' }, 'bob');
  assert.equal(bobReveal.status, 401, "bob cannot reveal alice's entry even with her password");
});

test('vault/key DELETE wrong password -> 401 and the entry survives; right password removes it', async () => {
  const set = await call('POST', '/api/vault/key', { password: 'PW-DEL', provider: 'fal', key: 'BOGUS-PROBE-FAL' }, 'alice');
  assert.equal(set.status, 200);
  const bad = await call('DELETE', '/api/vault/key', { password: 'WRONG', provider: 'fal' }, 'alice');
  assert.equal(bad.status, 401);
  const survives = await call('POST', '/api/vault/key/reveal', { password: 'PW-DEL', provider: 'fal' }, 'alice');
  assert.equal(survives.status, 200);
  const del = await call('DELETE', '/api/vault/key', { password: 'PW-DEL', provider: 'fal' }, 'alice');
  assert.equal(del.status, 200);
  assert.equal(del.body.removed, true);
  const gone = await call('POST', '/api/vault/key/reveal', { password: 'PW-DEL', provider: 'fal' }, 'alice');
  assert.equal(gone.status, 401);
});

test('vault/custom requires the verified session: anon 401, foreign 403, self stored under uid', async () => {
  const anon = await call('POST', '/api/vault/custom', { user: 'victim', name: 'SEV3-PROBE-1', baseUrl: 'https://example.com', services: [{ id: 'svc1', name: 's1', method: 'GET', url: '/x' }] });
  assert.equal(anon.status, 401, 'anon must not register a bundle (the local bucket never owns one)');
  const foreign = await call('POST', '/api/vault/custom', { user: 'victim', name: 'SEV3-PROBE-2', baseUrl: 'https://example.com', services: [{ id: 'svc1', name: 's1', method: 'GET', url: '/x' }] }, 'alice');
  assert.equal(foreign.status, 403, 'a signed-in caller naming another user is refused');
  const alice = await call('POST', '/api/vault/custom', { name: 'SEV3-PROBE-2', baseUrl: 'https://example.com', services: [{ id: 'svc1', name: 's1', method: 'GET', url: '/x' }] }, 'alice');
  assert.equal(alice.status, 200);
  assert.ok(alice.body.id, 'bundle id returned');
  const asAlice = await listCustomAs('alice');
  assert.ok(asAlice.some((b) => b.id === alice.body.id), 'alice bundle is stored under alice');
  const bobList = await call('GET', '/api/vault/custom?user=alice', null, 'bob');
  assert.equal(bobList.status, 403, 'bob must not list alice bundles');
  const delAlice = await call('DELETE', '/api/vault/custom?id=' + encodeURIComponent(alice.body.id), null, 'alice');
  assert.equal(delAlice.body.removed, true);
});

test('vault/custom DELETE anon 401; cross-owner removed:false and bundle survives; owner delete really removes', async () => {
  const created = await call('POST', '/api/vault/custom', { name: 'SEV3-PROBE-3', baseUrl: 'https://example.com', services: [{ id: 'svc1', name: 's1', method: 'GET', url: '/x' }] }, 'alice');
  assert.equal(created.status, 200);
  const id = created.body.id;
  const anon = await call('DELETE', '/api/vault/custom?id=' + encodeURIComponent(id));
  assert.equal(anon.status, 401, 'anon delete is refused before store work');
  const bobCross = await call('DELETE', '/api/vault/custom?id=' + encodeURIComponent(id), null, 'bob');
  assert.equal(bobCross.status, 200);
  assert.equal(bobCross.body.removed, false, 'bob must not delete alice’s bundle');
  const survives = await listCustomAs('alice');
  assert.ok(survives.some((b) => b.id === id), 'bundle must survive cross-owner deletes');
  const ownerDel = await call('DELETE', '/api/vault/custom?id=' + encodeURIComponent(id), null, 'alice');
  assert.equal(ownerDel.body.removed, true);
  const gone = await listCustomAs('alice');
  assert.ok(!gone.some((b) => b.id === id), 'owner delete must actually remove the bundle (persistence fix)');
});

test('v1/keys mint stays public by design: anon mints their OWN free key', async () => {
  const r = await call('POST', '/api/v1/keys', { label: 'sev3-suite-probe' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.tier, 'free');
  assert.ok(r.body.id, 'minted key id returned');
  // The minted key VALUE is deliberately never asserted on or stored: it is
  // the caller's own throwaway key, and after() restores api-keys.json.
});

test('controls: vault/mine needs the verified session; keys/catalog stays public and leaks no values', async () => {
  const anonMine = await call('GET', '/api/vault/mine');
  assert.equal(anonMine.status, 401, 'anon must not list the shared local bucket');
  const mine = await call('GET', '/api/vault/mine', null, 'alice');
  assert.equal(mine.status, 200);
  assert.ok(Array.isArray(mine.body.providers));
  const cat = await call('GET', '/api/keys/catalog');
  assert.equal(cat.status, 200);
  const blob = JSON.stringify(cat.body);
  assert.ok(!blob.includes('BOGUS-PROBE'), 'catalog must never echo a key value');
});
