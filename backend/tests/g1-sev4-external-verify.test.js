/* G1 SEV-4 BAND-EXTERNAL — PARENT VERIFICATION (2026-11-24, finish-shaddai).
 * Independently written against the fix lane's claim (no lane suite exists for
 * this fix — the lane's only artifacts are the code comments + scratch logs
 * in ~/workspace/scratch/sev4-external-fix-2026-11-24/). Verifies findings
 * 1-4, 6 + the webhooks secret strip (#7) from the 2026-11-24 ~01:25 probe
 * (~/workspace/scratch/sev4-external-2026-11-24/probe-results.md).
 * Finding 5 (legacy /shift + /collect) is NOT re-mounted here: it was already
 * parent-verified twice (shift-reorder + collect-reorder receipts, with
 * differentials) and is covered by server/tests/sev4-siblings.test.js, which
 * this run executes as regression evidence instead.
 *
 *   TMPDIR=$HOME/tmp node --test --test-force-exit backend/tests/g1-sev4-external-verify.test.js < /dev/null
 *
 * SAFETY: NODE_ENV=production (deployed posture: raw x-user-id ignored);
 * REQUIRE_AUTH unset; ADMIN_TOKEN unset (requireAdmin fails closed 500);
 * JWT_SECRET is a fixed test-only value. VERCEL_ENV=1 so requiring
 * server-production.js does NOT listen or start socket/TG lanes.
 * SHADDAI_DATA_DIR points the api-proxy stores (webhooks.json) at scratch;
 * SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST points the RAG index at scratch.
 * Hardcoded-path writes (backend/data/uploads, public/assets/forge-models)
 * are snapshotted before the run and md5/name-asserted byte-identical after.
 * All probe ids carry the 2026-11-24-g1extverify tag — never a real user. */
process.env.NODE_ENV = 'production';
process.env.VERCEL_ENV = '1';
delete process.env.REQUIRE_AUTH;
delete process.env.ADMIN_TOKEN;
process.env.JWT_SECRET = 'g1extverify-test-secret-only';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const REPO = path.join(__dirname, '..', '..');
const BACKEND = path.join(REPO, 'backend');
const SCRATCH = '/home/hatch/workspace/scratch/g1-sev4-external-verify-2026-11-24';
const SECRET = process.env.JWT_SECRET;

const UID = 'owner-2026-11-24-g1extverify';
const VICTIM = 'victim-2026-11-24-g1extverify';
const TAG = '2026-11-24-g1extverify';
const WH_SECRET = 'whsec-' + TAG + '-known-value';
const WH_URL = 'https://example.invalid/hook-' + TAG;

fs.mkdirSync(SCRATCH, { recursive: true });
process.env.SHADDAI_DATA_DIR = path.join(SCRATCH, 'data');
process.env.SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST = path.join(SCRATCH, 'rag');
fs.mkdirSync(process.env.SHADDAI_DATA_DIR, { recursive: true });
fs.mkdirSync(process.env.SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST, { recursive: true });

const md5 = (b) => crypto.createHash('md5').update(b).digest('hex');
const readIf = (p) => (fs.existsSync(p) ? fs.readFileSync(p) : null);

// Hardcoded-path snapshots (never written by a gated anon call; asserted after).
const UPLOADS_DIR = path.join(BACKEND, 'data', 'uploads');
const FORGE_DIR = path.join(REPO, 'public', 'assets', 'forge-models');
const FORGE_MANIFEST = path.join(FORGE_DIR, 'manifest.json');
const WRITE_TARGET = path.join(os.homedir(), 'sev4-verify-probe-' + TAG + '.txt');
const snapNames = (d) => (fs.existsSync(d) ? fs.readdirSync(d).sort() : null);
const UPLOADS_BEFORE = snapNames(UPLOADS_DIR);
const FORGE_BEFORE = snapNames(FORGE_DIR);
const MANIFEST_BEFORE = readIf(FORGE_MANIFEST);
if (fs.existsSync(WRITE_TARGET)) fs.unlinkSync(WRITE_TARGET);

const appApi = express();
appApi.use(express.json());
appApi.use('/api', require('../api-proxy-routes'));

// server-production.js exports { app, ... } and does NOT listen when
// VERCEL_ENV is set (guarded block at :3537). Supertest drives the app.
const prod = require('../server-production');
const appProd = prod.app;

function auth(uid) {
  return { Authorization: 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '30d' }) };
}
function bogusAuth(uid) {
  return { Authorization: 'Bearer ' + jwt.sign({ uid, type: 'guest' }, 'wrong-secret-not-the-test-one', { expiresIn: '30d' }) };
}

// ── Finding 1 — POST /api/write-file: requireAdmin (was ungated) ──────────
test('F1 write-file: anon valid body -> 500 admin-not-configured, no file written', async () => {
  const r = await request(appApi).post('/api/write-file')
    .send({ filePath: path.basename(WRITE_TARGET), content: 'pwn-' + TAG });
  assert.equal(r.status, 500, 'anon write-file must fail closed, got ' + r.status);
  assert.match(JSON.stringify(r.body), /admin not configured/);
  assert.equal(fs.existsSync(WRITE_TARGET), false, 'no file may be written by anon');
});
test('F1 write-file: anon empty body -> 500 (pre-fix: 400 filePath required)', async () => {
  const r = await request(appApi).post('/api/write-file').send({});
  assert.equal(r.status, 500);
  assert.equal(fs.existsSync(WRITE_TARGET), false);
});
test('F1 write-file: anon with bogus admin header -> 500 (fails closed before header check)', async () => {
  const r = await request(appApi).post('/api/write-file')
    .set('x-shaddai-admin', 'bogus-' + TAG)
    .send({ filePath: path.basename(WRITE_TARGET), content: 'pwn-' + TAG });
  assert.equal(r.status, 500);
  assert.equal(fs.existsSync(WRITE_TARGET), false);
});
test('F1 write-file: signed-in (no admin) valid body -> 500, no file written', async () => {
  const r = await request(appApi).post('/api/write-file').set(auth(UID))
    .send({ filePath: path.basename(WRITE_TARGET), content: 'pwn-' + TAG });
  assert.equal(r.status, 500, 'sign-in alone must not pass the admin gate, got ' + r.status);
  assert.equal(fs.existsSync(WRITE_TARGET), false);
});

// ── Finding 2 — POST /api/rag/upload: _requireSignedIn (was ungated) ─────
test('F2 rag/upload: anon -> 401, no victim RAG dir created', async () => {
  const r = await request(appApi).post('/api/rag/upload')
    .send({ user: VICTIM, text: 'secret-notes-' + TAG });
  assert.equal(r.status, 401, 'anon rag/upload must 401, got ' + r.status);
  assert.equal(fs.existsSync(path.join(process.env.SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST, VICTIM)), false);
});
test('F2 rag/upload: signed-in body user=victim -> 200, doc lands under SIGNER not victim', async () => {
  const r = await request(appApi).post('/api/rag/upload').set(auth(UID))
    .send({ user: VICTIM, name: 'probe-' + TAG + '.txt', text: 'hello-' + TAG });
  assert.equal(r.status, 200, 'signed-in rag/upload must pass, got ' + r.status + ' ' + JSON.stringify(r.body));
  const signerDocs = path.join(process.env.SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST, UID, 'docs.json');
  const victimDocs = path.join(process.env.SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST, VICTIM, 'docs.json');
  assert.equal(fs.existsSync(signerDocs), true, 'doc must be stored under the signer uid');
  assert.equal(fs.existsSync(victimDocs), false, 'doc must NOT be stored under the body-named victim');
  const docs = JSON.parse(fs.readFileSync(signerDocs, 'utf8'));
  assert.ok(docs.some((d) => String(d.name || '').includes(TAG)), 'seeded doc present under signer');
});
test('F2 rag/upload: signed-in list shows the doc under the signer', async () => {
  const r = await request(appApi).get('/api/rag/docs/' + UID).set(auth(UID));
  assert.equal(r.status, 200);
  assert.ok(JSON.stringify(r.body).includes(TAG));
});

// ── Finding 3 — POST /api/files/upload: _requireSignedIn (was ungated) ───
test('F3 files/upload: anon multipart file -> 401, uploads dir unchanged', async () => {
  const before = snapNames(UPLOADS_DIR);
  const r = await request(appApi).post('/api/files/upload')
    .attach('file', Buffer.from('pwn-' + TAG, 'utf8'), 'probe-' + TAG + '.txt');
  assert.equal(r.status, 401, 'anon files/upload must 401, got ' + r.status);
  assert.deepEqual(snapNames(UPLOADS_DIR), before, 'no file may land in uploads/');
});
test('F3 files/upload: signed-in no file -> 400 (gate passes, multer runs, nothing written)', async () => {
  const before = snapNames(UPLOADS_DIR);
  const r = await request(appApi).post('/api/files/upload').set(auth(UID)).send({});
  assert.equal(r.status, 400, 'signed-in empty upload must reach the handler 400, got ' + r.status);
  assert.deepEqual(snapNames(UPLOADS_DIR), before);
});

// ── Finding 4 — POST /api/forge/upload: requireAdmin (was open) ───────────
test('F4 forge/upload: anon raw GLB bytes -> 500 admin-not-configured, manifest identical', async () => {
  const r = await request(appProd).post('/api/forge/upload')
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.from('glTF-probe-' + TAG, 'utf8'));
  assert.equal(r.status, 500, 'anon forge/upload must fail closed, got ' + r.status);
  assert.deepEqual(snapNames(FORGE_DIR), FORGE_BEFORE, 'no GLB may be written');
  assert.equal(MANIFEST_BEFORE === null ? readIf(FORGE_MANIFEST) === null : (readIf(FORGE_MANIFEST) || Buffer.alloc(0)).equals(MANIFEST_BEFORE), true, 'manifest byte-identical');
});
test('F4 forge/upload: anon empty body -> 500 (pre-fix: 400 no data)', async () => {
  const r = await request(appProd).post('/api/forge/upload')
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.alloc(0));
  assert.equal(r.status, 500);
});
test('F4 forge/upload: signed-in (no admin) raw bytes -> 500', async () => {
  const r = await request(appProd).post('/api/forge/upload').set(auth(UID))
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.from('glTF-probe-' + TAG, 'utf8'));
  assert.equal(r.status, 500, 'sign-in alone must not pass the admin gate, got ' + r.status);
  assert.deepEqual(snapNames(FORGE_DIR), FORGE_BEFORE);
});

// ── Finding 6 — POST /api/providers/reset-circuit: requireAdmin (was 200) ─
test('F6 reset-circuit: anon bogus provider -> 500 (pre-fix: 200 ok:true)', async () => {
  const r = await request(appProd).post('/api/providers/reset-circuit')
    .send({ name: 'bogus-provider-' + TAG });
  assert.equal(r.status, 500, 'anon reset-circuit must fail closed, got ' + r.status);
});
test('F6 reset-circuit: anon empty body -> 500 (pre-fix: 400 provider name required)', async () => {
  const r = await request(appProd).post('/api/providers/reset-circuit').send({});
  assert.equal(r.status, 500);
});
test('F6 reset-circuit: signed-in (no admin) bogus provider -> 500', async () => {
  const r = await request(appProd).post('/api/providers/reset-circuit').set(auth(UID))
    .send({ name: 'bogus-provider-' + TAG });
  assert.equal(r.status, 500);
});

// ── Finding 7 — GET /api/webhooks: secret stripped (was leaked to anon) ───
let seededId = null;
test('F7 webhooks: seed one webhook signed-in (secret disclosed once, at creation)', async () => {
  const r = await request(appApi).post('/api/webhooks').set(auth(UID))
    .send({ url: WH_URL, secret: WH_SECRET, name: 'verify-' + TAG });
  assert.equal(r.status, 200, 'seed POST must 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  assert.equal(r.body.webhook.secret, WH_SECRET, 'creation response carries the secret once, by design');
  seededId = r.body.webhook.id;
});
test('F7 webhooks: anon GET list contains NO secret value, entries carry secretSet:true', async () => {
  const r = await request(appApi).get('/api/webhooks');
  assert.equal(r.status, 200);
  const raw = JSON.stringify(r.body);
  assert.equal(raw.includes(WH_SECRET), false, 'known secret value must not appear in the anon list');
  assert.equal(raw.includes('"secret"'), false, 'no "secret" key may appear in the list payload');
  const mine = (r.body.webhooks || []).find((w) => w.id === seededId);
  assert.ok(mine, 'seeded webhook present in list');
  assert.equal(mine.secretSet, true, 'UI still sees secretSet boolean');
  assert.equal(mine.url, WH_URL);
});
test('F7 webhooks: signed-in GET list also strips the secret', async () => {
  const r = await request(appApi).get('/api/webhooks').set(auth(UID));
  assert.equal(r.status, 200);
  assert.equal(JSON.stringify(r.body).includes(WH_SECRET), false);
  assert.equal(JSON.stringify(r.body).includes('"secret"'), false);
});
test('F7 webhooks: cleanup — signed-in owner DELETE removes the seed', async () => {
  const r = await request(appApi).delete('/api/webhooks/' + seededId).set(auth(UID));
  assert.equal(r.status, 200, 'owner DELETE must 200, got ' + r.status);
  const after = await request(appApi).get('/api/webhooks');
  assert.equal((after.body.webhooks || []).some((w) => w.id === seededId), false);
});

// ── Regression guards: the band gates this fix sits beside ────────────────
test('REG webhooks POST anon -> 401 (band gate intact)', async () => {
  const r = await request(appApi).post('/api/webhooks').send({ url: WH_URL });
  assert.equal(r.status, 401);
});
test('REG webhook/log anon -> 200 empty (session-only band change intact)', async () => {
  const r = await request(appApi).get('/api/webhook/log');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.log, []);
});
test('REG bogus Bearer on gated routes -> 401 (bad token is not identity)', async () => {
  const r1 = await request(appApi).post('/api/rag/upload').set(bogusAuth(UID)).send({ text: 'x' });
  assert.equal(r1.status, 401);
  const r2 = await request(appApi).post('/api/files/upload').set(bogusAuth(UID)).send({});
  assert.equal(r2.status, 401);
});

test.after(() => {
  // Hygiene: hardcoded paths byte-identical; probe residue removed.
  assert.deepEqual(snapNames(UPLOADS_DIR), UPLOADS_BEFORE, 'uploads/ listing identical after run');
  assert.deepEqual(snapNames(FORGE_DIR), FORGE_BEFORE, 'forge-models/ listing identical after run');
  if (MANIFEST_BEFORE === null) assert.equal(readIf(FORGE_MANIFEST), null);
  else assert.ok((readIf(FORGE_MANIFEST) || Buffer.alloc(0)).equals(MANIFEST_BEFORE), 'forge manifest byte-identical after run');
  assert.equal(fs.existsSync(WRITE_TARGET), false, 'write-file probe target absent after run');
  assert.equal(fs.existsSync(path.join(process.env.SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST, VICTIM)), false, 'no victim RAG dir after run');
  // Remove the signer's probe RAG dir so no residue remains in scratch.
  try { fs.rmSync(path.join(process.env.SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST, UID), { recursive: true, force: true }); } catch (_) {}
});
