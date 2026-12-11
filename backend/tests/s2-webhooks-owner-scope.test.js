/* S2 WEBHOOKS — OWNER SCOPE (audit 2026-12-10, slice A4).
 * The /api/webhooks registry was global: GET returned everyone's `secret`,
 * a guest could subscribe to `*`, anyone could delete any webhook, and
 * delivery followed redirects (SSRF). This suite proves the fixed contract:
 *   - requireRealUser on all CRUD (guest + anon -> 401)
 *   - list/get/delete scoped to the verified owner (cross-user -> 403,
 *     other users' webhooks invisible in lists)
 *   - the secret NEVER appears in any response (create included — the
 *     old "disclosed once at creation" behaviour is gone on purpose)
 *   - '*' wildcard rejected for non-admin (403), explicit events required
 *   - cap 10 webhooks per user
 *   - the /test endpoint is owner-only and delivers through the signed
 *     safeFetch path (a .invalid target fails closed with success:false
 *     and no request leaves the box)
 *
 *   TMPDIR=$HOME/tmp node --test --test-force-exit backend/tests/s2-webhooks-owner-scope.test.js < /dev/null
 *
 * SAFETY: NODE_ENV=production (deployed posture: raw x-user-id ignored);
 * JWT_SECRET is a fixed test-only value. SHADDAI_DATA_DIR points the
 * api-proxy stores (webhooks.json) at scratch. All probe ids carry the
 * 2026-12-10-s2a4 tag — never a real user. */
process.env.NODE_ENV = 'production';
process.env.VERCEL_ENV = '1';
delete process.env.REQUIRE_AUTH;
delete process.env.ADMIN_TOKEN;
process.env.JWT_SECRET = 's2a4-test-secret-only';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const REPO = path.join(__dirname, '..', '..');
const BACKEND = path.join(REPO, 'backend');
const SCRATCH = '/home/hatch/workspace/scratch/s2-webhooks-owner-scope-2026-12-10';
const SECRET = process.env.JWT_SECRET;

const TAG = '2026-12-10-s2a4';
const A = 'alice-' + TAG;
const B = 'bob-' + TAG;
const GUEST = 'guest:guest-' + TAG;
const CAP_USER = 'cap-' + TAG;
const SECRET_A = 'whsec-' + TAG + '-alice-known-value';
const SECRET_B = 'whsec-' + TAG + '-bob-known-value';
const URL_A = 'https://example.invalid/hook-a-' + TAG;
const URL_B = 'https://example.invalid/hook-b-' + TAG;

fs.mkdirSync(SCRATCH, { recursive: true });
process.env.SHADDAI_DATA_DIR = path.join(SCRATCH, 'data');
process.env.SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST = path.join(SCRATCH, 'rag');
fs.mkdirSync(process.env.SHADDAI_DATA_DIR, { recursive: true });
fs.mkdirSync(process.env.SHADDAI_RAG_ROOT_OVERRIDE_FOR_TEST, { recursive: true });

const appApi = express();
appApi.use(express.json());
appApi.use('/api', require('../api-proxy-routes'));

function auth(uid) {
  return { Authorization: 'Bearer ' + jwt.sign({ uid, type: 'guest' }, SECRET, { expiresIn: '30d' }) };
}

async function createWebhook(uid, body) {
  return request(appApi).post('/api/webhooks').set(auth(uid)).send(body);
}

let idA = null;
let idB = null;

test('S2 guest POST -> 401 (guest cannot subscribe)', async () => {
  const r = await createWebhook(GUEST, { url: URL_A, events: ['job:created'], secret: SECRET_A });
  assert.equal(r.status, 401, 'guest subscribe must 401, got ' + r.status + ' ' + JSON.stringify(r.body));
  assert.match(JSON.stringify(r.body), /sign in with an account/);
  const mine = await request(appApi).get('/api/webhooks').set(auth(GUEST));
  assert.equal(mine.status, 401, 'guest list must 401, got ' + mine.status);
});

test('S2 anon POST -> 401, anon GET list -> 401', async () => {
  const r1 = await request(appApi).post('/api/webhooks').send({ url: URL_A, events: ['job:created'] });
  assert.equal(r1.status, 401);
  const r2 = await request(appApi).get('/api/webhooks');
  assert.equal(r2.status, 401);
});

test('S2 A creates with explicit events: 200, secret never returned', async () => {
  const r = await createWebhook(A, { url: URL_A, events: ['job:created'], secret: SECRET_A, name: 'a-' + TAG });
  assert.equal(r.status, 200, 'A create must 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  assert.equal(r.body.webhook.owner, A);
  assert.deepEqual(r.body.webhook.events, ['job:created']);
  assert.equal('secret' in r.body.webhook, false, 'create response must not carry a secret key');
  assert.equal(JSON.stringify(r.body).includes(SECRET_A), false, 'known secret value must not appear in create response');
  assert.equal(r.body.webhook.secretSet, true, 'create carries secretSet:true instead');
  idA = r.body.webhook.id;
  assert.ok(idA, 'create returns an id');
});

test('S2 A creates without a secret: 200, server-generated, secretSet true', async () => {
  const r = await createWebhook(A, { url: 'https://example.invalid/hook-a2-' + TAG, events: ['bid:placed'], name: 'a2-' + TAG });
  assert.equal(r.status, 200, 'A create (no secret) must 200, got ' + r.status);
  assert.equal('secret' in r.body.webhook, false);
  assert.equal(r.body.webhook.secretSet, true, 'server-generated secret is recorded as set');
  // Cleanup: this one is not needed by later tests.
  const del = await request(appApi).delete('/api/webhooks/' + r.body.webhook.id).set(auth(A));
  assert.equal(del.status, 200);
});

test('S2 wildcard rejected for non-admin; nothing registered', async () => {
  const before = await request(appApi).get('/api/webhooks').set(auth(A));
  assert.equal(before.status, 200);
  const r1 = await createWebhook(A, { url: URL_A, events: ['*'], name: 'wild-' + TAG });
  assert.equal(r1.status, 403, 'bare * must 403, got ' + r1.status);
  assert.match(JSON.stringify(r1.body), /admin-only/);
  const r2 = await createWebhook(A, { url: URL_A, events: ['job:created', '*'], name: 'wild2-' + TAG });
  assert.equal(r2.status, 403, 'mixed * must 403, got ' + r2.status);
  const after = await request(appApi).get('/api/webhooks').set(auth(A));
  assert.equal(after.body.total, before.body.total, 'rejected wildcards must not register anything');
});

test('S2 explicit events required', async () => {
  const r1 = await createWebhook(A, { url: URL_A, name: 'noev-' + TAG });
  assert.equal(r1.status, 400, 'missing events must 400, got ' + r1.status);
  const r2 = await createWebhook(A, { url: URL_A, events: [], name: 'emptyev-' + TAG });
  assert.equal(r2.status, 400, 'empty events must 400, got ' + r2.status);
  const r3 = await createWebhook(A, { url: URL_A, events: [''], name: 'blankev-' + TAG });
  assert.equal(r3.status, 400, 'blank event name must 400, got ' + r3.status);
});

test('S2 internal / non-http URLs rejected at registration', async () => {
  const r1 = await createWebhook(A, { url: 'http://127.0.0.1:9/hook', events: ['job:created'] });
  assert.equal(r1.status, 400, 'loopback URL must 400, got ' + r1.status);
  const r2 = await createWebhook(A, { url: 'javascript:alert(1)', events: ['job:created'] });
  assert.equal(r2.status, 400, 'javascript: URL must 400, got ' + r2.status);
});

test('S2 lists are owner-scoped; no secret in any list', async () => {
  const rb = await createWebhook(B, { url: URL_B, events: ['bid:placed'], secret: SECRET_B, name: 'b-' + TAG });
  assert.equal(rb.status, 200, 'B create must 200, got ' + rb.status);
  idB = rb.body.webhook.id;
  const la = await request(appApi).get('/api/webhooks').set(auth(A));
  assert.equal(la.status, 200);
  assert.ok((la.body.webhooks || []).some((w) => w.id === idA), 'A list contains own webhook');
  assert.equal((la.body.webhooks || []).some((w) => w.id === idB), false, 'A list must not contain B webhook');
  assert.equal(JSON.stringify(la.body).includes(SECRET_A), false, 'A list must not leak A secret');
  assert.equal(JSON.stringify(la.body).includes(SECRET_B), false, 'A list must not leak B secret');
  assert.equal(JSON.stringify(la.body).includes('"secret"'), false, 'no "secret" key in any list payload');
  const lb = await request(appApi).get('/api/webhooks').set(auth(B));
  assert.equal(lb.status, 200);
  assert.ok((lb.body.webhooks || []).some((w) => w.id === idB), 'B list contains own webhook');
  assert.equal((lb.body.webhooks || []).some((w) => w.id === idA), false, 'B list must not contain A webhook');
});

test('S2 B GET A webhook -> 403; A GET own -> 200 sanitized; anon -> 401; unknown -> 404', async () => {
  const rb = await request(appApi).get('/api/webhooks/' + idA).set(auth(B));
  assert.equal(rb.status, 403, 'cross-user GET must 403, got ' + rb.status);
  assert.equal(JSON.stringify(rb.body).includes(SECRET_A), false);
  const ra = await request(appApi).get('/api/webhooks/' + idA).set(auth(A));
  assert.equal(ra.status, 200, 'owner GET must 200, got ' + ra.status);
  assert.equal(ra.body.webhook.id, idA);
  assert.equal('secret' in ra.body.webhook, false);
  assert.equal(JSON.stringify(ra.body).includes(SECRET_A), false);
  const anon = await request(appApi).get('/api/webhooks/' + idA);
  assert.equal(anon.status, 401);
  const missing = await request(appApi).get('/api/webhooks/wh_nope-' + TAG).set(auth(A));
  assert.equal(missing.status, 404);
});

test('S2 B DELETE A webhook -> 403 and it survives; A DELETE own -> 200', async () => {
  const created = await createWebhook(A, { url: 'https://example.invalid/hook-del-' + TAG, events: ['job:created'], name: 'del-' + TAG });
  assert.equal(created.status, 200);
  const id = created.body.webhook.id;
  const bob = await request(appApi).delete('/api/webhooks/' + id).set(auth(B));
  assert.equal(bob.status, 403, 'cross-user DELETE must 403, got ' + bob.status);
  const still = await request(appApi).get('/api/webhooks/' + id).set(auth(A));
  assert.equal(still.status, 200, 'webhook must survive cross-user DELETE');
  const owner = await request(appApi).delete('/api/webhooks/' + id).set(auth(A));
  assert.equal(owner.status, 200, 'owner DELETE must 200, got ' + owner.status);
  const gone = await request(appApi).get('/api/webhooks/' + id).set(auth(A));
  assert.equal(gone.status, 404);
});

test('S2 cap: 10 per user, 11th -> 403', async () => {
  for (let i = 0; i < 10; i++) {
    const r = await createWebhook(CAP_USER, { url: 'https://example.invalid/cap-' + i + '-' + TAG, events: ['job:created'], name: 'cap-' + i });
    assert.equal(r.status, 200, 'cap create ' + i + ' must 200, got ' + r.status + ' ' + JSON.stringify(r.body));
  }
  const r11 = await createWebhook(CAP_USER, { url: 'https://example.invalid/cap-10-' + TAG, events: ['job:created'], name: 'cap-10' });
  assert.equal(r11.status, 403, '11th webhook must 403, got ' + r11.status);
  assert.match(JSON.stringify(r11.body), /limit reached/);
});

test('S2 test endpoint: anon 401, other user 403, owner delivery fails closed via safeFetch', async () => {
  const created = await createWebhook(A, { url: 'https://example.invalid/hook-test-' + TAG, events: ['job:created'], name: 't-' + TAG });
  assert.equal(created.status, 200);
  const id = created.body.webhook.id;
  const anon = await request(appApi).post('/api/webhooks/' + id + '/test');
  assert.equal(anon.status, 401, 'anon test must 401, got ' + anon.status);
  const bob = await request(appApi).post('/api/webhooks/' + id + '/test').set(auth(B));
  assert.equal(bob.status, 403, 'cross-user test must 403, got ' + bob.status);
  // .invalid never resolves: safeFetch refuses before any request leaves the
  // box, so the owner test fails closed with success:false (not a 2xx).
  const owner = await request(appApi).post('/api/webhooks/' + id + '/test').set(auth(A));
  assert.equal(owner.status, 500, 'owner test to unresolvable host must 500, got ' + owner.status + ' ' + JSON.stringify(owner.body));
  assert.equal(owner.body.success, false);
  const del = await request(appApi).delete('/api/webhooks/' + id).set(auth(A));
  assert.equal(del.status, 200);
});

test.after(() => {
  try { fs.rmSync(SCRATCH, { recursive: true, force: true }); } catch {}
});
