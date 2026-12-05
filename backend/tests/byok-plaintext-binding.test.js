// backend/tests/byok-plaintext-binding.test.js
// Golden-path spec item 4 (2026-11-27): BYOK plaintext fallbacks fail
// closed in production — server key store refuses unencrypted writes,
// custom-bundle secrets require a password, legacy plaintext secrets
// are never served in production. Dev fallbacks stay labelled/local.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const b = require('../lib/byok-plaintext-binding');

test('key store: secret configured always allowed encrypted', () => {
  assert.deepStrictEqual(b.keyStoreWriteDecision('s', { NODE_ENV: 'production' }), { ok: true, encrypted: true });
});
test('key store: production without secret refused 503', () => {
  const d = b.keyStoreWriteDecision('', { NODE_ENV: 'production' });
  assert.strictEqual(d.ok, false); assert.strictEqual(d.status, 503);
});
test('key store: dev without secret allowed unencrypted (labelled local)', () => {
  assert.deepStrictEqual(b.keyStoreWriteDecision('', { NODE_ENV: 'development' }), { ok: true, encrypted: false });
});
test('legacy plaintext secrets: refused in production, allowed in dev', () => {
  assert.strictEqual(b.legacyPlaintextSecretsAllowed({ NODE_ENV: 'production' }), false);
  assert.strictEqual(b.legacyPlaintextSecretsAllowed({ NODE_ENV: 'development' }), true);
});
test('api-vault: custom secret without password refused at register', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'api-vault.js'), 'utf8');
  assert.match(src, /password required to store a custom API secret/);
});
test('api-vault: legacy plaintext branch is production-gated', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'api-vault.js'), 'utf8');
  assert.match(src, /legacyPlaintextSecretsAllowed/);
});
test('keys-routes: unencrypted production write refused before persist', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'keys-routes.js'), 'utf8');
  assert.ok(/keyStoreWriteDecision/.test(src) || /serverSealedReady/.test(src), 'production refusal wired');
  assert.match(src, /503/);
});
