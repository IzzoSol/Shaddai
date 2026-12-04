'use strict';
// Crypto-agile module, config/identity rules, boot check, BYOK, SSRF guard,
// sandbox and the per-user envelope-encrypted key store.
// Run: node --test backend/tests/security/crypto.test.js
process.env.NODE_ENV = 'test';
process.env.SHADDAI_DB_PATH = ':memory:';
delete process.env.DATA_ENCRYPTION_KEYS;
delete process.env.KEY_STORE_SECRET;
const test = require('node:test');
const assert = require('node:assert/strict');
const nodeCrypto = require('crypto');
const sc = require('../../lib/security/crypto');

const k32 = () => nodeCrypto.randomBytes(32).toString('base64');

test('AES-256-GCM AEAD round-trips and rejects tampering / wrong AAD', () => {
  const key = nodeCrypto.randomBytes(32);
  const box = sc.aeadEncrypt(key, 'hello', 'ctx');
  assert.equal(sc.aeadDecrypt(key, box, 'ctx').toString(), 'hello');
  assert.throws(() => sc.aeadDecrypt(key, box, 'other'));
  const bad = { ...box, ct: Buffer.from(box.ct).fill(0) };
  assert.throws(() => sc.aeadDecrypt(key, bad, 'ctx'));
});

test('envelope encryption: per-record DEK, context-bound, rotation via rewrap', () => {
  process.env.DATA_ENCRYPTION_KEYS = 'k1:' + k32();
  process.env.DATA_ENCRYPTION_ACTIVE_KEY_ID = 'k1';
  sc._resetForTests();
  const a = sc.envelopeEncrypt('secret-value', 'user-secret:u1:X');
  const b = sc.envelopeEncrypt('secret-value', 'user-secret:u1:X');
  assert.notEqual(a, b, 'fresh DEK + IV every time');
  assert.ok(sc.isEnvelope(a));
  assert.ok(!a.includes('secret-value'));
  assert.equal(sc.envelopeKeyId(a), 'k1');
  assert.equal(sc.envelopeDecrypt(a, 'user-secret:u1:X'), 'secret-value');
  assert.throws(() => sc.envelopeDecrypt(a, 'user-secret:u2:X'), 'a ciphertext cannot be replayed for another user');
  // rotate: add k2 as active, old ciphertexts still open, rewrap moves them
  process.env.DATA_ENCRYPTION_KEYS = 'k1:' + process.env.DATA_ENCRYPTION_KEYS.split(':')[1] + ',k2:' + k32();
  process.env.DATA_ENCRYPTION_ACTIVE_KEY_ID = 'k2';
  sc._resetForTests();
  assert.equal(sc.envelopeDecrypt(a, 'user-secret:u1:X'), 'secret-value');
  const r = sc.envelopeRewrap(a, 'user-secret:u1:X');
  assert.equal(sc.envelopeKeyId(r), 'k2');
  assert.equal(sc.envelopeDecrypt(r, 'user-secret:u1:X'), 'secret-value');
  delete process.env.DATA_ENCRYPTION_KEYS; delete process.env.DATA_ENCRYPTION_ACTIVE_KEY_ID;
  sc._resetForTests();
});

test('KEK derives from KEY_STORE_SECRET (HKDF-SHA-384) when no keyring is set', () => {
  process.env.KEY_STORE_SECRET = 'x'.repeat(40);
  sc._resetForTests();
  const e = sc.envelopeEncrypt('v', 'c');
  assert.equal(sc.envelopeKeyId(e), 'ks1');
  assert.equal(sc.envelopeDecrypt(e, 'c'), 'v');
  delete process.env.KEY_STORE_SECRET; sc._resetForTests();
});

test('production refuses to encrypt without a KEK (no plaintext fallback)', () => {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production'; sc._resetForTests();
  try { assert.throws(() => sc.envelopeEncrypt('v', 'c'), (e) => e.code === 'NO_KEK'); }
  finally { process.env.NODE_ENV = prev; sc._resetForTests(); }
});

test('Argon2id password hashing (PHC) verifies and rejects', async () => {
  const h = await sc.hashPassword('correct horse battery staple');
  assert.match(h, /^\$argon2id\$/);
  assert.equal((await sc.verifyPassword('correct horse battery staple', h)).ok, true);
  assert.equal((await sc.verifyPassword('wrong', h)).ok, false);
});

test('SHA-384 default digest, constant-time compare, PQ capability report', () => {
  assert.equal(sc.digest('a').length, 96);
  assert.equal(sc.timingSafeEqualStr('abc', 'abc'), true);
  assert.equal(sc.timingSafeEqualStr('abc', 'abd'), false);
  assert.equal(sc.timingSafeEqualStr('abc', 'abcd'), false);
  const caps = sc.capabilities();
  assert.equal(typeof caps.mlKem768, 'boolean');
  const kp = sc.generateSigningKeyPair();
  const sig = sc.sign('msg', kp.privateKey);
  assert.equal(sc.verifySignature('msg', sig, kp.publicKey), true);
  assert.equal(sc.verifySignature('msg2', sig, kp.publicKey), false);
});

test('identity rules: no shared "local"/guest-ish owners, strict charset', () => {
  const { isRealUserId, authRequired } = require('../../lib/security/config');
  for (const bad of ['', 'local', 'anon', 'admin', 'null', 'a b', '../x', 'x'.repeat(129)]) assert.equal(isRealUserId(bad), false, bad);
  assert.equal(isRealUserId('firebaseUid123'), true);
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production'; delete process.env.REQUIRE_AUTH;
  try {
    assert.equal(authRequired(), true, 'production defaults to auth required');
    process.env.REQUIRE_AUTH = 'false';
    assert.equal(authRequired(), true, 'REQUIRE_AUTH=false alone is not enough');
    process.env.ALLOW_ANONYMOUS_PRODUCTION = 'true';
    assert.equal(authRequired(), false);
  } finally { process.env.NODE_ENV = prev; delete process.env.REQUIRE_AUTH; delete process.env.ALLOW_ANONYMOUS_PRODUCTION; }
});

test('boot check: production refuses to start without the five secrets', () => {
  const bc = require('../../lib/security/boot-check');
  let code = null; const log = { error() {} };
  bc.enforce({ env: { NODE_ENV: 'production' }, exit: (c) => { code = c; }, log });
  assert.equal(code, 1);
  const good = { NODE_ENV: 'production', SHADDAI_ADMIN_ID: '123456789', ADMIN_TOKEN: 'a'.repeat(40), JWT_SECRET: 'b'.repeat(40), KEY_STORE_SECRET: 'c'.repeat(40), ARENA_SECRET: 'd'.repeat(40) };
  code = null; bc.enforce({ env: good, exit: (c) => { code = c; }, log });
  assert.equal(code, null);
  code = null; bc.enforce({ env: { ...good, JWT_SECRET: 'change-me-change-me-change-me-change-me' }, exit: (c) => { code = c; }, log });
  assert.equal(code, 1, 'weak placeholder secrets are refused');
  code = null; bc.enforce({ env: { NODE_ENV: 'development' }, exit: (c) => { code = c; }, log });
  assert.equal(code, null, 'dev boots');
});

test('BYOK: format check off-prod, live check in prod, cached by HMAC fingerprint', async () => {
  const byok = require('../../lib/security/byok');
  byok._clearCache();
  const good = 'gsk_' + 'A'.repeat(52);
  assert.equal(await byok.verifyKey('not-a-key', { mode: 'format' }), null);
  assert.equal(await byok.verifyKey(good, { mode: 'format' }), 'groq');
  let calls = 0;
  const ok = async () => { calls++; return { status: 200 }; };
  const no = async () => { calls++; return { status: 401 }; };
  assert.equal(await byok.verifyKey(good, { mode: 'live', fetchImpl: ok }), 'groq');
  assert.equal(await byok.verifyKey(good, { mode: 'live', fetchImpl: ok }), 'groq');
  assert.equal(calls, 1, 'second check is served from cache');
  const bad = 'gsk_' + 'B'.repeat(52);
  assert.equal(await byok.verifyKey(bad, { mode: 'live', fetchImpl: no }), null, 'a revoked/fake key is not BYOK');
});

test('SSRF guard blocks private, loopback, metadata, encoded and credentialed URLs', async () => {
  const g = require('../../lib/ssrf-guard');
  for (const u of ['http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/', 'http://2130706433/',
    'http://10.0.0.1/', 'http://192.168.1.1/', 'http://[::ffff:127.0.0.1]/', 'http://user:pw@example.com/', 'file:///etc/passwd', 'gopher://x/']) {
    await assert.rejects(() => g.assertPublicUrl(u), u);
  }
  assert.equal(g.hostIsBlockedLiteral('8.8.8.8'), false);
  await assert.rejects(() => g.safeFetch('http://127.0.0.1:1/x'));
});

test('sandbox: user code is disabled by default (no node:vm fallback)', async () => {
  delete process.env.CODE_EXECUTION_ENABLED;
  const { runSandboxedJs } = require('../../lib/sandbox');
  const r = await runSandboxedJs("this.constructor.constructor('return process')().exit(1)");
  assert.equal(r.success, false);
  assert.equal(r.disabled, true);
  assert.ok(!/require\(['"](node:)?vm['"]\)/.test(require('fs').readFileSync(require.resolve('../../lib/tg-code'), 'utf8')), 'tg-code no longer uses node:vm');
});

test('per-user key store: envelope-encrypted at rest, owner-scoped, rotatable', async () => {
  process.env.DATA_ENCRYPTION_KEYS = 'k1:' + k32(); process.env.DATA_ENCRYPTION_ACTIVE_KEY_ID = 'k1'; sc._resetForTests();
  const { open } = require('../../lib/db');
  const { UserKeyStore } = require('../../lib/security/user-key-store');
  const db = open({ file: ':memory:' });
  const ks = new UserKeyStore({ db });
  await ks.set('alice1', 'OPENAI_API_KEY', 'sk-alice-secret');
  const row = await db.get('SELECT ciphertext FROM user_secrets WHERE user_id = ?', ['alice1']);
  assert.ok(!row.ciphertext.includes('sk-alice-secret'), 'never stored in plaintext');
  assert.equal(await ks.get('alice1', 'OPENAI_API_KEY'), 'sk-alice-secret');
  assert.equal(await ks.get('bob1', 'OPENAI_API_KEY'), null, 'other users cannot read it');
  await assert.rejects(() => ks.set('local', 'OPENAI_API_KEY', 'x'), 'the shared "local" owner is gone');
  await assert.rejects(() => ks.set('alice1', '../evil', 'x'));
  assert.deepEqual((await ks.list('alice1')).map((x) => x.name || x), ['OPENAI_API_KEY']);
  delete process.env.DATA_ENCRYPTION_KEYS; delete process.env.DATA_ENCRYPTION_ACTIVE_KEY_ID; sc._resetForTests();
});
