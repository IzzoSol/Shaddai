// backend/tests/x402-money-binding.test.js
// G1(iii) pin (2026-11-26 democlean; transplanted repo+deep 2026-11-27): POST /api/x402/charge resolved the payer
// as req.userId with a body.user fallback, so a verified guest
// session (auto-funded 100 demo credits) could pay arbitrary payees
// with minted credits; POST /api/shop/demo-credit carried no auth
// and reset any named spent-down account back to 100 — an
// unauthenticated mint. Fix: resolveChargeActor /
// resolveDemoCreditActor (verified session only; anon/guest 401;
// foreign body.user 403) gate both writes, demo credit is
// initial-funding only (planDemoCredit never raises an existing
// balance), and trusted server-side settlement (bazaar-checkout,
// x402-v2 wallet debit) runs in-process via chargeCredits instead
// of an HTTP self-call to the now session-bound charge route.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { resolveChargeActor, resolveDemoCreditActor, planDemoCredit, isMoneyActorId } = require('../lib/x402-money-binding');
const X402 = fs.readFileSync(path.join(__dirname, '..', 'x402-routes.js'), 'utf8');
const SHOP = fs.readFileSync(path.join(__dirname, '..', 'shop-routes.js'), 'utf8');
const BAZAAR = fs.readFileSync(path.join(__dirname, '..', 'lib', 'bazaar-checkout.js'), 'utf8');
const V2 = fs.readFileSync(path.join(__dirname, '..', 'lib', 'x402-v2.js'), 'utf8');
const SHOP_HTML = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'shop.html'), 'utf8');
const WORLD = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'world-main.js'), 'utf8');
const WORLD3D = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'SHADDAI-WORLD-3D.html'), 'utf8');

const alice = { userId: 'alice', tokenVerified: true, headers: {} };
const bob = { userId: 'bob', isAuthenticated: true, headers: {} };
const anon = { userId: 'local', headers: {} };
const guest = { userId: 'guest:abc', isAuthenticated: true, headers: {} };

test('verified session charges as itself', () => {
  assert.deepStrictEqual(resolveChargeActor(alice), { ok: true, userId: 'alice' });
  assert.deepStrictEqual(resolveChargeActor(bob), { ok: true, userId: 'bob' });
  assert.deepStrictEqual(resolveChargeActor(alice, 'alice'), { ok: true, userId: 'alice' });
  assert.deepStrictEqual(resolveChargeActor(alice, ''), { ok: true, userId: 'alice' });
  assert.deepStrictEqual(resolveDemoCreditActor(alice), { ok: true, userId: 'alice' });
});

test('anonymous, local and guest sentinels are 401 for both money writes', () => {
  for (const resolve of [resolveChargeActor, resolveDemoCreditActor]) {
    assert.strictEqual(resolve(anon).status, 401);
    assert.strictEqual(resolve(guest).status, 401);
    assert.strictEqual(resolve({}).status, 401);
    assert.strictEqual(resolve({ userId: 'alice' }).status, 401);
    assert.strictEqual(resolve({ userId: 'anon', isAuthenticated: true }).status, 401);
    assert.strictEqual(resolve({ userId: 'guest-xyz', isAuthenticated: true }).status, 401);
  }
});

test('a body.user naming someone else is 403, never a fallback', () => {
  assert.strictEqual(resolveChargeActor(alice, 'victim').status, 403);
  assert.strictEqual(resolveChargeActor(alice, 'guest:abc').status, 403);
  assert.strictEqual(resolveDemoCreditActor(alice, 'victim').status, 403);
});

test('money-actor guard rejects only sentinel identities', () => {
  assert.strictEqual(isMoneyActorId('alice'), true);
  assert.strictEqual(isMoneyActorId('local'), false);
  assert.strictEqual(isMoneyActorId('guest'), false);
  assert.strictEqual(isMoneyActorId('guest:abc'), false);
  assert.strictEqual(isMoneyActorId(''), false);
});

test('demo credit funds a missing account once and never raises an existing balance', () => {
  assert.deepStrictEqual(planDemoCredit({ exists: false, balance: 0, startCredits: 100 }), { topup: true, granted: 100, balance: 100 });
  assert.deepStrictEqual(planDemoCredit({ exists: true, balance: 5, startCredits: 100 }), { topup: false, granted: 0, balance: 5 });
  assert.deepStrictEqual(planDemoCredit({ exists: true, balance: 150, startCredits: 100 }), { topup: false, granted: 0, balance: 150 });
});

test('charge route binds the payer before any ledger work', () => {
  const bindAt = X402.indexOf('resolveChargeActor(req');
  const chargeAt = X402.indexOf('await chargeCredits({ user, amount', bindAt);
  assert.ok(bindAt > 0 && chargeAt > bindAt);
  assert.ok(!X402.includes("String((req.body && req.body.user) || 'guest')"));
});

test('demo-credit route is softAuth + bound before any ledger write', () => {
  assert.ok(SHOP.includes("router.post('/api/shop/demo-credit', softAuth"));
  const bindAt = SHOP.indexOf('resolveDemoCreditActor(req');
  const writeAt = SHOP.indexOf('saveJSON(LEDGER, db)');
  assert.ok(bindAt > 0 && writeAt > bindAt);
  assert.ok(!SHOP.includes("String((req.body && req.body.user) || 'guest')"));
});

test('trusted settlement runs in-process, not via the public charge route', () => {
  assert.ok(BAZAAR.includes('x402.chargeCredits({'));
  assert.ok(!BAZAAR.includes("postJSON('/api/x402/charge'"));
  assert.ok(V2.includes('x402.chargeCredits({ user, amount, reason, payee })'));
  assert.ok(!V2.includes("BASE + '/api/x402/charge'"));
});

test('frontend money calls send the session token and stop naming the payer', () => {
  const topAt = SHOP_HTML.indexOf("/api/shop/demo-credit'");
  assert.ok(topAt > 0 && SHOP_HTML.slice(topAt - 300, topAt + 300).includes('Authorization'));
  assert.ok(!SHOP_HTML.slice(topAt, topAt + 300).includes('user: user'));
  const hireAt = WORLD.indexOf("fetch('/api/x402/charge'");
  assert.ok(hireAt > 0 && WORLD.slice(hireAt - 300, hireAt + 300).includes('Authorization'));
  assert.ok(!WORLD.slice(hireAt, hireAt + 300).includes("user:(window.SHADDAI_USER"));
  const gameAt = WORLD3D.indexOf("fetch('/api/x402/charge'");
  assert.ok(gameAt > 0 && WORLD3D.slice(gameAt - 300, gameAt + 300).includes('Authorization'));
  assert.ok(!WORLD3D.slice(gameAt, gameAt + 300).includes('user,amount'));
});
