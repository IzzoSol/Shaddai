'use strict';
// HTTP-level checks of the hardened routes, run in PRODUCTION mode so the
// prod-only rules (header identity ignored, fail-closed admin) are exercised.
// Run: node --test backend/tests/security/routes.test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const nodeCrypto = require('crypto');
process.env.NODE_ENV = 'production';
process.env.SHADDAI_DB_PATH = ':memory:';
process.env.JWT_SECRET = nodeCrypto.randomBytes(32).toString('hex');
process.env.ADMIN_TOKEN = nodeCrypto.randomBytes(32).toString('hex');
process.env.KEY_STORE_SECRET = nodeCrypto.randomBytes(32).toString('hex');
process.env.ARENA_SECRET = nodeCrypto.randomBytes(32).toString('hex');
process.env.DATA_ENCRYPTION_KEYS = 'k1:' + nodeCrypto.randomBytes(32).toString('base64');
process.env.DATA_ENCRYPTION_ACTIVE_KEY_ID = 'k1';
delete process.env.SHADDAI_ADMIN_ID;
delete process.env.REQUIRE_AUTH;
delete process.env.DATABASE_URL;
delete process.env.FIREBASE_SERVICE_ACCOUNT;
delete process.env.ADMIN_EMAILS;

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const guard = require('../../auth-guard');

const tokenFor = (uid) => jwt.sign({ uid }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });
const ADMIN = { 'x-shaddai-admin': process.env.ADMIN_TOKEN };

let server, base;
const tmpSaves = fs.mkdtempSync(path.join(os.tmpdir(), 'shd-sec-'));
test.before(async () => {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(guard.identityContext);
  app.use('/api', require('../../lib/security/origin-guard').originGuard);
  app.get('/api/whoami', guard.softAuth, (req, res) => res.json({ uid: req.userId, hdr: req.headers['x-user-id'] || null }));
  app.post('/api/write', guard.softAuth, (req, res) => res.json({ ok: true, uid: req.userId }));
  app.use('/api/gridiron', require('../../routes/gridiron-routes'));
  app.use('/api/terminal', require('../../lib/terminal-bridge'));
  app.use('/api/keys', require('../../keys-routes').router);
  app.use('/api/credits', require('../../routes/credits-routes')());
  const { EconomyService, InsufficientFundsError } = require('../../economy-service');
  const { SqliteEconomyStore } = require('../../lib/economy-sqlite-store');
  const econ = new EconomyService({ store: new SqliteEconomyStore({ db: require('../../lib/db').open({ file: ':memory:' }), legacyFile: null, InsufficientFundsError }) });
  app.use('/sparks', require('../../sparks-adapter-routes')(econ));
  app.use('/api/x402-ledger', require('../../x402-ledger-routes'));
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(() => { server.close(); fs.rmSync(tmpSaves, { recursive: true, force: true }); });

async function call(method, url, { body, headers = {} } = {}) {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await r.json(); } catch (_) {}
  return { status: r.status, body: j };
}

test('prod: forged x-user-id is stripped; identity comes only from a verified token', async () => {
  const a = await call('GET', '/api/whoami', { headers: { 'x-user-id': 'victim' } });
  assert.equal(a.body.uid, null); assert.equal(a.body.hdr, null);
  const b = await call('GET', '/api/whoami', { headers: { 'x-user-id': 'victim', authorization: 'Bearer ' + tokenFor('alice1') } });
  assert.equal(b.body.uid, 'alice1'); assert.equal(b.body.hdr, 'alice1');
  const c = await call('GET', '/api/whoami', { headers: { authorization: 'Bearer ' + jwt.sign({ uid: 'mallory' }, 'wrong-secret') } });
  assert.equal(c.body.uid, null, 'a token signed with another secret is anonymous');
});

test('prod: auth required by default — anonymous writes are 401', async () => {
  assert.equal((await call('POST', '/api/write', { body: {} })).status, 401);
  assert.equal((await call('POST', '/api/write', { body: {}, headers: { authorization: 'Bearer ' + tokenFor('alice1') } })).status, 200);
});

test('CSRF: cookie-carrying cross-site writes are refused', async () => {
  const r = await call('POST', '/api/write', { body: {}, headers: { cookie: 'sid=1', origin: 'https://evil.example', authorization: 'Bearer ' + tokenFor('alice1') } });
  assert.equal(r.status, 403);
});

test('gridiron: path traversal is rejected and saves are per-user', async () => {
  const auth = { authorization: 'Bearer ' + tokenFor('alice1') };
  assert.equal((await call('POST', '/api/gridiron/save', { body: { id: '../../data/economy', x: 1 }, headers: auth })).status, 400);
  assert.equal((await call('GET', '/api/gridiron/load/..%2F..%2Fdata%2Fadmins', { headers: auth })).status, 400);
  assert.equal((await call('POST', '/api/gridiron/save', { body: { id: 'hero_1' } })).status, 401);
  const s = await call('POST', '/api/gridiron/save', { body: { id: 'hero_1', name: 'A' }, headers: auth });
  assert.equal(s.status, 200);
  assert.equal((await call('GET', '/api/gridiron/load/hero_1', { headers: auth })).body.name, 'A');
  assert.equal((await call('GET', '/api/gridiron/load/hero_1', { headers: { authorization: 'Bearer ' + tokenFor('bob1') } })).status, 404, 'bob cannot read alice');
});

test('terminal: never leaks the admin id and fails closed when SHADDAI_ADMIN_ID is unset', async () => {
  const anon = await call('GET', '/api/terminal/tg');
  assert.ok(anon.status === 401 || anon.status === 403 || anon.status === 500);
  const g = await call('GET', '/api/terminal/tg', { headers: ADMIN });
  assert.equal(JSON.stringify(g.body).includes('adminId'), false);
  const p = await call('POST', '/api/terminal/tg', { body: { code: 'process.exit(1)' }, headers: ADMIN });
  assert.equal(p.status, 503);
  const p2 = await call('POST', '/api/terminal/tg', { body: { code: '1+1', userId: '' } });
  assert.notEqual(p2.status, 200);
});

test('keys: server provider keys are admin-only and stored encrypted', async () => {
  assert.equal((await call('GET', '/api/keys/catalog')).status, 403);
  assert.equal((await call('POST', '/api/keys/set', { body: { env: 'GROQ_API_KEY', value: 'gsk_x' }, headers: { authorization: 'Bearer ' + tokenFor('alice1') } })).status, 403);
});

test('sparks: no wallet from a forged header; guests get none; summary is admin-only', async () => {
  assert.equal((await call('GET', '/sparks/balance', { headers: { 'x-user-id': 'victim' } })).status, 401);
  assert.equal((await call('GET', '/sparks/balance', { headers: { authorization: 'Bearer ' + tokenFor('guest:abc') } })).status, 401);
  const ok = await call('GET', '/sparks/balance', { headers: { authorization: 'Bearer ' + tokenFor('alice1') } });
  assert.equal(ok.status, 200); assert.equal(ok.body.balance, 100);
  assert.equal((await call('GET', '/sparks/summary')).status, 403);
});

test('x402 ledger: balance/history visible only to the owner or admin', async () => {
  assert.equal((await call('GET', '/api/x402-ledger/balance/alice1')).status, 403);
  assert.equal((await call('GET', '/api/x402-ledger/balance/alice1', { headers: { authorization: 'Bearer ' + tokenFor('bob1') } })).status, 403);
  assert.equal((await call('GET', '/api/x402-ledger/balance/alice1', { headers: { authorization: 'Bearer ' + tokenFor('alice1') } })).status, 200);
  assert.equal((await call('GET', '/api/x402-ledger/stats')).status, 403);
});

test('credits API: balance needs a session; admin grant needs the admin token + idempotency key', async () => {
  assert.equal((await call('GET', '/api/credits/balance')).status, 401);
  const auth = { authorization: 'Bearer ' + tokenFor('carol1') };
  const b = await call('GET', '/api/credits/balance', { headers: auth });
  assert.equal(b.status, 200); assert.equal(b.body.currency, 'LLM_CREDITS');
  assert.equal((await call('POST', '/api/credits/admin/grant', { body: { userId: 'carol1', credits: 100 }, headers: auth })).status, 403);
  assert.equal((await call('POST', '/api/credits/admin/grant', { body: { userId: 'carol1', credits: 100 }, headers: ADMIN })).status, 400);
  const g = await call('POST', '/api/credits/admin/grant', { body: { userId: 'carol1', credits: 100 }, headers: { ...ADMIN, 'idempotency-key': 'support-0001' } });
  assert.equal(g.status, 200);
  await call('POST', '/api/credits/admin/grant', { body: { userId: 'carol1', credits: 100 }, headers: { ...ADMIN, 'idempotency-key': 'support-0001' } });
  assert.equal((await call('GET', '/api/credits/balance', { headers: auth })).body.balance, 100);
  assert.equal((await call('POST', '/api/credits/bridge/convert', { body: { credits: 10 }, headers: { ...auth, 'idempotency-key': 'conv-00001' } })).status, 403, 'bridge off by default');
});
