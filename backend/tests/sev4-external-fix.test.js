/* SEV-4 BAND-EXTERNAL FIX (2026-11-24): re-gate the ungated write paths the
 * 2026-11-24 live probe found in the current tree (receipt:
 * goals/continuous-cross-project-learning-loop/hidden_files/sev4-external-39-probe-2026-11-24.md).
 *   #1 POST /api/write-file    anon writeFileSync under HOME_DIR -> requireAdmin
 *   #3 POST /api/files/upload  anon multer + disk write + registry -> signed-in only
 *   #4 POST /api/forge/upload  anon GLB + manifest write ("open for now") -> requireAdmin
 *   #6 POST /api/providers/reset-circuit  anon 200 clearing real breakers -> requireAdmin
 *   #7 GET  /api/webhooks      list returned each webhook's `secret` to anon
 *       -> secret stripped, `secretSet` boolean only (creation response still
 *       discloses the secret once, as before).
 *   #2 POST /api/rag/upload   anon write into ANY user's RAG store (body user)
 *       -> signed-in only, namespace = verified session uid; list/delete/
 *       search/ask scoped to the session uid the same way when signed in.
 *       (Guest JWTs are server-minted with a random guest:<uuid> subject —
 *       POST /api/auth/guest takes no uid — so a caller cannot mint another
 *       user's identity. Unsigned callers keep the requested namespace, so
 *       the signed-out dashboard flow is unchanged.)
 *   #5 legacy MMO shift/collect (server/agentServer.js) — body characterId
 *       trusted, no identity check; ids are SEQUENTIAL (c1, c2, ...) so any
 *       victim is enumerable -> signed-in only + character.userId must equal
 *       the session uid (spawn already binds the owner; anon-spawned
 *       characters, which have no owner, can no longer be driven here).
 *       grant_-prefixed agentBodies routes were already 401-gated; one test
 *       below guards that gate.
 *
 *   node --test backend/tests/sev4-external-fix.test.js < /dev/null
 *   (node:test — jest/supertest are not installed in this worktree.)
 *   Needs NODE_PATH pointing at the prod deps (same as server/tests).
 *
 * The router + inline extracts run in a CHILD process
 * (sev4-external-fix-server.js) at production posture. Signed-in = a guest
 * JWT minted with the shared test-only JWT_SECRET (same pattern as
 * city-signal-drop.test.js); admin = x-shaddai-admin header with the
 * test-only ADMIN_TOKEN. All probe values are BOGUS-PROBE-* — never real.
 *
 * SAFETY: webhooks.json + forge manifest.json are snapshotted before the run
 * and restored byte-identical in after(); the suite asserts their md5s match.
 * Uploaded probe files (write-file scratch file, files/upload pair, forge
 * .glb) are deleted in after(). The fixture writes to the REAL backend/data
 * + public/assets/forge-models dirs — that is the point (real code paths);
 * nothing else in those dirs is touched. RAG + MMO writes are ISOLATED:
 * SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST + SHADDAI_MMO_DATA point at scratch
 * dirs under ~/workspace/scratch/sev4-external-fix-2026-11-24/ (rag/, mmo/).
 */
process.env.JWT_SECRET = 'sev4-external-fix-test-only-secret';
process.env.ADMIN_TOKEN = 'sev4-external-fix-test-only-admin';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('node:http');
const { fork } = require('node:child_process');
const jwt = require('jsonwebtoken');

const SECRET = process.env.JWT_SECRET;
const ADMIN = process.env.ADMIN_TOKEN;
const SCRATCH = '/home/hatch/workspace/scratch/sev4-external-fix-2026-11-24';
const REPO = '/home/hatch/workspace/shaddai-repo';
const RAG_SCRATCH = path.join(SCRATCH, 'rag');
const MMO_SCRATCH = path.join(SCRATCH, 'mmo');
const RAG_PAYER = 'alice-2026-11-24';
const RAG_VICTIM = 'victim-2026-11-24-sev4';
const MMO_VICTIM = 'victim-2026-11-24-sev4';
const MMO_ATTACKER = 'attacker-2026-11-24-sev4';
const WEBHOOKS_FILE = path.join(REPO, 'backend', 'data', 'webhooks.json');
const MANIFEST_FILE = path.join(REPO, 'public', 'assets', 'forge-models', 'manifest.json');
const UPLOADS_DIR = path.join(REPO, 'backend', 'data', 'uploads');
const FORGE_DIR = path.join(REPO, 'public', 'assets', 'forge-models');
const WRITE_PROBE = path.join(SCRATCH, 'write-probe.txt');
const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');

fs.mkdirSync(SCRATCH, { recursive: true });
const ORIG = {};
for (const f of [WEBHOOKS_FILE, MANIFEST_FILE]) ORIG[f] = fs.existsSync(f) ? fs.readFileSync(f) : null;
const ORIG_MD5 = {};
for (const f of [WEBHOOKS_FILE, MANIFEST_FILE]) ORIG_MD5[f] = ORIG[f] ? md5(ORIG[f]) : null;
const uploadsBefore = new Set(fs.existsSync(UPLOADS_DIR) ? fs.readdirSync(UPLOADS_DIR) : []);
const forgeBefore = new Set(fs.existsSync(FORGE_DIR) ? fs.readdirSync(FORGE_DIR) : []);

function bearer(uid) {
  return 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '30d' });
}

let base, child;
test.before(async () => {
  // Fresh RAG state every run: userDir() mkdirs on ANY read, so a previous
  // run's victim-namespace list would otherwise leave the victim dir behind
  // and break the "no victim namespace created" assertion. (MMO is re-seeded
  // by the fixture at boot.)
  try { fs.rmSync(RAG_SCRATCH, { recursive: true, force: true }); } catch {}
  child = fork(path.join(__dirname, 'sev4-external-fix-server.js'), [], {
    env: { ...process.env, NODE_ENV: 'production', JWT_SECRET: SECRET, ADMIN_TOKEN: ADMIN,
      SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST: RAG_SCRATCH, SHADDAI_MMO_DATA: MMO_SCRATCH },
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
  try { if (child) child.kill('SIGTERM'); } catch {}
  // Restore real files byte-identical.
  for (const f of [WEBHOOKS_FILE, MANIFEST_FILE]) {
    try {
      if (ORIG[f] === null) { if (fs.existsSync(f)) fs.unlinkSync(f); }
      else fs.writeFileSync(f, ORIG[f]);
    } catch {}
  }
  // Delete probe-created files.
  try { if (fs.existsSync(WRITE_PROBE)) fs.unlinkSync(WRITE_PROBE); } catch {}
  try {
    for (const f of fs.readdirSync(UPLOADS_DIR)) if (!uploadsBefore.has(f)) fs.unlinkSync(path.join(UPLOADS_DIR, f));
  } catch {}
  try {
    for (const f of fs.readdirSync(FORGE_DIR)) if (!forgeBefore.has(f)) fs.unlinkSync(path.join(FORGE_DIR, f));
  } catch {}
  for (const f of [WEBHOOKS_FILE, MANIFEST_FILE]) {
    const now = fs.existsSync(f) ? fs.readFileSync(f) : null;
    assert.equal(now ? md5(now) : null, ORIG_MD5[f], f + ' must be byte-identical after the run');
  }
});

function call(method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const isBuf = Buffer.isBuffer(body);
    const data = body === undefined ? undefined : (isBuf ? body : JSON.stringify(body));
    const h = { Connection: 'close', ...headers };
    if (data) {
      if (!h['Content-Type']) h['Content-Type'] = 'application/json';
      h['Content-Length'] = Buffer.byteLength(data);
    }
    const req = http.request({ host: '127.0.0.1', port: base, path: p, method, agent: false, headers: h }, (res) => {
      let b = '';
      res.on('data', (d) => { b += d; });
      res.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(b || '{}'); } catch { parsed = { _raw: b }; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function multipart(field, filename, content) {
  const boundary = '----sev4probe' + Date.now().toString(36);
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: text/plain\r\n\r\n`);
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { body: Buffer.concat([head, Buffer.from(content), tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}

test('write-file: anon 403 + no write; wrong admin token 403; admin writes', async () => {
  const anon = await call('POST', '/api/write-file', { filePath: WRITE_PROBE, content: 'BOGUS-PROBE-anon' });
  assert.equal(anon.status, 403, 'anon write-file must be 403, got ' + anon.status);
  assert.equal(fs.existsSync(WRITE_PROBE), false, 'anon write must not create the file');
  const wrong = await call('POST', '/api/write-file', { filePath: WRITE_PROBE, content: 'BOGUS-PROBE-wrong' }, { 'x-shaddai-admin': 'not-the-token' });
  assert.equal(wrong.status, 403);
  const admin = await call('POST', '/api/write-file', { filePath: WRITE_PROBE, content: 'BOGUS-PROBE-admin' }, { 'x-shaddai-admin': ADMIN });
  assert.equal(admin.status, 200, 'admin write-file must be 200, got ' + admin.status + ' ' + JSON.stringify(admin.body));
  assert.equal(fs.readFileSync(WRITE_PROBE, 'utf8'), 'BOGUS-PROBE-admin');
});

test('files/upload: anon 401 + nothing on disk; signed-in uploads + extracts', async () => {
  const mp = multipart('file', 'sev4-probe.txt', 'BOGUS-PROBE upload body text');
  const anon = await call('POST', '/api/files/upload', mp.body, { 'Content-Type': mp.contentType });
  assert.equal(anon.status, 401, 'anon files/upload must be 401, got ' + anon.status);
  const mp2 = multipart('file', 'sev4-probe.txt', 'BOGUS-PROBE upload body text');
  const signed = await call('POST', '/api/files/upload', mp2.body, { 'Content-Type': mp2.contentType, Authorization: bearer('alice-2026-11-24') });
  assert.equal(signed.status, 200, 'signed-in files/upload must be 200, got ' + signed.status + ' ' + JSON.stringify(signed.body));
  assert.ok(signed.body.fileId, 'response carries fileId');
  assert.equal(fs.existsSync(signed.body.diskPath), true, 'uploaded file on disk');
  assert.equal(fs.existsSync(signed.body.textPath), true, 'extracted text on disk');
  // Cleanup now (after() also sweeps any stragglers).
  try { fs.unlinkSync(signed.body.diskPath); } catch {}
  try { fs.unlinkSync(signed.body.textPath); } catch {}
});

test('webhooks GET: secret stripped from the list, creation still discloses once', async () => {
  const created = await call('POST', '/api/webhooks', { url: 'https://example.invalid/sev4-fix-hook', events: ['*'], name: 'SEV4-FIX-PROBE', secret: 'BOGUS-PROBE-SECRET' }, { Authorization: bearer('alice-2026-11-24') });
  assert.equal(created.status, 200, 'signed-in webhook create must be 200, got ' + created.status);
  assert.ok(created.body.webhook && created.body.webhook.secret, 'creation response still discloses the secret once');
  const id = created.body.webhook.id;
  const list = await call('GET', '/api/webhooks');
  assert.equal(list.status, 200);
  const mine = (list.body.webhooks || []).find((w) => w.id === id);
  assert.ok(mine, 'created webhook appears in the list');
  assert.equal('secret' in mine, false, 'list must not carry the secret value');
  assert.equal(mine.secretSet, true, 'list carries secretSet=true instead');
  assert.ok(!(list.body.webhooks || []).some((w) => 'secret' in w), 'no listed webhook carries a secret');
  const del = await call('DELETE', '/api/webhooks/' + id, undefined, { Authorization: bearer('alice-2026-11-24') });
  assert.equal(del.status, 200);
});

test('reset-circuit: anon 403; admin 200 on a bogus name (no real breaker touched)', async () => {
  const anon = await call('POST', '/api/providers/reset-circuit', { name: 'bogus-provider-2026-11-24' });
  assert.equal(anon.status, 403, 'anon reset-circuit must be 403, got ' + anon.status);
  const admin = await call('POST', '/api/providers/reset-circuit', { name: 'bogus-provider-2026-11-24' }, { 'x-shaddai-admin': ADMIN });
  assert.equal(admin.status, 200, 'admin reset-circuit must be 200, got ' + admin.status + ' ' + JSON.stringify(admin.body));
  assert.equal(admin.body.reset, 'bogus-provider-2026-11-24');
});

test('forge/upload: anon 403 + nothing written; admin writes GLB + manifest entry', async () => {
  const glb = Buffer.from('BOGUS-PROBE-GLB-BYTES');
  const anon = await call('POST', '/api/forge/upload', glb, { 'Content-Type': 'application/octet-stream' });
  assert.equal(anon.status, 403, 'anon forge/upload must be 403, got ' + anon.status);
  const admin = await call('POST', '/api/forge/upload', glb, { 'Content-Type': 'application/octet-stream', 'x-shaddai-admin': ADMIN });
  assert.equal(admin.status, 200, 'admin forge/upload must be 200, got ' + admin.status + ' ' + JSON.stringify(admin.body));
  assert.ok(admin.body.id, 'response carries the new archetype id');
  const glbPath = path.join(FORGE_DIR, admin.body.id + '.glb');
  assert.equal(fs.existsSync(glbPath), true, 'GLB written to forge-models');
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'));
  assert.ok(manifest.archetypes[admin.body.id], 'manifest carries the new archetype');
  // Cleanup now (after() restores the manifest + sweeps stragglers).
  try { fs.unlinkSync(glbPath); } catch {}
});

test('rag/upload: anon 401; signed-in write lands under the session uid, never the body user', async () => {
  const anon = await call('POST', '/api/rag/upload', { user: RAG_VICTIM, name: 'probe.txt', text: 'BOGUS-PROBE marker alpha' });
  assert.equal(anon.status, 401, 'anon rag/upload must be 401, got ' + anon.status);
  const forged = await call('POST', '/api/rag/upload', { user: RAG_VICTIM, name: 'probe.txt', text: 'BOGUS-PROBE marker alpha' }, { 'x-user-id': RAG_VICTIM });
  assert.equal(forged.status, 401, 'forged x-user-id must not sign in, got ' + forged.status);
  const signed = await call('POST', '/api/rag/upload', { user: RAG_VICTIM, name: 'probe.txt', text: 'BOGUS-PROBE marker alpha' }, { Authorization: bearer(RAG_PAYER) });
  assert.equal(signed.status, 200, 'signed-in rag/upload must be 200, got ' + signed.status + ' ' + JSON.stringify(signed.body));
  assert.equal(signed.body.ok, true);
  // On disk: the doc is under the payer's namespace, never the victim's.
  assert.equal(fs.existsSync(path.join(RAG_SCRATCH, RAG_VICTIM)), false, 'no victim namespace must be created');
  assert.equal(fs.existsSync(path.join(RAG_SCRATCH, RAG_PAYER)), true, 'payer namespace must exist');
  // Signed-in list is session-scoped even when the URL names the victim.
  const payerDocs = await call('GET', '/api/rag/docs/' + RAG_VICTIM, undefined, { Authorization: bearer(RAG_PAYER) });
  assert.equal(payerDocs.status, 200);
  assert.equal((payerDocs.body.data || []).length, 1, 'signed-in list shows the payer doc, got ' + JSON.stringify(payerDocs.body));
  assert.equal(payerDocs.body.data[0].name, 'probe.txt');
  // Unsigned list of the victim namespace is empty — victim store untouched.
  const victimDocs = await call('GET', '/api/rag/docs/' + RAG_VICTIM);
  assert.equal(victimDocs.status, 200);
  assert.equal((victimDocs.body.data || []).length, 0, 'victim namespace must stay empty');
});

test('rag/docs + delete + search + ask: signed-in calls are session-scoped; unsigned keep the param namespace', async () => {
  // Search as payer naming the victim: must search the payer's store.
  const search = await call('POST', '/api/rag/search', { user: RAG_VICTIM, query: 'BOGUS-PROBE marker' }, { Authorization: bearer(RAG_PAYER) });
  assert.equal(search.status, 200, 'signed-in rag/search must be 200, got ' + search.status);
  assert.ok((search.body.data.results || []).length >= 1, 'search under session uid must find the payer doc, got ' + JSON.stringify(search.body));
  // Unsigned search under the victim namespace finds nothing (victim store empty).
  const searchAnon = await call('POST', '/api/rag/search', { user: RAG_VICTIM, query: 'BOGUS-PROBE marker' });
  assert.equal(searchAnon.status, 200);
  assert.equal((searchAnon.body.data.results || []).length, 0, 'unsigned victim-namespace search must be empty');
  // Ask as payer naming the victim with a no-match query: runs on the session
  // namespace and answers honestly without reaching the LLM (no docs match).
  const ask = await call('POST', '/api/rag/ask', { user: RAG_VICTIM, query: 'zzz-no-such-content-2026-11-24' }, { Authorization: bearer(RAG_PAYER) });
  assert.equal(ask.status, 200, 'signed-in rag/ask must be 200, got ' + ask.status);
  assert.match(ask.body.data.answer, /No documents found/, 'ask must answer honestly, got ' + JSON.stringify(ask.body));
  // Delete via a victim-namespaced URL as payer deletes the PAYER doc.
  const docs = await call('GET', '/api/rag/docs/' + RAG_PAYER, undefined, { Authorization: bearer(RAG_PAYER) });
  assert.equal((docs.body.data || []).length, 1);
  const docId = docs.body.data[0].id;
  const del = await call('DELETE', '/api/rag/docs/' + RAG_VICTIM + '/' + docId, undefined, { Authorization: bearer(RAG_PAYER) });
  assert.equal(del.status, 200, 'signed-in rag delete must be 200, got ' + del.status);
  const after = await call('GET', '/api/rag/docs/' + RAG_PAYER, undefined, { Authorization: bearer(RAG_PAYER) });
  assert.equal((after.body.data || []).length, 0, 'payer doc must be gone after session-scoped delete');
});

function mmoChars() {
  return JSON.parse(fs.readFileSync(path.join(MMO_SCRATCH, 'characters.json'), 'utf8'));
}

test('legacy shift: anon 401; attacker 403 with victim energy untouched; owner 200 spends energy', async () => {
  const anon = await call('POST', '/api/mmo/agent/shift/gatherer', { characterId: 'c1' });
  assert.equal(anon.status, 401, 'anon shift must be 401, got ' + anon.status);
  const forged = await call('POST', '/api/mmo/agent/shift/gatherer', { characterId: 'c1' }, { 'x-user-id': MMO_VICTIM });
  assert.equal(forged.status, 401, 'forged x-user-id must not sign in, got ' + forged.status);
  const attacker = await call('POST', '/api/mmo/agent/shift/gatherer', { characterId: 'c1' }, { Authorization: bearer(MMO_ATTACKER) });
  assert.equal(attacker.status, 403, 'attacker shift as victim must be 403, got ' + attacker.status);
  assert.equal(mmoChars().c1.stats.energy, 100, 'victim energy untouched by blocked attempts');
  const owner = await call('POST', '/api/mmo/agent/shift/gatherer', { characterId: 'c1' }, { Authorization: bearer(MMO_VICTIM) });
  assert.equal(owner.status, 200, 'owner shift must be 200, got ' + owner.status + ' ' + JSON.stringify(owner.body));
  assert.equal(owner.body.success, true);
  assert.equal(mmoChars().c1.stats.energy, 90, 'gatherer shift costs 10 energy');
});

test('legacy collect: anon 401; attacker 403; owner 200 credits Sparks', async () => {
  const anon = await call('POST', '/api/mmo/agent/collect/merchant', { characterId: 'c1' });
  assert.equal(anon.status, 401, 'anon collect must be 401, got ' + anon.status);
  const attacker = await call('POST', '/api/mmo/agent/collect/merchant', { characterId: 'c1' }, { Authorization: bearer(MMO_ATTACKER) });
  assert.equal(attacker.status, 403, 'attacker collect as victim must be 403, got ' + attacker.status);
  assert.equal(mmoChars().c1.currency.sparks, 0, 'no Sparks credited by blocked attempts');
  const owner = await call('POST', '/api/mmo/agent/collect/merchant', { characterId: 'c1' }, { Authorization: bearer(MMO_VICTIM) });
  assert.equal(owner.status, 200, 'owner collect must be 200, got ' + owner.status + ' ' + JSON.stringify(owner.body));
  assert.equal(owner.body.success, true);
  assert.equal(mmoChars().c1.currency.sparks, 20, 'merchant yield is 20 Sparks at level 1');
});

test('grant_ shift still 401s anon (agentBodies gate intact)', async () => {
  const anon = await call('POST', '/api/mmo/agent/shift/grant_xxx', {});
  assert.equal(anon.status, 401, 'anon grant_ shift must be 401, got ' + anon.status);
});
