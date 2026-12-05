// backend/tests/vault-custom-owner-binding.test.js
// G1(iii) pin (2026-11-26): the vault's main key routes bind to the
// verified session via owner(req), but the CUSTOM bundle routes below
// them still took `user` raw from body/query. An anonymous caller could
// register a bundle (attacker baseUrl + secret) under any named user,
// list every user's bundles, read any user's tool schemas, and delete
// any bundle by id — bundles feed the agent tool registry, so a planted
// bundle is an executable tool. Custom identity is now the verified
// session only (anonymous 401, signed-in foreign 403), matching the
// agent-policy slice. removeCustom also reported removed:true without
// persisting (it saved a fresh loadStore() instead of the mutated
// store); deletion now saves the store it mutated.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { resolveVaultCustomUser } = require('../lib/vault-custom-owner-binding');

function req(over) {
  return Object.assign({ headers: {}, body: {}, query: {} }, over || {});
}

test('verified session owns its custom bundles (named self or unnamed)', () => {
  assert.deepStrictEqual(
    resolveVaultCustomUser(req({ isAuthenticated: true, userId: 'owner-a' }), 'owner-a'),
    { ok: true, owner: 'owner-a' }
  );
  assert.deepStrictEqual(
    resolveVaultCustomUser(req({ tokenVerified: true, userId: 'owner-a' }), undefined),
    { ok: true, owner: 'owner-a' }
  );
});

test('signed-in caller naming another user is 403', () => {
  const r = resolveVaultCustomUser(req({ isAuthenticated: true, userId: 'owner-a' }), 'victim-b');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.status, 403);
});

test('anonymous and unverified callers are 401, named or not', () => {
  for (const [anonReq, named] of [
    [req({ isAuthenticated: false, userId: 'local' }), 'victim-b'],
    [req({ isAuthenticated: false, userId: 'local' }), undefined],
    [req({ userId: 'victim-b' }), 'victim-b'],
    [req({}), 'victim-b'],
  ]) {
    const r = resolveVaultCustomUser(anonReq, named);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.status, 401);
  }
});

test('custom routes bind through the resolver, never raw user', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'api-vault.js'), 'utf8');
  const customBlock = src.slice(src.indexOf("router.post('/custom'"));
  assert.ok(customBlock.includes('resolveVaultCustomUser'), 'custom routes must resolve via the binding');
  assert.ok(!/registerCustom\(\{\s*user\s*[,}]/.test(customBlock), 'register must not pass raw body user');
  assert.ok(/registerCustom\(\{\s*user:\s*bound\.owner/.test(customBlock), 'register must pass the bound owner');
  assert.ok(!/listCustom\(user\)/.test(customBlock), 'list must not pass raw query user');
  assert.ok(!/removeCustom\(user,/.test(customBlock), 'delete must not pass raw user');
});

test('removeCustom persists the store it mutated', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'api-vault.js'), 'utf8');
  const fn = src.slice(src.indexOf('function removeCustom'), src.indexOf('function customSecrets'));
  assert.ok(!/saveStore\(loadStore\(\)\)/.test(fn), 'must not save a fresh load (deletion would be lost)');
  assert.ok(/a\.user !== user/.test(fn), 'owner match must be required, not skipped when user is falsy');
});
