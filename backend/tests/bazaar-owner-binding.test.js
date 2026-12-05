// backend/tests/bazaar-owner-binding.test.js
// G1(iii) pin (2026-11-27 transplant): bazaar money writes in repo+deep
// resolved identity from caller-named buyer/seller/user with a 'guest'
// fallback — an anonymous caller could spend a named victim's credits
// via /buy + /purchase (the x402 charge self-call carries body.user),
// list as any seller, delist any listing by naming its seller (the
// delist admin check also keyed on the named ?user=), and queue orders
// as any user. The 2026-11-26 binding had landed in democlean only.
// Bazaar identity is now the verified session only (softAuth
// isAuthenticated / tokenVerified, never 'local'): signed-in acts for
// self only, a foreign named account is 403, anonymous is 401. The
// public GET /list stays public.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { resolveBazaarUser } = require('../lib/bazaar-user-binding');

function req(over) {
  return Object.assign({ headers: {}, body: {}, query: {} }, over || {});
}

test('verified session acts for itself (named self or unnamed)', () => {
  assert.deepStrictEqual(
    resolveBazaarUser(req({ isAuthenticated: true, userId: 'user-a' }), 'user-a'),
    { ok: true, userId: 'user-a' }
  );
  assert.deepStrictEqual(
    resolveBazaarUser(req({ isAuthenticated: true, userId: 'user-a' }), ''),
    { ok: true, userId: 'user-a' }
  );
  assert.deepStrictEqual(
    resolveBazaarUser(req({ tokenVerified: true, userId: 'user-a' }), undefined),
    { ok: true, userId: 'user-a' }
  );
});

test('signed-in caller naming another account is 403', () => {
  const r = resolveBazaarUser(req({ isAuthenticated: true, userId: 'user-a' }), 'user-b');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.status, 403);
});

test('anonymous caller is 401, named or not', () => {
  for (const named of ['user-b', '', undefined]) {
    const r = resolveBazaarUser(req({ isAuthenticated: false, userId: 'local' }), named);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.status, 401);
  }
});

test('unverified userId without an auth flag is not an identity', () => {
  const r = resolveBazaarUser(req({ userId: 'user-b' }), 'user-b');
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.status, 401);
});

test("'local' sentinel is never a bazaar owner", () => {
  assert.strictEqual(resolveBazaarUser(req({ isAuthenticated: true, userId: 'local' }), 'local').ok, false);
  assert.strictEqual(resolveBazaarUser(req({ tokenVerified: true, userId: 'local' }), '').status, 401);
});

test('source pins: resolver wired at every money write, guest fallbacks removed, mount behind softAuth', () => {
  const bz = fs.readFileSync(path.join(__dirname, '..', 'bazaar-routes.js'), 'utf8');
  assert.match(bz, /require\('\.\/lib\/bazaar-user-binding'\)/, 'bazaar imports the binding');
  assert.match(bz, /resolveBazaarUser\(req, seller\)/, 'list-item binds via the resolver');
  assert.match(bz, /resolveBazaarUser\(req, buyer\)/, 'buy/purchase bind via the resolver');
  assert.match(bz, /resolveBazaarUser\(req, req\.query\.user\)/, 'delist binds via the resolver');
  assert.match(bz, /resolveBazaarUser\(req, user\)/, 'order-external binds via the resolver');
  assert.doesNotMatch(bz, /String\(seller \|\| 'guest'\)/, 'seller guest fallback removed');
  assert.doesNotMatch(bz, /String\(buyer \|\| 'guest'\)/, 'buyer guest fallback removed');
  assert.doesNotMatch(bz, /String\(user \|\| 'guest'\)/, 'order user guest fallback removed');
  assert.doesNotMatch(bz, /adminGate\(req\.query\.world \|\| 'shaddai', user,/, 'delist admin check no longer keys on a named user');
  assert.match(bz, /router\.get\('\/api\/bazaar\/list'/, 'public list route remains');
  const prod = fs.readFileSync(path.join(__dirname, '..', 'server-production.js'), 'utf8');
  assert.match(prod, /app\.use\(softAuth, require\('\.\/bazaar-routes'\)\)/, 'bazaar mounted behind softAuth');
  const world = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-main.js'), 'utf8');
  assert.match(world, /shd_token/, 'world client reads the session token');
});
