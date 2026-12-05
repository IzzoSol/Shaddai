// backend/tests/vault-key-owner-binding.test.js
// G1(iii) pin (2026-11-26): the vault provider-key routes (/mine,
// POST /key, POST /key/reveal, DELETE /key) took the owner from
// req.userId with a 'local' fallback and never checked the session
// was verified. softAuth leaves anonymous callers as 'local', so
// anyone could store/list/reveal/delete keys in the shared bucket —
// and POST /key pushed the stored key into process.env under the
// catalog envVar (STRIPE_SECRET_KEY, bot tokens, provider keys),
// letting an anonymous caller overwrite the server's own keys for
// every user. Key-route identity is now the verified session only
// (anonymous 401), per-user keys never mutate process.env, and
// overwriting an existing entry requires the current password.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { resolveVaultKeyOwner } = require('../lib/vault-key-owner-binding');

function req(over) {
  return Object.assign({ headers: {}, body: {}, query: {} }, over || {});
}

test('verified session owns its keys', () => {
  assert.deepStrictEqual(
    resolveVaultKeyOwner(req({ isAuthenticated: true, userId: 'owner-a' })),
    { ok: true, owner: 'owner-a' }
  );
  assert.deepStrictEqual(
    resolveVaultKeyOwner(req({ tokenVerified: true, userId: 'owner-a' })),
    { ok: true, owner: 'owner-a' }
  );
});

test('anonymous, shared-bucket, and unverified callers are 401', () => {
  for (const anonReq of [
    req({ isAuthenticated: false, userId: 'local' }),
    req({ isAuthenticated: true, userId: 'local' }),
    req({ isAuthenticated: true, userId: 'anon' }),
    req({ userId: 'victim-b' }),
    req({}),
  ]) {
    const r = resolveVaultKeyOwner(anonReq);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.status, 401);
  }
});

test('key routes bind through the resolver and never push to process.env', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'api-vault.js'), 'utf8');
  const keyBlock = src.slice(src.indexOf("router.get('/mine'"), src.indexOf("router.post('/custom'"));
  const binds = keyBlock.match(/resolveVaultKeyOwner\(req\)/g) || [];
  assert.ok(binds.length >= 4, 'all four key routes must resolve via the binding');
  assert.ok(!/owner\(req\)/.test(src), 'the unverified owner(req) helper must be gone');
  assert.ok(!/process\.env\[/.test(src), 'per-user keys must never write process.env');
  assert.ok(keyBlock.includes('Overwriting an EXISTING entry'), 'overwrite gate must be present');
  assert.ok(keyBlock.includes('listProviders(uid).includes(provider)'), 'overwrite gate must check the existing entry');
});

test('connectors caller sends the session token on key routes', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'connectors.html'), 'utf8');
  assert.ok(page.includes('shd_token'), 'caller must read the stored session token');
  assert.ok(page.includes('Authorization'), 'caller must send an Authorization header');
});
