// backend/tests/hire-buyer-binding.test.js
// G1(iii) pin (2026-11-26): POST /api/hire/:agent resolved the buyer
// as req.userId || body.user. Anonymous stalled at 402 ('local'
// balance 0), but a guest session auto-funds 100 demo credits in
// the x402 ledger, so guests could spend minted credits and run
// paid agent work. GET /api/hire/task/:id carried no auth: anyone
// with a task id could read the result and trigger settlement.
// Fix: resolveHireBuyer (verified session only; anon/guest 401;
// foreign body.user 403) gates the charge, and canPollHireTask
// makes polling owner-only with a uniform 404.
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { resolveHireBuyer, isHireBuyerId, canPollHireTask } = require('../lib/hire-buyer-binding');
const ROUTES = fs.readFileSync(path.join(__dirname, '..', 'hire-routes.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'index.html'), 'utf8');

const alice = { userId: 'alice', tokenVerified: true, headers: {} };
const bob = { userId: 'bob', isAuthenticated: true, headers: {} };
const anon = { userId: 'local', headers: {} };
const guest = { userId: 'guest:abc', isAuthenticated: true, headers: {} };

test('verified session hires as itself', () => {
  assert.deepStrictEqual(resolveHireBuyer(alice), { ok: true, userId: 'alice' });
  assert.deepStrictEqual(resolveHireBuyer(bob), { ok: true, userId: 'bob' });
  assert.deepStrictEqual(resolveHireBuyer(alice, 'alice'), { ok: true, userId: 'alice' });
  assert.deepStrictEqual(resolveHireBuyer(alice, ''), { ok: true, userId: 'alice' });
});

test('anonymous, local and guest sentinels are 401', () => {
  assert.strictEqual(resolveHireBuyer(anon).status, 401);
  assert.strictEqual(resolveHireBuyer(guest).status, 401);
  assert.strictEqual(resolveHireBuyer({}).status, 401);
  assert.strictEqual(resolveHireBuyer({ userId: 'alice' }).status, 401);
  assert.strictEqual(resolveHireBuyer({ userId: 'anon', isAuthenticated: true }).status, 401);
  assert.strictEqual(resolveHireBuyer({ userId: 'guest-xyz', isAuthenticated: true }).status, 401);
});

test('a body.user naming someone else is 403, never a fallback', () => {
  assert.strictEqual(resolveHireBuyer(alice, 'victim').status, 403);
  assert.strictEqual(resolveHireBuyer(alice, 'guest:abc').status, 403);
});

test('buyer-id guard rejects only sentinel identities', () => {
  assert.strictEqual(isHireBuyerId('alice'), true);
  assert.strictEqual(isHireBuyerId('local'), false);
  assert.strictEqual(isHireBuyerId('guest:abc'), false);
  assert.strictEqual(isHireBuyerId(''), false);
});

test('poll is owner-only', () => {
  const task = { id: 'task-1', options: { hireUser: 'alice' } };
  assert.strictEqual(canPollHireTask(alice, task), true);
  assert.strictEqual(canPollHireTask(bob, task), false);
  assert.strictEqual(canPollHireTask(anon, task), false);
  assert.strictEqual(canPollHireTask(guest, task), false);
  assert.strictEqual(canPollHireTask(alice, { id: 'x', options: {} }), false);
  assert.strictEqual(canPollHireTask(alice, { id: 'x', options: { hireUser: 'guest:abc' } }), false);
  assert.strictEqual(canPollHireTask(alice, null), false);
});

test('route binds the buyer before any charge or engine work', () => {
  const bindAt = ROUTES.indexOf('resolveHireBuyer(req');
  const chargeAt = ROUTES.indexOf('x402.chargeCredits');
  const engineAt = ROUTES.indexOf('ae.createTask');
  assert.ok(bindAt > 0 && chargeAt > bindAt && engineAt > bindAt);
  assert.ok(!ROUTES.includes("String((req.body && req.body.user) || 'guest')"));
});

test('poll route is softAuth + owner-bound before settlement', () => {
  assert.ok(ROUTES.includes("router.get('/api/hire/task/:id', softAuth"));
  const pollAt = ROUTES.indexOf('canPollHireTask(req, t)');
  const settleAt = ROUTES.indexOf('settlements.get(t.id)');
  assert.ok(pollAt > 0 && settleAt > pollAt);
});

test('dashboard hire calls send the session token', () => {
  const postAt = INDEX.indexOf("fetch('/api/hire/' + encodeURIComponent(agent)");
  const pollAt = INDEX.indexOf("fetch('/api/hire/task/' + encodeURIComponent(id)");
  if (postAt > 0 || pollAt > 0) {
    // Trees with the hire board: both calls must carry the session token.
    assert.ok(postAt > 0 && INDEX.slice(postAt, postAt + 400).includes('Authorization'));
    assert.ok(pollAt > 0 && INDEX.slice(pollAt, pollAt + 400).includes('Authorization'));
  } else {
    // Trees without the hire board (repo/deep x402 panel): no dashboard
    // caller may reach /api/hire unauthenticated — the route itself
    // requires the verified session pinned above.
    assert.ok(!INDEX.includes("fetch('/api/hire/"));
  }
});
